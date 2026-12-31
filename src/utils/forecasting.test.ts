import assert from 'node:assert/strict';
import test from 'node:test';
import type { BusinessRecords } from './businessIntelligence.ts';
import { findForecastAdvice, forecastMetric, judgeGoal, project, readHistory, summarize } from './forecasting.ts';

const now = new Date('2026-07-16T00:00:00Z'); // 15 of 31 days are over
const records = (sales: Record<string, number>, leads: Record<string, number> = {}): BusinessRecords => ({
  transactions: Object.entries(sales).map(([ym, amountUsd]) => ({ clientId: null, kind: amountUsd < 0 ? 'refund' : 'sale', amountUsd: Math.abs(amountUsd), occurredOn: `${ym}-10` })),
  leads: Object.entries(leads).flatMap(([ym, n]) => Array.from({ length: n }, (_, i) => ({ id: `${ym}-${i}`, name: 'L', leadSource: 'Web', pipelineStage: 'new_lead', monthlyValueUsd: 0, createdAt: new Date(`${ym}-05T00:00:00Z`) }))),
  stageEvents: [],
  posts: [],
  campaigns: [],
});
const steady = { '2025-11': 400, '2025-12': 1000, '2026-01': 1100, '2026-02': 900, '2026-03': 1000, '2026-04': 1050, '2026-05': 950, '2026-06': 1000 };

/** Repeatable random numbers (mulberry32). */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

test('ranges hold what they promise: about 8 in 10 for simulated steady businesses', () => {
  const rnd = random(11);
  for (const months of [6, 12, 24]) {
    const hits = [0, 0, 0];
    const runs = 400;
    for (let r = 0; r < runs; r++) {
      const xs = Array.from({ length: months + 3 }, () => 1000 * (0.5 + rnd()));
      project(xs.slice(0, months), 'usd').steps.forEach((s, i) => { if (Math.abs(xs[months + i] - s.likely) <= s.spread) hits[i] += 1; });
    }
    for (const h of hits) assert.ok(h / runs > 0.72 && h / runs < 0.97, `${months} months: ${hits.map((x) => x / runs)}`);
  }
});

test('the method follows the history: steady, growing, seasonal', () => {
  assert.equal(project([10, 12, 9, 11, 10, 12], 'count').method, 'average');
  const growing = project(Array.from({ length: 14 }, (_, i) => 1000 + i * 200), 'usd');
  assert.equal(growing.method, 'trend');
  assert.ok(growing.steps[0].likely > 3500 && growing.steps[2].likely < 1000 + 16 * 200, 'grows, but more slowly than a straight line');
  const season = Array.from({ length: 30 }, (_, i) => (i % 12 === 5 ? 9000 : 1000));
  const s = project(season.slice(0, 29), 'usd');
  assert.deepEqual([s.method, Math.round(s.steps[0].likely)], ['season', 9000]);
  assert.ok(project([0, 0, 0, 0, 0, 0], 'count').steps.every((x) => x.likely === 0 && x.spread > 0));
  assert.ok(project([500, 500, 500, 500, 500, 500], 'usd').steps.every((x) => x.spread > 0), 'a perfect past is not a certain future');
});

test('history: first month left out, gaps end it, refunds count', () => {
  assert.deepEqual(readHistory(records(steady), 'revenue', now).history.map((h) => h.ym), ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']);
  const { '2026-02': _gone, ...gap } = steady;
  const g = readHistory(records(gap), 'revenue', now);
  assert.deepEqual([g.gap, g.history.length], ['2026-02', 4]);
  const f = forecastMetric(records(gap), 'revenue', now);
  assert.ok(f.status === 'too_little' && f.monthsMissing === 2 && f.gap === '2026-02');
  assert.deepEqual(readHistory(records({}, { '2026-02': 3, '2026-05': 1 }), 'new_leads', now).history.map((h) => h.value), [0, 0, 1, 0], 'no leads is a real zero');
  const none = forecastMetric(records({}), 'revenue', now);
  assert.ok(none.status === 'too_little' && none.monthsMissing === 6 && none.soFar === null);
});

test('the running month adds what is recorded to the days that are left', () => {
  const f = forecastMetric(records({ ...steady, '2026-07': 2000 }), 'revenue', now);
  assert.ok(f.status === 'ready');
  assert.deepEqual(f.months.map((m) => m.ym), ['2026-07', '2026-08', '2026-09']);
  assert.ok(f.months[0].low >= 2000 && Math.abs(f.months[0].likely - (2000 + (1000 * 16) / 31)) < 20);
  assert.ok(f.months[1].low < 1000 && f.months[1].high > 1000 && f.months[1].likely === 1000);
  assert.ok(f.months[2].high - f.months[2].low >= f.months[1].high - f.months[1].low, 'later is less certain');
  const quiet = forecastMetric(records(steady), 'revenue', now);
  assert.deepEqual([f.looksIncomplete, quiet.status === 'ready' && quiet.looksIncomplete], [false, true]);
  assert.ok(quiet.status === 'ready' && quiet.months[0].likely === 1000, 'nothing recorded is not zero');
});

test('advice compares with goals and names what is missing', () => {
  const ready = forecastMetric(records(steady), 'revenue', now);
  assert.ok(ready.status === 'ready');
  assert.deepEqual([judgeGoal(9999, ready.months[0]), judgeGoal(1000, ready.months[0]), judgeGoal(1, ready.months[0])], ['above', 'within', 'below']);
  assert.deepEqual(findForecastAdvice([ready], [{ metric: 'revenue', targetValue: 9999 }], false).map((f) => f.key), ['forecast:goal:revenue']);
  assert.deepEqual(findForecastAdvice([ready], [{ metric: 'revenue', targetValue: 1000 }], false), []);
  const little = forecastMetric(records({}), 'revenue', now);
  assert.deepEqual(findForecastAdvice([little], [], false).map((f) => f.key), ['forecast:history']);
  assert.deepEqual(findForecastAdvice([little], [], true), []);
  const falling = forecastMetric(records(Object.fromEntries(Array.from({ length: 14 }, (_, i) => [new Date(Date.UTC(2025, 4 + i, 1)).toISOString().slice(0, 7), 15000 - i * 1000]))), 'revenue', now);
  assert.deepEqual(findForecastAdvice([falling], [], true).map((f) => f.key), ['forecast:falling:revenue']);
  assert.match(summarize([ready, little]), /August 2026[\s\S]*projection[\s\S]*no forecast yet. 6 more full months/);
});
