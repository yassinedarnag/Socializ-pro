import type { Express } from 'express';
import { HttpError } from '../middleware/security.ts';
import { assertNonEmptyString } from '../middleware/validate.ts';
import { addMediaJob, getMediaJobs, loadMadeVideo, removeMediaJob } from '../services/mediaJobService.ts';
import { MAX_PROMPT, MEDIA_KINDS, MEDIA_SHAPES, MEDIA_STYLES, VIDEO_SECONDS } from '../utils/mediaPrompts.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

function pick<T>(value: unknown, allowed: readonly T[], what: string): T {
  if (!allowed.includes(value as T)) throw new HttpError(400, `Choose ${what}.`);
  return value as T;
}

/** Pictures and videos that AI makes for customers. */
export function registerMediaJobRoutes(app: Express, helpers: RouteHelpers) {
  const base = '/api/customer/media-jobs';
  app.get(base, workspaceRoute('view', async (_req, res, workspaceId) => res.json(await getMediaJobs(workspaceId))));
  app.post(
    base,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const b = req.body as Record<string, unknown>;
      const kind = pick(b.kind, MEDIA_KINDS, 'a picture or a video');
      const job = await addMediaJob(workspaceId, {
        kind,
        prompt: assertNonEmptyString(b.prompt, 'Description', { maxLen: MAX_PROMPT }),
        style: pick(b.style, MEDIA_STYLES.map((s) => s.id), 'a style'),
        shape: pick(b.shape, MEDIA_SHAPES.map((s) => s.id), 'a shape'),
        seconds: kind === 'video' ? pick(b.seconds, VIDEO_SECONDS, 'a length') : null,
        startPictureId: kind === 'video' && typeof b.startPictureId === 'string' && b.startPictureId ? b.startPictureId : null,
      });
      await helpers.writeAudit(workspaceId, req, `customer.ai_${kind}_requested`, 'media_job', job.id, `Asked AI for a ${kind}: "${String(b.prompt).trim().slice(0, 200)}"`);
      res.status(201).json({ job });
    }, { paid: true }),
  );
  app.delete(
    `${base}/:id`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const job = await removeMediaJob(workspaceId, String(req.params.id));
      const stopped = ['queued', 'running'].includes(job.status);
      await helpers.writeAudit(workspaceId, req, `customer.ai_${job.kind}_${stopped ? 'stopped' : 'removed'}`, 'media_job', job.id, stopped ? `Stopped an AI ${job.kind} before it was ready.` : `Removed an AI ${job.kind} from the list.`);
      res.json({ ok: true });
    }),
  );
  app.get(
    `${base}/:id/file`,
    workspaceRoute('view', async (req, res, workspaceId) => {
      const { type, data } = await loadMadeVideo(workspaceId, String(req.params.id));
      res.set({ 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" }).send(data);
    }),
  );
}
