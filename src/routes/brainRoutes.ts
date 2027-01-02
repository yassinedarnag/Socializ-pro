import type { Express } from 'express';
import { roleCan } from '../config/customerRoles.ts';
import { HttpError } from '../middleware/security.ts';
import { assertNonEmptyString } from '../middleware/validate.ts';
import { checkBrandNow, fixOldPrices, getBrandWatch, unwatchPage, watchPage } from '../services/brandWatchService.ts';
import { listStarts, retryCalendar, startCalendar } from '../services/calendarStartService.ts';
import { getLearning, learnNow, setLearning, undoVersion } from '../services/learningService.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** What AI knows about one business, what it learned from its results, and a month of posts at once. */
export function registerBrainRoutes(app: Express, helpers: RouteHelpers) {
  const watch = '/api/customer/brand-watch';
  app.get(watch, workspaceRoute('view', async (_req, res, workspaceId) => res.json(await getBrandWatch(workspaceId))));
  app.post(`${watch}/pages`, workspaceRoute('settings', async (req, res, workspaceId) => {
    const url = await watchPage(workspaceId, assertNonEmptyString(req.body.url, 'Web address', { maxLen: 500 }));
    await helpers.writeAudit(workspaceId, req, 'customer.brand_page_added', 'brand_page', workspaceId, `Watches ${url} for new prices and offers.`);
    res.status(201).json(await getBrandWatch(workspaceId));
  }, { paid: true }));
  app.delete(`${watch}/pages/:id`, workspaceRoute('settings', async (req, res, workspaceId) => {
    const url = await unwatchPage(workspaceId, String(req.params.id));
    await helpers.writeAudit(workspaceId, req, 'customer.brand_page_removed', 'brand_page', workspaceId, `No longer watches ${url}.`);
    res.json(await getBrandWatch(workspaceId));
  }));
  app.post(`${watch}/check`, workspaceRoute('content', async (_req, res, workspaceId) => {
    const result = await checkBrandNow(workspaceId);
    res.json({ ...result, data: await getBrandWatch(workspaceId) });
  }, { paid: true }));
  app.post(`${watch}/fix`, workspaceRoute('content', async (req, res, workspaceId) => {
    const result = await fixOldPrices(workspaceId);
    await helpers.writeAudit(workspaceId, req, 'customer.old_prices_fixed', 'post', workspaceId, `Put new prices into ${result.fixed} post(s). Approved ones have to be approved again.`);
    res.json({ ...result, data: await getBrandWatch(workspaceId) });
  }));

  const learn = '/api/customer/learning';
  app.get(learn, workspaceRoute('view', async (_req, res, workspaceId, role) => res.json(await getLearning(workspaceId, roleCan(role, 'business')))));
  app.put(learn, workspaceRoute('settings', async (req, res, workspaceId) => {
    await setLearning(workspaceId, req.body.on === true);
    await helpers.writeAudit(workspaceId, req, 'customer.learning', 'autopilot', workspaceId, `Improving drafts after results every week: ${req.body.on === true ? 'on' : 'off'}.`);
    res.json({ ok: true });
  }, { paid: true }));
  app.post(`${learn}/run`, workspaceRoute('content', async (req, res, workspaceId) => {
    const result = await learnNow(workspaceId);
    if (result.changed > 0) await helpers.writeAudit(workspaceId, req, 'customer.drafts_improved', 'post', workspaceId, `AI improved ${result.changed} draft(s) after what worked.`);
    res.json(result);
  }, { paid: true }));
  app.post(`${learn}/:id/undo`, workspaceRoute('content', async (req, res, workspaceId) => {
    await undoVersion(workspaceId, { id: String(req.params.id) });
    res.json({ ok: true });
  }));

  // ---- a month of posts for the business itself ----
  const month = '/api/customer/month';
  app.get(month, workspaceRoute('content', async (_req, res, workspaceId) => res.json({ starts: (await listStarts(workspaceId)).filter((s) => s.clientId === workspaceId).slice(0, 1) })));
  app.post(month, workspaceRoute('content', async (req, res, workspaceId) => {
    const id = await startCalendar({ workspaceId, clientId: workspaceId, name: 'Own calendar', toClient: false });
    await helpers.writeAudit(workspaceId, req, 'customer.month_planned', 'post', workspaceId, 'Asked AI for a post on each of the next 30 days.');
    res.status(202).json({ id });
  }, { paid: true }));
  app.post(`${month}/:id/retry`, workspaceRoute('content', async (req, res, workspaceId) => {
    const own = (await listStarts(workspaceId)).some((s) => s.id === req.params.id && s.clientId === workspaceId);
    if (!own) throw new HttpError(404, 'This was not found.');
    await retryCalendar(workspaceId, String(req.params.id));
    res.status(202).json({ ok: true });
  }, { paid: true }));
}
