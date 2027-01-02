import type { Express } from 'express';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { assertNonEmptyString } from '../middleware/validate.ts';
import { deletePlan, explainWhatIf, getWhatIf, savePlan, startPlan } from '../services/whatIfService.ts';
import { listUndecided } from '../services/websiteService.ts';
import { describeChanges, parseChanges, parseTyped } from '../utils/whatIf.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** What-if calculations and plans. */
export function registerWhatIfRoutes(app: Express, helpers: RouteHelpers) {
  const base = '/api/customer/what-if';
  const changed = (workspaceId: string, entityId: string, summary: string) => broadcastWorkspaceEvent({ type: 'plan_updated', workspaceId, entityId, summary });

  app.get(
    base,
    workspaceRoute('business', async (_req, res, workspaceId) => {
      const { findings, ...data } = await getWhatIf(workspaceId);
      res.json({ ...data, suggestions: await listUndecided(workspaceId, findings) });
    }),
  );
  app.post(
    `${base}/explain`,
    workspaceRoute('results', async (req, res, workspaceId) => {
      res.json(await explainWhatIf(workspaceId, parseChanges(req.body.changes), parseTyped(req.body.typed)));
    }, { paid: true }),
  );
  app.post(
    `${base}/plans`,
    workspaceRoute('results', async (req, res, workspaceId) => {
      const plan = await savePlan(workspaceId, { name: assertNonEmptyString(req.body.name, 'Name', { maxLen: 80 }), changes: parseChanges(req.body.changes), typed: parseTyped(req.body.typed) });
      await helpers.writeAudit(workspaceId, req, 'customer.plan_saved', 'what_if_plan', plan.id, `Saved the plan "${plan.name}": ${describeChanges(plan.changes)}.`);
      changed(workspaceId, plan.id, `New plan: ${plan.name}`);
      res.status(201).json({ plan: { id: plan.id, result: plan.result } });
    }, { paid: true }),
  );
  app.post(
    `${base}/plans/:id/start`,
    workspaceRoute('results', async (req, res, workspaceId) => {
      const plan = await startPlan(workspaceId, String(req.params.id));
      await helpers.writeAudit(workspaceId, req, 'customer.plan_started', 'what_if_plan', plan.id, `Started the plan "${plan.name}".`);
      changed(workspaceId, plan.id, `Plan started: ${plan.name}`);
      res.json({ startedIn: plan.startedIn });
    }, { paid: true }),
  );
  app.delete(
    `${base}/plans/:id`,
    workspaceRoute('results', async (req, res, workspaceId) => {
      const id = String(req.params.id);
      const name = await deletePlan(workspaceId, id);
      await helpers.writeAudit(workspaceId, req, 'customer.plan_deleted', 'what_if_plan', id, `Deleted the plan "${name}".`);
      changed(workspaceId, id, `Plan deleted: ${name}`);
      res.json({ ok: true });
    }),
  );
}
