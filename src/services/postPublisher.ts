import { and, asc, eq, gte, inArray, isNotNull, lt, lte } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { posts, socialConnections, workspaceSubscriptions } from '../db/schema.ts';
import { parsePositiveInt } from '../config/env.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { evaluateEntitlement } from '../utils/saasGrowthEngine.ts';
import { loadPicture } from './creativeService.ts';
import { decryptToken, isLinkedInConfigured, LINKEDIN_MAX_CHARS, publishToLinkedIn } from './linkedin.ts';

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

export function buildPostText(post: { caption: string; hashtags: string }): string {
  return [post.caption.trim(), post.hashtags.trim()].filter(Boolean).join('\n\n');
}

/**
 * Publishes one approved post. The status change to "publishing" is an atomic claim, so two
 * clicks, two servers, or a click racing the scheduler can never post the same thing twice.
 */
export async function publishPost(workspaceId: string, postId: string) {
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
  const accessToken = decryptToken(connection.accessTokenEnc, workspaceId);

  const [claimed] = await db
    .update(posts)
    .set({ status: 'publishing', publishStartedAt: new Date(), publishError: null })
    .where(and(wherePost, inArray(posts.status, ['scheduled', 'failed']), isNotNull(posts.approvedAt)))
    .returning();
  if (!claimed) throw new HttpError(409, 'This post is already being published.');

  // Send the claimed row, not the earlier read: it is exactly the approved text and picture.
  const image = claimed.imageId ? await loadPicture(workspaceId, claimed.imageId) : undefined;
  const result = image === null
    ? { ok: false as const, error: 'The picture of this post no longer exists. Choose another one.' }
    : await publishToLinkedIn({ accessToken, memberId: connection.externalId, text: buildPostText(claimed), image });
  const [saved] = await db
    .update(posts)
    .set(
      result.ok
        ? { status: 'published', publishMode: 'api_published', publishedAt: new Date(), externalPostId: result.externalPostId, publishedUrl: result.url }
        : { status: 'failed', publishError: result.error },
    )
    .where(wherePost)
    .returning();
  broadcastWorkspaceEvent({
    type: result.ok ? 'post_published' : 'post_failed',
    workspaceId,
    entityId: postId,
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
    .innerJoin(workspaceSubscriptions, eq(workspaceSubscriptions.workspaceId, posts.workspaceId))
    .where(
      and(
        eq(posts.status, 'scheduled'),
        eq(posts.platform, 'LinkedIn'),
        isNotNull(posts.approvedAt),
        gte(socialConnections.expiresAt, now),
        // ISO dates sort as text; isDueForAutoPublish applies the exact time below.
        gte(posts.scheduledFor, new Date(now.getTime() - 3 * 86_400_000).toISOString().slice(0, 10)),
        lte(posts.scheduledFor, new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10)),
      ),
    )
    .orderBy(asc(posts.scheduledFor));

  let published = 0;
  for (const row of rows) {
    if (!isDueForAutoPublish(row.scheduledFor, now.getTime()) || !evaluateEntitlement(row.sub, now).ok) continue;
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
  }
  return published;
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startPostPublisher(): void {
  if (timer) return;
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

export function stopPostPublisher(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
