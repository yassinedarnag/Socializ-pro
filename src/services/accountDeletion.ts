/** "Delete my account": ends the paid plan first, then removes the person and every business they own. */
import crypto from 'node:crypto';
import { and, count, eq, inArray, ne, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { accountDeletions, auditLogs, clients, localAuthAccounts, posts, users, workspaceMembers, workspaces, workspaceSubscriptions } from '../db/schema.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { renderAccountDeleted } from '../utils/emailContent.ts';
import { verifyPassword } from '../utils/passwordHash.ts';
import { canResetPasswords, deliver } from './passwordReset.ts';
import { cancelStripeSubscription } from './stripeBilling.ts';

export interface AccountUser { uid: string; email?: string; name?: string; authProvider?: string; auth_time?: number }
export interface AccountSummary {
  email: string;
  google: boolean;
  businesses: Array<{ name: string; leads: number; posts: number; teamMembers: number; paidPlan: boolean }>;
  teams: string[];
}

const FRESH_SIGN_IN_MS = 5 * 60_000;
const uidHash = (uid: string) => crypto.createHash('sha256').update(uid).digest('hex');
/** For the list before deleting. Whether Stripe still takes money is asked at Stripe, never read from our own status. */
const isPaid = (s: { stripeSubscriptionId: string | null; status: string }) => Boolean(s.stripeSubscriptionId) && s.status !== 'cancelled';

/** A Google token stays valid for up to an hour, so an open tab could otherwise bring a deleted account back. */
export async function wasDeletedAfter(uid: string, signedInAtMs: number): Promise<boolean> {
  const rows = await db.select({ at: accountDeletions.deletedAt }).from(accountDeletions).where(eq(accountDeletions.uidHash, uidHash(uid)));
  return rows.some((r) => r.at.getTime() > signedInAtMs);
}

const ownedBy = (uid: string) => db.select().from(workspaces).where(eq(workspaces.ownerUid, uid));

export async function getAccountSummary(user: AccountUser): Promise<AccountSummary> {
  const [owned, teams] = await Promise.all([
    ownedBy(user.uid),
    db
      .select({ name: workspaces.name })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(and(eq(workspaceMembers.uid, user.uid), eq(workspaceMembers.status, 'active'), ne(workspaces.ownerUid, user.uid))),
  ]);
  const businesses = await Promise.all(
    owned.map(async (w) => {
      const [[leads], [written], members, [sub]] = await Promise.all([
        db.select({ n: count() }).from(clients).where(eq(clients.workspaceId, w.id)),
        db.select({ n: count() }).from(posts).where(eq(posts.workspaceId, w.id)),
        db.select({ uid: workspaceMembers.uid }).from(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, w.id), eq(workspaceMembers.status, 'active'))),
        db.select().from(workspaceSubscriptions).where(eq(workspaceSubscriptions.workspaceId, w.id)).limit(1),
      ]);
      return { name: w.name, leads: leads.n, posts: written.n, teamMembers: members.filter((m) => m.uid && m.uid !== user.uid).length, paidPlan: Boolean(sub && isPaid(sub)) };
    }),
  );
  return { email: user.email ?? '', google: user.authProvider !== 'local', businesses, teams: teams.map((t) => t.name) };
}

async function assertReallyThem(user: AccountUser, password: string): Promise<void> {
  if (user.authProvider === 'local') {
    const [account] = await db.select().from(localAuthAccounts).where(eq(localAuthAccounts.uid, user.uid)).limit(1);
    // 403, not 401: a typing mistake must not sign them out.
    if (!account || !verifyPassword(password, account.passwordHash)) throw new HttpError(403, 'This password is not right.');
  } else if (Date.now() - (user.auth_time ?? 0) * 1000 > FRESH_SIGN_IN_MS) {
    throw new HttpError(403, 'Please confirm with Google again, then delete your account.');
  }
}

/** Ends each plan at Stripe. Throws if one may still take money. */
export async function endPaidPlans(subs: Array<{ stripeSubscriptionId: string | null; status: string }>): Promise<Set<string>> {
  const ended = new Set<string>();
  for (const { stripeSubscriptionId: id, status } of subs) {
    if (!id) continue;
    try {
      await cancelStripeSubscription(id);
    } catch (err) {
      // Stripe does not know it, for example a test plan from before live mode. Fine only if it had ended here too.
      if (!(status === 'cancelled' && (err as { stripeStatus?: number }).stripeStatus === 404)) throw err;
    }
    ended.add(id);
  }
  return ended;
}

export async function deleteAccount(user: AccountUser, password: string): Promise<void> {
  await assertReallyThem(user, password);
  const owned = await ownedBy(user.uid);
  if (owned.some((w) => w.type === 'internal_company')) throw new HttpError(403, 'The account that runs this platform cannot be deleted here.');
  const ids = owned.map((w) => w.id);

  // Money first: if the plan cannot be stopped, nothing is deleted.
  const subs = ids.length ? await db.select().from(workspaceSubscriptions).where(inArray(workspaceSubscriptions.workspaceId, ids)) : [];
  const ended = await endPaidPlans(subs);

  const left = await db.transaction(async (tx) => {
    const [person] = await tx.select().from(users).where(eq(users.uid, user.uid)).limit(1).for('update');
    if (!person) throw new HttpError(410, 'This account was already deleted.');
    const now = await tx.select().from(workspaces).where(eq(workspaces.ownerUid, user.uid)).for('update');
    const plans = ids.length ? await tx.select().from(workspaceSubscriptions).where(inArray(workspaceSubscriptions.workspaceId, ids)).for('update') : [];
    if (now.some((w) => !ids.includes(w.id)) || plans.some((s) => s.stripeSubscriptionId && !ended.has(s.stripeSubscriptionId))) {
      throw new HttpError(409, 'Your plan or businesses changed just now. Please try again.');
    }
    const memberships = await tx
      .delete(workspaceMembers)
      .where(user.email ? or(eq(workspaceMembers.uid, user.uid), eq(workspaceMembers.email, user.email.toLowerCase())) : eq(workspaceMembers.uid, user.uid))
      .returning();
    const teams = memberships.filter((m) => m.uid === user.uid && !ids.includes(m.workspaceId));
    if (teams.length) {
      await tx.insert(auditLogs).values(teams.map((m) => ({ id: `aud-${crypto.randomUUID().slice(0, 18)}`, workspaceId: m.workspaceId, actorUid: user.uid, actorName: m.displayName || 'A team member', action: 'customer.team_left', entityType: 'workspace_member', entityId: m.id, details: 'Left the team by deleting their account.' })));
    }
    const rows = (ids.length ? ids : [null]).map((workspaceId) => ({ uidHash: uidHash(user.uid), workspaceId, deletedAt: new Date() }));
    await tx.insert(accountDeletions).values(rows);
    // Everything of a business, and the sign-in with its sessions, goes along with these two.
    if (ids.length) await tx.delete(workspaces).where(inArray(workspaces.id, ids));
    await tx.delete(users).where(eq(users.uid, user.uid));
    return teams.map((m) => ({ workspaceId: m.workspaceId, id: m.id, name: m.displayName }));
  });

  for (const m of left) broadcastWorkspaceEvent({ type: 'team_updated', workspaceId: m.workspaceId, entityId: m.id, summary: `${m.name || 'A team member'} left the team.` });
  if (user.email && canResetPasswords()) void deliver(user.email, renderAccountDeleted()).catch((err) => console.error('Goodbye email failed', err));
}
