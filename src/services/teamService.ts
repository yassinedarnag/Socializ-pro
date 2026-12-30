import crypto from 'node:crypto';
import { and, asc, count, eq, gt, ne, or } from 'drizzle-orm';
import { toCustomerRole, type CustomerRole } from '../config/customerRoles.ts';
import { db } from '../db/index.ts';
import { localAuthAccounts, saasPlans, users, workspaceMembers, workspaces, workspaceSubscriptions } from '../db/schema.ts';
import { ensureUserWorkspace } from '../db/seed.ts';
import { HttpError } from '../middleware/security.ts';
import { hashPassword } from '../utils/passwordHash.ts';

const INVITE_DAYS = 7;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The caller's role, or null without access. Membership is matched by account, never by email:
 * password accounts have unverified emails, so an email alone proves nothing.
 */
export async function getWorkspaceRole(workspaceId: string, uid: string): Promise<CustomerRole | null> {
  const [ws] = await db.select({ ownerUid: workspaces.ownerUid }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (!ws) return null;
  if (ws.ownerUid === uid) return 'owner';
  const [member] = await db
    .select({ role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.uid, uid), eq(workspaceMembers.status, 'active')))
    .limit(1);
  return member ? toCustomerRole(member.role) : null;
}

/** Own workspaces first, then those the person was invited to. Creates one only for people who have neither. */
export async function listCustomerWorkspaces(uid: string, email: string, name: string) {
  const joined = await db
    .select({ workspace: workspaces })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.uid, uid), eq(workspaceMembers.status, 'active')))
    .orderBy(asc(workspaceMembers.createdAt));
  const own = joined.length > 0 ? await db.select().from(workspaces).where(eq(workspaces.ownerUid, uid)) : await ensureUserWorkspace(uid, email, name, 'customer');
  const seen = new Set(own.map((w) => w.id));
  return [...own, ...joined.map((j) => j.workspace).filter((w) => !seen.has(w.id))];
}

export async function getSeats(workspaceId: string, executor: Pick<typeof db, 'select'> = db) {
  const [[members], [plan]] = await Promise.all([
    executor.select({ n: count() }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId)),
    executor
      .select({ limit: saasPlans.maxTeamSeats })
      .from(workspaceSubscriptions)
      .innerJoin(saasPlans, eq(saasPlans.id, workspaceSubscriptions.planId))
      .where(eq(workspaceSubscriptions.workspaceId, workspaceId)),
  ]);
  const used = members.n + 1; // the owner has a seat too
  const limit = plan?.limit ?? 2;
  return { used, limit, remaining: Math.max(0, limit - used) };
}

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');
function newInvite() {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, fields: { inviteTokenHash: hashToken(token), inviteExpiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) } };
}

/** One change to a workspace's team at a time, so two invitations cannot share the last seat. */
async function withTeamLock<T>(workspaceId: string, fn: (tx: Tx, ownerUid: string) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const [ws] = await tx.select({ ownerUid: workspaces.ownerUid }).from(workspaces).where(eq(workspaces.id, workspaceId)).for('update');
    if (!ws) throw new HttpError(404, 'Workspace not found.');
    return fn(tx, ws.ownerUid);
  });
}

export async function inviteMember(workspaceId: string, input: { email: string; displayName: string; role: string; invitedByUid: string }) {
  const invite = newInvite();
  const member = await withTeamLock(workspaceId, async (tx, ownerUid) => {
    const seats = await getSeats(workspaceId, tx);
    if (seats.remaining <= 0) throw new HttpError(402, `All ${seats.limit} seats on your plan are taken, including the owner. Upgrade to invite more people.`);
    const [existing] = await tx
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.email, input.email)));
    const [owner] = await tx.select({ email: users.email }).from(users).where(eq(users.uid, ownerUid));
    if (existing || owner?.email.toLowerCase() === input.email) throw new HttpError(409, 'This person is already on your team.');
    const [row] = await tx
      .insert(workspaceMembers)
      .values({ id: `mem-${crypto.randomUUID().slice(0, 18)}`, workspaceId, ...input, status: 'invited', ...invite.fields })
      .returning();
    return row;
  });
  return { member, token: invite.token };
}

/** Makes a new link for someone who has not joined yet. The previous link stops working. */
export async function renewInvite(workspaceId: string, memberId: string) {
  const invite = newInvite();
  const [member] = await db
    .update(workspaceMembers)
    .set(invite.fields)
    .where(and(eq(workspaceMembers.id, memberId), eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.status, 'invited')))
    .returning();
  if (!member) throw new HttpError(404, 'This invitation was not found, or was already accepted.');
  return { member, token: invite.token };
}

export async function findInvite(token: string) {
  const [row] = await db
    .select({ email: workspaceMembers.email, displayName: workspaceMembers.displayName, role: workspaceMembers.role, workspaceId: workspaceMembers.workspaceId, workspaceName: workspaces.name })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.inviteTokenHash, hashToken(token)), eq(workspaceMembers.status, 'invited'), gt(workspaceMembers.inviteExpiresAt, new Date())))
    .limit(1);
  if (!row) throw new HttpError(404, 'This invitation has expired or was already used. Ask for a new link.');
  return row;
}

export async function hasLocalAccount(email: string): Promise<boolean> {
  const [row] = await db.select({ id: localAuthAccounts.id }).from(localAuthAccounts).where(eq(localAuthAccounts.email, email)).limit(1);
  return Boolean(row);
}

async function activate(tx: Tx, ownerUid: string, token: string, user: { uid: string; displayName?: string }) {
  const byToken = and(eq(workspaceMembers.inviteTokenHash, hashToken(token)), eq(workspaceMembers.status, 'invited'), gt(workspaceMembers.inviteExpiresAt, new Date()));
  const [invite] = await tx.select().from(workspaceMembers).where(byToken).for('update');
  if (!invite) throw new HttpError(404, 'This invitation has expired or was already used. Ask for a new link.');
  const [already] = await tx
    .select({ id: workspaceMembers.id })
    .from(workspaceMembers)
    .where(and(eq(workspaceMembers.workspaceId, invite.workspaceId), eq(workspaceMembers.uid, user.uid), ne(workspaceMembers.id, invite.id)));
  if (already || ownerUid === user.uid) throw new HttpError(409, 'You already belong to this workspace.');
  const [member] = await tx
    .update(workspaceMembers)
    .set({ uid: user.uid, status: 'active', inviteTokenHash: null, inviteExpiresAt: null, ...(user.displayName ? { displayName: user.displayName } : {}) })
    .where(eq(workspaceMembers.id, invite.id))
    .returning();
  return member;
}

/** For someone who is signed in. The invitation only works for the address it was made for. */
export async function acceptInvite(token: string, user: { uid: string; email: string }) {
  const invite = await findInvite(token);
  if (invite.email !== user.email.trim().toLowerCase()) {
    throw new HttpError(403, `This invitation is for ${invite.email}. Sign in with that email to accept it.`);
  }
  return withTeamLock(invite.workspaceId, (tx, ownerUid) => activate(tx, ownerUid, token, { uid: user.uid }));
}

/** For someone without an account: creates one for the invited address and joins, or does neither. */
export async function registerFromInvite(token: string, input: { displayName: string; password: string }) {
  const { email, workspaceId } = await findInvite(token);
  const uid = `cust-${crypto.createHash('sha1').update(email).digest('hex').slice(0, 16)}`;
  const passwordHash = hashPassword(input.password);
  // People sign in with their email, so the username only has to be valid and unused.
  const username = `${email.split('@')[0].replace(/[^a-z0-9._-]/g, '').slice(0, 28) || 'user'}-${crypto.randomBytes(4).toString('hex')}`;
  return withTeamLock(workspaceId, async (tx, ownerUid) => {
    const [taken] = await tx.select({ id: localAuthAccounts.id }).from(localAuthAccounts).where(or(eq(localAuthAccounts.email, email), eq(localAuthAccounts.uid, uid)));
    if (taken) throw new HttpError(409, 'You already have an account. Sign in to accept the invitation.');
    await tx.insert(users).values({ uid, email, displayName: input.displayName, role: 'customer' }).onConflictDoNothing();
    const [account] = await tx
      .insert(localAuthAccounts)
      .values({ id: `acc-${crypto.randomBytes(8).toString('hex')}`, uid, email, username, displayName: input.displayName, role: 'customer', passwordHash })
      .returning();
    const member = await activate(tx, ownerUid, token, { uid, displayName: input.displayName });
    return { account, member };
  });
}
