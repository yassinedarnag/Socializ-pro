/**
 * Emails to a team member when someone fills in a form. Each person turns them on for themselves and confirms their
 * address. Alerts are not marketing: they need no marketing consent, use no allowance, and never change the email list.
 */
import crypto from 'node:crypto';
import { and, desc, eq, gte, inArray, ne, notInArray, sql } from 'drizzle-orm';
import { roleCan } from '../config/customerRoles.ts';
import { getPublicAppUrl } from '../config/env.ts';
import { db } from '../db/index.ts';
import { activityEvents, clients, emailMessages, leadAlerts, users } from '../db/schema.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { renderAlertConfirm, renderLeadAlert, type AlertItem } from '../utils/emailContent.ts';
import { getEmailMode } from './emailProvider.ts';
import { getWorkspaceRole } from './teamService.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Alert = typeof leadAlerts.$inferSelect;
type Message = typeof emailMessages.$inferSelect;
export type AlertStop = 'self' | 'link' | 'bounced' | 'complained' | 'access';

const HOUR = 3_600_000;
/** After an alert, the next one waits this long and then tells about everyone who wrote meanwhile. */
const GAP_MS = 10 * 60_000;
const MAX_LATE_MS = 24 * HOUR;
/** More than this in one alert is spam or a very good day. The inbox has them all. */
const MAX_EVENTS = 200;
const CONFIRMS_PER_DAY = 3;
const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
export const ALERT_KINDS = ['alert', 'alert_confirm'];
export const isAlertKind = (kind: string) => ALERT_KINDS.includes(kind);

const newMessageId = () => `eml-${crypto.randomBytes(16).toString('hex')}`;
const newToken = () => crypto.randomBytes(24).toString('hex');
const own = (workspaceId: string, uid: string) => and(eq(leadAlerts.workspaceId, workspaceId), eq(leadAlerts.uid, uid));
/** With the stand-in nothing is sent, so there is nothing to confirm. Real sending asks for it later. */
const isActive = (a: Alert) => a.enabled && (a.confirmedAt !== null || getEmailMode() === 'test');
const changed = (workspaceId: string) => broadcastWorkspaceEvent({ type: 'lead_alerts_updated', workspaceId, entityId: workspaceId, summary: '' });

/** Called in the transaction that saves the form, so a saved lead never misses its alert. */
export async function queueLeadAlerts(tx: Tx, workspaceId: string, eventId: string): Promise<void> {
  if (getEmailMode() === 'off') return;
  const people = (await tx.select().from(leadAlerts).where(and(eq(leadAlerts.workspaceId, workspaceId), eq(leadAlerts.enabled, true))).orderBy(leadAlerts.uid)).filter(isActive);
  for (const p of people) {
    // One form at a time per person, held until this one is saved.
    const [held] = await tx.select().from(leadAlerts).where(own(workspaceId, p.uid)).for('update');
    if (!held?.enabled) continue;
    const mine = and(eq(emailMessages.workspaceId, workspaceId), eq(emailMessages.kind, 'alert'), eq(emailMessages.email, held.email));
    // Not yet handed over: it can still take one more. After a first try its text must stay the same.
    const [waiting] = await tx.select().from(emailMessages).where(and(mine, eq(emailMessages.status, 'queued'), eq(emailMessages.attempts, 0))).limit(1).for('update');
    if (waiting) {
      const events = waiting.eventIds ?? [];
      if (events.length < MAX_EVENTS) await tx.update(emailMessages).set({ eventIds: [...events, eventId] }).where(eq(emailMessages.id, waiting.id));
      continue;
    }
    const [last] = await tx.select().from(emailMessages).where(and(mine, ne(emailMessages.status, 'skipped'))).orderBy(desc(emailMessages.createdAt)).limit(1);
    const next = last ? Math.max(Date.now(), (last.sentAt ?? last.nextAttemptAt).getTime() + GAP_MS) : Date.now();
    await tx.insert(emailMessages).values({ id: newMessageId(), workspaceId, kind: 'alert', email: held.email, eventIds: [eventId], nextAttemptAt: new Date(next) });
  }
}

async function loadItems(workspaceId: string, eventIds: string[]): Promise<AlertItem[]> {
  if (eventIds.length === 0) return [];
  // A lead that was deleted meanwhile is left out.
  const rows = await db
    .select({ type: activityEvents.type, properties: activityEvents.properties, name: clients.name, email: clients.email, phone: clients.phone, source: clients.leadSource, notes: clients.notes })
    .from(activityEvents)
    .innerJoin(clients, and(eq(clients.id, activityEvents.entityId), eq(clients.workspaceId, workspaceId)))
    .where(and(eq(activityEvents.workspaceId, workspaceId), inArray(activityEvents.id, eventIds)))
    .orderBy(activityEvents.occurredAt, activityEvents.id);
  return rows.map((r) => ({
    isNew: r.type === 'lead.created',
    name: r.name,
    email: r.email ?? '',
    phone: r.phone ?? '',
    source: r.source ?? '',
    message: r.type === 'lead.created' ? (r.notes ?? '') : String(r.properties.message ?? ''),
  }));
}

/** The email for a queued message, or null when it must not go out any more. */
export async function buildAlertEmail(m: Message, sender: { businessName: string; color: string }, now: Date) {
  const [a] = await db.select().from(leadAlerts).where(and(eq(leadAlerts.workspaceId, m.workspaceId), eq(leadAlerts.email, m.email), eq(leadAlerts.enabled, true)));
  if (!a || now.getTime() - m.createdAt.getTime() > MAX_LATE_MS) return null;
  // Asked again for every email: people leave a team, and roles change.
  const role = await getWorkspaceRole(m.workspaceId, a.uid);
  if (!role || !roleCan(role, 'leads')) {
    await stop(own(m.workspaceId, a.uid), 'access');
    return null;
  }
  const appUrl = getPublicAppUrl();
  if (m.kind === 'alert_confirm') {
    return a.confirmedAt ? null : { ...renderAlertConfirm({ ...sender, confirmUrl: `${appUrl}/e/alerts/on/${a.token}` }), replyTo: null, stopUrl: null };
  }
  const items = isActive(a) ? await loadItems(m.workspaceId, m.eventIds ?? []) : [];
  if (items.length === 0) return null;
  const stopUrl = `${appUrl}/e/alerts/off/${a.token}`;
  const replyTo = items.length === 1 && EMAIL_RE.test(items[0].email) ? items[0].email : null;
  return { ...renderLeadAlert({ ...sender, items, inboxUrl: `${appUrl}/#open=leads`, stopUrl }), replyTo, stopUrl };
}

/** For looking at a test alert inside the app. Its links do nothing. */
export async function previewAlert(m: Message, sender: { businessName: string; color: string }) {
  if (m.kind === 'alert_confirm') return renderAlertConfirm({ ...sender, confirmUrl: '#' });
  const items = await loadItems(m.workspaceId, m.eventIds ?? []);
  if (items.length === 0) throw new HttpError(404, 'This lead was deleted.');
  return renderLeadAlert({ ...sender, items, inboxUrl: '#', stopUrl: '#' });
}

async function stop(where: ReturnType<typeof and>, reason: AlertStop): Promise<boolean> {
  const rows = await db.update(leadAlerts).set({ enabled: false, stopReason: reason, updatedAt: new Date() }).where(and(where, eq(leadAlerts.enabled, true))).returning();
  for (const r of rows) {
    await db.update(emailMessages).set({ status: 'skipped' }).where(and(eq(emailMessages.workspaceId, r.workspaceId), eq(emailMessages.email, r.email), inArray(emailMessages.kind, ALERT_KINDS), eq(emailMessages.status, 'queued')));
    changed(r.workspaceId);
  }
  return rows.length > 0;
}

/** The address does not exist, or its owner reported an alert as spam. */
export const endAlerts = (workspaceId: string, email: string, reason: 'bounced' | 'complained') =>
  stop(and(eq(leadAlerts.workspaceId, workspaceId), eq(leadAlerts.email, email)), reason);

// ---- the links in the emails ----

const TOKEN_RE = /^[a-f0-9]{48}$/;

export async function findAlertByToken(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const [a] = await db.select().from(leadAlerts).where(eq(leadAlerts.token, token));
  return a ?? null;
}

export async function confirmAlerts(token: string): Promise<boolean> {
  const a = await findAlertByToken(token);
  if (!a?.enabled) return false;
  if (!a.confirmedAt) {
    await db.update(leadAlerts).set({ confirmedAt: new Date(), updatedAt: new Date() }).where(and(eq(leadAlerts.token, token), eq(leadAlerts.enabled, true)));
    changed(a.workspaceId);
  }
  return true;
}

export const stopAlertsByToken = (token: string) => (TOKEN_RE.test(token) ? stop(eq(leadAlerts.token, token), 'link') : Promise.resolve(false));

// ---- the person's own setting ----

async function accountEmail(uid: string): Promise<string> {
  const [u] = await db.select({ email: users.email }).from(users).where(eq(users.uid, uid));
  return (u?.email ?? '').trim().toLowerCase();
}

export async function getLeadAlertState(workspaceId: string, uid: string) {
  const [email, [a]] = await Promise.all([accountEmail(uid), db.select().from(leadAlerts).where(own(workspaceId, uid))]);
  const mode = getEmailMode();
  const [last] = a
    ? await db
        .select({ id: emailMessages.id, status: emailMessages.status, at: emailMessages.nextAttemptAt, sentAt: emailMessages.sentAt })
        .from(emailMessages)
        .where(and(eq(emailMessages.workspaceId, workspaceId), eq(emailMessages.kind, 'alert'), eq(emailMessages.email, a.email), inArray(emailMessages.status, ['sent', 'delivered', 'bounced', 'failed', 'test'])))
        .orderBy(desc(emailMessages.createdAt))
        .limit(1)
    : [];
  return {
    mode,
    state: (!a?.enabled ? 'off' : isActive(a) ? 'on' : 'waiting') as 'off' | 'waiting' | 'on',
    email: a?.enabled ? a.email : email,
    stopReason: a && !a.enabled ? (a.stopReason as AlertStop | null) : null,
    last: last ? { id: last.id, status: last.status, at: last.sentAt ?? last.at } : null,
  };
}

export async function turnOnLeadAlerts(workspaceId: string, uid: string): Promise<void> {
  const mode = getEmailMode();
  if (mode === 'off') throw new HttpError(409, 'Email sending is not set up yet, so alerts cannot be sent.');
  const email = await accountEmail(uid);
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Your account has no working email address.');
  await db.transaction(async (tx) => {
    const lockKey = `alerts:${email}`;
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`);
    const [known] = await tx.select().from(leadAlerts).where(own(workspaceId, uid)).for('update');
    const confirmedAt = known?.email === email ? known.confirmedAt : null;
    const toAddress = and(eq(emailMessages.email, email), inArray(emailMessages.kind, ALERT_KINDS));
    const [reported] = await tx.select({ id: emailMessages.id }).from(emailMessages).where(and(toAddress, eq(emailMessages.status, 'complained'))).limit(1);
    if (reported) throw new HttpError(409, 'An alert to this address was reported as spam, so we do not write to it any more.');
    const next = { email, token: known?.email === email ? known.token : newToken(), enabled: true, confirmedAt, stopReason: null, updatedAt: new Date() };
    await tx.insert(leadAlerts).values({ workspaceId, uid, ...next }).onConflictDoUpdate({ target: [leadAlerts.workspaceId, leadAlerts.uid], set: next });
    if (confirmedAt || mode === 'test') return;
    // Anyone can open an account with any address, so this must not become a way to flood someone, across all workspaces.
    const asked = await tx
      .select({ workspaceId: emailMessages.workspaceId, at: emailMessages.createdAt })
      .from(emailMessages)
      .where(and(eq(emailMessages.email, email), eq(emailMessages.kind, 'alert_confirm'), notInArray(emailMessages.status, ['test', 'skipped']), gte(emailMessages.createdAt, new Date(Date.now() - 24 * HOUR))));
    if (asked.some((m) => m.workspaceId === workspaceId && Date.now() - m.at.getTime() < 60_000)) return; // a double click
    if (asked.length >= CONFIRMS_PER_DAY) throw new HttpError(429, 'We already sent several emails to this address today. Please look in your spam folder, or try again tomorrow.');
    await tx.insert(emailMessages).values({ id: newMessageId(), workspaceId, kind: 'alert_confirm', email });
  });
  changed(workspaceId);
}

export const turnOffLeadAlerts = (workspaceId: string, uid: string) => stop(own(workspaceId, uid), 'self');
