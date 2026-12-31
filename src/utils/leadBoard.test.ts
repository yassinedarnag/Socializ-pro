import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildLeadBoard, type LeadRow } from './leadBoard.ts';

const now = new Date('2027-03-11T12:00:00Z');
const row = (id: string, over: Partial<LeadRow> = {}): LeadRow => ({ id, name: id, email: `${id}@example.com`, phone: '', leadSource: 'Google', monthlyValueUsd: 0, pipelineStage: 'new_lead', nextAction: '', notes: '', fromShop: false, createdAt: new Date('2027-03-01T12:00:00Z'), ...over });
const stage = (b: ReturnType<typeof buildLeadBoard>, key: string) => b.stages.find((s) => s.stage === key)!;

describe('lead board', () => {
  it('counts the days since the last move and lists who waits longest first', () => {
    const day = new Date('2027-03-10T12:00:00Z');
    const b = buildLeadBoard([row('a', { pipelineStage: 'contacted' }), row('b', { pipelineStage: 'contacted' }), row('back')], new Map([['a', day], ['back', day]]), new Set(['b']), now);
    assert.deepEqual(stage(b, 'contacted').leads.map((l) => [l.id, l.daysInStage, l.hasSale]), [['b', 10, true], ['a', 1, false]]);
    assert.deepEqual([b.summary.waiting, b.summary.longestWaitDays], [1, 10], 'moved and put back is still waiting since the first day');
  });

  it('keeps the counts of everyone when a search or the limit hides people', () => {
    const rows = [row('ana', { monthlyValueUsd: 100, nextAction: 'Call' }), row('ben', { notes: 'likes Roses' }), row('cem'), row('dia', { pipelineStage: 'won', monthlyValueUsd: 900 })];
    const b = buildLeadBoard(rows, new Map(), new Set(), now, { search: 'google ROSES' });
    assert.deepEqual([stage(b, 'new_lead').count, stage(b, 'new_lead').matches, stage(b, 'new_lead').leads[0]!.id], [3, 1, 'ben']);
    assert.deepEqual([b.summary.total, b.summary.open, b.summary.openValueUsd, b.summary.openWithValue, b.summary.noNextStep], [4, 3, 100, 1, 2]);
    assert.deepEqual([stage(buildLeadBoard(rows, new Map(), new Set(), now, { limit: 2 }), 'new_lead')].map((s) => [s.leads.length, s.matches]), [[2, 3]]);
  });

  it('never loses a lead with a stage it does not know', () => {
    const b = buildLeadBoard([row('x', { pipelineStage: 'archived' })], new Map(), new Set(), now);
    assert.equal(stage(b, 'new_lead').count, 1);
    assert.equal(buildLeadBoard([], new Map(), new Set(), now).summary.longestWaitDays, null);
  });
});
