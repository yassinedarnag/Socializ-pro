import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultAdVariations,
  buildUtmAttributionLinks,
  computePlanMarginGuidance,
  repurposeToOmnichannel,
  scoreConversionCopy,
} from './marketingGrowthKit.ts';

describe('utils/marketingGrowthKit', () => {
  it('scores strong conversion copy with hook, specificity, line breaks, and CTA higher than vague copy', () => {
    const strong = scoreConversionCopy(
      '3 mistakes costing salons 30% of bookings?\n\nWe helped teams lift rebookings in 14 days.\n\nDM us DEMO to grab the free checklist.',
      'Instagram',
    );
    const weak = scoreConversionCopy('Hello everyone nice day today', 'Instagram');

    assert.ok(strong.score >= 82, `expected strong score >= 82, got ${strong.score}`);
    assert.equal(strong.grade, 'Strong');
    assert.ok(weak.score < 45, `expected weak score < 45, got ${weak.score}`);
    assert.ok(weak.tips.length >= 2);
  });

  it('repurposes one core idea into 5 platform-native drafts with conversion scores', () => {
    const drafts = repurposeToOmnichannel({
      sourceContent: 'Launch a weekly 10-minute email sequence that turns inactive leads into repeat buyers.',
      businessName: 'Nova Studio',
      targetAudience: 'boutique fitness founders',
      primaryOffer: 'Book a free 15-min audit',
    });

    assert.equal(drafts.length, 5);
    assert.deepEqual(
      drafts.map((d) => d.platform),
      ['Instagram', 'LinkedIn', 'TikTok', 'X', 'Facebook'],
    );
    assert.ok(!/save hours|measurable|saves hours|switching|minutes\b.*start/i.test(drafts.map((d) => d.caption.replace('10-minute', '')).join(' ')), 'adds no claims');
    for (const draft of drafts) {
      assert.ok(draft.caption.length > 20);
      assert.ok(draft.score.score >= 50);
    }
  });

  it('generates 3 A/B ad angles matched to the selected conversion goal', () => {
    const ads = buildDefaultAdVariations({
      offer: '20% off starter bundle',
      audience: 'busy founders',
      goal: 'Bookings',
      businessName: 'Pulse Labs',
    });

    assert.equal(ads.length, 3);
    assert.equal(ads[0].ctaLabel, 'Book Now');
    assert.ok(ads.every((a) => a.headline.length > 5 && a.visualBrief.length > 10));
  });

  it('builds safe UTM tracking links and blocks loopback/private URLs', () => {
    const bad = buildUtmAttributionLinks({ baseUrl: 'http://127.0.0.1/promo', campaignName: 'Spring Sale' });
    assert.equal(bad.ok, false);

    const good = buildUtmAttributionLinks({
      baseUrl: 'https://auroraskincare.com/starter',
      campaignName: 'Winter Glow Launch',
      contentLabel: 'Reel Hook A',
    });
    assert.equal(good.ok, true);
    if (good.ok) {
      assert.equal(good.links.length, 6);
      assert.match(good.links[0].url, /utm_source=instagram/);
      assert.match(good.links[0].url, /utm_campaign=winter-glow-launch/);
      assert.match(good.links[0].url, /utm_content=reel-hook-a/);
    }
  });

  it('computes worst-case AI margin guidance for Owner SaaS pricing plans', () => {
    const starter = computePlanMarginGuidance({ monthlyPriceUsd: 29, maxAiCreditsPerMonth: 300 });
    assert.equal(starter.maxEstimatedAiCostUsd, 2.4);
    assert.equal(starter.worstCaseMarginUsd, 26.6);
    assert.equal(starter.healthy, true);

    const risky = computePlanMarginGuidance({ monthlyPriceUsd: 10, maxAiCreditsPerMonth: 2000 });
    assert.equal(risky.healthy, false);
    assert.ok(risky.worstCaseMarginUsd < 0);
  });
});
