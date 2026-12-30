import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { campaignKey, computeAttribution, normalizeChannel, parseVisitSource, type Touch } from './attribution.ts';
import { getReportingPeriod } from './businessIntelligence.ts';
import { buildTimeline, computeJourneyMap, findBiggestDrop, median } from './customerJourney.ts';
import { buildPageTemplate, checkPage, parsePageContent, readableTextOn } from './landingPage.ts';
import { buildUtmAttributionLinks } from './marketingGrowthKit.ts';

const period = getReportingPeriod('2027-05', new Date('2027-07-01'))!;
const lead = (id: string, extra = {}) => ({ id, name: id, leadSource: 'Instagram', pipelineStage: 'new_lead', monthlyValueUsd: 0, createdAt: new Date('2027-05-03T00:00:00Z'), ...extra });
const sale = (clientId: string | null, amountUsd: number, occurredOn = '2027-05-20', kind = 'sale') => ({ clientId, amountUsd, occurredOn, kind });
const touch = (clientId: string, channel: string, at: string, campaign = ''): Touch => ({ clientId, channel, campaign, postId: null, at: new Date(at) });

describe('visit source', () => {
  it('uses the link labels first, then the site that sent the visitor', () => {
    assert.deepEqual(parseVisitSource('?utm_source=IG&utm_medium=Social&utm_campaign=Spring%20Sale!', 'https://google.com', 'app.test'), { channel: 'Instagram', medium: 'social', campaign: 'spring-sale', postId: null });
    assert.equal(parseVisitSource('', 'https://l.facebook.com/x', 'app.test').channel, 'Facebook');
    assert.equal(parseVisitSource('', 'https://t.co/x', 'app.test').channel, 'X');
    assert.equal(parseVisitSource('', 'https://blog.example.org/x', 'app.test').channel, 'blog.example.org');
    assert.equal(parseVisitSource('', 'https://app.test/', 'app.test').channel, 'Direct');
    assert.equal(parseVisitSource('', 'nonsense', 'app.test').channel, 'Direct');
    assert.equal(parseVisitSource('?post=pst-abc123', '', 'app.test').postId, 'pst-abc123');
    assert.equal(parseVisitSource("?post=pst-'; drop", '', 'app.test').postId, null);
  });

  it('gives a campaign the same key in links, visits and spend', () => {
    const long = 'Größe & Wert: the very long campaign name for our summer collection 2027 edition';
    const links = buildUtmAttributionLinks({ baseUrl: 'https://example.com', campaignName: long });
    assert.ok(links.ok);
    assert.equal(parseVisitSource(new URL(links.links[0].url).search, '', '').campaign, campaignKey(long));
    assert.equal(campaignKey(campaignKey(long)), campaignKey(long));
    assert.equal(normalizeChannel('Trade fair'), 'Trade fair');
  });
});

describe('attribution', () => {
  const touches = [touch('a', 'LinkedIn', '2027-04-10', 'spring'), touch('a', 'Google', '2027-05-19'), touch('a', 'Email', '2027-05-21')];
  const run = (model: 'first' | 'last' | 'even', transactions = [sale('a', 100)]) =>
    computeAttribution({ leads: [lead('a', { createdAt: new Date('2027-04-10') }), lead('b')], transactions, campaigns: [{ campaignName: 'Spring', periodYm: '2027-05', adSpendUsd: 40, leads: 0 }] }, touches, [], period, model);
  const money = (r: ReturnType<typeof run>) => Object.fromEntries(r.channels.filter((c) => c.revenueUsd !== 0).map((c) => [c.key, c.revenueUsd]));

  it('credits only contacts before the sale, by the chosen model', () => {
    assert.deepEqual(money(run('first')), { LinkedIn: 100 });
    assert.deepEqual(money(run('last')), { Google: 100 });
    assert.deepEqual(money(run('even')), { LinkedIn: 50, Google: 50 });
  });

  it('keeps tracked, written-down and unknown sources apart, and they add up', () => {
    const r = run('first', [sale('a', 100), sale('a', 30, '2027-05-25', 'refund'), sale('b', 20), sale(null, 5), sale('deleted', 7), sale('a', 999, '2027-06-01')]);
    assert.deepEqual(r.totals, { records: 5, revenueUsd: 102, trackedUsd: 70, reportedUsd: 20, unlinkedUsd: 12 });
    assert.deepEqual(money(r), { LinkedIn: 70, Instagram: 20 });
  });

  it('compares a campaign with its logged spend, and invents no ratio without one', () => {
    const [c] = run('first').campaigns;
    assert.deepEqual([c.key, c.spendUsd, c.returnOnSpend, c.costPerLeadUsd], ['spring', 40, 2.5, null]);
    const none = computeAttribution({ leads: [], transactions: [], campaigns: [] }, [], [{ channel: 'X', campaign: 'z', postId: null, visits: 3 }], period, 'first').campaigns[0];
    assert.deepEqual([none.visits, none.spendUsd, none.returnOnSpend], [3, null, null]);
  });
});

describe('customer journey', () => {
  const to = (entityId: string, stage: string, day: number) => ({ entityId, to: stage, occurredAt: new Date(Date.UTC(2027, 4, day)) });

  it('follows the leads of one month, counting skipped steps as passed', () => {
    const map = computeJourneyMap(
      {
        leads: [lead('new'), lead('won', { pipelineStage: 'won' }), lead('lost', { pipelineStage: 'lost' }), lead('undone', { pipelineStage: 'contacted' }), lead('old', { createdAt: new Date('2027-04-30') })],
        stageEvents: [to('won', 'won', 13), to('lost', 'contacted', 5), to('lost', 'qualified', 6), to('lost', 'lost', 7), to('undone', 'won', 8), to('undone', 'contacted', 9)],
        transactions: [sale('won', 10)],
      },
      period,
    );
    assert.deepEqual(map.steps.map((s) => s.count), [4, 3, 2, 1, 1, 1]);
    assert.deepEqual(map.steps.map((s) => s.pct), [100, 75, 50, 25, 25, 25]);
    assert.deepEqual([map.steps[1].medianDays, map.steps[4].medianDays, map.lost, map.open], [4, 10, 1, 2]);
    assert.equal(findBiggestDrop(map, period), null, 'four leads are too few for advice');
  });

  it('names the step where most leads stopped', () => {
    const leads = Array.from({ length: 6 }, (_, i) => lead(`l${i}`, { pipelineStage: i < 5 ? 'contacted' : 'won' }));
    const drop = findBiggestDrop(computeJourneyMap({ leads, stageEvents: [], transactions: [] }, period), period)!;
    assert.match(drop.title, /5 leads did not get to "Qualified"/);
    assert.equal(findBiggestDrop(computeJourneyMap({ leads: [], stageEvents: [], transactions: [] }, period), period), null);
    assert.deepEqual([median([]), median([3, 1]), median([5, 1, 2])], [null, 2, 2]);
  });

  it('tells one story in order, with sales at the end of their day', () => {
    const story = buildTimeline({
      lead: { createdAt: new Date('2027-05-01T08:00:00Z'), leadSource: 'Fair' },
      forms: [],
      events: [{ type: 'lead.stage_changed', at: new Date('2027-05-02T10:00:00Z'), properties: { from: 'new_lead', to: 'won' } }, { type: 'lead.created', at: new Date('2027-05-01T08:00:00Z'), properties: {} }],
      transactions: [{ kind: 'sale', amountUsd: 9, occurredOn: '2027-05-02', description: '' }],
    });
    assert.deepEqual(story.map((s) => s.title), ['Added as a lead', 'Moved to Won', 'Sale of $9']);
  });
});

describe('landing page content', () => {
  it('limits what is saved and rejects unsafe links', () => {
    assert.throws(() => parsePageContent({ headline: 'x'.repeat(121) }), /too long/);
    assert.throws(() => parsePageContent({ privacyUrl: 'javascript:alert(1)' }), /privacy/);
    assert.throws(() => parsePageContent({ benefits: Array(7).fill('a') }), /at most 6/);
    assert.deepEqual(parsePageContent(null).benefits, []);
  });

  it('checks a page, and keeps button text readable', () => {
    const page = buildPageTemplate({ businessName: 'Shop', primaryOffer: '', targetAudience: '' }, '');
    assert.deepEqual(checkPage(page).filter((c) => c.ok).map((c) => c.key), ['headline', 'cta']);
    assert.equal(checkPage({ ...page, ctaLabel: 'Submit' }).find((c) => c.key === 'cta')!.ok, false);
    assert.deepEqual([readableTextOn('#ffff00'), readableTextOn('#1e3a8a')], ['#000000', '#ffffff']);
  });
});
