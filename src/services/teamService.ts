import crypto from 'node:crypto';
import { and, asc, count, countDistinct, eq, gt, inArray, ne, or, sql } from 'drizzle-orm';
import { toCustomerRole, type CustomerRole } from '../config/customerRoles.ts';
import { db } from '../db/index.ts';
import { localAuthAccounts, saasPlans, users, workspaceMembers, workspaces, workspaceSubscriptions } from '../db/schema.ts';
import { getPayer, payerColumn } from './saasPlatformService.ts';
import { ensureUserWorkspace } from '../db/seed.ts';
import { HttpError } from '../middleware/security.ts';
import { hashPassword } from '../utils/passwordHash.ts';

const INVITE_DAYS = 7;
const MAX_CLIENT_LOGINS = 20;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The caller's role, or null without access. Membership is matched by account, never by email:
 * password accounts have unverified emails, so an email alone proves nothing.
 */
export async function getWorkspaceRole(workspaceId: string, uid: string): Promise<CustomerRole | null> {
  const [ws] = await db.select({ ownerUid: workspaces.ownerUid, agency: workspaces.billingWorkspaceId }).from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (!ws) return null;
  if (ws.ownerUid === uid) return 'owner';
  const members = await db
    .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(and(inArray(workspaceMembers.workspaceId, [workspaceId, ws.agency ?? workspaceId]), eq(workspaceMembers.uid, uid), eq(workspaceMembers.status, 'active')));
  // An admin of the agency is an admin for all of its clients. Everyone else only sees the clients they were added to.
  if (ws.agency && members.some((m) => m.workspaceId === ws.agency && m.role === 'admin')) return 'admin';
  const member = members.find((m) => m.workspaceId === workspaceId);
  return member ? toCustomerRole(member.role) : null;
}

/** Own workspaces first, then those the person was invited to. Creates one only for people who have neither. */
export async function listCustomerWorkspaces(uid: string, email: string, name: string) {
  const joined = await db
    .select({ workspace: workspaces, role: workspaceMembers.role })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(workspaceMembers.uid, uid), eq(workspaceMembers.status, 'active')))
    .orderBy(asc(workspaceMembers.createdAt));
  const own = joined.length > 0 ? await db.select().from(workspaces).where(eq(workspaces.ownerUid, uid)) : await ensureUserWorkspace(uid, email, name, 'customer');
  const runs = joined.filter((j) => j.role === 'admin').map((j) => j.workspace.id);
  const clientsOfThem = runs.length > 0 ? await db.select().from(workspaces).where(inArray(workspaces.billingWorkspaceId, runs)) : [];
  // The own business first, then its clients by name.
  own.sort((a, b) => Number(a.billingWorkspaceId !== null) - Number(b.billingWorkspaceId !== null) || a.name.localeCompare(b.name));
  return [...new Map([...own, ...joined.map((j) => j.workspace), ...clientsOfThem].map((w) => [w.id, w])).values()];
}

/** Seats belong to people, not to workspaces: someone who works for five clients of an agency has one. Clients need none. */
export async function getSeats(forWorkspaceId: string, executor: Pick<typeof db, 'select'> = db) {
  const workspaceId = await getPayer(forWorkspaceId, executor);
  const [[members], [plan]] = await Promise.all([
    executor
      .select({ n: countDistinct(sql`lower(${workspaceMembers.email})`) })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
      .where(and(eq(payerColumn, workspaceId), ne(workspaceMembers.role, 'client'))),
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
    // The whole agency shares its seats, so the workspace that pays is locked first.
    await tx.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, await getPayer(workspaceId, tx))).for('update');
    const [ws] = await tx.select({ ownerUid: workspaces.ownerUid }).from(workspaces).where(eq(workspaces.id, workspaceId)).for('update');
    if (!ws) throw new HttpError(404, 'Workspace not found.');
    return fn(tx, ws.ownerUid);
  });
}

/** Throws when this person would need a seat and none is free. */
async function requireSeat(tx: Tx, workspaceId: string, email: string, role: string) {
  if (role === 'client') {
    const [clients] = await tx.select({ n: count() }).from(workspaceMembers).where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.role, 'client')));
    if (clients.n >= MAX_CLIENT_LOGINS) throw new HttpError(409, `At most ${MAX_CLIENT_LOGINS} client approvers can have a login here.`);
    return;
  }
  const [seated] = await findInAgency(tx, workspaceId, email);
  if (seated) return;
  const seats = await getSeats(workspaceId, tx);
  if (seats.remaining <= 0) throw new HttpError(402, `All ${seats.limit} seats on your plan are taken, including the owner. Upgrade to invite more people.`);
}

/** The same person in other workspaces of this agency, those who joined first. Clients do not count. */
async function findInAgency(tx: Tx, workspaceId: string, email: string) {
  const payer = await getPayer(workspaceId, tx);
  return tx
    .select({ uid: workspaceMembers.uid, status: workspaceMembers.status, displayName: workspaceMembers.displayName })
    .from(workspaceMembers)
    .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
    .where(and(eq(payerColumn, payer), ne(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.email, email), ne(workspaceMembers.role, 'client')))
    .orderBy(asc(workspaceMembers.status));
}

/** Changes what someone may do. A client who becomes part of the team needs a seat from then on. */
export async function changeRole(workspaceId: string, memberId: string, role: string) {
  return withTeamLock(workspaceId, async (tx) => {
    const byId = and(eq(workspaceMembers.id, memberId), eq(workspaceMembers.workspaceId, workspaceId));
    const [member] = await tx.select().from(workspaceMembers).where(byId);
    if (!member) throw new HttpError(404, 'Team member not found.');
    if (member.role !== role && (member.role === 'client' || role === 'client')) await requireSeat(tx, workspaceId, member.email, role);
    await tx.update(workspaceMembers).set({ role }).where(byId);
    return member;
  });
}

/** Someone who already works for this agency is added at once. Everyone else gets a link, and joins by opening it. */
export async function inviteMember(workspaceId: string, input: { email: string; displayName: string; role: string; invitedByUid: string }) {
  const invite = newInvite();
  const member = await withTeamLock(workspaceId, async (tx, ownerUid) => {
    await requireSeat(tx, workspaceId, input.email, input.role);
    const known = input.role === 'client' ? undefined : (await findInAgency(tx, workspaceId, input.email)).find((m) => m.status === 'active' && m.uid);
    const [existing] = await tx
      .select({ id: workspaceMembers.id })
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.email, input.email)));
    const [owner] = await tx.select({ email: users.email }).from(users).where(eq(users.uid, ownerUid));
    if (existing || owner?.email.toLowerCase() === input.email) throw new HttpError(409, 'This person is already on your team.');
    const [row] = await tx
      .insert(workspaceMembers)
      .values({ id: `mem-${crypto.randomUUID().slice(0, 18)}`, workspaceId, ...input, ...(known ? { status: 'active', uid: known.uid, displayName: known.displayName || input.displayName } : { status: 'invited', ...invite.fields }) })
      .returning();
    return row;
  });
  return { member, token: member.status === 'active' ? null : invite.token };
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

export const listClientIds = async (agencyId: string) => (await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.billingWorkspaceId, agencyId))).map((w) => w.id);

/** Removes someone, and from every client too when it is the agency they leave. Returns the workspaces they can no longer open. */
export async function removeMember(workspaceId: string, member: { id: string; email: string; role: string }): Promise<string[]> {
  const clientIds = member.role === 'client' ? [] : await listClientIds(workspaceId);
  const elsewhere = clientIds.length > 0 ? and(inArray(workspaceMembers.workspaceId, clientIds), eq(workspaceMembers.email, member.email), ne(workspaceMembers.role, 'client')) : undefined;
  await db.delete(workspaceMembers).where(or(and(eq(workspaceMembers.id, member.id), eq(workspaceMembers.workspaceId, workspaceId)), elsewhere));
  return [workspaceId, ...clientIds];
}
