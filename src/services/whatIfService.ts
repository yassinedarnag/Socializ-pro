import { and, count, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { webVisits, whatIfPlans } from '../db/schema.ts';
import { HttpError } from '../middleware/security.ts';
import { shiftPeriod, type BusinessRecords, type Finding } from '../utils/businessIntelligence.ts';
import { forecastMetric } from '../utils/forecasting.ts';
import { BASE_KEYS, BASE_LABELS, computeBase, describeChanges, findPlanAdvice, measure, monthsSince, planned, simulate, type Changes, type MonthVisits, type Typed, type WhatIfResult } from '../utils/whatIf.ts';
import { loadRecords, newId, phraseFacts, recordActivity } from './businessIntelligenceService.ts';

const EXPLAIN_AI_CREDITS = 2;
const MAX_PLANS = 50;

/** Page visits per month, for the last two years. */
async function loadVisits(workspaceId: string, now: Date): Promise<MonthVisits[]> {
  const ym = sql<string>`to_char(${webVisits.createdAt}, 'YYYY-MM')`;
  return db
    .select({ ym, visits: count(), requests: count(webVisits.submittedAt) })
    .from(webVisits)
    .where(and(eq(webVisits.workspaceId, workspaceId), eq(webVisits.kind, 'page'), gte(webVisits.createdAt, new Date(`${shiftPeriod(now.toISOString().slice(0, 7), -24)}-01T00:00:00Z`))))
    .groupBy(ym);
}
async function load(workspaceId: string, now: Date): Promise<{ records: BusinessRecords; visits: MonthVisits[] }> {
  const [records, visits] = await Promise.all([loadRecords(workspaceId), loadVisits(workspaceId, now)]);
  return { records, visits };
}

export async function getWhatIf(workspaceId: string, now = new Date()) {
  const [{ records, visits }, rows] = await Promise.all([load(workspaceId, now), db.select().from(whatIfPlans).where(eq(whatIfPlans.workspaceId, workspaceId)).orderBy(desc(whatIfPlans.createdAt))]);
  const plans = rows.map(({ workspaceId: _ws, ...p }) => {
    const months = p.startedIn ? monthsSince(p.startedIn, now) : [];
    return {
      ...p,
      planned: p.measuredBefore && planned(p.measuredBefore, p.changes, p.result),
      months: months.length,
      actual: months.length > 0 ? measure(records, visits, months, now) : null,
    };
  });
  const revenue = forecastMetric(records, 'revenue', now);
  return { base: computeBase(records, visits, now), nextMonth: revenue.status === 'ready' ? revenue.months[1] : null, plans, findings: findPlanAdvice(plans) };
}

export const isWhatIfFinding = (key: string) => key.startsWith('whatif:');
export const getWhatIfFindings = async (workspaceId: string): Promise<Finding[]> => (await getWhatIf(workspaceId)).findings;

/** The server calculates again from its own records. Results from the browser are not trusted. */
export async function savePlan(workspaceId: string, input: { name: string; changes: Changes; typed: Typed }, now = new Date()) {
  const { records, visits } = await load(workspaceId, now);
  const base = computeBase(records, visits, now);
  const result = simulate(base, input.typed, input.changes);
  if (!result.difference.leads && !result.difference.revenue) throw new HttpError(409, `This cannot be calculated yet. Missing: ${result.missing.map((k) => BASE_LABELS[k].label.toLowerCase()).join(', ')}.`);
  const [{ n }] = await db.select({ n: count() }).from(whatIfPlans).where(eq(whatIfPlans.workspaceId, workspaceId));
  if (n >= MAX_PLANS) throw new HttpError(409, `You have ${MAX_PLANS} saved plans. Delete one you no longer need first.`);
  const [plan] = await db.insert(whatIfPlans).values({ id: newId('plan'), workspaceId, ...input, base, result }).returning();
  return plan;
}

const own = (workspaceId: string, id: string) => and(eq(whatIfPlans.id, id), eq(whatIfPlans.workspaceId, workspaceId));

/** Keeps the real numbers of the last 3 finished months, to compare with later. */
export async function startPlan(workspaceId: string, id: string, now = new Date()) {
  const { records, visits } = await load(workspaceId, now);
  const startedIn = now.toISOString().slice(0, 7);
  const measuredBefore = measure(records, visits, [3, 2, 1].map((n) => shiftPeriod(startedIn, -n)), now);
  return db.transaction(async (tx) => {
    const [plan] = await tx.update(whatIfPlans).set({ startedIn, measuredBefore }).where(and(own(workspaceId, id), isNull(whatIfPlans.startedIn))).returning();
    if (!plan) {
      const [known] = await tx.select({ id: whatIfPlans.id }).from(whatIfPlans).where(own(workspaceId, id));
      throw known ? new HttpError(409, 'This plan has already started.') : new HttpError(404, 'Plan not found.');
    }
    await recordActivity(tx, { workspaceId, type: 'plan.started', entityType: 'what_if_plan', entityId: id, properties: { startedIn } });
    return plan;
  });
}

export async function deletePlan(workspaceId: string, id: string) {
  const [plan] = await db.delete(whatIfPlans).where(own(workspaceId, id)).returning({ name: whatIfPlans.name });
  if (!plan) throw new HttpError(404, 'Plan not found.');
  return plan.name;
}

function summarize(changes: Changes, r: WhatIfResult): string {
  const usd = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US')}`;
  const lines = [`If this happens: ${describeChanges(changes)}.`];
  if (r.difference.leads) lines.push(`New leads per month: ${r.before.leads} now, about ${r.after.leads} then.`);
  if (r.difference.customers) lines.push(`New customers per month: ${r.before.customers} now, about ${r.after.customers} then.`);
  if (r.difference.revenue) lines.push(`Sales would change by about ${usd(r.difference.revenue.likely)} a month (${usd(r.difference.revenue.low)} to ${usd(r.difference.revenue.high)}).`);
  if (r.costs > 0) lines.push(`Extra costs: ${usd(r.costs)} a month.${r.breakEven ? ` ${r.breakEven} new customers a month pay for them.` : ''}`);
  if (r.missing.length > 0) lines.push(`Not known yet: ${r.missing.map((k) => BASE_LABELS[k].label.toLowerCase()).join(', ')}.`);
  lines.push('This is an estimate. It does not say how likely the change is.');
  return lines.join('\n');
}

export async function explainWhatIf(workspaceId: string, changes: Changes, typed: Typed, now = new Date()) {
  const { records, visits } = await load(workspaceId, now);
  const base = computeBase(records, visits, now);
  const result = simulate(base, typed, changes);
  return phraseFacts(workspaceId, {
    role: 'You explain a what-if calculation for a small business: what would follow, which number it depends on most, and what to check before deciding. Always say that it only holds if the change happens.',
    facts: {
      kind: 'estimate',
      changes: describeChanges(changes),
      usualNumbers: BASE_KEYS.map((k) => ({ label: BASE_LABELS[k].label, unit: BASE_LABELS[k].unit, value: typed[k] ?? base[k].value, basis: typed[k] === undefined ? base[k].basis : 'an assumption typed by the owner' })),
      perMonth: { ...result, missing: result.missing.map((k) => BASE_LABELS[k].label), typed: undefined },
    },
    fallback: summarize(changes, result),
    credits: EXPLAIN_AI_CREDITS,
  });
}
