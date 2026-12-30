import crypto from 'node:crypto';
import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { businessTransactions, clients, customerBrandKits, loyaltyCards, loyaltyEntries, loyaltyPrograms, workspaces } from '../db/schema.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { plural } from '../utils/businessHealth.ts';
import type { Finding } from '../utils/businessIntelligence.ts';
import { computeRetentionMonth, computeRhythms, pointsFor, type ProgramInput } from '../utils/loyalty.ts';
import { evaluateEntitlement } from '../utils/saasGrowthEngine.ts';
import { newId, phraseFacts, recordActivity } from './businessIntelligenceService.ts';
import { ensureWorkspaceSubscription } from './saasPlatformService.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const EXPLAIN_AI_CREDITS = 2;
const START_ADVICE_CUSTOMERS = 5;
const todayUtc = () => new Date().toISOString().slice(0, 10);

const lock = (tx: Tx, workspaceId: string) => tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`loyalty:${workspaceId}`}))`);

/**
 * Brings the ledger up to date with the recorded sales. Each sale gets one line, with the rate of that
 * moment, and a removed sale gets a line that undoes it. Running this twice changes nothing.
 */
async function syncIn(tx: Tx, workspaceId: string): Promise<void> {
  await lock(tx, workspaceId);
  const [program] = await tx.select().from(loyaltyPrograms).where(eq(loyaltyPrograms.workspaceId, workspaceId));
  if (!program) return;
  const [transactions, entries] = await Promise.all([
    tx.select().from(businessTransactions).where(and(eq(businessTransactions.workspaceId, workspaceId), isNotNull(businessTransactions.clientId))),
    tx.select().from(loyaltyEntries).where(and(eq(loyaltyEntries.workspaceId, workspaceId), isNotNull(loyaltyEntries.transactionId))),
  ]);
  const counted = new Map(entries.filter((e) => e.kind !== 'void').map((e) => [e.transactionId!, e]));
  const undone = new Set(entries.filter((e) => e.kind === 'void').map((e) => e.transactionId!));
  const earned = new Map<string, number>();
  for (const e of entries) earned.set(e.clientId, (earned.get(e.clientId) ?? 0) + e.points);

  const lines: Array<typeof loyaltyEntries.$inferInsert> = [];
  const add = (t: (typeof transactions)[number], clientId: string, kind: string, points: number) => {
    lines.push({ id: newId('pts'), workspaceId, clientId, kind, points, transactionId: t.id });
    earned.set(clientId, (earned.get(clientId) ?? 0) + points);
  };
  for (const t of transactions) {
    const before = counted.get(t.id);
    if (t.voidedAt && before && !undone.has(t.id)) add(t, before.clientId, 'void', -before.points);
  }
  const fresh = transactions
    .filter((t) => program.enabled && !t.voidedAt && !counted.has(t.id) && t.occurredOn >= program.startedOn)
    .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || Number(a.kind === 'refund') - Number(b.kind === 'refund') || a.createdAt.getTime() - b.createdAt.getTime());
  for (const t of fresh) {
    const points = pointsFor(t.amountUsd, program.pointsPerUsd);
    // A refund can belong to a sale from before the program, so it never takes more than sales have given.
    if (t.kind === 'refund') add(t, t.clientId!, 'refund', 0 - Math.min(points, Math.max(0, earned.get(t.clientId!) ?? 0)));
    else add(t, t.clientId!, 'earn', points);
  }
  for (let i = 0; i < lines.length; i += 1000) await tx.insert(loyaltyEntries).values(lines.slice(i, i + 1000));
}

export const syncLoyalty = (workspaceId: string) => db.transaction((tx) => syncIn(tx, workspaceId));

export async function getBalances(q: Pick<typeof db, 'select'>, workspaceId: string, clientId?: string): Promise<Map<string, number>> {
  const rows = await q
    .select({ clientId: loyaltyEntries.clientId, points: sql<string>`sum(${loyaltyEntries.points})` })
    .from(loyaltyEntries)
    .where(and(eq(loyaltyEntries.workspaceId, workspaceId), clientId ? eq(loyaltyEntries.clientId, clientId) : undefined))
    .groupBy(loyaltyEntries.clientId);
  return new Map(rows.map((r) => [r.clientId, Number(r.points)]));
}

/** The running program, or null. */
export async function getActiveProgram(q: Pick<typeof db, 'select'>, workspaceId: string) {
  const [program] = await q.select().from(loyaltyPrograms).where(and(eq(loyaltyPrograms.workspaceId, workspaceId), eq(loyaltyPrograms.enabled, true)));
  return program ?? null;
}

export async function saveProgram(workspaceId: string, input: ProgramInput) {
  return db.transaction(async (tx) => {
    // First count what was sold under the old rules.
    await syncIn(tx, workspaceId);
    const values = { ...input, updatedAt: new Date() };
    const [program] = await tx.insert(loyaltyPrograms).values({ workspaceId, ...values }).onConflictDoUpdate({ target: loyaltyPrograms.workspaceId, set: values }).returning();
    await syncIn(tx, workspaceId);
    return program;
  });
}

async function findMember(q: Pick<typeof db, 'select'>, workspaceId: string, clientId: string) {
  const [client] = await q.select().from(clients).where(and(eq(clients.id, clientId), eq(clients.workspaceId, workspaceId)));
  if (!client) throw new HttpError(404, 'That customer was not found.');
  return client;
}

/** Adds one line by hand, once per request id. */
async function addEntry(
  workspaceId: string,
  clientId: string,
  requestId: string,
  build: (tx: Tx, balance: number) => Promise<{ kind: 'redeem' | 'adjust'; points: number; label: string; costUsd: number | null }>,
) {
  const client = await findMember(db, workspaceId, clientId);
  const result = await db.transaction(async (tx) => {
    await syncIn(tx, workspaceId);
    const balance = (await getBalances(tx, workspaceId, clientId)).get(clientId) ?? 0;
    const [done] = await tx.select().from(loyaltyEntries).where(and(eq(loyaltyEntries.workspaceId, workspaceId), eq(loyaltyEntries.requestId, requestId)));
    if (done) return { entry: done, balance, repeated: true };
    const line = await build(tx, balance);
    const [entry] = await tx.insert(loyaltyEntries).values({ id: newId('pts'), workspaceId, clientId, requestId, ...line }).returning();
    if (line.kind === 'redeem') await recordActivity(tx, { workspaceId, type: 'loyalty.redeemed', entityType: 'client', entityId: clientId, properties: { reward: line.label, points: -line.points } });
    return { entry, balance: balance + line.points, repeated: false };
  });
  broadcastWorkspaceEvent({ type: 'loyalty_updated', workspaceId, entityId: clientId, summary: `Points of ${client.name} changed.` });
  return { ...result, clientName: client.name };
}

export function redeemReward(workspaceId: string, clientId: string, input: { rewardId: string; points: number; requestId: string }) {
  return addEntry(workspaceId, clientId, input.requestId, async (tx, balance) => {
    const program = await getActiveProgram(tx, workspaceId);
    if (!program) throw new HttpError(409, 'Turn on your points program first.');
    const reward = program.rewards.find((r) => r.id === input.rewardId);
    if (!reward || reward.points !== input.points) throw new HttpError(409, 'This reward was changed. Reload the page.');
    if (balance < reward.points) throw new HttpError(409, `Not enough points: ${balance} of ${reward.points}.`);
    return { kind: 'redeem', points: -reward.points, label: reward.name, costUsd: reward.costUsd };
  });
}

export function adjustPoints(workspaceId: string, clientId: string, input: { points: number; note: string; requestId: string }) {
  return addEntry(workspaceId, clientId, input.requestId, async (tx, balance) => {
    if (!(await getActiveProgram(tx, workspaceId))) throw new HttpError(409, 'Turn on your points program first.');
    if (input.points < 0 && balance + input.points < 0) throw new HttpError(409, `This customer has only ${balance} points.`);
    return { kind: 'adjust', points: input.points, label: input.note, costUsd: null };
  });
}

export async function listEntries(workspaceId: string, clientId: string) {
  await findMember(db, workspaceId, clientId);
  return db
    .select({ id: loyaltyEntries.id, kind: loyaltyEntries.kind, points: loyaltyEntries.points, label: loyaltyEntries.label, createdAt: loyaltyEntries.createdAt, soldOn: businessTransactions.occurredOn, amountUsd: businessTransactions.amountUsd })
    .from(loyaltyEntries)
    .leftJoin(businessTransactions, eq(businessTransactions.id, loyaltyEntries.transactionId))
    .where(and(eq(loyaltyEntries.workspaceId, workspaceId), eq(loyaltyEntries.clientId, clientId)))
    .orderBy(desc(loyaltyEntries.createdAt), sql`${businessTransactions.occurredOn} DESC NULLS FIRST`, desc(loyaltyEntries.id))
    .limit(100);
}

/** The private link of one customer. A new link makes the old one stop working. */
export async function getCardToken(workspaceId: string, clientId: string, renew: boolean): Promise<string> {
  await findMember(db, workspaceId, clientId);
  if (!(await getActiveProgram(db, workspaceId))) throw new HttpError(409, 'Turn on your points program first.');
  const token = crypto.randomBytes(24).toString('hex');
  const [row] = await db
    .insert(loyaltyCards)
    .values({ clientId, workspaceId, token })
    .onConflictDoUpdate({ target: loyaltyCards.clientId, set: { token: renew ? token : sql`${loyaltyCards.token}` } })
    .returning();
  return row.token;
}

export async function findCard(token: string) {
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  const [row] = await db
    .select({
      clientId: clients.id,
      workspaceId: clients.workspaceId,
      name: sql<string>`coalesce(nullif(${clients.contactName}, ''), ${clients.name})`,
      businessName: sql<string>`coalesce(nullif(${customerBrandKits.businessName}, ''), ${workspaces.name})`,
      color: customerBrandKits.primaryColor,
    })
    .from(loyaltyCards)
    .innerJoin(clients, eq(clients.id, loyaltyCards.clientId))
    .innerJoin(workspaces, eq(workspaces.id, loyaltyCards.workspaceId))
    .leftJoin(customerBrandKits, eq(customerBrandKits.workspaceId, loyaltyCards.workspaceId))
    .where(and(eq(loyaltyCards.token, token), eq(workspaces.status, 'active')));
  if (!row) return null;
  const program = await getActiveProgram(db, row.workspaceId);
  if (!program || !evaluateEntitlement(await ensureWorkspaceSubscription(row.workspaceId)).ok) return null;
  await syncLoyalty(row.workspaceId);
  const points = (await getBalances(db, row.workspaceId, row.clientId)).get(row.clientId) ?? 0;
  return { businessName: row.businessName, color: row.color ?? '', firstName: row.name.trim().split(/\s+/)[0] ?? '', points, rewards: program.rewards };
}

export async function getLoyalty(workspaceId: string) {
  await syncLoyalty(workspaceId);
  const today = todayUtc();
  const ym = today.slice(0, 7);
  const [programs, sales, people, balances, given] = await Promise.all([
    db.select().from(loyaltyPrograms).where(eq(loyaltyPrograms.workspaceId, workspaceId)),
    db
      .select({ clientId: businessTransactions.clientId, kind: businessTransactions.kind, amountUsd: businessTransactions.amountUsd, occurredOn: businessTransactions.occurredOn })
      .from(businessTransactions)
      .where(and(eq(businessTransactions.workspaceId, workspaceId), sql`${businessTransactions.voidedAt} IS NULL`)),
    db.select({ id: clients.id, name: clients.name }).from(clients).where(eq(clients.workspaceId, workspaceId)),
    getBalances(db, workspaceId),
    db.select().from(loyaltyEntries).where(and(eq(loyaltyEntries.workspaceId, workspaceId), eq(loyaltyEntries.kind, 'redeem'))),
  ]);
  const [row] = programs;
  const program = row ? { enabled: row.enabled, pointsPerUsd: row.pointsPerUsd, startedOn: row.startedOn, rewards: row.rewards } : null;
  const rhythms = new Map(computeRhythms(sales, today).map((r) => [r.clientId, r]));
  const cheapest = program?.enabled ? program.rewards[0].points : null;
  const ORDER = { late: 0, on_track: 1, inactive: 2, none: 3 };
  const members = people
    .filter((p) => rhythms.has(p.id) || balances.has(p.id))
    .map((p) => ({ ...p, rhythm: rhythms.get(p.id) ?? null, points: balances.get(p.id) ?? 0, canClaim: cheapest !== null && (balances.get(p.id) ?? 0) >= cheapest }))
    .sort((a, b) => ORDER[a.rhythm?.status ?? 'none'] - ORDER[b.rhythm?.status ?? 'none'] || (b.rhythm?.revenueUsd ?? 0) - (a.rhythm?.revenueUsd ?? 0));
  const all = [...rhythms.values()];
  const month = given.filter((g) => g.createdAt.toISOString().startsWith(ym));
  const lastBought = (clientId: string) => rhythms.get(clientId)?.lastOn ?? '';
  return {
    period: ym,
    program,
    // Actual, from recorded sales.
    month: computeRetentionMonth(sales, ym),
    customers: all.length,
    cameBack: all.filter((r) => r.purchases >= 2).length,
    late: all.filter((r) => r.status === 'late').length,
    canClaim: members.filter((m) => m.canClaim).length,
    openPoints: members.reduce((n, m) => n + Math.max(0, m.points), 0),
    rewards: {
      givenThisMonth: month.length,
      // An estimate: the customer typed the cost. Null when a cost is missing.
      costThisMonthUsd: month.some((g) => g.costUsd === null) ? null : Math.round(month.reduce((n, g) => n + g.costUsd!, 0) * 100) / 100,
      people: new Set(given.map((g) => g.clientId)).size,
      boughtAgain: new Set(given.filter((g) => lastBought(g.clientId) > g.createdAt.toISOString().slice(0, 10)).map((g) => g.clientId)).size,
    },
    members,
  };
}

export const isLoyaltyFinding = (key: string) => key.startsWith('loyalty:');

/** Suggestions that keep customers coming back. Each states its evidence. */
export async function getLoyaltyFindings(workspaceId: string, loaded?: Awaited<ReturnType<typeof getLoyalty>>): Promise<Finding[]> {
  const data = loaded ?? (await getLoyalty(workspaceId));
  const findings: Finding[] = [];
  const offRhythm = data.members.filter((m) => m.rhythm?.status === 'late' && m.rhythm.usualGapDays !== null);
  if (offRhythm.length > 0) {
    const [m] = offRhythm;
    findings.push({
      key: 'loyalty:late',
      goalMetric: 'revenue',
      title: 'Contact regular customers who are late',
      detail: `${plural(offRhythm.length, 'regular customer has', 'regular customers have')} been away for more than twice their usual time. ${m.name} usually buys every ${plural(m.rhythm!.usualGapDays!, 'day')} and last bought ${plural(m.rhythm!.daysSince, 'day')} ago.`,
      section: 'loyalty',
    });
  }
  if (data.canClaim > 0) {
    findings.push({ key: 'loyalty:claim', goalMetric: 'revenue', title: 'Tell customers that a reward is waiting', detail: `${plural(data.canClaim, 'customer has', 'customers have')} enough points for a reward. In Email Marketing, choose the group "Customers with enough points for a reward".`, section: 'email' });
  }
  if (!data.program && data.customers >= START_ADVICE_CUSTOMERS) {
    findings.push({ key: 'loyalty:start', goalMetric: 'revenue', title: 'Start a points program', detail: `${data.customers} customers have a recorded sale, and ${data.cameBack} of them bought more than once.`, section: 'loyalty' });
  }
  return findings;
}

export async function explainLoyalty(workspaceId: string) {
  const d = await getLoyalty(workspaceId);
  const facts = {
    month: d.period,
    customersWithASale: d.customers,
    customersWhoBoughtMoreThanOnce: d.cameBack,
    customersLate: d.late,
    ruleForLate: `away for more than twice their usual time, or over 60 days when no usual time is known`,
    buyersThisMonth: d.month.buyers,
    returningBuyersThisMonth: d.month.returning,
    salesThisMonthWithoutACustomer: d.month.unlinkedSales,
    program: d.program ? { on: d.program.enabled, customersWhoCanClaim: d.canClaim, rewardsGivenThisMonth: d.rewards.givenThisMonth } : 'none',
    regularsWhoAreLate: d.members.filter((m) => m.rhythm?.status === 'late').slice(0, 5).map((m) => ({ name: m.name, lastBoughtDaysAgo: m.rhythm!.daysSince, usualDaysBetween: m.rhythm!.usualGapDays })),
  };
  const fallback =
    d.customers === 0
      ? 'No sale is linked to a customer yet. Choose the customer when you record a sale, and this page will show who comes back.'
      : [
          `${d.cameBack} of ${plural(d.customers, 'customer')} bought more than once.`,
          `${plural(d.month.returning, 'returning customer')} bought in ${d.period}.`,
          d.late > 0 ? `${plural(d.late, 'customer is', 'customers are')} late. Contact them first: ${facts.regularsWhoAreLate.map((m) => m.name).join(', ')}.` : 'Nobody is late.',
          ...(d.canClaim > 0 ? [`${plural(d.canClaim, 'customer')} can claim a reward.`] : []),
        ].join('\n');
  return phraseFacts(workspaceId, { role: 'You explain which customers come back, who is late, and whom to contact first.', facts, fallback, credits: EXPLAIN_AI_CREDITS });
}
