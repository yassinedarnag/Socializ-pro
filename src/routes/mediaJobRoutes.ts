import type { Express, Response } from 'express';
import { HttpError } from '../middleware/security.ts';
import { assertNonEmptyString } from '../middleware/validate.ts';
import { addMediaJob, getMediaJobs, loadMadeVideo, receiveVideo, removeMediaJob } from '../services/mediaJobService.ts';
import { getVideos, loadVideo } from '../services/videoService.ts';
import { CUTOUT_BACKGROUNDS, MADE_KINDS, MAX_PROMPT, MAX_UPLOAD_BYTES, MEDIA_SHAPES, MEDIA_STYLES, VIDEO_SECONDS } from '../utils/mediaPrompts.ts';
import { readReelPlan } from '../utils/reels.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

function pick<T>(value: unknown, allowed: readonly T[], what: string): T {
  if (!allowed.includes(value as T)) throw new HttpError(400, `Choose ${what}.`);
  return value as T;
}

export const sendFile = (res: Response, { type, data }: { type: string; data: Buffer }) =>
  res.set({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }).send(data);

/** Pictures and videos that are made for customers, by AI models or from their own pictures. */
export function registerMediaJobRoutes(app: Express, helpers: RouteHelpers) {
  const base = '/api/customer/media-jobs';
  app.get(base, workspaceRoute('view', async (_req, res, workspaceId) => res.json(await getMediaJobs(workspaceId))));
  app.post(
    base,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const b = req.body as Record<string, unknown>;
      const kind = pick(b.kind, MADE_KINDS, 'a picture or a video');
      const plan = kind === 'reel' ? readReelPlan(b.plan) : null;
      if (typeof plan === 'string') throw new HttpError(400, plan);
      const pictureId = typeof b.startPictureId === 'string' && b.startPictureId ? b.startPictureId : null;
      if ((kind === 'edit' || kind === 'cutout') && !pictureId) throw new HttpError(400, 'Choose a picture first.');
      const withWords = kind === 'picture' || kind === 'video';
      const prompt = assertNonEmptyString(b.prompt, kind === 'reel' || kind === 'cutout' ? 'Name' : 'Description', { maxLen: kind === 'reel' || kind === 'cutout' ? 80 : MAX_PROMPT });
      const job = await addMediaJob(workspaceId, {
        kind,
        prompt,
        style: withWords ? pick(b.style, MEDIA_STYLES.map((s) => s.id), 'a style') : kind === 'cutout' ? pick(b.style, CUTOUT_BACKGROUNDS.map((c) => c.id), 'a background') : '',
        shape: kind === 'edit' || kind === 'cutout' ? 'square' : pick(b.shape, MEDIA_SHAPES.map((s) => s.id), 'a shape'),
        seconds: kind === 'video' ? pick(b.seconds, VIDEO_SECONDS, 'a length') : null,
        startPictureId: kind === 'picture' || kind === 'reel' ? null : pictureId,
        plan,
      });
      const asked = { picture: 'Asked AI for a picture', edit: 'Asked AI to change a picture', cutout: 'Removed the background of a picture', video: 'Asked AI for a video', reel: 'Made a video from own pictures' }[kind];
      await helpers.writeAudit(workspaceId, req, `customer.media_${kind}_requested`, 'media_job', job.id, `${asked}: "${prompt.slice(0, 200)}"`);
      res.status(201).json({ job });
    }, { paid: true }),
  );
  app.delete(
    `${base}/:id`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const job = await removeMediaJob(workspaceId, String(req.params.id));
      const stopped = ['queued', 'running'].includes(job.status);
      await helpers.writeAudit(workspaceId, req, `customer.media_${job.kind}_${stopped ? 'stopped' : 'removed'}`, 'media_job', job.id, `${stopped ? 'Stopped before it was ready' : 'Removed from the list'}: "${job.prompt.slice(0, 200)}"`);
      res.json({ ok: true });
    }),
  );
  app.get(
    `${base}/:id/file`,
    workspaceRoute('view', async (req, res, workspaceId) => {
      sendFile(res, await loadMadeVideo(workspaceId, String(req.params.id)));
    }),
  );
  // A video from the customer's phone. The body is the file itself.
  app.post(
    '/api/customer/videos',
    workspaceRoute('content', async (req, res, workspaceId) => {
      if (Number(req.headers['content-length']) > MAX_UPLOAD_BYTES) throw new HttpError(413, `A video can have up to ${MAX_UPLOAD_BYTES / 1_000_000} MB.`);
      const name = String(req.query.name ?? '').normalize('NFC').replace(/\.\w{2,5}$/, '').replace(/[\p{Cc}\s_]+/gu, ' ').trim().slice(0, 80) || 'My video';
      const job = await receiveVideo(workspaceId, name, req);
      await helpers.writeAudit(workspaceId, req, 'customer.media_upload_requested', 'media_job', job.id, `Uploaded a video: "${name}"`);
      res.status(201).json({ job });
    }, { paid: true }),
  );
  // Finished videos that can go into a post.
  app.get('/api/customer/videos', workspaceRoute('view', async (_req, res, workspaceId) => res.json({ videos: await getVideos(workspaceId) })));
  app.get('/api/customer/videos/:id/file', workspaceRoute('view', async (req, res, workspaceId) => void sendFile(res, await loadVideo(workspaceId, String(req.params.id)))));
}
