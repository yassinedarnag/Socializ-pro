import type { Express } from 'express';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { businessActions, businessGoals, businessTransactions, healthLimits } from '../db/schema.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { HttpError } from '../middleware/security.ts';
import { assertEnumValue, assertFiniteNumber, assertNonEmptyString, optionalString } from '../middleware/validate.ts';
import {
  assertClientInWorkspace,
  computeBusinessFacts,
  generateBusinessReview,
  getBusinessIntelligence,
  newId,
  recordActivity,
  requirePeriod,
} from '../services/businessIntelligenceService.ts';
import { explainHealth, getBusinessHealth, getRadar } from '../services/businessHealthService.ts';
import { getEmailFindings, isEmailFinding } from '../services/emailService.ts';
import { getCreativeFindings, isCreativeFinding } from '../services/creativeService.ts';
import { getExperimentFindings, isExperimentFinding } from '../services/experimentService.ts';
import { getForecastFindings, isForecastFinding } from '../services/forecastService.ts';
import { getWhatIfFindings, isWhatIfFinding } from '../services/whatIfService.ts';
import { getCompetitorFindings, isCompetitorFinding } from '../services/competitorService.ts';
import { getSeoFindings, isSeoFinding } from '../services/seoService.ts';
import { getShopFindings, isShopFinding } from '../services/shopService.ts';
import { getReviewFindings, isReviewFinding } from '../services/reviewService.ts';
import { getLoyaltyFindings, isLoyaltyFinding } from '../services/loyaltyService.ts';
import { getWebsiteFindings, isWebsiteFinding } from '../services/websiteService.ts';
import { GOAL_METRICS, isValidPastDate } from '../utils/businessIntelligence.ts';
import { workspaceRoute, type RouteHelpers } from './workspaceGuards.ts';

/** Business intelligence layer, Monthly Business Review, Business Health and Opportunity Radar. */
export function registerGrowthRoutes(app: Express, helpers: RouteHelpers) {
  app.get(
    '/api/customer/intelligence',
    workspaceRoute('business', async (req, res, workspaceId) => {
      res.json(await getBusinessIntelligence(workspaceId, requirePeriod(String(req.query.period || ''))));
    }),
  );

  app.put(
    '/api/customer/goals',
    workspaceRoute('results', async (req, res, workspaceId) => {
      const metric = assertEnumValue(req.body.metric, 'metric', GOAL_METRICS);
      const period = requirePeriod(String(req.body.period || ''));
      if (period.isClosed) throw new HttpError(409, 'This month is over, so its goals can no longer change.');
      const targetValue = assertFiniteNumber(req.body.targetValue, 'Goal', { min: 1, max: 1_000_000_000, integer: metric !== 'revenue' });
      const [goal] = await db
        .insert(businessGoals)
        .values({ id: newId('goal'), workspaceId, metric, periodYm: period.ym, targetValue })
        .onConflictDoUpdate({
          target: [businessGoals.workspaceId, businessGoals.metric, businessGoals.periodYm],
          set: { targetValue, updatedAt: new Date() },
        })
        .returning();
      await helpers.writeAudit(workspaceId, req, 'customer.goal_set', 'business_goal', goal.id, `Goal for ${metric} in ${period.ym}: ${targetValue}.`);
      res.json({ goal });
    }),
  );

  app.delete(
    '/api/customer/goals/:id',
    workspaceRoute('results', async (req, res, workspaceId) => {
      const byId = and(eq(businessGoals.id, String(req.params.id)), eq(businessGoals.workspaceId, workspaceId));
      const [goal] = await db.select().from(businessGoals).where(byId).limit(1);
      if (!goal) throw new HttpError(404, 'Goal not found.');
      if (requirePeriod(goal.periodYm).isClosed) throw new HttpError(409, 'This month is over, so its goals can no longer change.');
      await db.delete(businessGoals).where(byId);
      await helpers.writeAudit(workspaceId, req, 'customer.goal_removed', 'business_goal', goal.id, `Removed the ${goal.metric} goal for ${goal.periodYm}.`);
      res.json({ ok: true });
    }),
  );

  app.post(
    '/api/customer/transactions',
    workspaceRoute('results', async (req, res, workspaceId) => {
      const occurredOn = String(req.body.occurredOn || '');
      if (!isValidPastDate(occurredOn)) throw new HttpError(400, 'Choose a valid date that is not in the future.');
      const kind = assertEnumValue(req.body.kind, 'kind', ['sale', 'refund'], 'sale');
      const amountUsd = Math.round(assertFiniteNumber(req.body.amountUsd, 'Amount', { min: 0.01, max: 50_000_000 }) * 100) / 100;
      const description = optionalString(req.body.description, 'description', { maxLen: 200 }) ?? '';
      const clientId = optionalString(req.body.clientId, 'clientId', { maxLen: 80 }) ?? null;
      if (clientId) await assertClientInWorkspace(workspaceId, clientId);

      const transaction = await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(businessTransactions)
          .values({ id: newId('txn'), workspaceId, clientId, kind, amountUsd, occurredOn, description })
          .returning();
        await recordActivity(tx, { workspaceId, type: `transaction.${kind}`, entityType: 'transaction', entityId: row.id, properties: { amountUsd, occurredOn } });
        return row;
      });
      await helpers.writeAudit(workspaceId, req, `customer.${kind}_recorded`, 'transaction', transaction.id, `Recorded a ${kind} of $${amountUsd} on ${occurredOn}.`);
      broadcastWorkspaceEvent({ type: 'transaction_recorded', workspaceId, entityId: transaction.id, summary: `Recorded a ${kind} of $${amountUsd}.` });
      res.status(201).json({ transaction });
    }),
  );

  // Kept in the database as voided, so the history stays complete.
  app.delete(
    '/api/customer/transactions/:id',
    workspaceRoute('results', async (req, res, workspaceId) => {
      const [row] = await db
        .update(businessTransactions)
        .set({ voidedAt: new Date() })
        .where(and(eq(businessTransactions.id, String(req.params.id)), eq(businessTransactions.workspaceId, workspaceId), isNull(businessTransactions.voidedAt)))
        .returning();
      if (!row) throw new HttpError(404, 'Sale not found.');
      await helpers.writeAudit(workspaceId, req, 'customer.transaction_voided', 'transaction', row.id, `Removed a ${row.kind} of $${row.amountUsd} from ${row.occurredOn}.`);
      res.json({ ok: true });
    }),
  );

  // The title and goal come from the server's own finding, not from the browser.
  app.post(
    '/api/customer/actions',
    workspaceRoute('results', async (req, res, workspaceId) => {
      const period = requirePeriod(String(req.body.period || ''));
      const findingKey = assertNonEmptyString(req.body.findingKey, 'findingKey', { maxLen: 200 });
      const status = assertEnumValue(req.body.status, 'status', ['open', 'dismissed'], 'open');
      const completedAt = status === 'open' ? null : new Date();
      const fromRadar = findingKey.startsWith('radar:');
      const loadFindings = isWebsiteFinding(findingKey) ? getWebsiteFindings : isEmailFinding(findingKey) ? getEmailFindings : isLoyaltyFinding(findingKey) ? getLoyaltyFindings : isReviewFinding(findingKey) ? getReviewFindings : isShopFinding(findingKey) ? getShopFindings : isSeoFinding(findingKey) ? getSeoFindings : isCompetitorFinding(findingKey) ? getCompetitorFindings : isCreativeFinding(findingKey) ? getCreativeFindings : isExperimentFinding(findingKey) ? getExperimentFindings : isForecastFinding(findingKey) ? getForecastFindings : isWhatIfFinding(findingKey) ? getWhatIfFindings : null;
      let finding: { goalMetric: string; title: string; detail: string; clientId: string | null } | undefined;
      if (fromRadar) {
        const o = (await getRadar(workspaceId)).opportunities.find((x) => x.key === findingKey);
        if (o) finding = { ...o, detail: o.evidence };
      } else if (loadFindings) {
        const f = (await loadFindings(workspaceId)).find((x) => x.key === findingKey);
        if (f) finding = { ...f, clientId: null };
      } else {
        const f = (await computeBusinessFacts(workspaceId, period)).findings.find((x) => x.key === findingKey);
        if (f) finding = { ...f, clientId: null };
      }
      if (!finding) throw new HttpError(409, 'This suggestion no longer applies. Refresh the page.');
      const [action] = await db
        .insert(businessActions)
        .values({
          id: newId('act'),
          workspaceId,
          sourceModule: fromRadar ? 'opportunity_radar' : loadFindings ? findingKey.split(':')[0] : 'business_review',
          findingKey,
          goalMetric: finding.goalMetric,
          periodYm: period.ym,
          clientId: finding.clientId,
          title: finding.title,
          detail: finding.detail,
          status,
          completedAt,
        })
        .onConflictDoUpdate({
          target: [businessActions.workspaceId, businessActions.periodYm, businessActions.findingKey],
          set: { status, completedAt, title: finding.title, detail: finding.detail },
        })
        .returning();
      await helpers.writeAudit(workspaceId, req, status === 'open' ? 'customer.action_added' : 'customer.action_dismissed', 'business_action', action.id, `${status === 'open' ? 'Added action' : 'Hid suggestion'}: ${action.title}`);
      res.status(201).json({ action });
    }),
  );

  app.patch(
    '/api/customer/actions/:id',
    workspaceRoute('results', async (req, res, workspaceId) => {
      const status = assertEnumValue(req.body.status, 'status', ['open', 'done', 'dismissed']);
      const [action] = await db
        .update(businessActions)
        .set({ status, completedAt: status === 'open' ? null : new Date() })
        .where(and(eq(businessActions.id, String(req.params.id)), eq(businessActions.workspaceId, workspaceId)))
        .returning();
      if (!action) throw new HttpError(404, 'Action not found.');
      await helpers.writeAudit(workspaceId, req, `customer.action_${status}`, 'business_action', action.id, `Marked "${action.title}" as ${status}.`);
      res.json({ action });
    }),
  );

  app.get(
    '/api/customer/health',
    workspaceRoute('business', async (_req, res, workspaceId) => {
      res.json(await getBusinessHealth(workspaceId));
    }),
  );

  app.put(
    '/api/customer/health/limits',
    workspaceRoute('results', async (req, res, workspaceId) => {
      const limits = {
        leadWaitDays: assertFiniteNumber(req.body.leadWaitDays, 'Days a lead may wait', { min: 1, max: 60, integer: true }),
        postGapDays: assertFiniteNumber(req.body.postGapDays, 'Days between posts', { min: 1, max: 90, integer: true }),
      };
      await db
        .insert(healthLimits)
        .values({ workspaceId, ...limits })
        .onConflictDoUpdate({ target: healthLimits.workspaceId, set: { ...limits, updatedAt: new Date() } });
      await helpers.writeAudit(workspaceId, req, 'customer.health_limits_set', 'workspace', workspaceId, `Health limits: contact leads within ${limits.leadWaitDays} days, post every ${limits.postGapDays} days.`);
      res.json({ limits });
    }),
  );

  app.post(
    '/api/customer/health/explain',
    workspaceRoute('results', async (_req, res, workspaceId) => {
      res.json(await explainHealth(workspaceId));
    }, { paid: true }),
  );

  app.get(
    '/api/customer/radar',
    workspaceRoute('business', async (_req, res, workspaceId) => {
      const radar = await getRadar(workspaceId);
      res.json({ ...radar, opportunities: radar.opportunities.slice(0, 20), total: radar.opportunities.length });
    }),
  );

  app.post(
    '/api/customer/reviews/generate',
    workspaceRoute('results', async (req, res, workspaceId) => {
      const review = await generateBusinessReview(workspaceId, requirePeriod(String(req.body.period || '')));
      await helpers.writeAudit(workspaceId, req, 'customer.review_generated', 'business_review', review.id, `Wrote the business review for ${review.periodYm} (${review.summarySource}).`);
      res.json({ review });
    }, { paid: true }),
  );
}
