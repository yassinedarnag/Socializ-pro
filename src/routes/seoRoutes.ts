import type { Express } from 'express';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { assertNonEmptyString } from '../middleware/validate.ts';
import { checkWebsite, explainSeo, getSeo, suggestSearchText } from '../services/seoService.ts';
import { listUndecided } from '../services/websiteService.ts';
import { parsePageContent } from '../utils/landingPage.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** Being found in search engines. The texts themselves are part of a landing page and are saved there. */
export function registerSeoRoutes(app: Express, helpers: RouteHelpers) {
  app.get(
    '/api/customer/seo',
    workspaceRoute('view', async (_req, res, workspaceId) => {
      const { advice, ...data } = await getSeo(workspaceId);
      res.json({ ...data, suggestions: await listUndecided(workspaceId, advice) });
    }),
  );
  app.post(
    '/api/customer/seo/site-check',
    workspaceRoute('content', async (req, res, workspaceId) => {
      const { id, result } = await checkWebsite(workspaceId, assertNonEmptyString(req.body.url, 'Website address', { maxLen: 300 }));
      await helpers.writeAudit(workspaceId, req, 'customer.site_checked', 'site_check', id, `Checked ${result.pages.length} pages of ${result.site}.`);
      broadcastWorkspaceEvent({ type: 'seo_updated', workspaceId, entityId: id, summary: `${result.site} was checked.` });
      res.status(201).json({ pages: result.pages.length });
    }, { paid: true }),
  );
  // Nothing is saved here. The editor fills in the fields, and the person checks them.
  app.post(
    '/api/customer/seo/suggest',
    workspaceRoute('content', async (req, res, workspaceId) => {
      res.json(await suggestSearchText(workspaceId, parsePageContent(req.body.content)));
    }, { paid: true }),
  );
  app.post(
    '/api/customer/seo/explain',
    workspaceRoute('results', async (_req, res, workspaceId) => {
      res.json(await explainSeo(workspaceId));
    }, { paid: true }),
  );
}
