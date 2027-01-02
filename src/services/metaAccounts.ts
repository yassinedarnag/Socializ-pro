import { and, eq, inArray, lt, ne, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { inboxMessages, socialConnections } from '../db/schema.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { decryptToken, encryptToken } from '../lib/socialTokens.ts';
import { HttpError } from '../middleware/security.ts';
import { exchangeMetaCode, inspectToken, isMetaConfigured, isMetaInboxOn, listPages, NEEDS, subscribePage, unsubscribePage, type MetaPage } from './meta.ts';

/** Which Page and Instagram account belong to which business. One Page belongs to one business: connecting it elsewhere moves it. */
const META = ['facebook', 'instagram'];
const PENDING = 'meta_pending';
const PENDING_MS = 15 * 60_000;
const ofWorkspace = (workspaceId: string) => and(eq(socialConnections.workspaceId, workspaceId), inArray(socialConnections.platform, META));

export type MetaConnected = { connected: { facebook: string | null; instagram: string | null; readsMessages: boolean } };
export type MetaChoice = { choose: Array<{ id: string; name: string; instagram: string | null }> };

/** Back from Facebook. With one Page it is connected at once, with several the customer chooses. */
export async function finishMetaSignIn(workspaceId: string, code: string): Promise<MetaConnected | MetaChoice> {
  const userToken = await exchangeMetaCode(code);
  const pages = await listPages(userToken).catch(() => {
    throw new HttpError(502, 'Could not read your Facebook Pages. Please try connecting again.');
  });
  if (pages.length === 0) throw new HttpError(409, 'We found no Facebook Page that you manage. Create one at Facebook, or allow it in the Facebook window, and connect again.');
  if (pages.length === 1) return connectPage(workspaceId, pages[0]);
  const values = { externalId: 'pending', accessTokenEnc: encryptToken(userToken, workspaceId), expiresAt: new Date(Date.now() + PENDING_MS), updatedAt: new Date() };
  await db.insert(socialConnections).values({ id: `${workspaceId}:${PENDING}`, workspaceId, platform: PENDING, ...values }).onConflictDoUpdate({ target: socialConnections.id, set: values });
  return { choose: pages.map((p) => ({ id: p.id, name: p.name, instagram: p.instagram && `@${p.instagram.username}` })) };
}

export async function chooseMetaPage(workspaceId: string, pageId: string): Promise<MetaConnected> {
  const [pending] = await db.select().from(socialConnections).where(eq(socialConnections.id, `${workspaceId}:${PENDING}`));
  if (!pending || pending.expiresAt <= new Date()) throw new HttpError(409, 'This Facebook sign-in has expired. Please connect again.');
  const page = (await listPages(decryptToken(pending.accessTokenEnc, workspaceId))).find((p) => p.id === pageId);
  if (!page) throw new HttpError(404, 'This Page was not found. Please connect again.');
  return connectPage(workspaceId, page);
}

async function connectPage(workspaceId: string, page: MetaPage): Promise<MetaConnected> {
  const { scopes, userRef, expiresAt } = await inspectToken(page.token);
  const allows = (needs: readonly string[]) => needs.every((n) => scopes.has(n));
  const facebook = allows(NEEDS.facebook);
  const instagram = page.instagram && allows(NEEDS.instagram) ? page.instagram : null;
  if (!facebook && !instagram) throw new HttpError(409, 'Posting was not allowed in the Facebook window. Connect again and leave all permissions on.');

  const inbox = { facebook: isMetaInboxOn() && facebook && allows(NEEDS.facebookInbox), instagram: isMetaInboxOn() && instagram !== null && allows(NEEDS.instagramInbox) };
  if (inbox.facebook || inbox.instagram) {
    await subscribePage(page.id, page.token).catch((err) => {
      console.error('The Page could not be subscribed', { message: err instanceof Error ? err.message : err });
      inbox.facebook = inbox.instagram = false;
    });
  }
  const shared = { accessTokenEnc: encryptToken(page.token, workspaceId), expiresAt, pageId: page.id, userRef, updatedAt: new Date() };
  const rows = [
    ...(facebook ? [{ platform: 'facebook', externalId: page.id, displayName: page.name.slice(0, 120), readsMessages: inbox.facebook, ...shared }] : []),
    ...(instagram ? [{ platform: 'instagram', externalId: instagram.id, displayName: `@${instagram.username}`.slice(0, 120), readsMessages: inbox.instagram, ...shared }] : []),
  ];
  const moved = await db.transaction(async (tx) => {
    const elsewhere = await tx
      .delete(socialConnections)
      .where(and(ne(socialConnections.workspaceId, workspaceId), inArray(socialConnections.platform, META), or(eq(socialConnections.pageId, page.id), instagram ? and(eq(socialConnections.platform, 'instagram'), eq(socialConnections.externalId, instagram.id)) : undefined)))
      .returning({ workspaceId: socialConnections.workspaceId });
    await tx.delete(socialConnections).where(and(eq(socialConnections.workspaceId, workspaceId), or(eq(socialConnections.platform, PENDING), and(inArray(socialConnections.platform, META), ne(socialConnections.pageId, page.id)))));
    // An Instagram account that is no longer linked to the Page goes as well.
    if (!instagram) await tx.delete(socialConnections).where(eq(socialConnections.id, `${workspaceId}:instagram`));
    if (!facebook) await tx.delete(socialConnections).where(eq(socialConnections.id, `${workspaceId}:facebook`));
    for (const values of rows) await tx.insert(socialConnections).values({ id: `${workspaceId}:${values.platform}`, workspaceId, ...values }).onConflictDoUpdate({ target: socialConnections.id, set: values });
    return [...new Set(elsewhere.map((e) => e.workspaceId))];
  });
  for (const id of moved) broadcastWorkspaceEvent({ type: 'social_connection', workspaceId: id, entityId: 'facebook', summary: 'Your Facebook Page was connected to another business, so it is no longer connected here.' });
  return { connected: { facebook: facebook ? page.name : null, instagram: instagram && `@${instagram.username}`, readsMessages: inbox.facebook || inbox.instagram } };
}

export async function disconnectMeta(workspaceId: string): Promise<void> {
  const gone = await db.delete(socialConnections).where(and(eq(socialConnections.workspaceId, workspaceId), inArray(socialConnections.platform, [...META, PENDING]))).returning();
  const row = gone.find((g) => g.pageId);
  if (!row?.readsMessages && !gone.some((g) => g.readsMessages)) return;
  // Only good manners: without the connection above, whatever still arrives is thrown away.
  try {
    await unsubscribePage(row!.pageId!, decryptToken(row!.accessTokenEnc, workspaceId));
  } catch (err) {
    console.error('The Page could not be unsubscribed', { message: err instanceof Error ? err.message : err });
  }
}

/** A Page key stopped working. It is shown as expired until someone connects again. */
export const markMetaExpired = (workspaceId: string) => db.update(socialConnections).set({ expiresAt: new Date() }).where(ofWorkspace(workspaceId));

/** A person removed this app at Facebook, or asks for their data to be deleted there. */
export async function forgetMetaPerson(userRef: string, alsoMessages: boolean): Promise<void> {
  await db.transaction(async (tx) => {
    const gone = await tx.delete(socialConnections).where(and(eq(socialConnections.userRef, userRef), inArray(socialConnections.platform, META))).returning({ workspaceId: socialConnections.workspaceId });
    const ids = [...new Set(gone.map((g) => g.workspaceId))];
    if (alsoMessages && ids.length > 0) await tx.delete(inboxMessages).where(and(inArray(inboxMessages.workspaceId, ids), eq(inboxMessages.source, 'network')));
  });
}

/** Sign-ins nobody finished hold a key of a person, so they do not stay. */
export const clearOldSignIns = () => db.delete(socialConnections).where(and(eq(socialConnections.platform, PENDING), lt(socialConnections.expiresAt, new Date())));

/** Connections that work right now, with their keys. */
export async function getMetaKeys(workspaceId: string): Promise<Partial<Record<'Facebook' | 'Instagram', { token: string; readsMessages: boolean }>>> {
  if (!isMetaConfigured()) return {};
  const rows = await db.select().from(socialConnections).where(ofWorkspace(workspaceId));
  const keys: Awaited<ReturnType<typeof getMetaKeys>> = {};
  for (const r of rows) if (r.expiresAt > new Date()) keys[r.platform === 'facebook' ? 'Facebook' : 'Instagram'] = { token: decryptToken(r.accessTokenEnc, workspaceId), readsMessages: r.readsMessages };
  return keys;
}

export interface MetaStatus {
  available: boolean;
  /** The server may read comments and messages. */
  inbox: boolean;
  facebook: MetaAccount | null;
  instagram: MetaAccount | null;
}
export interface MetaAccount {
  displayName: string;
  live: boolean;
  expiresAt: string;
  readsMessages: boolean;
}
export function metaStatus(rows: Array<Pick<typeof socialConnections.$inferSelect, 'platform' | 'displayName' | 'expiresAt' | 'readsMessages'>>): MetaStatus {
  const find = (platform: string): MetaAccount | null => {
    const r = rows.find((x) => x.platform === platform);
    return r ? { displayName: r.displayName, live: r.expiresAt > new Date(), expiresAt: r.expiresAt.toISOString(), readsMessages: r.readsMessages } : null;
  };
  return { available: isMetaConfigured(), inbox: isMetaInboxOn(), facebook: find('facebook'), instagram: find('instagram') };
}
