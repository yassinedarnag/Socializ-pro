/** "Help & contact": customers write to the owner of the platform, and get the answer in the app. */
import { and, count, desc, eq, isNull, lte, min, sql } from 'drizzle-orm';
import { getPublicAppUrl } from '../config/env.ts';
import { db } from '../db/index.ts';
import { supportMessages, users, workspaces } from '../db/schema.ts';
import { HttpError } from '../middleware/security.ts';
import { renderSupportNotice } from '../utils/emailContent.ts';
import { getEmailMode } from './emailProvider.ts';
import { deliver } from './passwordReset.ts';
import { getWorkspaceRole } from './teamService.ts';

export const MESSAGE_MAX = 4000;
export const SHOWN = 200;

export interface SupportMessage {
  id: number;
  fromOwner: boolean;
  body: string;
  at: string;
  /** From the owner: the customer has seen it. From the customer: answered, or no answer needed. */
  done: boolean;
  business: string | null;
}
export interface SupportThread {
  uid: string;
  person: string;
  email: string;
  business: string;
  last: string;
  lastFromOwner: boolean;
  lastAt: string;
  waiting: number;
}

const m = supportMessages;

async function messagesOf(uid: string): Promise<SupportMessage[]> {
  const rows = await db.select({ m, business: workspaces.name }).from(m).leftJoin(workspaces, eq(workspaces.id, m.workspaceId)).where(eq(m.uid, uid)).orderBy(desc(m.id)).limit(SHOWN);
  return rows.reverse().map((r) => ({ id: r.m.id, fromOwner: r.m.fromOwner, body: r.m.body, at: r.m.createdAt.toISOString(), done: r.m.doneAt !== null, business: r.business }));
}

/** Only up to the message that was on the screen: one that arrived since then is still open. */
const markDone = (tx: Pick<typeof db, 'update'>, uid: string, fromOwner: boolean, upTo: number) =>
  tx.update(m).set({ doneAt: new Date() }).where(and(eq(m.uid, uid), eq(m.fromOwner, fromOwner), isNull(m.doneAt), lte(m.id, upTo)));

/** Stores the message. True if it is the first open one from this side, so the other side gets one email and not ten. */
async function store(uid: string, workspaceId: string | null, fromOwner: boolean, body: string, answersUpTo?: number): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [person] = await tx.select({ uid: users.uid }).from(users).where(eq(users.uid, uid)).for('update');
    if (!person) throw new HttpError(404, 'This person has no account any more.');
    if (answersUpTo !== undefined) await markDone(tx, uid, !fromOwner, answersUpTo);
    const [open] = await tx.select({ n: count() }).from(m).where(and(eq(m.uid, uid), eq(m.fromOwner, fromOwner), isNull(m.doneAt)));
    await tx.insert(m).values({ uid, workspaceId, fromOwner, body });
    return open.n === 0;
  });
}

const canEmail = () => getEmailMode() === 'live';

/** The text itself stays in the app: nobody has checked that the mailbox really belongs to the customer. */
async function sendNotice(to: string[], notice: Parameters<typeof renderSupportNotice>[0]) {
  for (const address of to) await deliver(address, renderSupportNotice(notice));
}
const inBackground = (work: Promise<void>) => void work.catch((err) => console.error('A message notice could not be sent', err));

// ---- the customer's side ----
export async function getMySupport(uid: string): Promise<{ messages: SupportMessage[]; emails: boolean }> {
  return { messages: await messagesOf(uid), emails: canEmail() };
}

export async function countMyAnswers(uid: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(m).where(and(eq(m.uid, uid), eq(m.fromOwner, true), isNull(m.doneAt)));
  return row.n;
}

export async function markAnswersSeen(uid: string, upTo: number): Promise<void> {
  await markDone(db, uid, true, upTo);
}

export async function writeToOwner(uid: string, workspaceId: string, body: string): Promise<void> {
  if (!(await getWorkspaceRole(workspaceId, uid))) throw new HttpError(403, 'You do not have access to this workspace.');
  const first = await store(uid, workspaceId, false, body);
  if (!first || !canEmail()) return;
  inBackground(
    (async () => {
      const [owners, [ws]] = await Promise.all([
        db.select({ email: users.email }).from(users).where(eq(users.role, 'owner')).limit(5),
        db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId)),
      ]);
      await sendNotice(owners.map((o) => o.email), { to: 'owner', business: ws?.name ?? '', url: `${getPublicAppUrl()}/#open=messages` });
    })(),
  );
}

// ---- the owner's side ----
export async function listThreads(): Promise<SupportThread[]> {
  const sums = db
    .select({ uid: m.uid, lastId: sql<number>`max(${m.id})`.as('last_id'), waiting: sql<number>`(count(*) FILTER (WHERE NOT ${m.fromOwner} AND ${m.doneAt} IS NULL))::int`.as('waiting') })
    .from(m)
    .groupBy(m.uid)
    .as('sums');
  const rows = await db
    .select({ uid: m.uid, waiting: sums.waiting, body: m.body, fromOwner: m.fromOwner, at: m.createdAt, person: users.displayName, email: users.email, business: workspaces.name })
    .from(sums)
    .innerJoin(m, eq(m.id, sums.lastId))
    .innerJoin(users, eq(users.uid, m.uid))
    .leftJoin(workspaces, eq(workspaces.id, m.workspaceId))
    .orderBy(sql`(${sums.waiting} > 0) DESC`, desc(m.id))
    .limit(300);
  return rows.map((r) => ({ uid: r.uid, person: r.person, email: r.email, business: r.business ?? '', last: r.body.slice(0, 140), lastFromOwner: r.fromOwner, lastAt: r.at.toISOString(), waiting: r.waiting }));
}

/** How many people wait for an answer. */
export async function countWaiting(): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(DISTINCT ${m.uid})::int` }).from(m).where(and(eq(m.fromOwner, false), isNull(m.doneAt)));
  return row.n;
}

/** Per business: how many messages wait, and who wrote the oldest one. */
export async function waitingByBusiness(): Promise<Map<string, { n: number; uid: string }>> {
  const rows = await db
    .select({ id: m.workspaceId, n: count(), first: min(m.id), uid: sql<string>`(array_agg(${m.uid} ORDER BY ${m.id}))[1]` })
    .from(m)
    .where(and(eq(m.fromOwner, false), isNull(m.doneAt)))
    .groupBy(m.workspaceId);
  return new Map(rows.flatMap((r) => (r.id ? [[r.id, { n: r.n, uid: r.uid }] as const] : [])));
}

async function customerOf(uid: string) {
  const [person] = await db.select({ uid: users.uid, person: users.displayName, email: users.email }).from(users).where(and(eq(users.uid, uid), eq(users.role, 'customer'))).limit(1);
  if (!person) throw new HttpError(404, 'This person has no account any more.');
  return person;
}

export async function getThread(uid: string) {
  const [person, messages] = await Promise.all([customerOf(uid), messagesOf(uid)]);
  return { ...person, messages };
}

export async function answerCustomer(uid: string, body: string, upTo: number): Promise<void> {
  const person = await customerOf(uid);
  // The answer belongs to the business they wrote about last.
  const [last] = await db.select({ ws: m.workspaceId }).from(m).where(and(eq(m.uid, uid), eq(m.fromOwner, false))).orderBy(desc(m.id)).limit(1);
  const first = await store(uid, last?.ws ?? null, true, body, upTo);
  if (first && canEmail()) inBackground(sendNotice([person.email], { to: 'customer', business: '', url: `${getPublicAppUrl()}/#open=help` }));
}

export async function markNoAnswerNeeded(uid: string, upTo: number): Promise<void> {
  await markDone(db, uid, false, upTo);
}
