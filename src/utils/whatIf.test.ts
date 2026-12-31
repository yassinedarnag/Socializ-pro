import assert from 'node:assert/strict';
import test from 'node:test';
import type { BusinessRecords } from './businessIntelligence.ts';
import { computeBase, findPlanAdvice, measure, monthsSince, NO_CHANGES, parseChanges, parseTyped, planned, simulate, type Base, type MonthVisits } from './whatIf.ts';

const now = new Date('2026-07-16T00:00:00Z');
const MONTHS = ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];
const known = (visits: number, pageRate: number, leads: number, closeRate: number, value: number, costPerLead: number): Base =>
  Object.fromEntries(Object.entries({ visits, pageRate, leads, closeRate, value, costPerLead }).map(([k, v]) => [k, { value: v, spread: 0, basis: 'x' }])) as Base;
const base = known(1000, 4, 60, 20, 500, 25); // 40 of the 60 leads come through the pages

/** 10 leads a month, 3 of them won, each worth $200 with a $50 refund. */
const records = (perMonth = 10): BusinessRecords => {
  const leads = MONTHS.flatMap((ym) => Array.from({ length: perMonth }, (_, i) => ({ id: `${ym}-${i}`, name: 'L', leadSource: 'Web', pipelineStage: i < 3 ? 'won' : 'new_lead', monthlyValueUsd: 0, createdAt: new Date(`${ym}-05T00:00:00Z`) })));
  const won = leads.filter((l) => l.pipelineStage === 'won');
  return {
    leads,
    transactions: won.flatMap((l) => [
      { clientId: l.id, kind: 'sale' as const, amountUsd: 200, occurredOn: `${l.id.slice(0, 7)}-20` },
      { clientId: l.id, kind: 'refund' as const, amountUsd: 50, occurredOn: `${l.id.slice(0, 7)}-25` },
    ]),
    stageEvents: won.map((l) => ({ entityId: l.id, from: 'new_lead', to: 'won', occurredAt: new Date(`${l.id.slice(0, 7)}-20T00:00:00Z`) })),
    posts: [],
    campaigns: [],
  } as unknown as BusinessRecords;
};
const visits: MonthVisits[] = MONTHS.map((ym) => ({ ym, visits: ym === '2025-12' ? 3 : 100, requests: ym === '2025-12' ? 0 : 4 }));

test('usual numbers come from finished months, and stay unknown when records are too few', () => {
  const b = computeBase(records(), visits, now);
  assert.deepEqual([b.visits.value, b.pageRate.value, b.leads.value, b.closeRate.value, b.value.value], [100, 4, 10, 30, 150]);
  assert.equal(b.costPerLead.value, null);
  assert.equal(b.closeRate.basis, '21 of 70 leads are Won');
  const young = records();
  young.leads.push({ ...young.leads[9], id: 'young', createdAt: new Date('2026-07-01T00:00:00Z') });
  assert.equal(computeBase(young, visits, now).closeRate.basis, '21 of 70 leads are Won', 'a lead of two weeks may still decide');
  const empty = computeBase({ leads: [], transactions: [], stageEvents: [], posts: [], campaigns: [] }, [], now);
  assert.ok(Object.values(empty).every((n) => n.value === null && n.basis.length > 5));
  const few = computeBase(records(2), visits.slice(-2), now);
  assert.deepEqual([few.visits.value, few.closeRate.value], [null, null]);
});

test('the chain: only page leads follow visits, and percent means compared with now', () => {
  const r = simulate(base, {}, { ...NO_CHANGES, visits: 20 });
  assert.deepEqual([r.before, r.after], [{ leads: 60, customers: 12, revenue: 6000 }, { leads: 68, customers: 13.6, revenue: 6800 }]);
  assert.deepEqual(r.difference.revenue, { low: 800, likely: 800, high: 800 });
  assert.equal(r.breakEven, null);
  assert.equal(simulate(base, {}, { ...NO_CHANGES, visits: 20, pageRate: 50 }).after.leads, 92);
  assert.equal(simulate(base, {}, { ...NO_CHANGES, value: 10, closeRate: -10 }).difference.revenue!.likely, -60, 'a higher price can lose money');
  assert.equal(simulate(base, {}, { ...NO_CHANGES, closeRate: 500 }).after.customers, 60, 'never more customers than leads');
});

test('costs: ads bring leads at the known price, and break-even is in customers', () => {
  const r = simulate(base, {}, { ...NO_CHANGES, adSpend: 500, otherCost: 250 });
  assert.deepEqual([r.difference.leads!.likely, r.difference.revenue!.likely, r.costs, r.net!.likely, r.breakEven], [20, 2000, 750, 1250, 2]);
});

test('an unknown number is asked for, never read as "no effect"', () => {
  const gap: Base = { ...base, costPerLead: { value: null, spread: 0, basis: 'missing' } };
  const ads = { ...NO_CHANGES, adSpend: 500 };
  const r = simulate(gap, {}, ads);
  assert.deepEqual([r.missing, r.difference, r.net, r.before.leads], [['costPerLead'], { leads: null, customers: null, revenue: null }, null, 60]);
  const own = simulate(gap, { costPerLead: 50 }, ads);
  assert.deepEqual([own.missing, own.typed, own.difference.leads!.likely], [[], ['costPerLead'], 10]);
  const noValue = simulate({ ...base, value: { value: null, spread: 0, basis: '' } }, {}, { ...NO_CHANGES, visits: 20 });
  assert.deepEqual([noValue.difference.customers!.likely, noValue.difference.revenue, noValue.missing], [1.6, null, ['value']]);
});

test('fewer records give a wider range, and the same question the same answer', () => {
  const unsure = (spread: number) => simulate({ ...base, closeRate: { value: 20, spread, basis: '' } }, {}, { ...NO_CHANGES, visits: 20 });
  const [a, b] = [unsure(0.1).difference.revenue!, unsure(0.3).difference.revenue!];
  assert.ok(a.low < 800 && a.high > 800 && b.high - b.low > a.high - a.low);
  assert.deepEqual(unsure(0.3), unsure(0.3));
  assert.deepEqual(simulate({ ...base, closeRate: { value: 20, spread: 0.3, basis: '' } }, { closeRate: 20 }, { ...NO_CHANGES, visits: 20 }).difference.revenue, { low: 800, likely: 800, high: 800 });
});

test('input is checked', () => {
  assert.deepEqual(parseChanges({ visits: 20, other: 1 }), { ...NO_CHANGES, visits: 20 });
  for (const bad of [{}, null, { visits: 0 }, { visits: 501 }, { visits: '20' }, { visits: NaN }, { adSpend: -1 }]) assert.throws(() => parseChanges(bad), { statusCode: 400 });
  assert.deepEqual(parseTyped({ closeRate: 12.345, value: null }), { closeRate: 12.35 });
  for (const bad of [{ closeRate: 101 }, { costPerLead: 0 }, { leads: -1 }]) assert.throws(() => parseTyped(bad), { statusCode: 400 });
});

test('a started plan is compared with the months after it', () => {
  assert.deepEqual(monthsSince('2026-07', now), []);
  assert.deepEqual(monthsSince('2026-04', now), ['2026-05', '2026-06']);
  assert.deepEqual(monthsSince('2025-12', now), ['2026-01', '2026-02', '2026-03']);
  const before = measure(records(), visits, ['2026-04', '2026-05', '2026-06'], now);
  assert.deepEqual(before, { visits: 100, leads: 10, customers: 3, revenue: 450 });
  assert.equal(measure(records(), visits, ['2025-10', '2026-01'], now).revenue, null, 'a month without records is not zero');
  const changes = { ...NO_CHANGES, visits: 20 };
  const result = simulate(base, {}, changes);
  const plan = planned(before, changes, result);
  assert.deepEqual(plan, { visits: 120, leads: 18, customers: 4.6, revenue: 1250 });
  const p = { id: 'p1', name: 'Spring', startedIn: '2026-04', result, planned: plan, actual: before, months: 2 };
  assert.deepEqual(findPlanAdvice([p]).map((f) => f.key), ['whatif:check:p1']);
  assert.deepEqual(findPlanAdvice([{ ...p, months: 1 }]), []);
  assert.deepEqual(findPlanAdvice([{ ...p, startedIn: null }]).map((f) => f.key), ['whatif:start:p1']);
});
