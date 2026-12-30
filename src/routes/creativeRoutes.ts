import type { Express, RequestHandler } from 'express';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { assertNonEmptyString, optionalString } from '../middleware/validate.ts';
import { addPicture, deletePicture, findPublicPicture, getCreativeFindings, getPictureResults, getPictures, renamePicture, saveBrandLook, writeSlides } from '../services/creativeService.ts';
import { listUndecided } from '../services/websiteService.ts';
import { isColor, parseDesign } from '../utils/pictures.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** The picture files, for <img> on landing pages, in posts and in the app. */
export function registerPublicPictureRoutes(app: Express, applyRateLimit: (bucket: string, max: number) => RequestHandler) {
  app.get(['/media/:id', '/media/:id/small'], applyRateLimit('public_media', 1200), async (req, res) => {
    try {
      const picture = await findPublicPicture(String(req.params.id), req.path.endsWith('/small'));
      if (!picture) return res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('This picture is not available.');
      return res
        .set({
          'Content-Type': picture.type,
          'Cache-Control': 'public, max-age=86400',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Cross-Origin-Resource-Policy': 'cross-origin', // the page preview runs in a locked frame
          'X-Robots-Tag': 'noindex',
        })
        .send(picture.data);
    } catch (err) {
      console.error('Picture failed', err);
      return res.status(500).type('text/plain').send('Something went wrong. Please try again.');
    }
  });
}

/** Picture library, graphics and the look of a brand. */
export function registerCreativeRoutes(app: Express, helpers: RouteHelpers) {
  const base = '/api/customer/pictures';
  const changed = (workspaceId: string, entityId: string, summary: string) => broadcastWorkspaceEvent({ type: 'picture_updated', workspaceId, entityId, summary });
  const readFile = (value: unknown) => {
    if (typeof value !== 'string' || !value) throw new HttpError(400, 'Choose a picture.');
    return Buffer.from(value, 'base64');
  };
  const readTexts = (b: Record<string, unknown>) => ({ name: assertNonEmptyString(b.name, 'Name', { maxLen: 80 }), alt: optionalString(b.alt, 'Description', { maxLen: 200 }) ?? '' });

  app.get(
    base,
    workspaceRoute('view', async (_req, res, workspaceId) => {
      const [library, results, findings] = await Promise.all([getPictures(workspaceId), getPictureResults(workspaceId), getCreativeFindings(workspaceId)]);
      res.json({ ...library, results, suggestions: await listUndecided(workspaceId, findings) });
    }),
  );
  app.post(
    base,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const { picture, isNew } = await addPicture(workspaceId, { ...readTexts(req.body), data: readFile(req.body.data), small: readFile(req.body.small), design: parseDesign(req.body.design) });
      if (isNew) {
        await helpers.writeAudit(workspaceId, req, 'customer.picture_added', 'picture', picture.id, `Added the picture "${picture.name}".`);
        changed(workspaceId, picture.id, `New picture: ${picture.name}`);
      }
      res.status(isNew ? 201 : 200).json({ picture, isNew });
    }, { paid: true }),
  );
  app.post(
    `${base}/slides`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      res.json(await writeSlides(workspaceId, assertNonEmptyString(req.body.topic, 'Topic', { maxLen: 140 })));
    }, { paid: true }),
  );
  app.patch(
    `${base}/:id`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const picture = await renamePicture(workspaceId, String(req.params.id), readTexts(req.body));
      await helpers.writeAudit(workspaceId, req, 'customer.picture_changed', 'picture', picture.id, `Changed the name or description of the picture "${picture.name}".`);
      changed(workspaceId, picture.id, `Changed: ${picture.name}`);
      res.json({ picture });
    }),
  );
  app.delete(
    `${base}/:id`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const id = String(req.params.id);
      const { name } = await deletePicture(workspaceId, id);
      await helpers.writeAudit(workspaceId, req, 'customer.picture_deleted', 'picture', id, `Deleted the picture "${name}".`);
      changed(workspaceId, id, `Deleted: ${name}`);
      res.json({ ok: true });
    }),
  );
  app.put(
    '/api/customer/brand-look',
    workspaceRoute('settings', async (req, res, workspaceId) => {
      const { logoId, primaryColor, secondaryColor } = req.body;
      if (!isColor(primaryColor) || !isColor(secondaryColor)) throw new HttpError(400, 'Choose both colors.');
      const brandKit = await saveBrandLook(workspaceId, { logoId: typeof logoId === 'string' && logoId ? logoId : null, primaryColor, secondaryColor });
      await helpers.writeAudit(workspaceId, req, 'customer.brand_look_saved', 'brand_kit', brandKit.id, 'Changed the logo or the brand colors.');
      changed(workspaceId, brandKit.id, 'Your brand look was changed.');
      res.json({ brandKit });
    }),
  );
}
