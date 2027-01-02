import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_HEALTH_LIMITS, computeHealthChecks, findHealthChanges, gotWorse } from './businessHealth.ts';
import type { BusinessRecords } from './businessIntelligence.ts';
import { findOpportunities, measureOutcome } from './opportunityRadar.ts';

const now = new Date('2027-06-20T12:00:00Z');
const ago = (days: number) => new Date(now.getTime() - days * 86_400_000);
const day = (days: number) => ago(days).toISOString().slice(0, 10);
const empty: BusinessRecords = { transactions: [], leads: [], stageEvents: [], posts: [], campaigns: [] };
const lead = (id: string, stage: string, age: number, over = {}) => ({ id, name: id, leadSource: 'Web', pipelineStage: stage, monthlyValueUsd: 0, createdAt: ago(age), ...over });
const sale = (amountUsd: number, age: number, clientId: string | null = null, kind = 'sale') => ({ clientId, kind, amountUsd, occurredOn: day(age) });
const check = (r: Partial<BusinessRecords>, key: string, linkedIn: Date | null = null) =>
  computeHealthChecks({ ...empty, ...r }, linkedIn ? [{ name: 'Instagram', expiresAt: new Date(now.getTime() + 400 * 86_400_000) }, { name: 'LinkedIn', expiresAt: linkedIn }] : [], DEFAULT_HEALTH_LIMITS, now).find((c) => c.key === key)!;
const status = (r: Partial<BusinessRecords>, key: string, linkedIn: Date | null = null) => check(r, key, linkedIn).status;

describe('health checks', () => {
  it('says unknown, not good or bad, for an empty business', () => {
    const all = computeHealthChecks(empty, [], DEFAULT_HEALTH_LIMITS, now);
    assert.equal(all.length, 7);
    assert.ok(all.every((c) => c.status === 'unknown'));
  });

  it('compares sales only with a full earlier period', () => {
    assert.equal(status({ transactions: [sale(100, 5), sale(100, 40)] }, 'sales_trend'), 'unknown');
    const old = sale(1, 70);
    assert.equal(status({ transactions: [old, sale(100, 29), sale(100, 30)] }, 'sales_trend'), 'good');
    assert.equal(status({ transactions: [old, sale(85, 5), sale(100, 59)] }, 'sales_trend'), 'watch');
    assert.equal(status({ transactions: [old, sale(100, 5), sale(60, 5, null, 'refund'), sale(100, 40)] }, 'sales_trend'), 'problem');
    assert.equal(status({ transactions: [old, sale(100, 5)] }, 'sales_trend'), 'unknown', 'nothing to divide by');
  });

  it('needs enough leads before judging a trend', () => {
    const many = (n: number, age: number) => Array.from({ length: n }, (_, i) => lead(`${age}-${i}`, 'lost', age));
    assert.equal(status({ leads: [lead('x', 'lost', 80), ...many(4, 40)] }, 'lead_flow'), 'unknown');
    assert.equal(status({ leads: [lead('x', 'lost', 80), ...many(6, 40), ...many(2, 4)] }, 'lead_flow'), 'problem');
  });

  it('applies the lead and deal limits at their edges', () => {
    assert.equal(status({ leads: [lead('a', 'new_lead', 2.9)] }, 'lead_response'), 'good');
    assert.equal(status({ leads: [lead('a', 'new_lead', 3)] }, 'lead_response'), 'watch');
    assert.equal(status({ leads: [lead('a', 'new_lead', 6)] }, 'lead_response'), 'problem');
    const deal = lead('d', 'proposal', 60);
    assert.equal(status({ leads: [deal] }, 'deals_moving'), 'watch');
    assert.equal(status({ leads: [deal], stageEvents: [{ entityId: 'd', to: 'proposal', occurredAt: ago(2) }] }, 'deals_moving'), 'good');
  });

  it('watches posting, publishing and ads', () => {
    const post = (age: number | null, s = 'published') => ({ status: s, createdAt: ago(90), publishedAt: age === null ? null : ago(age) });
    assert.deepEqual([7, 8, 15].map((d) => status({ posts: [post(d)] }, 'posting_rhythm')), ['good', 'watch', 'problem']);
    assert.equal(status({}, 'publishing', ago(-60)), 'good');
    assert.equal(status({}, 'publishing', ago(-3)), 'watch');
    assert.equal(status({}, 'publishing', ago(1)), 'problem');
    assert.equal(status({ posts: [post(null, 'failed')] }, 'publishing', ago(-60)), 'problem');
    const ad = { campaignName: 'Ad', periodYm: '2027-06', adSpendUsd: 40, leads: 0 };
    assert.equal(status({ campaigns: [ad] }, 'ad_results'), 'problem');
    assert.equal(status({ campaigns: [{ ...ad, leads: 2 }] }, 'ad_results'), 'good');
  });

  it('lists changes newest first and knows which are worse', () => {
    const snap = (d: string, s: 'good' | 'watch' | 'unknown') => ({ day: d, checks: [{ key: 'k', status: s }] });
    const changes = findHealthChanges([snap('2027-06-01', 'unknown'), snap('2027-06-02', 'good'), snap('2027-06-03', 'good'), snap('2027-06-04', 'watch')]);
    assert.deepEqual(changes.map((c) => [c.day, gotWorse(c)]), [['2027-06-04', true], ['2027-06-02', false]]);
  });
});

describe('opportunity radar', () => {
  const kinds = (r: Partial<BusinessRecords>) => findOpportunities({ ...empty, ...r }, now, 3).map((o) => o.kind);

  it('finds nothing in an empty business', () => assert.deepEqual(kinds({}), []));

  it('ranks by urgency, then by the value the customer entered', () => {
    const found = findOpportunities(
      { ...empty, leads: [lead('deal', 'proposal', 20, { monthlyValueUsd: 9000 }), lead('small', 'new_lead', 9, { monthlyValueUsd: 10 }), lead('big', 'new_lead', 4, { monthlyValueUsd: 500 }), lead('plain', 'new_lead', 4)] },
      now,
      3,
    );
    assert.deepEqual(found.map((o) => [o.clientId, o.estimateUsd]), [['big', 500], ['small', 10], ['plain', null], ['deal', 9000]]);
  });

  it('suggests a repeat sale only for paying customers who went quiet', () => {
    const won = lead('w', 'won', 200);
    assert.deepEqual(kinds({ leads: [won], transactions: [sale(50, 60, 'w')] }), ['repeat_sale']);
    assert.deepEqual(kinds({ leads: [won], transactions: [sale(50, 90, 'w'), sale(50, 59, 'w')] }), []);
    assert.deepEqual(kinds({ leads: [won], transactions: [sale(50, 90, 'w'), sale(50, 80, 'w', 'refund')] }), []);
    assert.deepEqual(kinds({ leads: [won] }), []);
  });

  it('returns to lost deals only when the date is recorded', () => {
    const lost = lead('l', 'lost', 200);
    assert.deepEqual(kinds({ leads: [lost] }), []);
    assert.deepEqual(kinds({ leads: [lost], stageEvents: [{ entityId: 'l', to: 'lost', occurredAt: ago(90) }] }), ['lost_deal']);
  });

  it('compares sources and campaigns only with enough data', () => {
    const closed = (source: string, won: number, total: number) => Array.from({ length: total }, (_, i) => lead(`${source}${i}`, i < won ? 'won' : 'lost', 30, { leadSource: source }));
    assert.deepEqual(kinds({ leads: [...closed('A', 4, 5), ...closed('B', 1, 5)] }), ['best_source']);
    assert.deepEqual(kinds({ leads: [...closed('A', 4, 4), ...closed('B', 1, 5)] }), []);
    const ad = (campaignName: string, adSpendUsd: number, leads: number, periodYm = '2027-05') => ({ campaignName, periodYm, adSpendUsd, leads });
    assert.deepEqual(kinds({ campaigns: [ad('A', 50, 10), ad('B', 100, 10)] }), ['best_campaign']);
    assert.deepEqual(kinds({ campaigns: [ad('A', 90, 10), ad('B', 100, 10)] }), []);
    assert.deepEqual(kinds({ campaigns: [ad('A', 50, 10, '2027-03'), ad('B', 100, 10)] }), []);
  });

  it('counts only results recorded and dated after the action', () => {
    const action = { clientId: 'c', createdAt: ago(5) };
    const tx = (amount: number, soldAgo: number, recordedAgo: number, client = 'c') => ({ ...sale(amount, soldAgo, client), createdAt: ago(recordedAgo) });
    const records = {
      stageEvents: [{ entityId: 'c', to: 'proposal', occurredAt: ago(6) }, { entityId: 'c', to: 'won', occurredAt: ago(1) }],
      transactions: [tx(1, 9, 9), tx(10, 30, 2), tx(100, 2, 2), tx(1000, 2, 2, 'other')],
    };
    assert.deepEqual(measureOutcome(action, records), { movedTo: 'won', salesUsd: 100 });
    assert.deepEqual(measureOutcome(action, { stageEvents: [], transactions: [] }), { movedTo: null, salesUsd: null });
    assert.equal(measureOutcome({ ...action, clientId: null }, records), null);
  });
});
