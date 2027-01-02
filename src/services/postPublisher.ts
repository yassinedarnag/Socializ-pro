import { and, asc, eq, gte, inArray, isNotNull, lt, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { payerColumn } from './saasPlatformService.ts';
import { mediaAssets, posts, socialConnections, workspaces, workspaceSubscriptions } from '../db/schema.ts';
import { parsePositiveInt } from '../config/env.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { buildPostText } from '../utils/postPreview.ts';
import { evaluateEntitlement } from '../utils/saasGrowthEngine.ts';
import { loadPicture } from './creativeService.ts';
import { decryptToken, isLinkedInConfigured, LINKEDIN_MAX_CHARS, publishToLinkedIn, type LinkedInMedia, type PublishResult } from './linkedin.ts';
import { readMediaFile } from './mediaStore.ts';
import { requireVideo } from './videoService.ts';

const DEFAULT_PUBLISH_HOUR_UTC = 9;
/** Older approved posts wait for a manual "Publish now", so reconnecting never releases a backlog. */
const MAX_LATE_MS = 48 * 3_600_000;
const STUCK_MS = 10 * 60_000;

export function publishDueAt(scheduledFor: string): Date | null {
  const value = scheduledFor.trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? `${value}T${String(DEFAULT_PUBLISH_HOUR_UTC).padStart(2, '0')}:00:00Z`
    : /^\d{4}-\d{2}-\d{2}T/.test(value)
      ? value
      : '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function isDueForAutoPublish(scheduledFor: string, nowMs: number): boolean {
  const due = publishDueAt(scheduledFor)?.getTime();
  return due !== undefined && due <= nowMs && nowMs - due <= MAX_LATE_MS;
}

/**
 * Publishes one approved post. The status change to "publishing" is an atomic claim, so two
 * clicks, two servers, or a click racing the scheduler can never post the same thing twice.
 * A video takes minutes, so with `inBackground` the answer comes as soon as the work has begun.
 */
export async function publishPost(workspaceId: string, postId: string, { inBackground = false } = {}) {
  const wherePost = and(eq(posts.id, postId), eq(posts.workspaceId, workspaceId));
  const [post] = await db.select().from(posts).where(wherePost).limit(1);
  if (!post) throw new HttpError(404, 'Post not found.');
  if (post.platform !== 'LinkedIn') throw new HttpError(400, 'Only LinkedIn posts can be published automatically. Copy this one to post it yourself.');
  if (!post.approvedAt || !['scheduled', 'failed'].includes(post.status)) throw new HttpError(409, 'Approve this post before publishing it.');
  if (buildPostText(post).length > LINKEDIN_MAX_CHARS) throw new HttpError(400, `LinkedIn posts can have at most ${LINKEDIN_MAX_CHARS} characters.`);

  const [connection] = await db
    .select()
    .from(socialConnections)
    .where(and(eq(socialConnections.workspaceId, workspaceId), eq(socialConnections.platform, 'linkedin')))
    .limit(1);
  if (!connection) throw new HttpError(409, 'Connect LinkedIn before publishing.');
  if (connection.expiresAt.getTime() <= Date.now()) throw new HttpError(409, 'LinkedIn access has expired. Reconnect LinkedIn, then try again.');
  if (post.videoId) await requireLinkedInVideo(workspaceId, post.videoId);
  const accessToken = decryptToken(connection.accessTokenEnc, workspaceId);

  const [claimed] = await db
    .update(posts)
    .set({ status: 'publishing', publishStartedAt: new Date(), publishError: null })
    .where(and(wherePost, inArray(posts.status, ['scheduled', 'failed']), isNotNull(posts.approvedAt)))
    .returning();
  if (!claimed) throw new HttpError(409, 'This post is already being published.');

  const work = send(claimed, { accessToken, memberId: connection.externalId });
  onTheWay.add(work);
  void work.catch((err) => console.error('The result of publishing could not be saved', { postId, err })).finally(() => onTheWay.delete(work));
  return inBackground && claimed.videoId ? claimed : work;
}

/** Posts being handed to LinkedIn by this server. */
const onTheWay = new Set<Promise<unknown>>();
let stopping = new AbortController();

async function requireLinkedInVideo(workspaceId: string, videoId: string) {
  await requireVideo(workspaceId, videoId);
  const [video] = await db.select({ type: mediaAssets.mimeType, bytes: mediaAssets.fileBytes }).from(mediaAssets).where(eq(mediaAssets.id, videoId));
  if (video?.type !== 'video/mp4') throw new HttpError(400, 'LinkedIn takes only MP4 videos. Use this clip as a scene under “Make a video”, and choose the new video.');
  if ((video.bytes ?? 0) < 75_000) throw new HttpError(400, 'This video is too small for LinkedIn. Make it a little longer, or add a picture to it.');
}

async function findMedia(post: typeof posts.$inferSelect): Promise<LinkedInMedia | null | undefined> {
  if (post.videoId) {
    const file = await readMediaFile(post.workspaceId, post.videoId);
    return file && { kind: 'VIDEO', ...file };
  }
  if (!post.imageId) return undefined;
  const picture = await loadPicture(post.workspaceId, post.imageId);
  return picture && { kind: 'IMAGE', ...picture };
}

/** `post` is the claimed row, not an earlier read: exactly the approved text, picture and video. */
async function send(post: typeof posts.$inferSelect, to: { accessToken: string; memberId: string }) {
  let result: PublishResult;
  try {
    const media = await findMedia(post);
    result = media === null
      ? { ok: false, error: `The ${post.videoId ? 'video' : 'picture'} of this post no longer exists. Choose another one.` }
      : await publishToLinkedIn({ ...to, text: buildPostText(post), media, signal: stopping.signal });
  } catch (err) {
    // publishToLinkedIn answers for everything after the post is sent, so nothing is live here.
    console.error('Publishing failed', { postId: post.id, message: err instanceof Error ? err.message : err });
    result = { ok: false, error: 'Publishing failed, and nothing was posted. Please try again.' };
  }
  const [saved] = await db
    .update(posts)
    .set(
      result.ok
        ? { status: 'published', publishMode: 'api_published', publishedAt: new Date(), externalPostId: result.externalPostId, publishedUrl: result.url, publishError: null }
        : // Still approved: a planned post goes out as soon as a server runs again.
          { status: result.interrupted ? 'scheduled' : 'failed', publishError: result.error },
    )
    .where(and(eq(posts.id, post.id), eq(posts.workspaceId, post.workspaceId)))
    .returning();
  broadcastWorkspaceEvent({
    type: result.ok ? 'post_published' : 'post_failed',
    workspaceId: post.workspaceId,
    entityId: post.id,
    summary: result.ok ? 'Published to LinkedIn.' : result.error,
  });
  return saved;
}

export async function publishDuePosts(now = new Date()): Promise<number> {
  await db
    .update(posts)
    .set({ status: 'failed', publishError: 'Publishing was interrupted. The post may be live: check LinkedIn before trying again.' })
    .where(and(eq(posts.status, 'publishing'), lt(posts.publishStartedAt, new Date(now.getTime() - STUCK_MS))));
  if (!isLinkedInConfigured()) return 0;

  const rows = await db
    .select({ id: posts.id, workspaceId: posts.workspaceId, scheduledFor: posts.scheduledFor, sub: workspaceSubscriptions })
    .from(posts)
    .innerJoin(socialConnections, and(eq(socialConnections.workspaceId, posts.workspaceId), eq(socialConnections.platform, 'linkedin')))
    .innerJoin(workspaces, eq(workspaces.id, posts.workspaceId))
    .innerJoin(workspaceSubscriptions, eq(workspaceSubscriptions.workspaceId, payerColumn))
    .where(
      and(
        eq(posts.status, 'scheduled'),
        eq(posts.platform, 'LinkedIn'),
        isNotNull(posts.approvedAt),
        gte(socialConnections.expiresAt, now),
        // ISO dates sort as text; isDueForAutoPublish applies the exact time below.
        gte(posts.scheduledFor, new Date(now.getTime() - 3 * 86_400_000).toISOString().slice(0, 10)),
        // Two days ahead, because a day in Asia or the Pacific begins earlier.
        lte(posts.scheduledFor, new Date(now.getTime() + 2 * 86_400_000).toISOString().slice(0, 10)),
      ),
    )
    .orderBy(asc(posts.scheduledFor));

  let published = 0;
  const due = rows.filter((row) => isDueForAutoPublish(row.scheduledFor, now.getTime()) && evaluateEntitlement(row.sub, now).ok);
  const publishNext = async (): Promise<void> => {
    const row = stopping.signal.aborted ? undefined : due.shift();
    if (!row) return;
    try {
      const saved = await publishPost(row.workspaceId, row.id);
      if (saved?.status === 'published') published += 1;
    } catch (err) {
      // Record why, so the customer sees it and the scheduler does not retry every minute.
      const message = err instanceof HttpError ? err.message : 'Publishing failed. Please try again.';
      if (!(err instanceof HttpError)) console.error('Auto-publish failed', { postId: row.id, err });
      await db
        .update(posts)
        .set({ status: 'failed', publishError: message })
        .where(and(eq(posts.id, row.id), eq(posts.status, 'scheduled')));
    }
    return publishNext();
  };
  // A few at once, so one long video does not hold up the posts of other customers.
  await Promise.all([publishNext(), publishNext(), publishNext()]);
  return published;
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startPostPublisher(): void {
  if (timer) return;
  stopping = new AbortController();
  let running = false;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await publishDuePosts();
    } catch (err) {
      console.error('Post publisher tick failed', err);
    } finally {
      running = false;
    }
  }, parsePositiveInt(process.env.PUBLISH_INTERVAL_SECONDS, 60, 1, 3600) * 1000);
  timer.unref();
}

/** Uploads stop, and their posts stay approved. A post that was already sent is waited for. */
export async function stopPostPublisher(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  stopping.abort();
  await Promise.allSettled(onTheWay);
}
