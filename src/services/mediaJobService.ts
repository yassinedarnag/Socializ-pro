/** AI pictures and videos for customers. A job is a row in the database, so any server can go on with it. */
import crypto from 'node:crypto';
import { and, count, desc, eq, inArray, sql, sum } from 'drizzle-orm';
import sharp from 'sharp';
import { parsePositiveInt } from '../config/env.ts';
import { db } from '../db/index.ts';
import { brandAssets, mediaAssets, mediaJobs } from '../db/schema.ts';
import { checkVideo, downloadVideo, dropVideo, isMediaReady, makePicture, MediaServerError, PICTURE_TIMEOUT_MS, startVideo } from '../lib/mediaServer.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { buildMediaPrompt, isRefusedPrompt, MAX_VIDEOS, MAX_WAITING, MEDIA_CREDITS, MEDIA_KINDS, PICTURE_SIZES, VIDEO_SIZES, type MediaKind, type MediaShape, type MediaStyle } from '../utils/mediaPrompts.ts';
import { MAX_PICTURES } from '../utils/pictures.ts';
import { recordActivity } from './businessIntelligenceService.ts';
import { addPicture, loadPicture, requirePicture } from './creativeService.ts';
import { readMediaFile, saveMedia } from './mediaStore.ts';
import { getCustomerPortalOverview, recordWorkspaceUsageDelta } from './saasPlatformService.ts';

type Job = typeof mediaJobs.$inferSelect;
const OPEN = ['queued', 'running'];
const MAX_ATTEMPTS = 3;
const VIDEO_LIMIT_MS = 30 * 60_000;
/** Longer than any single step can take, so no second server starts on the same step. */
const TURN_SECONDS = PICTURE_TIMEOUT_MS / 1000 + 60;
const SORRY = 'The AI server could not make this right now. No credits were used. Please try again later.';
const REFUSED_BY_MODEL = 'The AI server did not accept this description. No credits were used. Try other words.';

// The open standard (IPTC) for "made with AI", so other programs and networks can recognise it.
const AI_MARK =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/></rdf:RDF></x:xmpmeta>';

const changed = (workspaceId: string, entityId: string, summary = '') => broadcastWorkspaceEvent({ type: 'media_job_updated', workspaceId, entityId, summary });

export async function getMediaJobs(workspaceId: string) {
  const [jobs, { quotas }, [reserved]] = await Promise.all([
    db
      .select({
        id: mediaJobs.id, kind: mediaJobs.kind, prompt: mediaJobs.prompt, style: mediaJobs.style, shape: mediaJobs.shape, seconds: mediaJobs.seconds, status: mediaJobs.status,
        credits: mediaJobs.credits, error: mediaJobs.error, resultId: mediaJobs.resultId, createdAt: mediaJobs.createdAt, startedAt: mediaJobs.startedAt, finishedAt: mediaJobs.finishedAt,
        model: sql<string | null>`coalesce(${brandAssets.aiModel}, ${mediaAssets.model})`, bytes: sql<number | null>`coalesce(${brandAssets.bytes}, ${mediaAssets.fileBytes})`,
        /** A picture can be deleted from the library later. */
        resultExists: sql<boolean>`(${mediaAssets.id} IS NOT NULL OR (${brandAssets.id} IS NOT NULL AND ${brandAssets.deletedAt} IS NULL))`,
      })
      .from(mediaJobs)
      .leftJoin(brandAssets, and(eq(brandAssets.id, mediaJobs.resultId), eq(mediaJobs.kind, 'picture')))
      .leftJoin(mediaAssets, and(eq(mediaAssets.id, mediaJobs.resultId), eq(mediaJobs.kind, 'video')))
      .where(eq(mediaJobs.workspaceId, workspaceId))
      .orderBy(desc(mediaJobs.createdAt))
      .limit(60),
    getCustomerPortalOverview(workspaceId),
    db.select({ credits: sum(mediaJobs.credits) }).from(mediaJobs).where(and(eq(mediaJobs.workspaceId, workspaceId), inArray(mediaJobs.status, OPEN))),
  ]);
  return {
    available: { picture: isMediaReady('picture'), video: isMediaReady('video') },
    creditsLeft: Math.max(0, quotas.aiCredits.remaining - Number(reserved.credits ?? 0)),
    jobs,
  };
}

export async function addMediaJob(workspaceId: string, input: { kind: MediaKind; prompt: string; style: MediaStyle; shape: MediaShape; seconds: number | null; startPictureId: string | null }) {
  const { kind } = input;
  if (!isMediaReady(kind)) throw new HttpError(503, `AI ${kind}s are not available yet.`);
  if (isRefusedPrompt(input.prompt)) throw new HttpError(422, 'We cannot make this. Nudity, sexual content, extreme violence and fake pictures of real people are not allowed.');
  await requirePicture(workspaceId, input.startPictureId);
  const { quotas } = await getCustomerPortalOverview(workspaceId);
  const credits = MEDIA_CREDITS[kind];
  const job = await db.transaction(async (tx) => {
    // One at a time per workspace, so two clicks cannot both use the last credits.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`media:${workspaceId}`}))`);
    const [open] = await tx.select({ n: count(), credits: sum(mediaJobs.credits) }).from(mediaJobs).where(and(eq(mediaJobs.workspaceId, workspaceId), inArray(mediaJobs.status, OPEN)));
    if (open.n >= MAX_WAITING) throw new HttpError(409, `${MAX_WAITING} are already being made. Please wait until one is ready.`);
    const left = quotas.aiCredits.remaining - Number(open.credits ?? 0);
    if (left < credits) throw new HttpError(402, `This needs ${credits} AI credits. You have ${Math.max(0, left)} left this month.`);
    if (kind === 'picture') {
      const [have] = await tx.select({ n: count() }).from(brandAssets).where(and(eq(brandAssets.workspaceId, workspaceId), sql`${brandAssets.deletedAt} IS NULL`));
      if (have.n + open.n >= MAX_PICTURES) throw new HttpError(409, `You can keep up to ${MAX_PICTURES} pictures. Delete some you no longer use.`);
    } else {
      const [have] = await tx.select({ n: count() }).from(mediaJobs).where(and(eq(mediaJobs.workspaceId, workspaceId), eq(mediaJobs.kind, 'video'), inArray(mediaJobs.status, [...OPEN, 'done'])));
      if (have.n >= MAX_VIDEOS) throw new HttpError(409, `You can keep up to ${MAX_VIDEOS} videos. Save the ones you need to your device and delete some here.`);
    }
    const [row] = await tx.insert(mediaJobs).values({ ...input, id: `mj-${crypto.randomBytes(10).toString('hex')}`, workspaceId, credits }).returning({ id: mediaJobs.id });
    return row;
  });
  changed(workspaceId, job.id);
  kick();
  return job;
}

/** Stops a job that is not ready, or removes a finished one. A finished picture stays in the library, a video is deleted. */
export async function removeMediaJob(workspaceId: string, id: string) {
  const [job] = await db.delete(mediaJobs).where(and(eq(mediaJobs.workspaceId, workspaceId), eq(mediaJobs.id, id))).returning();
  if (!job) throw new HttpError(404, 'This was not found. It may have been removed already.');
  if (job.kind === 'video' && job.resultId) await db.delete(mediaAssets).where(and(eq(mediaAssets.workspaceId, workspaceId), eq(mediaAssets.id, job.resultId)));
  if (job.remoteId && OPEN.includes(job.status)) void dropVideo(job.remoteId);
  changed(workspaceId, id);
  return job;
}

export async function loadMadeVideo(workspaceId: string, id: string) {
  const [job] = await db.select({ resultId: mediaJobs.resultId }).from(mediaJobs).where(and(eq(mediaJobs.workspaceId, workspaceId), eq(mediaJobs.id, id), eq(mediaJobs.kind, 'video'), eq(mediaJobs.status, 'done')));
  const file = job?.resultId ? await readMediaFile(workspaceId, job.resultId) : null;
  if (!file) throw new HttpError(404, 'This video is not available.');
  return file;
}

// ---- the work in the background ----

/** Takes the next step of one job. SKIP LOCKED: several servers never take the same one. */
async function takeNext(kind: MediaKind): Promise<Job | undefined> {
  const [job] = await db
    .update(mediaJobs)
    .set({
      status: 'running',
      attempts: sql`${mediaJobs.attempts} + CASE WHEN ${mediaJobs.remoteId} IS NULL THEN 1 ELSE 0 END`,
      startedAt: sql`coalesce(${mediaJobs.startedAt}, now())`,
      nextAt: sql`now() + make_interval(secs => ${TURN_SECONDS})`,
    })
    .where(
      eq(mediaJobs.id, sql`(SELECT j.id FROM media_jobs j WHERE j.kind = ${kind} AND j.status IN ('queued', 'running') AND j.next_at <= now() ORDER BY (j.remote_id IS NULL), j.next_at LIMIT 1 FOR UPDATE SKIP LOCKED)`),
    )
    .returning();
  return job;
}

/** Only the server whose turn it still is may write. Each new try has a new number. */
const mine = (job: Job) => and(eq(mediaJobs.id, job.id), eq(mediaJobs.status, 'running'), eq(mediaJobs.attempts, job.attempts));
/** Steps going on in this server that start from zero if it stops. */
const inHand = new Map<string, Job>();
const later = (job: Job, seconds: number, patch: Partial<Job> = {}) => db.update(mediaJobs).set({ ...patch, nextAt: sql`now() + make_interval(secs => ${seconds})` as unknown as Date }).where(mine(job));

async function fail(job: Job, error: string) {
  const [row] = await db.update(mediaJobs).set({ status: 'failed', error, finishedAt: new Date() }).where(mine(job)).returning({ id: mediaJobs.id });
  if (row) changed(job.workspaceId, job.id, `The AI ${job.kind} could not be made.`);
}

/** Credits are charged here and nowhere else: once, and only for something the customer really got. */
async function finish(job: Job, resultId: string) {
  const [row] = await db.update(mediaJobs).set({ status: 'done', resultId, finishedAt: new Date(), error: null }).where(mine(job)).returning({ id: mediaJobs.id });
  if (!row) return false;
  await recordWorkspaceUsageDelta(job.workspaceId, { aiCreditsUsed: job.credits, aiCostUsd: null, ...(job.kind === 'picture' ? { imagesGenerated: 1 } : { videosGenerated: 1 }) });
  changed(job.workspaceId, job.id, `Your AI ${job.kind} is ready.`);
  return true;
}

const stillWanted = async (job: Job) => (await db.select({ id: mediaJobs.id }).from(mediaJobs).where(mine(job))).length > 0;
const nameOf = (job: Job) => job.prompt.replace(/\s+/g, ' ').slice(0, 80).trim();

async function workOnPicture(job: Job) {
  const made = await makePicture({ prompt: buildMediaPrompt(job.prompt, job.style, 'picture'), size: PICTURE_SIZES[job.shape as MediaShape] });
  let data: Buffer;
  let small: Buffer;
  try {
    // Made new here, so nothing but the picture itself gets into the library.
    const picture = sharp(made.data, { limitInputPixels: 4096 * 4096 }).rotate().flatten({ background: '#ffffff' });
    [data, small] = await Promise.all([
      picture.clone().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true }).withXmp(AI_MARK).jpeg({ quality: 90 }).toBuffer(),
      picture.clone().resize(320, 320, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer(),
    ]);
  } catch {
    throw new MediaServerError('The picture could not be read.');
  }
  if (!(await stillWanted(job))) return;
  const { picture } = await addPicture(job.workspaceId, { name: nameOf(job), alt: job.prompt.replace(/\s+/g, ' ').slice(0, 200).trim(), data, small, design: null, aiModel: made.model });
  await finish(job, picture.id);
}

async function workOnVideo(job: Job) {
  if (!job.remoteId) {
    const picture = job.startPictureId ? await loadPicture(job.workspaceId, job.startPictureId) : undefined;
    if (picture === null) return fail(job, 'The picture to start from was deleted. No credits were used.');
    const { id } = await startVideo({ prompt: buildMediaPrompt(job.prompt, job.style, 'video'), size: VIDEO_SIZES[job.shape as MediaShape], seconds: job.seconds ?? 5, picture });
    const saved = await later(job, 5, { remoteId: id }).returning({ id: mediaJobs.id });
    if (saved.length === 0) await dropVideo(id); // stopped by the customer in the meantime
    return;
  }
  if (Date.now() - job.startedAt!.getTime() > VIDEO_LIMIT_MS) {
    await dropVideo(job.remoteId);
    return fail(job, 'The video took too long. No credits were used. Please try again later.');
  }
  const state = await checkVideo(job.remoteId);
  if (state.status === 'working') return void (await later(job, 5));
  if (state.status === 'failed') {
    console.error('The video server failed', { jobId: job.id, reason: state.reason });
    return fail(job, SORRY);
  }
  const { data, type } = await downloadVideo(job.remoteId);
  if (!(await stillWanted(job))) return;
  const model = process.env.VIDEO_GEN_MODEL?.trim() ?? '';
  const asset = await saveMedia({ workspaceId: job.workspaceId, title: nameOf(job), mediaType: 'video', provider: 'Open-source video server', model, prompt: job.prompt, mimeType: type }, data);
  if (await finish(job, asset.id)) await recordActivity(db, { workspaceId: job.workspaceId, type: 'video.added', entityType: 'video', entityId: asset.id, properties: { made: 'ai' } });
  else await db.delete(mediaAssets).where(eq(mediaAssets.id, asset.id));
  void dropVideo(job.remoteId);
}

/** Does one step. Returns false when there is nothing to do. */
export async function doMediaStep(kind: MediaKind): Promise<boolean> {
  if (!isMediaReady(kind)) return false;
  const job = await takeNext(kind);
  if (!job) return false;
  if (job.attempts === 1 && !job.remoteId) changed(job.workspaceId, job.id); // "waiting" becomes "being made"
  if (!job.remoteId) inHand.set(job.id, job);
  try {
    await (kind === 'picture' ? workOnPicture(job) : workOnVideo(job));
  } catch (err) {
    if (err instanceof HttpError) {
      await fail(job, `${err.message} No credits were used.`);
      return true;
    }
    console.error('A step of an AI picture or video failed', { jobId: job.id, kind, attempt: job.attempts, message: err instanceof Error ? err.message : String(err) });
    const known = err instanceof MediaServerError;
    // The video server was restarted and forgot the video: ask for it again.
    if (known && err.gone && job.remoteId && job.attempts < MAX_ATTEMPTS) await later(job, 5, { remoteId: null });
    else if (known && err.again && (job.remoteId || job.attempts < MAX_ATTEMPTS)) await later(job, job.remoteId ? 15 : 20 * job.attempts);
    else await fail(job, known && !err.again && !job.remoteId && /^HTTP 4(00|22)/.test(err.message) ? REFUSED_BY_MODEL : SORRY);
  } finally {
    inHand.delete(job.id);
  }
  return true;
}

let timer: ReturnType<typeof setInterval> | null = null;
const active: Record<MediaKind, number> = { picture: 0, video: 0 };

async function work(kind: MediaKind) {
  active[kind] += 1;
  try {
    while (timer && (await doMediaStep(kind)));
  } catch (err) {
    console.error('The worker for AI pictures and videos failed; it tries again', err);
  } finally {
    active[kind] -= 1;
  }
}

function kick() {
  if (!timer) return;
  const parallel = parsePositiveInt(process.env.MEDIA_PARALLEL, 2, 1, 16);
  for (const kind of MEDIA_KINDS) if (isMediaReady(kind) && active[kind] < parallel) void work(kind);
}

export function startMediaWorker(): void {
  if (timer) return;
  timer = setInterval(kick, parsePositiveInt(process.env.MEDIA_INTERVAL_SECONDS, 3, 1, 60) * 1000);
  timer.unref();
}

/** Hands unfinished work over at once, so a new version of the app does not make customers wait. */
export async function stopMediaWorker(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  await Promise.all([...inHand.values()].map((job) => later(job, 0, { status: 'queued' }))).catch((err) => console.error('Unfinished AI work could not be handed over', err));
}
