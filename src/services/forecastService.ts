import { and, desc, eq, lt, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { businessGoals, forecastSnapshots, shopOrders } from '../db/schema.ts';
import { countsFor, getReportingPeriod, type BusinessRecords, type Finding } from '../utils/businessIntelligence.ts';
import { findForecastAdvice, FORECAST_METRICS, forecastMetric, judgeGoal, METHOD_TEXT, summarize } from '../utils/forecasting.ts';
import { loadRecords, newId, phraseFacts } from './businessIntelligenceService.ts';

const EXPLAIN_AI_CREDITS = 2;
/** Gives people a few days to enter last month's sales before the forecast is kept. */
const SAVE_FROM_DAY = 5;

const forecastAll = (records: BusinessRecords, now: Date) => FORECAST_METRICS.map((m) => forecastMetric(records, m, now));

/** Keeps the month's forecast for the next months. The first one stands; later ones do not replace it. */
export async function saveForecast(workspaceId: string, now = new Date()): Promise<number> {
  if (now.getUTCDate() < SAVE_FROM_DAY) return 0;
  const madeIn = now.toISOString().slice(0, 7);
  const [known] = await db.select({ id: forecastSnapshots.id }).from(forecastSnapshots).where(and(eq(forecastSnapshots.workspaceId, workspaceId), eq(forecastSnapshots.madeIn, madeIn))).limit(1);
  if (known) return 0;
  const rows = forecastAll(await loadRecords(workspaceId), now).flatMap((f) =>
    // The running month is partly known already, so it would not be a fair test.
    f.status === 'ready' ? f.months.slice(1).map(({ ym, low, likely, high }) => ({ id: newId('fc'), workspaceId, madeIn, metric: f.metric, targetYm: ym, low, likely, high, method: f.method })) : [],
  );
  if (rows.length === 0) return 0;
  return (await db.insert(forecastSnapshots).values(rows).onConflictDoNothing().returning({ id: forecastSnapshots.id })).length;
}

export async function getForecast(workspaceId: string, now = new Date()) {
  const ym = now.toISOString().slice(0, 7);
  const [records, goalRows, saved, [order]] = await Promise.all([
    loadRecords(workspaceId),
    db.select().from(businessGoals).where(and(eq(businessGoals.workspaceId, workspaceId), eq(businessGoals.periodYm, ym))),
    db.select().from(forecastSnapshots).where(and(eq(forecastSnapshots.workspaceId, workspaceId), lt(forecastSnapshots.targetYm, ym))).orderBy(desc(forecastSnapshots.targetYm), desc(forecastSnapshots.madeIn)).limit(60),
    db.select({ one: sql`1` }).from(shopOrders).where(eq(shopOrders.workspaceId, workspaceId)).limit(1),
  ]);
  const forecasts = forecastAll(records, now);
  const goals = goalRows.flatMap((g) => {
    const f = forecasts.find((x) => x.metric === g.metric);
    return f ? [{ metric: f.metric, target: g.targetValue, verdict: f.status === 'ready' ? judgeGoal(g.targetValue, f.months[0]) : null }] : [];
  });
  const checked = saved.map(({ id, madeIn, metric, targetYm, low, likely, high }) => {
    const actual = countsFor(records, getReportingPeriod(targetYm, now)!)[metric];
    return { id, madeIn, metric, targetYm, low, likely, high, actual, inRange: actual === null ? null : actual >= low && actual <= high };
  });
  return { ym, forecasts, goals, checked, findings: findForecastAdvice(forecasts, goalRows, Boolean(order)) };
}

export const isForecastFinding = (key: string) => key.startsWith('forecast:');
export const getForecastFindings = async (workspaceId: string): Promise<Finding[]> => (await getForecast(workspaceId)).findings;

export async function explainForecast(workspaceId: string) {
  const { ym, forecasts, goals } = await getForecast(workspaceId);
  return phraseFacts(workspaceId, {
    role: 'You explain a forecast for a small business: what to expect, how sure it is, and one thing to prepare for. Always give the range, never only the likely value.',
    facts: {
      runningMonth: ym,
      forecasts: forecasts.map((f) => ({
        label: f.label,
        unit: f.unit,
        lastMonths: f.history.slice(-6),
        ...(f.status === 'ready' ? { projection: f.months, basedOn: METHOD_TEXT[f.method], finishedMonths: f.history.length } : { projection: null, moreFullMonthsNeeded: f.monthsMissing }),
      })),
      goalsThisMonth: goals,
      certainty: 'If things go on as before, the real result lands inside the range about 8 times in 10.',
    },
    fallback: summarize(forecasts),
    credits: EXPLAIN_AI_CREDITS,
  });
}
