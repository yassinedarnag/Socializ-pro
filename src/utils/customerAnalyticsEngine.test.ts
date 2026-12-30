import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCampaignTimeSeries,
  buildMonthlyRoiMarkdownReport,
  buildProfitCoachRecommendations,
  computeBreakEvenMetrics,
} from './customerAnalyticsEngine.ts';

test('buildCampaignTimeSeries aggregates periods and flags trend history honestly', () => {
  const single = buildCampaignTimeSeries([
    { id: '1', platform: 'Instagram', campaignName: 'A', periodYm: '2026-12', adSpendUsd: 100, impressions: 1000, clicks: 50, leads: 5, conversions: 1, revenueUsd: 400 },
  ]);
  assert.equal(single.hasTrendHistory, false);
  assert.equal(single.points.length, 1);
  assert.equal(single.points[0].netProfitUsd, 300);
  assert.equal(single.points[0].roas, 4);

  const multi = buildCampaignTimeSeries([
    { id: '1', platform: 'Instagram', campaignName: 'A', periodYm: '2026-11', adSpendUsd: 200, impressions: 1000, clicks: 50, leads: 4, conversions: 1, revenueUsd: 300 },
    { id: '2', platform: 'LinkedIn', campaignName: 'B', periodYm: '2026-12', adSpendUsd: 100, impressions: 1200, clicks: 60, leads: 6, conversions: 2, revenueUsd: 500 },
  ]);
  assert.equal(multi.hasTrendHistory, true);
  assert.deepEqual(multi.points.map((p) => p.periodYm), ['2026-11', '2026-12']);
  assert.equal(multi.points[1].roas, 5);
});

test('computeBreakEvenMetrics computes exact ROAS, CPA, CPL and target volume', () => {
  const res = computeBreakEvenMetrics({
    avgOrderValueUsd: 200,
    grossMarginPct: 50,
    targetMonthlyProfitUsd: 3000,
    closeRatePct: 25,
  });
  assert.equal(res.grossProfitPerSaleUsd, 100);
  assert.equal(res.breakEvenRoas, 2);
  assert.equal(res.maxAllowableCpaUsd, 100);
  assert.equal(res.maxAllowableCplUsd, 25);
  assert.equal(res.salesNeededForTarget, 30);
  assert.equal(res.leadsNeededForTarget, 120);
});

test('buildProfitCoachRecommendations flags losers, winners, and zero-lead spend', () => {
  const campaigns = [
    { id: '1', platform: 'TikTok', campaignName: 'Cold Test', periodYm: '2026-12', adSpendUsd: 200, impressions: 5000, clicks: 30, leads: 0, conversions: 0, revenueUsd: 0 },
    { id: '2', platform: 'LinkedIn', campaignName: 'B2B Offer', periodYm: '2026-12', adSpendUsd: 150, impressions: 2000, clicks: 80, leads: 6, conversions: 2, revenueUsd: 900 },
  ];
  const roi = {
    totalSpendUsd: 350,
    totalRevenueUsd: 900,
    netProfitUsd: 550,
    totalLeads: 6,
    totalConversions: 2,
    roas: 2.57,
    roiPct: 157,
    cplUsd: 58.33,
    cpaUsd: 175,
    byPlatform: [
      { platform: 'TikTok', spendUsd: 200, revenueUsd: 0, netProfitUsd: -200, leads: 0, roas: 0 },
      { platform: 'LinkedIn', spendUsd: 150, revenueUsd: 900, netProfitUsd: 750, leads: 6, roas: 6 },
    ],
  };
  const recs = buildProfitCoachRecommendations(campaigns, roi);
  assert.ok(recs.some((r) => r.id === 'cut-TikTok'));
  assert.ok(recs.some((r) => r.id === 'scale-LinkedIn'));
  assert.ok(recs.some((r) => r.id === 'zero-lead-spend'));

  const md = buildMonthlyRoiMarkdownReport({
    businessName: 'Acme Studio',
    generatedAtIso: '2026-12-30T00:00:00Z',
    roi,
    campaigns,
    recommendations: recs,
  });
  assert.match(md, /Marketing ROI Report — Acme Studio/);
  assert.match(md, /LinkedIn/);
  assert.match(md, /PostgreSQL/);
});
