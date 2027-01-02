/** Finished videos of a workspace, for posts. */
import { and, desc, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { mediaAssets, mediaFiles, mediaJobs, posts } from '../db/schema.ts';
import { HttpError } from '../middleware/security.ts';
import { readMediaFile } from './mediaStore.ts';

const VIDEO_ID_RE = /^med-[0-9a-f]{12}$/;
/** The shortest that LinkedIn, Instagram and TikTok accept. */
export const MIN_VIDEO_SECONDS = 3;

const finished = (workspaceId: string) =>
  and(eq(mediaJobs.workspaceId, workspaceId), eq(mediaJobs.status, 'done'), inArray(mediaJobs.kind, ['video', 'reel', 'upload']), eq(mediaAssets.workspaceId, workspaceId), isNotNull(mediaAssets.fileBytes));

export async function getVideos(workspaceId: string) {
  const rows = await db
    .select({ id: mediaAssets.id, name: mediaJobs.prompt, kind: mediaJobs.kind, shape: mediaJobs.shape, seconds: mediaJobs.seconds, bytes: mediaAssets.fileBytes, type: mediaAssets.mimeType, jobId: mediaJobs.id, poster: mediaJobs.poster, plan: mediaJobs.plan, startPictureId: mediaJobs.startPictureId, createdAt: mediaJobs.createdAt })
    .from(mediaJobs)
    .innerJoin(mediaAssets, eq(mediaAssets.id, mediaJobs.resultId))
    .where(finished(workspaceId))
    .orderBy(desc(mediaJobs.createdAt));
  const uploads = new Set(rows.filter((r) => r.kind === 'upload').map((r) => r.jobId));
  return rows.map(({ plan, startPictureId, kind, ...v }) => ({
    ...v,
    posterId: plan?.scenes.find((s) => s.pictureId)?.pictureId ?? startPictureId,
    /** An AI clip or an AI voice is in it. Pictures in it may be made with AI as well. */
    ai: kind === 'video' || Boolean(plan?.voice || plan?.scenes.some((s) => s.clipId && !uploads.has(s.clipId))),
  }));
}

export async function requireVideo(workspaceId: string, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const [row] = VIDEO_ID_RE.test(id)
    ? await db.select({ seconds: mediaJobs.seconds }).from(mediaJobs).innerJoin(mediaAssets, eq(mediaAssets.id, mediaJobs.resultId)).where(and(finished(workspaceId), eq(mediaAssets.id, id)))
    : [];
  if (!row) throw new HttpError(404, 'That video was not found. It may have been deleted.');
  if (row.seconds !== null && row.seconds < MIN_VIDEO_SECONDS) throw new HttpError(400, `A video in a post needs at least ${MIN_VIDEO_SECONDS} seconds.`);
}

/** Only files that customers made or may see: a finished video, or one that a post still shows. */
export async function loadVideo(workspaceId: string, id: string) {
  await requireVideo(workspaceId, id);
  const file = await readMediaFile(workspaceId, id);
  if (!file) throw new HttpError(404, 'This video is not available.');
  return file;
}

/** For the private approval link: only the video of a post that is on the board right now. */
export async function loadBoardVideo(workspaceId: string, postId: string) {
  const [post] = await db.select({ videoId: posts.videoId }).from(posts).where(and(eq(posts.workspaceId, workspaceId), eq(posts.id, postId), inArray(posts.status, ['draft', 'pending_review', 'scheduled'])));
  const file = post?.videoId ? await readMediaFile(workspaceId, post.videoId) : null;
  if (!file) throw new HttpError(404, 'This video is not available.');
  return file;
}

/**
 * Deletes a file for good, unless a post still needs it. A published post keeps an empty row, so it still
 * counts as one with a video. `also` runs in the same step.
 */
export async function deleteMediaAsset(workspaceId: string, id: string, also?: (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => Promise<unknown>) {
  await db.transaction(async (tx) => {
    // The lock makes a post that is being saved with this video wait.
    await tx.select({ id: mediaAssets.id }).from(mediaAssets).where(and(eq(mediaAssets.workspaceId, workspaceId), eq(mediaAssets.id, id))).for('update');
    const [waiting] = await tx.select({ platform: posts.platform, on: posts.scheduledFor }).from(posts).where(and(eq(posts.workspaceId, workspaceId), eq(posts.videoId, id), ne(posts.status, 'published'))).limit(1);
    if (waiting) throw new HttpError(409, `This video is in your ${waiting.platform} post${waiting.on ? ` for ${waiting.on.slice(0, 10)}` : ''}. Remove it there first.`);
    const mine = and(eq(mediaAssets.workspaceId, workspaceId), eq(mediaAssets.id, id));
    const [history] = await tx.select({ id: posts.id }).from(posts).where(and(eq(posts.workspaceId, workspaceId), eq(posts.videoId, id))).limit(1);
    if (history) {
      const [row] = await tx.update(mediaAssets).set({ title: '', prompt: '', contentUrl: '', fileBytes: null }).where(mine).returning({ id: mediaAssets.id });
      if (row) await tx.delete(mediaFiles).where(eq(mediaFiles.assetId, row.id));
    } else await tx.delete(mediaAssets).where(mine);
    await also?.(tx);
  });
}
