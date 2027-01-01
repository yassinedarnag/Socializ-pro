import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildDefaultGrowthPlan,
  computeMarketingRoi,
  computeSaasUnitEconomics,
  evaluateQuotaUsage,
  validatePublicWebsiteUrl,
} from './saasGrowthEngine.ts';

describe('utils/saasGrowthEngine', () => {
  it('computes SaaS portfolio MRR, ARR, AI cost margins, and ARPU accurately', () => {
    const summary = computeSaasUnitEconomics([
      {
        workspaceId: 'w1',
        workspaceName: 'Alpha Bakery',
        planName: 'Growth',
        subscriptionStatus: 'active',
        billingCycle: 'monthly',
        monthlyFeeUsd: 79,
        aiCostUsd: 10,
        postsCreated: 20,
        aiCreditsUsed: 120,
      },
      {
        workspaceId: 'w2',
        workspaceName: 'Beta Clinic',
        planName: 'Scale',
        subscriptionStatus: 'active',
        billingCycle: 'monthly',
        monthlyFeeUsd: 199,
        aiCostUsd: 120,
        postsCreated: 40,
        aiCreditsUsed: 900,
      },
      {
        workspaceId: 'w3',
        workspaceName: 'Trial Shop',
        planName: 'Starter',
        subscriptionStatus: 'trialing',
        billingCycle: 'monthly',
        monthlyFeeUsd: 29,
        aiCostUsd: 3,
        postsCreated: 5,
        aiCreditsUsed: 25,
      },
    ]);

    assert.equal(summary.totalTenants, 3);
    assert.equal(summary.payingTenants, 2);
    assert.equal(summary.trialingTenants, 1);
    assert.equal(summary.totalMrrUsd, 278);
    assert.equal(summary.projectedArrUsd, 3336);
    assert.equal(summary.totalAiCostUsd, 133);
    assert.equal(summary.totalGrossMarginUsd, 145);
    assert.equal(summary.arpuUsd, 139);

    assert.equal(summary.tenants[0].marginBand, 'healthy');
    assert.equal(summary.tenants[0].costPerPostUsd, 0.5);
    assert.equal(summary.tenants[1].marginBand, 'watch');
    assert.equal(summary.tenants[2].marginBand, 'negative');
    assert.equal(summary.tenants[2].effectiveMrrUsd, 0);
  });

  it('evaluates quota usage states (ok, warning, exceeded)', () => {
    assert.deepEqual(evaluateQuotaUsage(10, 30), {
      used: 10,
      limit: 30,
      remaining: 20,
      pct: 33.33,
      status: 'ok',
    });
    assert.equal(evaluateQuotaUsage(24, 30).status, 'warning');
    assert.equal(evaluateQuotaUsage(30, 30).status, 'exceeded');
    assert.equal(evaluateQuotaUsage(45, 30).remaining, 0);
  });

  it('computes honest marketing ROI, ROAS, CPL, CPA, and platform breakdown', () => {
    const empty = computeMarketingRoi([]);
    assert.equal(empty.roas, null);
    assert.equal(empty.cplUsd, null);
    assert.equal(empty.netProfitUsd, 0);

    const roi = computeMarketingRoi([
      { platform: 'Instagram', adSpendUsd: 200, impressions: 10000, clicks: 400, leads: 40, conversions: 8, revenueUsd: 1000 },
      { platform: 'LinkedIn', adSpendUsd: 300, impressions: 5000, clicks: 150, leads: 10, conversions: 2, revenueUsd: 900 },
    ]);

    assert.equal(roi.totalSpendUsd, 500);
    assert.equal(roi.totalRevenueUsd, 1900);
    assert.equal(roi.netProfitUsd, 1400);
    assert.equal(roi.roas, 3.8);
    assert.equal(roi.roiPct, 280);
    assert.equal(roi.cplUsd, 10);
    assert.equal(roi.cpaUsd, 50);
    assert.equal(roi.conversionRatePct, 20);
    assert.equal(roi.byPlatform[0].platform, 'Instagram');
  });

  it('builds a deterministic 7-day social growth plan from a Brand Kit', () => {
    const plan = buildDefaultGrowthPlan({
      businessName: 'Nova Fitness',
      industry: 'Health & Wellness',
      targetAudience: 'busy founders',
      brandVoice: 'Direct and energizing',
      primaryOffer: '30-day metabolic reset',
      contentPillars: ['Time-saving workouts', 'Client transformations'],
      preferredPlatforms: ['Instagram', 'TikTok'],
    }, 7);

    assert.equal(plan.length, 7);
    assert.equal(plan[0].platform, 'Instagram');
    assert.equal(plan[1].platform, 'TikTok');
    assert.ok(plan[0].caption.includes('Nova Fitness'));
    assert.deepEqual(plan[0].hashtags, ['#healthwellness', '#novafitness']);
    const text = plan.map((x) => x.caption).join(' ');
    assert.ok(!/best-perform|predictable|how we turned|costly|\bproof\b|guarantee/i.test(text), 'no claims that nobody checked');
  });

  it('blocks unsafe private/loopback URLs and allows clean public websites', () => {
    assert.equal(validatePublicWebsiteUrl('https://acme.com').ok, true);
    assert.equal(validatePublicWebsiteUrl('acme.co').ok, true);
    assert.equal(validatePublicWebsiteUrl('http://127.0.0.1:3000').ok, false);
    assert.equal(validatePublicWebsiteUrl('http://localhost/admin').ok, false);
    assert.equal(validatePublicWebsiteUrl('http://169.254.169.254').ok, false);
    assert.equal(validatePublicWebsiteUrl('https://user:pass@example.com').ok, false);
  });
});
