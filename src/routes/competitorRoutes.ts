import type { Express } from 'express';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { assertNonEmptyString } from '../middleware/validate.ts';
import { addCompetitor, addPage, checkCompetitor, compareOffer, getCompetitors, removeCompetitor, removePage } from '../services/competitorService.ts';
import { listUndecided } from '../services/websiteService.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** Competitors a customer watches, and what changed on their public pages. */
export function registerCompetitorRoutes(app: Express, helpers: RouteHelpers) {
  const base = '/api/customer/competitors';
  const readUrl = (value: unknown) => assertNonEmptyString(value, 'Website address', { maxLen: 300 });
  const changed = (workspaceId: string, entityId: string, summary: string) => broadcastWorkspaceEvent({ type: 'competitor_updated', workspaceId, entityId, summary });

  app.get(
    base,
    workspaceRoute('view', async (_req, res, workspaceId) => {
      const { advice, ...data } = await getCompetitors(workspaceId);
      res.json({ ...data, suggestions: await listUndecided(workspaceId, advice) });
    }),
  );
  app.post(
    base,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const row = await addCompetitor(workspaceId, assertNonEmptyString(req.body.name, 'Name', { maxLen: 80 }), readUrl(req.body.url));
      await helpers.writeAudit(workspaceId, req, 'customer.competitor_added', 'competitor', row.id, `Started watching ${row.name}.`);
      changed(workspaceId, row.id, `Now watching ${row.name}.`);
      res.status(201).json({ id: row.id });
    }, { paid: true }),
  );
  app.delete(
    `${base}/:id`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const row = await removeCompetitor(workspaceId, String(req.params.id));
      await helpers.writeAudit(workspaceId, req, 'customer.competitor_removed', 'competitor', row.id, `Stopped watching ${row.name}.`);
      changed(workspaceId, row.id, `No longer watching ${row.name}.`);
      res.json({ ok: true });
    }),
  );
  app.post(
    `${base}/:id/pages`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const id = String(req.params.id);
      const { name, url } = await addPage(workspaceId, id, readUrl(req.body.url));
      await helpers.writeAudit(workspaceId, req, 'customer.competitor_page_added', 'competitor', id, `Added a page of ${name}: ${url}`);
      changed(workspaceId, id, `A page of ${name} was added.`);
      res.status(201).json({ ok: true });
    }, { paid: true }),
  );
  app.delete(
    `${base}/pages/:pageId`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const page = await removePage(workspaceId, String(req.params.pageId));
      await helpers.writeAudit(workspaceId, req, 'customer.competitor_page_removed', 'competitor', page.competitorId, `Removed the page ${page.url}`);
      changed(workspaceId, page.competitorId, 'A competitor page was removed.');
      res.json({ ok: true });
    }),
  );
  app.post(
    `${base}/:id/check`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const id = String(req.params.id);
      const { name, ...result } = await checkCompetitor(workspaceId, id);
      await helpers.writeAudit(workspaceId, req, 'customer.competitor_checked', 'competitor', id, `Looked at the pages of ${name}.`);
      changed(workspaceId, id, `The pages of ${name} were checked.`);
      res.json(result);
    }, { paid: true }),
  );
  app.post(
    `${base}/:id/compare`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const id = String(req.params.id);
      const { name, comparison } = await compareOffer(workspaceId, id);
      await helpers.writeAudit(workspaceId, req, 'customer.competitor_compared', 'competitor', id, `Compared the own offer with ${name}.`);
      res.json(comparison);
    }, { paid: true }),
  );
}
