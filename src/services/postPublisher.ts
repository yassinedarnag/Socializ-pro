import { and, asc, eq, gte, inArray, isNotNull, lt, lte, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { db } from '../db/index.ts';
import { payerColumn } from './saasPlatformService.ts';
import { brandAssets, mediaAssets, posts, socialConnections, workspaces, workspaceSubscriptions } from '../db/schema.ts';
import { getPublicAppUrl, parsePositiveInt } from '../config/env.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { decryptToken, readTicket, signTicket } from '../lib/socialTokens.ts';
import { HttpError } from '../middleware/security.ts';
import { buildPostText, rulesOf } from '../utils/postPreview.ts';
import { evaluateEntitlement } from '../utils/saasGrowthEngine.ts';
import { AUTO_NETWORKS, connectionKey, isAutoNetwork, type AutoNetwork } from '../utils/socialAccounts.ts';
import { loadPicture } from './creativeService.ts';
import { isLinkedInConfigured, publishToLinkedIn, type PostMedia, type PublishResult } from './linkedin.ts';
import { readMediaFile } from './mediaStore.ts';
import { isMetaConfigured, publishToFacebook, publishToInstagram } from './meta.ts';
import { clearOldSignIns, markMetaExpired } from './metaAccounts.ts';
import { requireVideo } from './videoService.ts';

const DEFAULT_PUBLISH_HOUR_UTC = 9;
/** Older approved posts wait for a manual "Publish now", so reconnecting never releases a backlog. */
const MAX_LATE_MS = 48 * 3_600_000;
const STUCK_MS = 10 * 60_000;

const isSetUp = (network: AutoNetwork) => (network === 'LinkedIn' ? isLinkedInConfigured() : isMetaConfigured());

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
 * A video takes minutes, and Instagram prepares every post first, so with `inBackground` the answer comes as soon as the work has begun.
 */
export async function publishPost(workspaceId: string, postId: string, { inBackground = false } = {}) {
  const wherePost = and(eq(posts.id, postId), eq(posts.workspaceId, workspaceId));
  const [post] = await db.select().from(posts).where(wherePost).limit(1);
  if (!post) throw new HttpError(404, 'Post not found.');
  const network = post.platform;
  if (!isAutoNetwork(network)) throw new HttpError(400, `${network} posts cannot be published automatically. Copy this one to post it yourself.`);
  if (!post.approvedAt || !['scheduled', 'failed'].includes(post.status)) throw new HttpError(409, 'Approve this post before publishing it.');
  const { max } = rulesOf(network);
  if (buildPostText(post).length > max) throw new HttpError(400, `${network} posts can have at most ${max} characters.`);

  const [connection] = await db
    .select()
    .from(socialConnections)
    .where(and(eq(socialConnections.workspaceId, workspaceId), eq(socialConnections.platform, connectionKey(network))))
    .limit(1);
  if (!connection) throw new HttpError(409, `Connect ${network} before publishing.`);
  if (!isSetUp(network)) throw new HttpError(503, `${network} publishing is not set up on this server yet.`);
  if (connection.expiresAt.getTime() <= Date.now()) throw new HttpError(409, `${network} access has expired. Reconnect ${network}, then try again.`);
  if (post.videoId) await checkVideo(workspaceId, post.videoId, network);
  if (network === 'Instagram') await checkForInstagram(workspaceId, post);
  const accessToken = decryptToken(connection.accessTokenEnc, workspaceId);

  const [claimed] = await db
    .update(posts)
    .set({ status: 'publishing', publishStartedAt: new Date(), publishError: null })
    .where(and(wherePost, inArray(posts.status, ['scheduled', 'failed']), isNotNull(posts.approvedAt)))
    .returning();
  if (!claimed) throw new HttpError(409, 'This post is already being published.');

  const work = send(claimed, { network, accessToken, accountId: connection.externalId });
  onTheWay.add(work);
  void work.catch((err) => console.error('The result of publishing could not be saved', { postId, err })).finally(() => onTheWay.delete(work));
  return inBackground && (claimed.videoId || network === 'Instagram') ? claimed : work;
}

/** Posts being handed to a network by this server. */
const onTheWay = new Set<Promise<unknown>>();
let stopping = new AbortController();

async function checkVideo(workspaceId: string, videoId: string, network: AutoNetwork) {
  await requireVideo(workspaceId, videoId);
  const [video] = await db.select({ type: mediaAssets.mimeType, bytes: mediaAssets.fileBytes }).from(mediaAssets).where(eq(mediaAssets.id, videoId));
  if (video?.type !== 'video/mp4') throw new HttpError(400, `${network} takes only MP4 videos. Use this clip as a scene under “Make a video”, and choose the new video.`);
  if (network === 'LinkedIn' && (video.bytes ?? 0) < 75_000) throw new HttpError(400, 'This video is too small for LinkedIn. Make it a little longer, or add a picture to it.');
}

/** Said before anything is sent, because Instagram only answers with a code. */
async function checkForInstagram(workspaceId: string, post: typeof posts.$inferSelect) {
  if (!post.imageId && !post.videoId) throw new HttpError(400, 'Instagram needs a picture or a video with the post. Add one and approve the post again.');
  if ((buildPostText(post).match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0) > 30) throw new HttpError(400, 'Instagram allows at most 30 hashtags.');
  if (!post.imageId) return;
  const [picture] = await db.select({ width: brandAssets.width, height: brandAssets.height }).from(brandAssets).where(and(eq(brandAssets.id, post.imageId), eq(brandAssets.workspaceId, workspaceId)));
  const ratio = picture?.width && picture.height ? picture.width / picture.height : null;
  if (ratio !== null && (ratio < 0.795 || ratio > 1.915)) throw new HttpError(400, `This picture is too ${ratio < 1 ? 'tall' : 'wide'} for an Instagram post. Use one between 4:5 and 1.91:1, for example a square one.`);
}

/** Instagram and Facebook get a JPEG: Instagram takes nothing else. */
const toJpeg = async (data: Buffer): Promise<PostMedia> => ({
  kind: 'IMAGE',
  type: 'image/jpeg',
  data: await sharp(data, { limitInputPixels: 8192 * 8192 }).rotate().flatten({ background: '#ffffff' }).resize(2048, 2048, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90 }).toBuffer(),
});

const FILE_MS = 20 * 60_000;
/** Instagram fetches the file of a post itself. The address works only while that post is being published. */
export async function loadFileForInstagram(ticket: string): Promise<{ type: string; data: Buffer } | null> {
  const id = isMetaConfigured() ? readTicket('post-file', ticket)?.postId : undefined;
  if (!id) return null;
  const [post] = await db.select().from(posts).where(and(eq(posts.id, id), eq(posts.status, 'publishing'), eq(posts.platform, 'Instagram')));
  const media = post && (await findMedia(post));
  if (!media) return null;
  return media.kind === 'IMAGE' ? toJpeg(media.data) : media;
}

async function findMedia(post: typeof posts.$inferSelect): Promise<PostMedia | null | undefined> {
  if (post.videoId) {
    const file = await readMediaFile(post.workspaceId, post.videoId);
    return file && { kind: 'VIDEO', ...file };
  }
  if (!post.imageId) return undefined;
  const picture = await loadPicture(post.workspaceId, post.imageId);
  return picture && { kind: 'IMAGE', ...picture };
}

/** `post` is the claimed row, not an earlier read: exactly the approved text, picture and video. */
async function send(post: typeof posts.$inferSelect, to: { network: AutoNetwork; accessToken: string; accountId: string }) {
  const { network, accessToken, accountId } = to;
  const [text, signal] = [buildPostText(post), stopping.signal];
  let result: PublishResult;
  try {
    const media = await findMedia(post);
    if (media === null) result = { ok: false, error: `The ${post.videoId ? 'video' : 'picture'} of this post no longer exists. Choose another one.` };
    else if (network === 'LinkedIn') result = await publishToLinkedIn({ accessToken, memberId: accountId, text, media, signal });
    else if (network === 'Facebook') result = await publishToFacebook({ token: accessToken, pageId: accountId, text, media: media?.kind === 'IMAGE' ? await toJpeg(media.data) : media, signal });
    else result = await publishToInstagram({ token: accessToken, accountId, text, media: { kind: media!.kind, url: `${getPublicAppUrl()}/post-file/${signTicket('post-file', { postId: post.id }, FILE_MS)}` }, signal });
  } catch (err) {
    // Each network answers for everything after the post is sent, so nothing is live here.
    console.error('Publishing failed', { postId: post.id, message: err instanceof Error ? err.message : err });
    result = { ok: false, error: 'Publishing failed, and nothing was posted. Please try again.' };
  }
  if (!result.ok && result.expired) await markMetaExpired(post.workspaceId);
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
    summary: result.ok ? `Published to ${network}.` : result.error,
  });
  return saved;
}

export async function publishDuePosts(now = new Date()): Promise<number> {
  await db
    .update(posts)
    .set({ status: 'failed', publishError: sql`'Publishing was interrupted. The post may be live: check ' || ${posts.platform} || ' before trying again.'` })
    .where(and(eq(posts.status, 'publishing'), lt(posts.publishStartedAt, new Date(now.getTime() - STUCK_MS))));
  await clearOldSignIns();
  const networks = AUTO_NETWORKS.filter(isSetUp);
  if (networks.length === 0) return 0;

  const rows = await db
    .select({ id: posts.id, workspaceId: posts.workspaceId, platform: posts.platform, scheduledFor: posts.scheduledFor, connectedAt: socialConnections.createdAt, sub: workspaceSubscriptions })
    .from(posts)
    .innerJoin(socialConnections, and(eq(socialConnections.workspaceId, posts.workspaceId), eq(socialConnections.platform, sql`lower(${posts.platform})`)))
    .innerJoin(workspaces, eq(workspaces.id, posts.workspaceId))
    .innerJoin(workspaceSubscriptions, eq(workspaceSubscriptions.workspaceId, payerColumn))
    .where(
      and(
        eq(posts.status, 'scheduled'),
        inArray(posts.platform, networks),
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
  // Until Facebook and Instagram were connected people posted there by hand, so what was due before that may be out already.
  const byHandBefore = (row: (typeof rows)[number]) => row.platform !== 'LinkedIn' && publishDueAt(row.scheduledFor)! < row.connectedAt;
  const due = rows.filter((row) => isDueForAutoPublish(row.scheduledFor, now.getTime()) && !byHandBefore(row) && evaluateEntitlement(row.sub, now).ok);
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
