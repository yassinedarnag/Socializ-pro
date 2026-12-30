import type { Express, Request } from 'express';
import { roleCan } from '../config/customerRoles.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { assertFiniteNumber, assertNonEmptyString, optionalString } from '../middleware/validate.ts';
import { applyVersionB, createTest, deleteTest, getTests, requireTest, saveTest, startTest, stopTest, SUGGEST_PARTS, suggestText, type SuggestPart } from '../services/experimentService.ts';
import { listUndecided } from '../services/websiteService.ts';
import { LIFTS, type Lift } from '../utils/experiments.ts';
import { parsePageContent } from '../utils/landingPage.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** Marketing experiments: two versions of a landing page at the same time. */
export function registerExperimentRoutes(app: Express, helpers: RouteHelpers) {
  const base = '/api/customer/experiments';
  const readVersion = (value: unknown) => assertFiniteNumber(value, 'version', { min: 1, max: 1_000_000, integer: true });
  const done = async (req: Request, workspaceId: string, id: string, action: string, summary: string) => {
    await helpers.writeAudit(workspaceId, req, `customer.experiment_${action}`, 'experiment', id, summary);
    broadcastWorkspaceEvent({ type: 'experiment_updated', workspaceId, entityId: id, summary });
  };

  app.get(
    base,
    workspaceRoute('view', async (_req, res, workspaceId) => {
      const { findings, ...data } = await getTests(workspaceId);
      res.json({ ...data, suggestions: await listUndecided(workspaceId, findings) });
    }),
  );
  app.post(
    base,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const { test, pageName } = await createTest(workspaceId, assertNonEmptyString(req.body.pageId, 'Page', { maxLen: 80 }));
      await done(req, workspaceId, test.id, 'created', `Prepared a test for the landing page "${pageName}".`);
      res.status(201).json({ id: test.id });
    }, { paid: true }),
  );
  app.put(
    `${base}/:id`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const lift = Number(req.body.lift) as Lift;
      if (!LIFTS.includes(lift)) throw new HttpError(400, 'Choose the improvement you want to find.');
      const { test, pageName } = await saveTest(workspaceId, String(req.params.id), {
        version: readVersion(req.body.version),
        content: parsePageContent(req.body.content),
        lift,
        idea: optionalString(req.body.idea, 'Idea', { maxLen: 300 }) ?? '',
      });
      await done(req, workspaceId, test.id, 'saved', `Changed version B of the landing page "${pageName}".`);
      res.json({ version: test.version });
    }),
  );
  app.post(
    `${base}/:id/suggest`,
    workspaceRoute('content', async (req, res, workspaceId) => {
      const part = String(req.body.part) as SuggestPart;
      if (!Object.hasOwn(SUGGEST_PARTS, part)) throw new HttpError(400, 'AI cannot write this part.');
      res.json(await suggestText(workspaceId, String(req.params.id), part));
    }, { paid: true }),
  );
  app.post(
    `${base}/:id/start`,
    workspaceRoute('approve', async (req, res, workspaceId) => {
      const id = String(req.params.id);
      const { pageName, visitsNeeded } = await startTest(workspaceId, id, readVersion(req.body.version));
      await done(req, workspaceId, id, 'started', `Started a test on the landing page "${pageName}".`);
      res.json({ visitsNeeded });
    }, { paid: true }),
  );
  app.post(
    `${base}/:id/stop`,
    workspaceRoute('approve', async (req, res, workspaceId) => {
      const id = String(req.params.id);
      const pageName = await stopTest(workspaceId, id);
      await done(req, workspaceId, id, 'stopped', `Stopped the test on the landing page "${pageName}" without a result.`);
      res.json({ ok: true });
    }),
  );
  app.post(
    `${base}/:id/apply`,
    workspaceRoute('approve', async (req, res, workspaceId) => {
      const id = String(req.params.id);
      const pageName = await applyVersionB(workspaceId, id, req.body.replaceDraft === true);
      await done(req, workspaceId, id, 'applied', `Made version B the landing page "${pageName}".`);
      res.json({ ok: true });
    }, { paid: true }),
  );
  app.delete(
    `${base}/:id`,
    workspaceRoute('content', async (req, res, workspaceId, role) => {
      const id = String(req.params.id);
      const { test } = await requireTest(workspaceId, id);
      if (test.status !== 'draft' && !roleCan(role, 'approve')) throw new HttpError(403, `Your role (${role}) cannot delete the result of a test.`);
      const pageName = await deleteTest(workspaceId, id);
      await done(req, workspaceId, id, 'deleted', `Deleted a test of the landing page "${pageName}".`);
      res.json({ ok: true });
    }),
  );
}
