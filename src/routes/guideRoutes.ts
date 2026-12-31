import type { Express } from 'express';
import { assertEnumValue } from '../middleware/validate.ts';
import { createFirstPost, setGuideOpen } from '../services/guideService.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

const PLATFORMS = ['LinkedIn', 'Instagram', 'Facebook', 'TikTok', 'X', 'YouTube'] as const;

/** The guided start. Its state comes with the home page; the brand and page steps use the normal routes. */
export function registerGuideRoutes(app: Express, helpers: RouteHelpers) {
  app.put(
    '/api/customer/guide',
    workspaceRoute('settings', async (req, res, workspaceId) => {
      if (typeof req.body.open !== 'boolean') return res.status(400).json({ error: 'Choose open or closed.' });
      await setGuideOpen(workspaceId, req.body.open);
      await helpers.writeAudit(workspaceId, req, req.body.open ? 'customer.guide_opened' : 'customer.guide_closed', 'brand_kit', workspaceId, `${req.body.open ? 'Opened' : 'Closed'} the guided start.`);
      return res.json({ ok: true });
    }),
  );
  app.post(
    '/api/customer/guide/post',
    workspaceRoute('content', async (req, res, workspaceId) => {
      const platform = assertEnumValue(req.body.platform, 'platform', [...PLATFORMS]);
      const result = await createFirstPost(workspaceId, platform);
      await helpers.writeAudit(workspaceId, req, 'customer.first_post_drafted', 'post', result.post.id, `Drafted the first ${platform} post in the guided start.`);
      res.status(201).json(result);
    }, { paid: true }),
  );
}
