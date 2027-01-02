import crypto from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { getPublicAppUrl, parsePositiveInt } from '../config/env.ts';
import { HttpError } from '../middleware/security.ts';

/**
 * LinkedIn member posting, using the self-serve products "Sign In with LinkedIn using
 * OpenID Connect" and "Share on LinkedIn" (scope w_member_social).
 */
const SCOPES = 'openid profile w_member_social';
const STATE_TTL_MS = 15 * 60_000;
export const LINKEDIN_MAX_CHARS = 3000;

function encryptionKey(env: NodeJS.ProcessEnv = process.env): Buffer | null {
  const key = Buffer.from((env.SOCIAL_TOKEN_KEY || '').trim(), 'base64');
  return key.length === 32 ? key : null;
}

export function isLinkedInConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.LINKEDIN_CLIENT_ID?.trim() && env.LINKEDIN_CLIENT_SECRET?.trim() && encryptionKey(env) && getPublicAppUrl(env));
}

function requireKey(): Buffer {
  const key = encryptionKey();
  if (!isLinkedInConfigured() || !key) throw new HttpError(503, 'LinkedIn publishing is not set up on this server yet.');
  return key;
}

const redirectUri = () => `${getPublicAppUrl()}/return/linkedin`;

/** AES-256-GCM. The workspace id is authenticated, so a token cannot be moved to another workspace. */
export function encryptToken(token: string, workspaceId: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', requireKey(), iv);
  cipher.setAAD(Buffer.from(workspaceId));
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function decryptToken(stored: string, workspaceId: string): string {
  const raw = Buffer.from(stored, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', requireKey(), raw.subarray(0, 12), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(workspaceId));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

function signState(payload: string): string {
  return crypto.createHmac('sha256', requireKey()).update(`linkedin-state:${payload}`).digest('base64url');
}

/** Binds the OAuth round trip to one signed-in user and workspace. */
export function createState(uid: string, workspaceId: string, nowMs = Date.now()): string {
  const payload = Buffer.from(
    JSON.stringify({ uid, workspaceId, exp: nowMs + STATE_TTL_MS, n: crypto.randomBytes(8).toString('hex') }),
  ).toString('base64url');
  return `${payload}.${signState(payload)}`;
}

export function isValidState(state: string, uid: string, workspaceId: string, nowMs = Date.now()): boolean {
  const [payload, signature] = state.split('.');
  if (!payload || !signature) return false;
  const expected = Buffer.from(signState(payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return false;
  const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { uid: string; workspaceId: string; exp: number };
  return data.uid === uid && data.workspaceId === workspaceId && data.exp > nowMs;
}

export function buildLinkedInAuthUrl(uid: string, workspaceId: string): string {
  requireKey();
  const url = new URL('https://www.linkedin.com/oauth/v2/authorization');
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: process.env.LINKEDIN_CLIENT_ID!.trim(),
    redirect_uri: redirectUri(),
    scope: SCOPES,
    state: createState(uid, workspaceId),
  }).toString();
  return url.toString();
}

export async function exchangeLinkedInCode(code: string) {
  requireKey();
  const tokenRes = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri(),
      client_id: process.env.LINKEDIN_CLIENT_ID!.trim(),
      client_secret: process.env.LINKEDIN_CLIENT_SECRET!.trim(),
    }).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const token = (await tokenRes.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!tokenRes.ok || !token.access_token) throw new HttpError(502, 'LinkedIn did not accept the sign-in. Please try connecting again.');

  const profileRes = await fetch('https://api.linkedin.com/v2/userinfo', {
    headers: { Authorization: `Bearer ${token.access_token}` },
    signal: AbortSignal.timeout(20_000),
  });
  const profile = (await profileRes.json().catch(() => ({}))) as { sub?: string; name?: string };
  if (!profileRes.ok || !profile.sub) throw new HttpError(502, 'Could not read your LinkedIn profile. Please try connecting again.');

  return {
    accessToken: token.access_token,
    expiresAt: new Date(Date.now() + (token.expires_in ?? 0) * 1000),
    externalId: profile.sub,
    displayName: profile.name || 'LinkedIn member',
  };
}

export type PublishResult =
  | { ok: true; externalPostId: string; url: string }
  | { ok: false; error: string; interrupted?: boolean };

export interface LinkedInMedia {
  kind: 'IMAGE' | 'VIDEO';
  type: string;
  data: Buffer;
}
const WORD = { IMAGE: 'picture', VIDEO: 'video' } as const;
/** What LinkedIn says about a file it cannot use. */
const BROKEN = ['PROCESSING_FAILED', 'CLIENT_ERROR', 'SERVER_ERROR', 'INCOMPLETE', 'ABANDONED', 'CANCELLED', 'DELETED'];
/** LinkedIn prepares a video before it can be shown. Together with the upload this stays far below STUCK_MS in postPublisher.ts. */
const VIDEO_READY_MS = 3 * 60_000;

/** Hands the file to LinkedIn before the post itself. Returns null when that fails: nothing is visible yet, so trying again is safe. */
async function uploadToLinkedIn(accessToken: string, owner: string, media: LinkedInMedia, signal?: AbortSignal): Promise<string | null> {
  const limit = (ms: number) => AbortSignal.any([AbortSignal.timeout(ms), ...(signal ? [signal] : [])]);
  try {
    const res = await fetch('https://api.linkedin.com/v2/assets?action=registerUpload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'X-Restli-Protocol-Version': '2.0.0' },
      body: JSON.stringify({
        registerUploadRequest: {
          recipes: [`urn:li:digitalmediaRecipe:feedshare-${media.kind.toLowerCase()}`],
          owner,
          serviceRelationships: [{ relationshipType: 'OWNER', identifier: 'urn:li:userGeneratedContent' }],
        },
      }),
      signal: limit(20_000),
    });
    const { value } = (await res.json()) as { value?: { asset?: string; uploadMechanism?: Record<string, { uploadUrl?: string }> } };
    const uploadUrl = new URL(value?.uploadMechanism?.['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest']?.uploadUrl ?? '');
    // The access token goes along, so it is only ever sent to LinkedIn itself.
    if (!res.ok || !value?.asset || uploadUrl.protocol !== 'https:' || !uploadUrl.hostname.endsWith('.linkedin.com')) throw new Error(`Register answered ${res.status}`);
    const sent = await fetch(uploadUrl, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': media.type },
      body: new Uint8Array(media.data),
      signal: limit(media.kind === 'VIDEO' ? 180_000 : 60_000),
    });
    if (!sent.ok) throw new Error(`Upload answered ${sent.status}`);
    if (media.kind === 'VIDEO') await waitUntilReady(accessToken, value.asset, signal);
    return value.asset;
  } catch (err) {
    console.error(`LinkedIn ${WORD[media.kind]} upload failed`, err instanceof Error ? err.message : err);
    return null;
  }
}

/** Throws when LinkedIn cannot use the video or needs too long. */
async function waitUntilReady(accessToken: string, asset: string, signal?: AbortSignal): Promise<void> {
  const until = Date.now() + VIDEO_READY_MS;
  const pause = parsePositiveInt(process.env.LINKEDIN_VIDEO_CHECK_SECONDS, 5, 1, 30) * 1000;
  let unreadable = 0;
  while (Date.now() < until) {
    await sleep(pause, undefined, { signal });
    let state: string | undefined;
    try {
      const res = await fetch(`https://api.linkedin.com/v2/assets/${encodeURIComponent(asset.split(':').pop()!)}`, {
        headers: { Authorization: `Bearer ${accessToken}`, 'X-Restli-Protocol-Version': '2.0.0' },
        signal: AbortSignal.timeout(20_000),
      });
      const { recipes } = (res.ok ? await res.json() : {}) as { recipes?: Array<{ status?: string }> };
      state = recipes?.[0]?.status;
    } catch {
      // counted below
    }
    if (state === 'AVAILABLE') return;
    if (state && BROKEN.includes(state)) throw new Error(`LinkedIn could not use the video: ${state}`);
    // Some apps may post but not read the state. LinkedIn's guide for them posts right after the upload, so does this.
    if (!state && (unreadable += 1) >= 4) return;
  }
  throw new Error('LinkedIn needed too long to prepare the video');
}

/** `signal` stops the work before the post itself is sent. From then on it always runs to the end. */
export async function publishToLinkedIn(input: { accessToken: string; memberId: string; text: string; media?: LinkedInMedia; signal?: AbortSignal }): Promise<PublishResult> {
  const author = `urn:li:person:${input.memberId}`;
  const asset = input.media ? await uploadToLinkedIn(input.accessToken, author, input.media, input.signal) : null;
  if (input.signal?.aborted) return { ok: false, interrupted: true, error: 'The server was restarted before anything was posted. Try again.' };
  if (input.media && !asset) return { ok: false, error: `LinkedIn did not accept the ${WORD[input.media.kind]}, so nothing was posted. Try again, or reconnect LinkedIn.` };
  let res: Response;
  try {
    res = await fetch('https://api.linkedin.com/v2/ugcPosts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.accessToken}`,
        'Content-Type': 'application/json',
        'X-Restli-Protocol-Version': '2.0.0',
      },
      body: JSON.stringify({
        author,
        lifecycleState: 'PUBLISHED',
        specificContent: {
          'com.linkedin.ugc.ShareContent': { shareCommentary: { text: input.text }, ...(asset ? { shareMediaCategory: input.media!.kind, media: [{ status: 'READY', media: asset }] } : { shareMediaCategory: 'NONE' }) },
        },
        visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
      }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return { ok: false, error: 'LinkedIn did not answer in time. The post may be live: check LinkedIn before trying again.' };
  }
  if (res.ok) {
    const body = (await res.json().catch(() => ({}))) as { id?: string };
    const id = res.headers.get('x-restli-id') || body.id || '';
    return { ok: true, externalPostId: id, url: id ? `https://www.linkedin.com/feed/update/${id}/` : '' };
  }
  const detail = ((await res.json().catch(() => ({}))) as { message?: string }).message ?? '';
  console.error('LinkedIn publish failed', { status: res.status, detail: detail.slice(0, 300) });
  if (res.status === 401) return { ok: false, error: 'LinkedIn access has expired. Reconnect LinkedIn, then try again.' };
  if (res.status === 403) return { ok: false, error: 'LinkedIn refused permission to post. Reconnect LinkedIn and allow posting.' };
  if (res.status === 429) return { ok: false, error: 'LinkedIn posting limit reached. Try again tomorrow.' };
  if (res.status >= 500) return { ok: false, error: 'LinkedIn had a problem. The post may be live: check LinkedIn before trying again.' };
  return { ok: false, error: /duplicate/i.test(detail) ? 'LinkedIn rejected this as a duplicate of a recent post.' : 'LinkedIn rejected this post. Edit it and try again.' };
}
