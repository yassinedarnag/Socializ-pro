/** AI pictures and videos for customers. A job is a row in the database, so any server can go on with it. */
import crypto from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { and, count, desc, eq, inArray, sql, sum } from 'drizzle-orm';
import sharp from 'sharp';
import { parsePositiveInt } from '../config/env.ts';
import { db } from '../db/index.ts';
import { brandAssets, customerBrandKits, mediaAssets, mediaJobs, workspaces } from '../db/schema.ts';
import { checkVideo, downloadVideo, dropVideo, editPicture, isServerSet, makePicture, makeSpeech, MediaServerError, PICTURE_TIMEOUT_MS, removeBackground, startVideo } from '../lib/mediaServer.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { canMakeReels, REEL_TIMEOUT_MS, renderReel, type SceneFiles } from '../lib/reelRenderer.ts';
import { canTakeVideos, convertVideo, inspectVideo, makePoster, VideoProblem } from '../lib/videoFiles.ts';
import { HttpError } from '../middleware/security.ts';
import { buildMediaPrompt, editSize, isPictureKind, isRefusedPrompt, MADE_KINDS, MAX_UPLOAD_BYTES, MAX_VIDEOS, MAX_WAITING, MEDIA_CREDITS, MEDIA_KINDS, PICTURE_SIZES, VIDEO_SIZES, type MediaKind, type CutoutBackground, type MediaShape, type MediaStyle } from '../utils/mediaPrompts.ts';
import { MAX_PICTURES } from '../utils/pictures.ts';
import { reelCredits, type ReelPlan } from '../utils/reels.ts';
import { recordActivity } from './businessIntelligenceService.ts';
import { addPicture, loadPicture, requirePicture } from './creativeService.ts';
import { readMediaFile, saveMedia } from './mediaStore.ts';
import { deleteMediaAsset } from './videoService.ts';
import { getCustomerPortalOverview, recordWorkspaceUsageDelta } from './saasPlatformService.ts';

type Job = typeof mediaJobs.$inferSelect;
const OPEN = ['queued', 'running'];
const PICTURES = MEDIA_KINDS.filter(isPictureKind) as string[];
const VIDEOS = MEDIA_KINDS.filter((k) => !isPictureKind(k)) as string[];
const MAX_ATTEMPTS = 3;
const VIDEO_LIMIT_MS = 30 * 60_000;
/** Longer than any single step can take, so no second server starts on the same step. */
const TURN_SECONDS = (kind: MediaKind) => (kind === 'reel' ? SPEECH_TIMEOUT_MS + REEL_TIMEOUT_MS : PICTURE_TIMEOUT_MS) / 1000 + 60;
const SPEECH_TIMEOUT_MS = 240_000;
const SORRY = 'The AI server could not make this right now. No credits were used. Please try again later.';
const SORRY_REEL = 'The video could not be made right now. No credits were used. Please try again later.';
const REFUSED_BY_MODEL = 'The AI server did not accept this description. No credits were used. Try other words.';

// The open standard (IPTC) for "made with AI", so other programs and networks can recognise it.
const AI_MARK =
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/></rdf:RDF></x:xmpmeta>';

/** Videos from own pictures are made by this server itself. Everything else needs the server that runs the model. */
export const isKindReady = (kind: MediaKind) => (kind === 'upload' ? canTakeVideos() : kind === 'reel' ? canMakeReels() : isServerSet(kind));
const WHAT: Record<MediaKind, string> = { picture: 'picture', edit: 'picture', cutout: 'picture', video: 'AI video', reel: 'video', upload: 'video' };

const changed = (workspaceId: string, entityId: string, summary = '') => broadcastWorkspaceEvent({ type: 'media_job_updated', workspaceId, entityId, summary });

export async function getMediaJobs(workspaceId: string) {
  const [jobs, { quotas }, [reserved]] = await Promise.all([
    db
      .select({
        id: mediaJobs.id, kind: mediaJobs.kind, prompt: mediaJobs.prompt, style: mediaJobs.style, shape: mediaJobs.shape, seconds: mediaJobs.seconds, status: mediaJobs.status,
        credits: mediaJobs.credits, error: mediaJobs.error, resultId: mediaJobs.resultId, plan: mediaJobs.plan, poster: mediaJobs.poster, startPictureId: mediaJobs.startPictureId, createdAt: mediaJobs.createdAt, startedAt: mediaJobs.startedAt, finishedAt: mediaJobs.finishedAt,
        model: sql<string | null>`coalesce(${brandAssets.aiModel}, ${mediaAssets.model})`, bytes: sql<number | null>`coalesce(${brandAssets.bytes}, ${mediaAssets.fileBytes})`,
        /** A picture can be deleted from the library later. */
        resultExists: sql<boolean>`(${mediaAssets.id} IS NOT NULL OR (${brandAssets.id} IS NOT NULL AND ${brandAssets.deletedAt} IS NULL))`,
      })
      .from(mediaJobs)
      .leftJoin(brandAssets, and(eq(brandAssets.id, mediaJobs.resultId), inArray(mediaJobs.kind, PICTURES)))
      .leftJoin(mediaAssets, and(eq(mediaAssets.id, mediaJobs.resultId), inArray(mediaJobs.kind, VIDEOS)))
      .where(eq(mediaJobs.workspaceId, workspaceId))
      .orderBy(desc(mediaJobs.createdAt))
      .limit(60),
    getCustomerPortalOverview(workspaceId),
    db.select({ credits: sum(mediaJobs.credits) }).from(mediaJobs).where(and(eq(mediaJobs.workspaceId, workspaceId), inArray(mediaJobs.status, OPEN))),
  ]);
  return {
    available: { ...(Object.fromEntries(MEDIA_KINDS.map((kind) => [kind, isKindReady(kind)])) as Record<MediaKind, boolean>), voice: isServerSet('speech') },
    creditsLeft: Math.max(0, quotas.aiCredits.remaining - Number(reserved.credits ?? 0)),
    jobs,
  };
}

export async function addMediaJob(workspaceId: string, input: { kind: MediaKind; prompt: string; style: MediaStyle | CutoutBackground | ''; shape: MediaShape; seconds: number | null; startPictureId: string | null; plan: ReelPlan | null }) {
  const { kind, plan } = input;
  if (!isKindReady(kind)) throw new HttpError(503, 'This is not available yet.');
  if (plan?.voice && !isServerSet('speech')) throw new HttpError(503, 'A voice is not available yet. Choose "No voice".');
  if (isRefusedPrompt(input.prompt)) throw new HttpError(422, 'We cannot make this. Nudity, sexual content, extreme violence and fake pictures of real people are not allowed.');
  await requirePicture(workspaceId, input.startPictureId);
  const { quotas } = await getCustomerPortalOverview(workspaceId);
  for (const scene of plan?.scenes ?? []) {
    await requirePicture(workspaceId, scene.pictureId);
    if (scene.clipId && !(await findVideo(workspaceId, scene.clipId, 'video', 'upload'))) throw new HttpError(404, 'A clip in this video was not found. It may have been deleted.');
  }
  const job = await insertJob(workspaceId, quotas.aiCredits.remaining, { ...input, credits: plan ? reelCredits(plan.voice) : MEDIA_CREDITS[kind] });
  changed(workspaceId, job.id);
  kick();
  return job;
}

/** Checks the limits and writes the job down. */
async function insertJob(workspaceId: string, creditsLeft: number, values: Omit<typeof mediaJobs.$inferInsert, 'id' | 'workspaceId'> & { kind: MediaKind }) {
  const { kind, credits } = values;
  return db.transaction(async (tx) => {
    // One at a time per workspace, so two clicks cannot both use the last credits.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`media:${workspaceId}`}))`);
    const [open] = await tx.select({ n: count(), credits: sum(mediaJobs.credits) }).from(mediaJobs).where(and(eq(mediaJobs.workspaceId, workspaceId), inArray(mediaJobs.status, OPEN)));
    if (open.n >= MAX_WAITING) throw new HttpError(409, `${MAX_WAITING} are already being made. Please wait until one is ready.`);
    const left = creditsLeft - Number(open.credits ?? 0);
    if (credits > 0 && left < credits) throw new HttpError(402, `This needs ${credits} AI credits. You have ${Math.max(0, left)} left this month.`);
    if (isPictureKind(kind)) {
      const [have] = await tx.select({ n: count() }).from(brandAssets).where(and(eq(brandAssets.workspaceId, workspaceId), sql`${brandAssets.deletedAt} IS NULL`));
      if (have.n + open.n >= MAX_PICTURES) throw new HttpError(409, `You can keep up to ${MAX_PICTURES} pictures. Delete some you no longer use.`);
    } else {
      const [have] = await tx.select({ n: count() }).from(mediaJobs).where(and(eq(mediaJobs.workspaceId, workspaceId), inArray(mediaJobs.kind, VIDEOS), inArray(mediaJobs.status, [...OPEN, 'done'])));
      if (have.n >= MAX_VIDEOS) throw new HttpError(409, `You can keep up to ${MAX_VIDEOS} videos. Save the ones you need to your device and delete some here.`);
    }
    const [row] = await tx.insert(mediaJobs).values({ ...values, id: `mj-${crypto.randomBytes(10).toString('hex')}`, workspaceId }).returning();
    return row;
  });
}

/** Stops a job that is not ready, or removes a finished one. A finished picture stays in the library, a video is deleted. */
export async function removeMediaJob(workspaceId: string, id: string) {
  const where = and(eq(mediaJobs.workspaceId, workspaceId), eq(mediaJobs.id, id));
  const gone = new HttpError(404, 'This was not found. It may have been removed already.');
  const [made] = await db.select({ kind: mediaJobs.kind, resultId: mediaJobs.resultId }).from(mediaJobs).where(where);
  if (!made) throw gone;
  let job: Job | undefined;
  if (!isPictureKind(made.kind) && made.resultId) await deleteMediaAsset(workspaceId, made.resultId, async (tx) => ([job] = await tx.delete(mediaJobs).where(where).returning()));
  else [job] = await db.delete(mediaJobs).where(where).returning();
  if (!job) throw gone;
  receiving.get(id)?.abort();
  if (job.remoteId && OPEN.includes(job.status)) void dropVideo(job.remoteId);
  changed(workspaceId, id);
  return job;
}

/** The file number of a finished video of this workspace. */
async function findVideo(workspaceId: string, id: string, ...kinds: MediaKind[]) {
  const [job] = await db.select({ resultId: mediaJobs.resultId }).from(mediaJobs).where(and(eq(mediaJobs.workspaceId, workspaceId), eq(mediaJobs.id, id), inArray(mediaJobs.kind, kinds), eq(mediaJobs.status, 'done')));
  return job?.resultId ?? null;
}

export async function loadMadeVideo(workspaceId: string, id: string) {
  const asset = await findVideo(workspaceId, id, 'video', 'reel', 'upload');
  const file = asset ? await readMediaFile(workspaceId, asset) : null;
  if (!file) throw new HttpError(404, 'This video is not available.');
  return file;
}

// ---- the work in the background ----

/** Takes the next step of one job. SKIP LOCKED: several servers never take the same one. */
async function takeNext(kind: WorkerKind): Promise<Job | undefined> {
  const [job] = await db
    .update(mediaJobs)
    .set({
      status: 'running',
      attempts: sql`${mediaJobs.attempts} + CASE WHEN ${mediaJobs.remoteId} IS NULL THEN 1 ELSE 0 END`,
      startedAt: sql`coalesce(${mediaJobs.startedAt}, now())`,
      nextAt: sql`now() + make_interval(secs => ${TURN_SECONDS(kind)})`,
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
  if (row) changed(job.workspaceId, job.id, `The ${WHAT[job.kind as MediaKind]} could not be made.`);
}

/** Credits are charged here and nowhere else: once, and only for something the customer really got. */
async function finish(job: Job, resultId: string) {
  const [row] = await db.update(mediaJobs).set({ status: 'done', resultId, finishedAt: new Date(), error: null }).where(mine(job)).returning({ id: mediaJobs.id });
  if (!row) return false;
  if (job.kind !== 'upload') await recordWorkspaceUsageDelta(job.workspaceId, { aiCreditsUsed: job.credits, aiCostUsd: null, ...(isPictureKind(job.kind) ? { imagesGenerated: 1 } : { videosGenerated: 1 }) });
  changed(job.workspaceId, job.id, `Your ${WHAT[job.kind as MediaKind]} is ready.`);
  return true;
}

const stillWanted = async (job: Job) => (await db.select({ id: mediaJobs.id }).from(mediaJobs).where(mine(job))).length > 0;
const nameOf = (job: Job) => job.prompt.replace(/\s+/g, ' ').slice(0, 80).trim();

/** A new file, so nothing but the picture itself gets into the library. */
async function storePicture(job: Job, made: Buffer, options: { aiModel?: string; background?: string; transparent?: boolean }) {
  let data: Buffer;
  let small: Buffer;
  try {
    const picture = sharp(made, { limitInputPixels: 4096 * 4096 }).rotate();
    const large = picture.clone().resize(2000, 2000, { fit: 'inside', withoutEnlargement: true });
    if (options.aiModel !== undefined) large.withXmp(AI_MARK);
    const thumb = picture.clone().resize(320, 320, { fit: 'inside', withoutEnlargement: true });
    const background = options.background ?? '#ffffff';
    [data, small] = await Promise.all(
      options.transparent
        ? [large.png({ compressionLevel: 9 }).toBuffer(), thumb.png().toBuffer()]
        : [large.flatten({ background }).jpeg({ quality: 90 }).toBuffer(), thumb.flatten({ background }).jpeg({ quality: 80 }).toBuffer()],
    );
  } catch {
    throw new MediaServerError('The picture could not be read.');
  }
  if (!(await stillWanted(job))) return;
  const words = job.prompt.replace(/\s+/g, ' ');
  const { picture } = await addPicture(job.workspaceId, { name: nameOf(job), alt: job.kind === 'picture' ? words.slice(0, 200).trim() : '', data, small, design: null, aiModel: options.aiModel });
  await finish(job, picture.id);
}

async function workOnPicture(job: Job) {
  const made = await makePicture({ prompt: buildMediaPrompt(job.prompt, job.style, 'picture'), size: PICTURE_SIZES[job.shape as MediaShape] });
  await storePicture(job, made.data, { aiModel: made.model });
}

const GONE = 'The picture was deleted. No credits were used.';

async function workOnEdit(job: Job) {
  const picture = await loadPicture(job.workspaceId, job.startPictureId!);
  if (!picture) return fail(job, GONE);
  const { autoOrient } = await sharp(picture.data).metadata();
  const made = await editPicture({ prompt: job.prompt.replace(/\s+/g, ' ').trim(), size: editSize(autoOrient.width, autoOrient.height), picture });
  await storePicture(job, made.data, { aiModel: made.model });
}

async function workOnCutout(job: Job) {
  const picture = await loadPicture(job.workspaceId, job.startPictureId!);
  if (!picture) return fail(job, GONE);
  const made = await removeBackground(picture);
  const [[source], [kit]] = await Promise.all([
    db.select({ aiModel: brandAssets.aiModel }).from(brandAssets).where(eq(brandAssets.id, job.startPictureId!)),
    db.select({ color: customerBrandKits.secondaryColor }).from(customerBrandKits).where(eq(customerBrandKits.workspaceId, job.workspaceId)),
  ]);
  // Cutting out does not turn a real photo into an AI picture. One that was made with AI stays one.
  await storePicture(job, made.data, { aiModel: source?.aiModel ?? undefined, transparent: job.style === 'transparent', background: job.style === 'brand' ? kit?.color : undefined });
}

/** Stops the work on videos when this server is shut down. */
let stopping = new AbortController();

async function workOnReel(job: Job) {
  const plan = job.plan!;
  const [[brand], deadline] = [
    await db.select({ name: workspaces.name, business: customerBrandKits.businessName, color: customerBrandKits.primaryColor, background: customerBrandKits.secondaryColor, logoId: customerBrandKits.logoId }).from(workspaces).leftJoin(customerBrandKits, eq(customerBrandKits.workspaceId, workspaces.id)).where(eq(workspaces.id, job.workspaceId)),
    Date.now() + SPEECH_TIMEOUT_MS,
  ];
  const scenes: SceneFiles[] = [];
  for (const s of plan.scenes) {
    const picture = s.pictureId ? await loadPicture(job.workspaceId, s.pictureId) : null;
    const clipAsset = s.clipId ? await findVideo(job.workspaceId, s.clipId, 'video', 'upload') : null;
    const clip = clipAsset ? await readMediaFile(job.workspaceId, clipAsset) : null;
    if ((s.pictureId && !picture) || (s.clipId && !clip)) return fail(job, 'A picture or clip of this video was deleted. No credits were used.');
    if (Date.now() > deadline) throw new MediaServerError('The voice took too long.', true);
    const voice = plan.voice && s.speech ? await makeSpeech(s.speech, plan.voice) : null;
    scenes.push({ picture: picture?.data ?? null, clip: clip?.data ?? null, clipFrom: s.clipFrom ?? 0, clipSound: s.clipSound ?? false, text: s.text, speech: s.speech, voice, seconds: s.seconds });
  }
  if (!(await stillWanted(job))) return;
  const logo = brand.logoId && plan.ending ? await loadPicture(job.workspaceId, brand.logoId) : null;
  const { data, seconds } = await renderReel({ scenes, shape: job.shape as MediaShape, look: plan.look, ending: plan.ending, brand: { name: brand.business || brand.name, color: brand.color ?? '#f97316', background: brand.background ?? '#0f172a', logo: logo?.data ?? null } }, stopping.signal);
  if (!(await stillWanted(job))) return;
  await db.update(mediaJobs).set({ seconds: Math.round(seconds) }).where(mine(job));
  await storeVideo(job, data, 'video/mp4', { provider: 'This app (FFmpeg)', model: '' });
}

async function storeVideo(job: Job, data: Buffer, mimeType: string, by: { provider: string; model: string }) {
  await db.update(mediaJobs).set({ poster: await makePoster(data) }).where(mine(job));
  const asset = await saveMedia({ workspaceId: job.workspaceId, title: nameOf(job), mediaType: 'video', ...by, prompt: job.prompt, mimeType }, data);
  if (await finish(job, asset.id)) await recordActivity(db, { workspaceId: job.workspaceId, type: 'video.added', entityType: 'video', entityId: asset.id, properties: { made: job.kind === 'reel' ? 'studio' : job.kind === 'upload' ? 'upload' : 'ai' } });
  else await db.delete(mediaAssets).where(eq(mediaAssets.id, asset.id));
}

type WorkerKind = (typeof MADE_KINDS)[number];
const WORK: Record<WorkerKind, (job: Job) => Promise<unknown>> = { picture: workOnPicture, edit: workOnEdit, cutout: workOnCutout, video: (job) => workOnVideo(job), reel: workOnReel };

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
  await storeVideo(job, data, type, { provider: 'Open-source video server', model: process.env.VIDEO_GEN_MODEL?.trim() ?? '' });
  void dropVideo(job.remoteId);
}

/** Does one step. Returns false when there is nothing to do. */
export async function doMediaStep(kind: WorkerKind): Promise<boolean> {
  if (!isKindReady(kind)) return false;
  const job = await takeNext(kind);
  if (!job) return false;
  if (job.attempts === 1 && !job.remoteId) changed(job.workspaceId, job.id); // "waiting" becomes "being made"
  if (!job.remoteId) inHand.set(job.id, job);
  try {
    await WORK[kind](job);
  } catch (err) {
    if (stopping.signal.aborted && kind === 'reel') return false; // handed over in stopMediaWorker
    if (err instanceof HttpError) {
      await fail(job, `${err.message} No credits were used.`);
      return true;
    }
    console.error('A step of an AI picture or video failed', { jobId: job.id, kind, attempt: job.attempts, message: err instanceof Error ? err.message : String(err) });
    const known = err instanceof MediaServerError;
    // The video server was restarted and forgot the video: ask for it again.
    if (known && err.gone && job.remoteId && job.attempts < MAX_ATTEMPTS) await later(job, 5, { remoteId: null });
    else if (known && err.again && (job.remoteId || job.attempts < MAX_ATTEMPTS)) await later(job, job.remoteId ? 15 : 20 * job.attempts);
    else await fail(job, known && !err.again && !job.remoteId && /^HTTP 4(00|22)/.test(err.message) ? REFUSED_BY_MODEL : kind === 'reel' ? SORRY_REEL : SORRY);
  } finally {
    inHand.delete(job.id);
  }
  return true;
}

// ---- videos that customers upload ----

/** The file is only on the server that receives it, so that server does all the work. */
const receiving = new Map<string, AbortController>();
const converting = new Set<Promise<unknown>>();
const MAX_RECEIVING = 8;
/** Renewed every minute by the server that has the file. */
const UPLOAD_ALIVE = sql<Date>`now() + interval '5 minutes'`;
const AGAIN = 'The server was restarted. Please upload the video again.';
let conversions: Promise<unknown> = Promise.resolve();

/** Takes a file as it arrives. The answer comes when it is complete and really is a video; the rest happens in the background. */
export async function receiveVideo(workspaceId: string, name: string, body: Readable): Promise<{ id: string }> {
  if (!canTakeVideos()) throw new HttpError(503, 'Uploading videos is not available yet.');
  if (receiving.size >= MAX_RECEIVING) throw new HttpError(503, 'Many videos are being uploaded right now. Please try again in a few minutes.');
  const job = await insertJob(workspaceId, 0, { kind: 'upload', prompt: name, style: '', shape: 'square', credits: 0, status: 'running', startedAt: new Date(), nextAt: new Date(Date.now() + 300_000) });
  const stop = new AbortController();
  const signal = AbortSignal.any([stop.signal, stopping.signal]);
  receiving.set(job.id, stop);
  changed(workspaceId, job.id);
  let dir = '';
  const cleanUp = async () => {
    receiving.delete(job.id);
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  };
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), 'upload-'));
    await receiveFile(body, path.join(dir, 'in.video'), signal);
    const facts = await inspectVideo(dir, 'in.video', signal);
    const work = conversions.then(async () => {
      // One at a time: it keeps the processor busy.
      if (!signal.aborted && (await stillWanted(job))) {
        const made = await convertVideo(dir, 'in.video', facts, signal);
        await db.update(mediaJobs).set({ seconds: Math.floor(made.seconds + 0.05), shape: made.shape }).where(mine(job));
        await storeVideo(job, made.data, 'video/mp4', { provider: 'Uploaded', model: '' });
      }
      if (stopping.signal.aborted) await fail(job, AGAIN);
    }).catch(async (err) => {
      if (!stop.signal.aborted && !stopping.signal.aborted) console.error('An uploaded video could not be converted', { jobId: job.id, message: err instanceof Error ? err.message : String(err) });
      await fail(job, stopping.signal.aborted ? AGAIN : err instanceof VideoProblem ? err.message : 'This video could not be read to the end. Try to export it again on your device.');
    }).catch((err) => console.error('The result of an upload could not be saved', err)).finally(cleanUp);
    conversions = work;
    converting.add(work);
    void work.finally(() => converting.delete(work));
    return { id: job.id };
  } catch (err) {
    await cleanUp();
    await db.delete(mediaJobs).where(eq(mediaJobs.id, job.id));
    changed(workspaceId, job.id);
    if (err instanceof VideoProblem) throw new HttpError(400, err.message);
    if (stopping.signal.aborted) throw new HttpError(503, AGAIN);
    if (stop.signal.aborted) throw new HttpError(409, 'The upload was stopped.');
    throw err;
  }
}

async function receiveFile(body: Readable, file: string, signal: AbortSignal) {
  const tooSlow = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => tooSlow.abort(), 60_000);
  };
  let bytes = 0;
  const counted = new Transform({
    transform(chunk: Buffer, _enc, done) {
      alive();
      bytes += chunk.length;
      done(bytes > MAX_UPLOAD_BYTES ? new VideoProblem(`A video can have up to ${MAX_UPLOAD_BYTES / 1_000_000} MB.`) : null, chunk);
    },
  });
  alive();
  try {
    await pipeline(body, counted, createWriteStream(file), { signal: AbortSignal.any([signal, tooSlow.signal]) });
  } catch (err) {
    if (err instanceof VideoProblem || signal.aborted) throw err;
    throw new HttpError(400, 'The video did not arrive completely. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }
  if (bytes === 0) throw new HttpError(400, 'The file is empty.');
}

/** After a crash nobody works on an upload any more. */
async function endLostUploads() {
  try {
    if (receiving.size > 0) await db.update(mediaJobs).set({ nextAt: UPLOAD_ALIVE }).where(and(inArray(mediaJobs.id, [...receiving.keys()]), eq(mediaJobs.status, 'running')));
    await db
      .update(mediaJobs)
      .set({ status: 'failed', error: AGAIN, finishedAt: new Date() })
      .where(and(eq(mediaJobs.kind, 'upload'), eq(mediaJobs.status, 'running'), sql`${mediaJobs.nextAt} < now()`));
  } catch (err) {
    console.error('Lost uploads could not be ended', err);
  }
}

let sweeper: ReturnType<typeof setInterval> | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
const active: Record<WorkerKind, number> = { picture: 0, edit: 0, cutout: 0, video: 0, reel: 0 };

async function work(kind: WorkerKind) {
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
  // A video from own pictures keeps this server's processor busy, so only one at a time here.
  for (const kind of MADE_KINDS) if (isKindReady(kind) && active[kind] < (kind === 'reel' ? 1 : parallel)) void work(kind);
}

export function startMediaWorker(): void {
  if (timer) return;
  stopping = new AbortController();
  timer = setInterval(kick, parsePositiveInt(process.env.MEDIA_INTERVAL_SECONDS, 3, 1, 60) * 1000);
  timer.unref();
  sweeper = setInterval(() => void endLostUploads(), 60_000);
  sweeper.unref();
  void endLostUploads();
}

/** Hands unfinished work over at once, so a new version of the app does not make customers wait. */
export async function stopMediaWorker(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  if (sweeper) clearInterval(sweeper);
  stopping.abort();
  await Promise.allSettled(converting);
  await Promise.all([...inHand.values()].map((job) => later(job, 0, { status: 'queued' }))).catch((err) => console.error('Unfinished AI work could not be handed over', err));
}
