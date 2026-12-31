import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildFindings,
  computeContributions,
  computeMetrics,
  computePipeline,
  computeSameDaysBefore,
  computeTrend,
  evaluateGoals,
  getReportingPeriod,
  isValidPastDate,
  shiftPeriod,
  usesOnlyKnownNumbers,
  type BusinessRecords,
} from './businessIntelligence.ts';

const now = new Date('2027-03-11T00:00:00Z'); // 10 full days into March
const march = getReportingPeriod('2027-03', now)!;
const feb = getReportingPeriod('2027-02', now)!;
const empty: BusinessRecords = { transactions: [], leads: [], stageEvents: [], posts: [], campaigns: [] };
const lead = (id: string, over = {}) => ({ id, name: id, leadSource: 'LinkedIn', pipelineStage: 'new_lead', monthlyValueUsd: 0, createdAt: new Date('2027-03-02T00:00:00Z'), ...over });
const get = (r: BusinessRecords, key: string, p = march) => computeMetrics(r, p, null).find((m) => m.key === key);

describe('reporting periods', () => {
  it('handles month edges, leap years and bad input', () => {
    assert.deepEqual([march.isClosed, march.daysElapsed, march.daysTotal], [false, 10, 31]);
    assert.deepEqual([feb.isClosed, feb.daysElapsed], [true, 28]);
    assert.equal(getReportingPeriod('2028-02', new Date('2029-01-01'))!.daysTotal, 29);
    for (const bad of ['2027-04', '2027-13', '2027-3', '', '1999-01']) assert.equal(getReportingPeriod(bad, now), null, bad);
    assert.equal(shiftPeriod('2027-01', -1), '2026-12');
    assert.equal(isValidPastDate('2027-02-30', now), false);
    assert.equal(isValidPastDate('2027-03-20', now), false);
    assert.equal(isValidPastDate('2027-03-10', now), true);
  });
});

describe('metrics', () => {
  it('separates "not recorded" from zero', () => {
    assert.equal(get(empty, 'revenue')!.value, null);
    assert.equal(get(empty, 'new_customers')!.value, null);
    assert.equal(get(empty, 'ad_spend')!.value, null);
    assert.equal(get(empty, 'new_leads')!.value, 0);
  });

  it('subtracts refunds and ignores other months', () => {
    const tx = (amountUsd: number, occurredOn: string, kind = 'sale') => ({ clientId: null, kind, amountUsd, occurredOn });
    const r = { ...empty, transactions: [tx(100.1, '2027-03-01'), tx(200.2, '2027-03-31'), tx(50, '2027-03-05', 'refund'), tx(999, '2027-02-28')] };
    assert.equal(get(r, 'revenue')!.value, 250.3);
    assert.equal(get(r, 'revenue', feb)!.value, 999);
  });

  it('counts a won customer once, and not after the deal is reopened', () => {
    const won = (entityId: string, at: string) => ({ entityId, to: 'won', occurredAt: new Date(at) });
    const r = {
      ...empty,
      leads: [lead('a', { pipelineStage: 'won' }), lead('b', { pipelineStage: 'proposal' })],
      stageEvents: [won('a', '2027-03-03'), won('a', '2027-03-04'), won('b', '2027-03-04')],
    };
    assert.equal(get(r, 'new_customers')!.value, 1);
    assert.equal(get(r, 'new_customers', feb)!.value, null, 'before tracking started');
  });

  it('labels the kind of data and hides the live pipeline from past months', () => {
    const r = { ...empty, leads: [lead('a', { monthlyValueUsd: 300 }), lead('b'), lead('c', { pipelineStage: 'lost', monthlyValueUsd: 900 })] };
    assert.equal(get(r, 'new_leads')!.kind, 'actual');
    assert.equal(get(r, 'new_leads', feb)!.kind, 'historical');
    assert.deepEqual([get(r, 'open_pipeline')!.kind, get(r, 'open_pipeline')!.value], ['estimate', 300]);
    assert.equal(get(r, 'open_pipeline', feb), undefined);
  });
});

describe('trend', () => {
  it('has one point per month, oldest first, and does not turn missing records into zero', () => {
    const r = { ...empty, leads: [lead('a', { createdAt: new Date('2027-01-31T23:00:00Z') }), lead('b')], transactions: [{ clientId: null, kind: 'sale', amountUsd: 80, occurredOn: '2027-02-10' }] };
    const t = computeTrend(r, '2027-03', now, 4);
    assert.deepEqual(t.new_leads, [
      { ym: '2026-12', value: null, open: false },
      { ym: '2027-01', value: 1, open: false },
      { ym: '2027-02', value: 0, open: false },
      { ym: '2027-03', value: 1, open: true },
    ]);
    assert.deepEqual(t.revenue.map((p) => p.value), [null, null, 80, null]);
    assert.ok(computeTrend(empty, '2027-03', now).new_leads.every((p) => p.value === null));
  });
});

describe('home page numbers', () => {
  it('compares with the same days of last month, and knows "none yet" from "not recorded"', () => {
    const sale = (amountUsd: number, occurredOn: string) => ({ clientId: null, kind: 'sale', amountUsd, occurredOn });
    const r = { ...empty, transactions: [sale(10, '2027-02-11'), sale(500, '2027-02-12')], leads: [lead('a', { createdAt: new Date('2027-02-10T12:00:00Z') }), lead('b', { createdAt: new Date('2027-02-20T12:00:00Z') })] };
    assert.deepEqual([computeSameDaysBefore(r, now).revenue, computeSameDaysBefore(r, now).new_leads], [10, 1]);
    assert.equal(computeSameDaysBefore({ ...empty, transactions: [sale(500, '2027-02-25')] }, now).revenue, 0);
    assert.equal(computeSameDaysBefore(empty, now).revenue, null);
    assert.equal(computeSameDaysBefore(r, new Date('2027-03-31T12:00:00Z')).revenue, 510, 'a shorter month counts whole');
  });
  it('counts open leads per stage and leaves out won and lost', () => {
    const r = { ...empty, leads: [lead('a', { monthlyValueUsd: 50 }), lead('b'), lead('c', { pipelineStage: 'proposal' }), lead('d', { pipelineStage: 'won' }), lead('e', { pipelineStage: 'lost' })] };
    assert.deepEqual(computePipeline(r).map((s) => [s.stage, s.leads, s.valueUsd]), [['new_lead', 2, 50], ['contacted', 0, 0], ['qualified', 0, 0], ['proposal', 1, 0], ['negotiation', 0, 0]]);
  });
});

describe('goals', () => {
  const metric = (value: number | null) => [{ key: 'new_leads', label: 'New leads', unit: 'count' as const, value, previous: null, kind: 'actual' as const, source: '' }];
  const goal = (value: number | null, target: number, p = march) => evaluateGoals([{ id: 'g', metric: 'new_leads', targetValue: target }], metric(value), p)[0];

  it('projects only from enough real days', () => {
    assert.deepEqual([goal(10, 30).projection, goal(10, 30).status], [31, 'on_track']);
    assert.equal(goal(5, 30).status, 'behind');
    assert.equal(goal(30, 30).status, 'reached');
    assert.equal(goal(null, 30).status, 'no_data');
    const early = getReportingPeriod('2027-03', new Date('2027-03-04T00:00:00Z'))!;
    assert.deepEqual([goal(2, 30, early).projection, goal(2, 30, early).status], [null, 'too_early']);
    assert.deepEqual([goal(5, 30, feb).projection, goal(5, 30, feb).status], [null, 'missed']);
  });
});

describe('contributions and findings', () => {
  it('keeps unlinked sales visible', () => {
    const r = {
      ...empty,
      leads: [lead('a')],
      transactions: [
        { clientId: 'a', kind: 'sale', amountUsd: 80, occurredOn: '2027-03-03' },
        { clientId: null, kind: 'sale', amountUsd: 20, occurredOn: '2027-03-03' },
      ],
    };
    assert.deepEqual(computeContributions(r, march), [
      { source: 'LinkedIn', leads: 1, revenueUsd: 80 },
      { source: 'Not linked to a lead', leads: 0, revenueUsd: 20 },
    ]);
  });

  it('reports only what the records show, and only today\'s issues for the open month', () => {
    assert.deepEqual(buildFindings(empty, march, computeMetrics(empty, march, null), [], now, 3), []);
    const r = { ...empty, leads: [lead('old'), lead('fresh', { createdAt: new Date('2027-03-10T00:00:00Z') })], campaigns: [{ campaignName: 'Ad', periodYm: '2027-03', adSpendUsd: 50, leads: 0 }] };
    const keys = (p: typeof march) => buildFindings(r, p, computeMetrics(r, p, null), [], now, 3).map((f) => f.key);
    assert.deepEqual(keys(march), ['spend-no-leads:Ad', 'waiting-leads']);
    assert.deepEqual(keys(feb), []);
  });
});

it('rejects AI text with a number that is not in the facts', () => {
  const facts = '{"value":1200,"target":30.5}';
  assert.equal(usesOnlyKnownNumbers('Revenue was $1,200 against 30.5.', facts), true);
  assert.equal(usesOnlyKnownNumbers('Revenue rose 15% to $1,200.', facts), false);
  assert.equal(usesOnlyKnownNumbers('A quiet month.', facts), true);
});
