/** The start page of the platform owner: who needs help, who is new, and one page per customer. */
import { AUTO_NETWORKS, connectionKey } from '../utils/socialAccounts.ts';
import { and, count, desc, eq, like, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { auditLogs, clients, customerBrandKits, landingPages, localAuthAccounts, posts, socialConnections, users, workspaceMembers, workspaces, workspaceSubscriptions } from '../db/schema.ts';
import { HttpError } from '../middleware/security.ts';
import { reasonsFor, urgency, type Reason } from '../utils/ownerAttention.ts';
import type { IncomeKind } from '../utils/ownerIncome.ts';
import { getOwnerSaasOverview } from './saasPlatformService.ts';
import { waitingByBusiness } from './supportService.ts';

export interface OwnerCustomer {
  id: string;
  name: string;
  person: string;
  email: string;
  ownedByMe: boolean;
  joinedAt: string;
  lastOpenedAt: string;
  planName: string;
  income: IncomeKind;
  monthlyUsd: number;
  periodEnd: string;
  cancelsOn: string | null;
  posts: number;
  failedPosts: number;
  waitingMessages: number;
  /** Whose conversation to open: the one who waits, or else the owner of the business. */
  talkTo: string;
  reasons: Reason[];
}
export interface OwnerHome {
  summary: { incomeUsd: number; outsideStripeUsd: number; atRiskUsd: number; paying: number; onTrial: number; newThisWeek: number; newWeekBefore: number };
  customers: OwnerCustomer[];
}
export interface OwnerCustomerDetails extends OwnerCustomer {
  signIn: 'password' | 'google';
  industry: string;
  website: string;
  usage: { posts: number; postsLimit: number; aiCredits: number; aiCreditsLimit: number; aiCostUsd: number };
  counts: { leads: number; published: number; pagesOnline: number; team: number };
  /** Networks this customer connected. */
  accounts: string[];
  failures: Array<{ id: string; caption: string; error: string }>;
  notes: string;
  history: Array<{ id: string; who: string; what: string; at: string }>;
}

async function listCustomers(ownerUid: string) {
  const [overview, people, written, waiting] = await Promise.all([
    getOwnerSaasOverview(),
    // Opening the app updates the person's row, so its time is the last visit.
    db.select({ id: workspaces.id, uid: users.uid, person: users.displayName, email: users.email, seen: users.updatedAt }).from(workspaces).innerJoin(users, eq(users.uid, workspaces.ownerUid)),
    db.select({ id: posts.workspaceId, n: count(), failed: sql<number>`count(*) FILTER (WHERE ${posts.status} = 'failed')::int` }).from(posts).groupBy(posts.workspaceId),
    waitingByBusiness(),
  ]);
  const personOf = new Map(people.map((p) => [p.id, p]));
  const postsOf = new Map(written.map((p) => [p.id, p]));
  const customers = overview.tenants.flatMap((t): OwnerCustomer[] => {
    const who = personOf.get(t.workspaceId);
    if (t.type === 'internal_company' || !who) return [];
    const { income, currentPeriodEnd, cancelsOn, planName } = t.subscription;
    const facts = { posts: postsOf.get(t.workspaceId)?.n ?? 0, failedPosts: postsOf.get(t.workspaceId)?.failed ?? 0, waitingMessages: waiting.get(t.workspaceId)?.n ?? 0, ownedByMe: who.uid === ownerUid };
    return [{
      id: t.workspaceId,
      name: t.name,
      person: who.person,
      email: who.email,
      joinedAt: t.createdAt,
      lastOpenedAt: who.seen.toISOString(),
      planName,
      income: income.kind,
      monthlyUsd: income.monthlyUsd,
      periodEnd: currentPeriodEnd,
      cancelsOn,
      talkTo: waiting.get(t.workspaceId)?.uid ?? who.uid,
      ...facts,
      reasons: reasonsFor({ ...facts, income: income.kind, periodEnd: new Date(currentPeriodEnd), cancelsOn: cancelsOn ? new Date(cancelsOn) : null, joinedAt: new Date(t.createdAt) }),
    }];
  });
  return { overview, customers };
}

export async function getOwnerHome(ownerUid: string): Promise<OwnerHome> {
  const { overview, customers } = await listCustomers(ownerUid);
  const week = 7 * 86_400_000;
  const age = (c: OwnerCustomer) => Date.now() - new Date(c.joinedAt).getTime();
  const signedUp = customers.filter((c) => !c.ownedByMe);
  const s = overview.summary;
  return {
    summary: {
      incomeUsd: s.totalMrrUsd,
      outsideStripeUsd: s.outsideStripeUsd,
      atRiskUsd: s.atRiskUsd,
      paying: s.payingTenants,
      onTrial: s.trialingTenants,
      newThisWeek: signedUp.filter((c) => age(c) < week).length,
      newWeekBefore: signedUp.filter((c) => age(c) >= week && age(c) < 2 * week).length,
    },
    customers: customers.sort((a, b) => urgency(a.reasons) - urgency(b.reasons) || b.joinedAt.localeCompare(a.joinedAt)),
  };
}

export async function getOwnerCustomer(ownerUid: string, id: string): Promise<OwnerCustomerDetails> {
  const { overview, customers } = await listCustomers(ownerUid);
  const customer = customers.find((c) => c.id === id);
  const tenant = overview.tenants.find((t) => t.workspaceId === id);
  if (!customer || !tenant) throw new HttpError(404, 'This customer does not exist any more.');
  const inWs = { leads: eq(clients.workspaceId, id), posts: eq(posts.workspaceId, id) };
  const [[account], [kit], [leads], [published], [pages], members, connections, failures, history] = await Promise.all([
    db.select({ uid: localAuthAccounts.uid }).from(localAuthAccounts).innerJoin(workspaces, eq(workspaces.ownerUid, localAuthAccounts.uid)).where(eq(workspaces.id, id)).limit(1),
    db.select({ website: customerBrandKits.websiteUrl }).from(customerBrandKits).where(eq(customerBrandKits.workspaceId, id)).limit(1),
    db.select({ n: count() }).from(clients).where(inWs.leads),
    db.select({ n: count() }).from(posts).where(and(inWs.posts, eq(posts.status, 'published'))),
    db.select({ n: count(landingPages.live) }).from(landingPages).where(eq(landingPages.workspaceId, id)),
    db.select({ uid: workspaceMembers.uid }).from(workspaceMembers).innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId)).where(and(eq(workspaceMembers.workspaceId, id), eq(workspaceMembers.status, 'active'), sql`${workspaceMembers.uid} IS DISTINCT FROM ${workspaces.ownerUid}`)),
    db.select({ platform: socialConnections.platform }).from(socialConnections).where(eq(socialConnections.workspaceId, id)),
    db.select({ id: posts.id, caption: posts.caption, error: posts.publishError }).from(posts).where(and(inWs.posts, eq(posts.status, 'failed'))).orderBy(desc(posts.createdAt)).limit(5),
    db.select().from(auditLogs).where(and(eq(auditLogs.workspaceId, id), or(like(auditLogs.action, 'saas.%'), eq(auditLogs.action, 'customer.support_viewed')))).orderBy(desc(auditLogs.createdAt)).limit(10),
  ]);
  return {
    ...customer,
    signIn: account ? 'password' : 'google',
    industry: tenant.industry,
    website: kit?.website ?? '',
    usage: { posts: tenant.usage.postsCreated, postsLimit: tenant.usage.postsLimit, aiCredits: tenant.usage.aiCreditsUsed, aiCreditsLimit: tenant.usage.aiCreditsLimit, aiCostUsd: tenant.usage.aiCostUsd },
    counts: { leads: leads.n, published: published.n, pagesOnline: pages.n, team: members.length },
    accounts: AUTO_NETWORKS.filter((n) => connections.some((c) => c.platform === connectionKey(n))),
    failures: failures.map((f) => ({ id: f.id, caption: f.caption.slice(0, 120), error: f.error ?? '' })),
    notes: tenant.subscription.notes,
    history: history.map((h) => ({ id: h.id, who: h.actorName, what: h.details, at: h.createdAt.toISOString() })),
  };
}

/** Only for the owner of the platform. The customer never sees these. */
export async function saveOwnerNotes(id: string, notes: string): Promise<void> {
  const saved = await db.update(workspaceSubscriptions).set({ notes }).where(eq(workspaceSubscriptions.workspaceId, id)).returning({ id: workspaceSubscriptions.id });
  if (!saved.length) throw new HttpError(404, 'This customer does not exist any more.');
}
