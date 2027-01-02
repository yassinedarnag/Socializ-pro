import crypto from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { getPublicAppUrl, parsePositiveInt } from '../config/env.ts';
import { createState, hasTokenKey, sameText } from '../lib/socialTokens.ts';
import { HttpError } from '../middleware/security.ts';
import type { PostMedia, PublishResult } from './linkedin.ts';

/**
 * Facebook Pages and the Instagram business accounts linked to them, through Meta's Graph API
 * ("Instagram API with Facebook Login"). Meta has to approve the app before other people can use it.
 */
type MetaNetwork = 'Facebook' | 'Instagram';
const PUBLISH_SCOPES = ['business_management', 'pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'instagram_basic', 'instagram_content_publish'];
const INBOX_SCOPES = ['pages_manage_metadata', 'pages_read_user_content', 'pages_manage_engagement', 'pages_messaging', 'instagram_manage_comments', 'instagram_manage_messages'];
/** What people have to allow before each thing can work. */
export const NEEDS = {
  facebook: ['pages_show_list', 'pages_manage_posts'],
  instagram: ['instagram_basic', 'instagram_content_publish'],
  facebookInbox: ['pages_manage_metadata', 'pages_read_user_content', 'pages_manage_engagement', 'pages_messaging'],
  instagramInbox: ['pages_manage_metadata', 'instagram_manage_comments', 'instagram_manage_messages'],
} as const;

const setting = (name: string, env: NodeJS.ProcessEnv = process.env) => env[name]?.trim() ?? '';
export const isMetaConfigured = (env: NodeJS.ProcessEnv = process.env): boolean =>
  Boolean(setting('META_APP_ID', env) && setting('META_APP_SECRET', env) && hasTokenKey(env) && getPublicAppUrl(env));
/** Comments and messages need permissions of their own, so they are switched on after Meta approved them. */
export const isMetaInboxOn = (env: NodeJS.ProcessEnv = process.env): boolean => isMetaConfigured(env) && setting('META_INBOX', env) === 'on' && setting('META_VERIFY_TOKEN', env) !== '';
const version = () => (/^v\d{1,3}\.\d$/.test(setting('META_GRAPH_VERSION')) ? setting('META_GRAPH_VERSION') : 'v27.0');
const redirectUri = () => `${getPublicAppUrl()}/return/meta`;

function requireSetup(): void {
  if (!isMetaConfigured()) throw new HttpError(503, 'Facebook and Instagram are not set up on this server yet.');
}

// ---- calls ----

export class GraphError extends Error {
  /** `code` is null when there was no clear answer. */
  constructor(readonly status: number, readonly code: number | null, readonly subcode: number | null, message: string, readonly userMessage = '') {
    super(message);
  }
  /** The request may have been carried out all the same. */
  get unclear() {
    return this.code === null || this.code === 1 || this.code === 2 || this.status >= 500;
  }
}

interface Call {
  token: string;
  method?: 'GET' | 'POST' | 'DELETE';
  params?: Record<string, string>;
  json?: object;
  file?: { type: string; data: Buffer };
  host?: 'graph.facebook.com' | 'graph-video.facebook.com';
  timeoutMs?: number;
  signal?: AbortSignal;
}
/** One request. The token is never part of an error, and goes into the address only where Meta offers no other way (GET, DELETE). */
async function graph<T>(path: string, { token, method = 'GET', params = {}, json, file, host = 'graph.facebook.com', timeoutMs = 20_000, signal }: Call): Promise<T> {
  const url = new URL(`https://${host}/${version()}/${path}`);
  const access = { access_token: token, ...(token.includes('|') ? {} : { appsecret_proof: crypto.createHmac('sha256', setting('META_APP_SECRET')).update(token).digest('hex') }) };
  let init: RequestInit = { method };
  if (method !== 'POST') url.search = new URLSearchParams({ ...params, ...access }).toString();
  else if (json) init = { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...json, ...access }) };
  else if (file) {
    const form = new FormData();
    for (const [k, v] of Object.entries({ ...params, ...access })) form.append(k, v);
    form.append('source', new Blob([new Uint8Array(file.data)], { type: file.type }), file.type === 'video/mp4' ? 'video.mp4' : 'picture.jpg');
    init = { method, body: form };
  } else init = { method, body: new URLSearchParams({ ...params, ...access }) };

  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]) });
  } catch {
    throw new GraphError(0, null, null, `No answer for ${path.split('/').pop()}`);
  }
  const answer = (await res.json().catch(() => null)) as (T & { error?: { message?: string; code?: number; error_subcode?: number; error_user_msg?: string } }) | null;
  if (!res.ok || !answer || answer.error) {
    const e = answer?.error;
    throw new GraphError(res.status, e?.code ?? null, e?.error_subcode ?? null, e?.message ?? `Answered ${res.status}`, e?.error_user_msg ?? '');
  }
  return answer;
}

// ---- signing in ----

export function buildMetaAuthUrl(uid: string, workspaceId: string): string {
  requireSetup();
  const url = new URL(`https://www.facebook.com/${version()}/dialog/oauth`);
  const config = setting('META_LOGIN_CONFIG_ID');
  url.search = new URLSearchParams({
    client_id: setting('META_APP_ID'),
    redirect_uri: redirectUri(),
    response_type: 'code',
    state: createState('meta', uid, workspaceId),
    // "Facebook Login for Business" keeps the list of permissions in a configuration at Meta.
    ...(config ? { config_id: config } : { scope: [...PUBLISH_SCOPES, ...(isMetaInboxOn() ? INBOX_SCOPES : [])].join(',') }),
  }).toString();
  return url.toString();
}

/** A key of the person that lasts about 60 days. Page keys made from it do not end by themselves. */
export async function exchangeMetaCode(code: string): Promise<string> {
  requireSetup();
  const exchange = async (params: Record<string, string>) => {
    const res = await fetch(`https://graph.facebook.com/${version()}/oauth/access_token`, {
      method: 'POST',
      body: new URLSearchParams({ client_id: setting('META_APP_ID'), client_secret: setting('META_APP_SECRET'), ...params }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { access_token?: string } | null;
    if (!res?.ok || !body?.access_token) throw new HttpError(502, 'Facebook did not accept the sign-in. Please try connecting again.');
    return body.access_token;
  };
  const short = await exchange({ code, redirect_uri: redirectUri() });
  return exchange({ grant_type: 'fb_exchange_token', fb_exchange_token: short });
}

export interface MetaPage {
  id: string;
  name: string;
  token: string;
  instagram: { id: string; username: string } | null;
}
/** Pages on which this person may create posts. */
export async function listPages(userToken: string): Promise<MetaPage[]> {
  requireSetup();
  const { data } = await graph<{ data: Array<{ id: string; name?: string; access_token?: string; tasks?: string[]; instagram_business_account?: { id: string; username?: string } }> }>('me/accounts', {
    token: userToken,
    params: { fields: 'id,name,access_token,tasks,instagram_business_account{id,username}', limit: '100' },
  });
  return data
    .filter((p) => p.access_token && (!p.tasks || p.tasks.includes('CREATE_CONTENT') || p.tasks.includes('MANAGE')))
    .map((p) => ({ id: p.id, name: p.name || 'Facebook Page', token: p.access_token!, instagram: p.instagram_business_account ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username ?? '' } : null }));
}

const appToken = () => `${setting('META_APP_ID')}|${setting('META_APP_SECRET')}`;
const FALLBACK_DAYS = 60;
/** What a key may do, who gave it, and until when. */
export async function inspectToken(token: string): Promise<{ scopes: Set<string>; userRef: string | null; expiresAt: Date }> {
  const { data } = await graph<{ data: { is_valid?: boolean; scopes?: string[]; user_id?: string; expires_at?: number; data_access_expires_at?: number } }>('debug_token', { token: appToken(), params: { input_token: token } });
  if (!data.is_valid) throw new HttpError(502, 'Facebook did not accept the sign-in. Please try connecting again.');
  const ends = [data.expires_at, data.data_access_expires_at].filter((x): x is number => typeof x === 'number' && x > 0);
  return { scopes: new Set(data.scopes ?? []), userRef: data.user_id ?? null, expiresAt: new Date(ends.length ? Math.min(...ends) * 1000 : Date.now() + FALLBACK_DAYS * 86_400_000) };
}

/** For the launch check of the owner: does Meta accept the app's own details? */
export async function checkMetaApp(): Promise<{ ok: boolean; note: string }> {
  try {
    const app = await graph<{ name?: string }>(setting('META_APP_ID'), { token: appToken(), params: { fields: 'name' } });
    return { ok: true, note: `Meta knows the app “${app.name ?? setting('META_APP_ID')}”. This does not say that its permissions are approved.` };
  } catch (err) {
    console.error('Launch check: Meta failed', { message: err instanceof Error ? err.message : err });
    return { ok: false, note: 'Meta did not accept the app details. Check META_APP_ID and META_APP_SECRET.' };
  }
}

/** Comments and messages of a Page are sent to this app from now on. Instagram needs it as well. */
export const subscribePage = (pageId: string, token: string) => graph(`${pageId}/subscribed_apps`, { token, method: 'POST', params: { subscribed_fields: 'feed,messages' } });
export const unsubscribePage = (pageId: string, token: string) => graph(`${pageId}/subscribed_apps`, { token, method: 'DELETE' });

// ---- publishing ----

const LIMIT_CODES = [4, 9, 17, 32, 341, 613];
/** What went wrong, for the customer. `posted`: the last step was already on its way. */
export function explainGraphError(err: unknown, network: MetaNetwork, posted: boolean): Extract<PublishResult, { ok: false }> {
  const e = err instanceof GraphError ? err : new GraphError(0, null, null, err instanceof Error ? err.message : String(err));
  console.error(`${network} publish failed`, { status: e.status, code: e.code, subcode: e.subcode, detail: e.message.slice(0, 300) });
  if (e.code === 190 || e.code === 102) return { ok: false, expired: true, error: `${network} access has ended. Connect ${network} again, then try again.` };
  if (e.code !== null && LIMIT_CODES.includes(e.code)) return { ok: false, error: `${network} posting limit reached. Try again tomorrow.` };
  if (e.code === 10 || (e.code !== null && e.code >= 200 && e.code < 300)) return { ok: false, error: `${network} refused permission to post. Connect ${network} again and allow posting.` };
  if (e.code === 368) return { ok: false, error: `${network} has blocked posting on this account for now. Open ${network} to see why.` };
  if (posted && e.unclear) return { ok: false, error: `${network} did not answer clearly. The post may be live: check ${network} before trying again.` };
  if (e.userMessage) return { ok: false, error: `${network} did not accept this post: ${e.userMessage.slice(0, 200)}` };
  return { ok: false, error: e.unclear ? `${network} had a problem, and nothing was posted. Try again later.` : `${network} did not accept this post. Edit it and try again.` };
}
const INTERRUPTED: PublishResult = { ok: false, interrupted: true, error: 'The server was restarted before anything was posted. Try again.' };

/** Together with the upload this stays far below STUCK_MS in postPublisher.ts. */
const READY_MS = 4 * 60_000;
const pause = (signal?: AbortSignal) => sleep(parsePositiveInt(process.env.META_CHECK_SECONDS, 5, 1, 30) * 1000, undefined, { signal });
const safeLink = (link: unknown, fallback: string) => (typeof link === 'string' && /^https:\/\/([\w-]+\.)?(facebook|instagram)\.com\//.test(link) ? link : fallback);

/** `signal` stops the work before the post itself is sent. From then on it always runs to the end. */
export async function publishToFacebook(input: { token: string; pageId: string; text: string; media?: PostMedia; signal?: AbortSignal }): Promise<PublishResult> {
  const { token, pageId, text, media, signal } = input;
  let posted = false;
  try {
    let params: Record<string, string> = { message: text };
    if (media?.kind === 'IMAGE') {
      // Hidden at first. Only the post below makes it visible, so a failed upload can be tried again.
      const { id } = await graph<{ id: string }>(`${pageId}/photos`, { token, method: 'POST', params: { published: 'false' }, file: media, timeoutMs: 60_000, signal });
      params = { ...params, attached_media: JSON.stringify([{ media_fbid: id }]) };
    }
    if (signal?.aborted) return INTERRUPTED;
    posted = true;
    if (media?.kind === 'VIDEO') {
      const { id } = await graph<{ id: string }>(`${pageId}/videos`, { host: 'graph-video.facebook.com', token, method: 'POST', params: { description: text }, file: media, timeoutMs: 240_000 });
      return await waitForFacebookVideo(id, token);
    }
    const { id } = await graph<{ id: string }>(`${pageId}/feed`, { token, method: 'POST', params, timeoutMs: 30_000 });
    return { ok: true, externalPostId: id, url: `https://www.facebook.com/${id}` };
  } catch (err) {
    return signal?.aborted && !posted ? INTERRUPTED : explainGraphError(err, 'Facebook', posted);
  }
}

/** Facebook took the video. It can still find out that it cannot use it. */
async function waitForFacebookVideo(id: string, token: string): Promise<PublishResult> {
  const until = Date.now() + READY_MS / 2;
  let link: string | undefined;
  while (Date.now() < until) {
    await pause();
    const video = await graph<{ status?: { video_status?: string }; permalink_url?: string }>(id, { token, params: { fields: 'status,permalink_url' } }).catch(() => null);
    if (video?.permalink_url) link = video.permalink_url.startsWith('/') ? `https://www.facebook.com${video.permalink_url}` : video.permalink_url;
    if (video?.status?.video_status === 'error') return { ok: false, error: 'Facebook could not use this video, so it is not visible. Choose another one.' };
    if (video?.status?.video_status === 'ready') break;
  }
  return { ok: true, externalPostId: id, url: safeLink(link, `https://www.facebook.com/${id}`) };
}

/** Instagram fetches the picture or video itself, from a public address that works for a short time. */
export async function publishToInstagram(input: { token: string; accountId: string; text: string; media: { kind: PostMedia['kind']; url: string }; signal?: AbortSignal }): Promise<PublishResult> {
  const { token, accountId, text, media, signal } = input;
  let posted = false;
  try {
    const { id } = await graph<{ id: string }>(`${accountId}/media`, {
      token,
      method: 'POST',
      params: { caption: text, ...(media.kind === 'VIDEO' ? { media_type: 'REELS', video_url: media.url, share_to_feed: 'true' } : { image_url: media.url }) },
      timeoutMs: 60_000,
      signal,
    });
    const until = Date.now() + READY_MS;
    for (;;) {
      const { status_code } = await graph<{ status_code?: string }>(id, { token, params: { fields: 'status_code' }, signal });
      if (status_code === 'FINISHED') break;
      if (status_code === 'ERROR' || status_code === 'EXPIRED') return { ok: false, error: `Instagram could not use the ${media.kind === 'VIDEO' ? 'video' : 'picture'}, so nothing was posted. Choose another one.` };
      if (Date.now() > until) return { ok: false, error: 'Instagram needed too long to prepare this post, and nothing was posted. Try again.' };
      await pause(signal);
    }
    if (signal?.aborted) return INTERRUPTED;
    posted = true;
    const live = await graph<{ id: string }>(`${accountId}/media_publish`, { token, method: 'POST', params: { creation_id: id }, timeoutMs: 60_000 });
    const seen = await graph<{ permalink?: string }>(live.id, { token, params: { fields: 'permalink' } }).catch(() => null);
    return { ok: true, externalPostId: live.id, url: safeLink(seen?.permalink, '') };
  } catch (err) {
    return signal?.aborted && !posted ? INTERRUPTED : explainGraphError(err, 'Instagram', posted);
  }
}

// ---- comments and messages ----

export interface Talk {
  network: MetaNetwork;
  kind: 'comment' | 'message';
  /** The comment or message at Meta. */
  id: string;
  personId: string;
  postRef: string;
}
/** Meta lets a business answer a message for 24 hours. Comments have no such limit. */
export const ANSWER_MS = 24 * 3_600_000;

/** Empty when the answer is out, or what to tell the person who wrote it. */
export async function answerTalk(talk: Talk, token: string, text: string): Promise<string> {
  try {
    if (talk.kind === 'comment') await graph(`${talk.id}/${talk.network === 'Instagram' ? 'replies' : 'comments'}`, { token, method: 'POST', params: { message: text } });
    else await graph('me/messages', { token, method: 'POST', json: { recipient: { id: talk.personId }, message: { text }, ...(talk.network === 'Facebook' ? { messaging_type: 'RESPONSE' } : {}) } });
    return '';
  } catch (err) {
    const e = err instanceof GraphError ? err : null;
    console.error(`${talk.network} answer failed`, { kind: talk.kind, code: e?.code, subcode: e?.subcode, detail: e?.message.slice(0, 300) });
    if (!e || e.unclear) return `${talk.network} did not answer clearly. Check there if your answer was sent.`;
    if (e.code === 190) return `${talk.network} access has ended. Connect ${talk.network} again.`;
    return `${talk.network} did not take this answer. Open ${talk.network} to answer there.`;
  }
}

/** Name of the person and a link to the place, where Meta tells them. Nice to have: an error changes nothing. */
export async function describeTalk(talk: Talk, token: string, needsName: boolean): Promise<{ author?: string; link?: string }> {
  const ask = <T>(path: string, fields: string) => graph<T>(path, { token, params: { fields }, timeoutMs: 8_000 }).catch(() => null);
  if (talk.kind === 'comment') {
    const place = talk.network === 'Instagram' ? (talk.postRef ? await ask<{ permalink?: string }>(talk.postRef, 'permalink') : null) : await ask<{ permalink_url?: string }>(talk.id, 'permalink_url');
    const link = safeLink(place && ('permalink' in place ? place.permalink : (place as { permalink_url?: string }).permalink_url), '');
    return link ? { link } : {};
  }
  if (!needsName) return {};
  const person = await ask<{ name?: string; username?: string; first_name?: string; last_name?: string }>(talk.personId, talk.network === 'Instagram' ? 'name,username' : 'first_name,last_name');
  const author = person?.username ? `@${person.username}` : person?.name || [person?.first_name, person?.last_name].filter(Boolean).join(' ');
  return author ? { author } : {};
}

// ---- what Meta sends ----

export function isFromMeta(raw: Buffer | undefined, signature: string): boolean {
  const secret = setting('META_APP_SECRET');
  return Boolean(raw && secret) && sameText(`sha256=${crypto.createHmac('sha256', secret).update(raw!).digest('hex')}`, signature);
}
/** The address is checked once, when it is entered at Meta. */
export const isVerifyToken = (token: string) => setting('META_VERIFY_TOKEN') !== '' && sameText(setting('META_VERIFY_TOKEN'), token);

/** "This person removed your app" and "delete my data" come as a signed text. Returns the person. */
export function readSignedRequest(signed: string): string | null {
  const [signature, payload] = signed.split('.');
  const secret = setting('META_APP_SECRET');
  if (!signature || !payload || !secret) return null;
  if (!sameText(crypto.createHmac('sha256', secret).update(payload).digest('base64url'), signature.replace(/=+$/, ''))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { user_id?: unknown };
    return data.user_id ? String(data.user_id) : null;
  } catch {
    return null;
  }
}
