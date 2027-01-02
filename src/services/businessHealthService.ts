import { and, asc, desc, eq, gte, inArray, isNull } from 'drizzle-orm';
import { parsePositiveInt } from '../config/env.ts';
import { db } from '../db/index.ts';
import { payerColumn } from './saasPlatformService.ts';
import { businessActions, healthSnapshots, socialConnections, workspaces, workspaceSubscriptions } from '../db/schema.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { computeHealthChecks, findHealthChanges, gotWorse, plural, type HealthCheck } from '../utils/businessHealth.ts';
import { findOpportunities, measureOutcome } from '../utils/opportunityRadar.ts';
import { evaluateEntitlement } from '../utils/saasGrowthEngine.ts';
import { saveForecast } from './forecastService.ts';
import { AUTO_NETWORKS, connectionKey } from '../utils/socialAccounts.ts';
import { getHealthLimits, loadRecords, newId, phraseFacts } from './businessIntelligenceService.ts';

const DAY = 86_400_000;
const EXPLAIN_AI_CREDITS = 2;
/** A handled opportunity stays hidden this long, then may be suggested again. */
const RADAR_REST_DAYS = 30;

export async function runChecks(workspaceId: string, now = new Date()) {
  const [records, limits, connections] = await Promise.all([
    loadRecords(workspaceId),
    getHealthLimits(workspaceId),
    db
      .select({ platform: socialConnections.platform, expiresAt: socialConnections.expiresAt })
      .from(socialConnections)
      .where(eq(socialConnections.workspaceId, workspaceId)),
  ]);
  return { limits, checks: computeHealthChecks(records, AUTO_NETWORKS.flatMap((name) => connections.filter((c) => c.platform === connectionKey(name)).map(({ expiresAt }) => ({ name, expiresAt }))), limits, now) };
}

export async function getBusinessHealth(workspaceId: string) {
  const since = new Date(Date.now() - 90 * DAY).toISOString().slice(0, 10);
  const [{ limits, checks }, snapshots] = await Promise.all([
    runChecks(workspaceId),
    db
      .select({ day: healthSnapshots.day, checks: healthSnapshots.checks })
      .from(healthSnapshots)
      .where(and(eq(healthSnapshots.workspaceId, workspaceId), gte(healthSnapshots.day, since)))
      .orderBy(asc(healthSnapshots.day)),
  ]);
  return { limits, checks, changes: findHealthChanges(snapshots).slice(0, 10), daysMonitored: snapshots.length, lastSavedOn: snapshots.at(-1)?.day ?? null };
}

export async function explainHealth(workspaceId: string) {
  const { checks } = await runChecks(workspaceId);
  const list = (status: HealthCheck['status']) => checks.filter((c) => c.status === status);
  const urgent = [...list('problem'), ...list('watch')];
  const fallback = [
    urgent.length > 0 ? `${plural(urgent.length, 'area needs', 'areas need')} attention.` : 'No check found a problem.',
    ...urgent.map((c) => `${c.label}: ${c.evidence}`),
    ...(list('unknown').length > 0 ? [`Not enough records to judge: ${list('unknown').map((c) => c.label).join(', ')}.`] : []),
  ].join('\n');
  return phraseFacts(workspaceId, {
    role: 'You explain the results of business health checks and say which one to look at first and why.',
    facts: checks.map(({ label, status, evidence, rule }) => ({ label, status, evidence, rule })),
    fallback,
    credits: EXPLAIN_AI_CREDITS,
  });
}

export async function getRadar(workspaceId: string) {
  const now = new Date();
  const [records, limits, actions] = await Promise.all([
    loadRecords(workspaceId),
    getHealthLimits(workspaceId),
    db
      .select()
      .from(businessActions)
      .where(and(eq(businessActions.workspaceId, workspaceId), eq(businessActions.sourceModule, 'opportunity_radar')))
      .orderBy(desc(businessActions.createdAt)),
  ]);
  const restFrom = new Date(now.getTime() - RADAR_REST_DAYS * DAY);
  const hidden = new Set(actions.filter((a) => a.status === 'open' || (a.completedAt ?? a.createdAt) > restFrom).map((a) => a.findingKey));
  return {
    opportunities: findOpportunities(records, now, limits.leadWaitDays).filter((o) => !hidden.has(o.key)),
    actions: actions
      .filter((a) => a.status !== 'dismissed')
      .slice(0, 50)
      .map((a) => ({ ...a, outcome: measureOutcome(a, records) })),
  };
}

/** Saves one check per workspace and day, and tells open browsers when something got worse. */
export async function saveDailyHealth(now = new Date()): Promise<number> {
  const day = now.toISOString().slice(0, 10);
  const due = await db
    .select({ workspaceId: workspaces.id, sub: workspaceSubscriptions })
    .from(workspaces)
    .innerJoin(workspaceSubscriptions, eq(workspaceSubscriptions.workspaceId, payerColumn))
    .leftJoin(healthSnapshots, and(eq(healthSnapshots.workspaceId, workspaces.id), eq(healthSnapshots.day, day)))
    .where(and(isNull(healthSnapshots.id), inArray(workspaceSubscriptions.status, ['active', 'trialing'])));

  let saved = 0;
  for (const { workspaceId, sub } of due) {
    if (!evaluateEntitlement(sub, now).ok) continue;
    try {
      const { checks } = await runChecks(workspaceId, now);
      const today = { day, checks: checks.map(({ key, status }) => ({ key, status })) };
      const [previous] = await db.select().from(healthSnapshots).where(eq(healthSnapshots.workspaceId, workspaceId)).orderBy(desc(healthSnapshots.day)).limit(1);
      const [row] = await db.insert(healthSnapshots).values({ id: newId('hs'), workspaceId, ...today }).onConflictDoNothing().returning();
      if (!row) continue; // Another server saved it first.
      saved += 1;
      await saveForecast(workspaceId, now).catch((err) => console.error('Saving the forecast failed', { workspaceId, err })); // once a month
      const worse = previous ? findHealthChanges([previous, today]).filter(gotWorse) : [];
      if (worse.length > 0) {
        const names = worse.map((w) => checks.find((c) => c.key === w.key)!.label).join(', ');
        broadcastWorkspaceEvent({ type: 'health_changed', workspaceId, entityId: row.id, summary: `Needs attention: ${names}.` });
      }
    } catch (err) {
      console.error('Daily health check failed', { workspaceId, err });
    }
  }
  return saved;
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Looks for workspaces without a check today, so a restart or downtime never skips a day it can still save. */
export function startHealthMonitor(): void {
  if (timer) return;
  let running = false;
  timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await saveDailyHealth();
    } catch (err) {
      console.error('Health monitor tick failed', err);
    } finally {
      running = false;
    }
  }, parsePositiveInt(process.env.HEALTH_INTERVAL_SECONDS, 600, 1, 86_400) * 1000);
  timer.unref();
}

export function stopHealthMonitor(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
