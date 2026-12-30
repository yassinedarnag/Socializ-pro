import { campaignKey } from './attribution.ts';
import { validatePublicWebsiteUrl } from './saasGrowthEngine.ts';

export type SocialChannel = 'Instagram' | 'LinkedIn' | 'TikTok' | 'X' | 'Facebook' | 'YouTube';

export interface CopyScoreReport {
  score: number;
  grade: 'Strong' | 'Good' | 'Needs Hook' | 'Weak';
  hookScore: number;
  ctaScore: number;
  clarityScore: number;
  lengthScore: number;
  tips: string[];
}

export interface RepurposedDraft {
  platform: SocialChannel;
  format: string;
  caption: string;
  hashtags: string;
  cta: string;
  score: CopyScoreReport;
}

export interface AdVariation {
  angle: string;
  headline: string;
  primaryText: string;
  ctaLabel: string;
  visualBrief: string;
  score: CopyScoreReport;
}

export interface UtmBuildResult {
  channel: string;
  source: string;
  medium: string;
  campaign: string;
  url: string;
}

const PLATFORM_IDEAL_LENGTH: Record<string, { min: number; max: number }> = {
  Instagram: { min: 60, max: 600 },
  LinkedIn: { min: 140, max: 1300 },
  TikTok: { min: 40, max: 400 },
  X: { min: 40, max: 280 },
  Facebook: { min: 60, max: 500 },
  YouTube: { min: 80, max: 900 },
};

const CTA_PATTERN =
  /\b(comment|dm|message|book|claim|start|try|download|grab|reply|link in bio|click|get yours|join|save this|share this|learn more|shop now|schedule)\b/i;

const HOOK_POWER_PATTERN =
  /(\?|^\d+\b|\bstop\b|\bmistake\b|\bwhy\b|\bhow to\b|\bsecret\b|\bbefore\b|\bafter\b|\bnever\b|\balways\b|\bexact\b|\bfast\b|\bsimple\b|\bnew\b|\bfree\b|\bresults?\b)/i;

const SPECIFICITY_PATTERN = /(\d+%|\$\d+|\d+\s*(days?|weeks?|hours?|mins?|minutes?|steps?|x|clients?|leads?))/i;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function slugify(value: string, fallback: string): string {
  const cleaned = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

/**
 * Deterministic conversion-readiness scorer (0-100) for social posts and ad copy.
 * Gives instant, actionable feedback without requiring an external LLM call.
 */
export function scoreConversionCopy(caption: string, platform = 'Instagram'): CopyScoreReport {
  const text = caption.trim();
  if (!text) {
    return {
      score: 0,
      grade: 'Weak',
      hookScore: 0,
      ctaScore: 0,
      clarityScore: 0,
      lengthScore: 0,
      tips: ['Start with a sharp opening hook addressing a clear customer outcome.'],
    };
  }

  const firstLine = text.split(/\r?\n/)[0] ?? text;
  const tips: string[] = [];

  // 1. Hook (0-30)
  let hookScore = 6;
  if (HOOK_POWER_PATTERN.test(firstLine)) hookScore += 14;
  if (SPECIFICITY_PATTERN.test(text)) hookScore += 10;
  hookScore = clamp(hookScore, 0, 30);
  if (hookScore < 20) {
    tips.push('Open with a question, number, or bold problem statement in the first line.');
  }

  // 2. CTA (0-25)
  let ctaScore = CTA_PATTERN.test(text) ? 25 : 4;
  if (ctaScore < 20) {
    tips.push('Add one clear next step (e.g., "DM us DEMO", "Book a free call", or "Link in bio").');
  }

  // 3. Clarity & scannability (0-25)
  const words = text.split(/\s+/).filter(Boolean);
  const avgWordLen = words.reduce((acc, w) => acc + w.length, 0) / Math.max(1, words.length);
  const hasLineBreaks = text.includes('\n');
  let clarityScore = 8;
  if (avgWordLen <= 6.2) clarityScore += 9;
  if (hasLineBreaks || words.length <= 28) clarityScore += 8;
  clarityScore = clamp(clarityScore, 0, 25);
  if (clarityScore < 18) {
    tips.push('Break text into shorter lines so readers can scan it in 3 seconds.');
  }

  // 4. Platform length fit (0-20)
  const bounds = PLATFORM_IDEAL_LENGTH[platform] ?? PLATFORM_IDEAL_LENGTH.Instagram;
  let lengthScore = 20;
  if (text.length < bounds.min) {
    lengthScore = 5;
    tips.push(`Add a bit more context or proof (ideal for ${platform}: ${bounds.min}-${bounds.max} chars).`);
  } else if (text.length > bounds.max) {
    lengthScore = 11;
    tips.push(`Tighten copy for ${platform} (over ${bounds.max} characters may reduce completion).`);
  }

  const score = clamp(Math.round(hookScore + ctaScore + clarityScore + lengthScore), 0, 100);
  const grade: CopyScoreReport['grade'] =
    score >= 82 ? 'Strong' : score >= 64 ? 'Good' : score >= 45 ? 'Needs Hook' : 'Weak';

  return { score, grade, hookScore, ctaScore, clarityScore, lengthScore, tips };
}

/**
 * Deterministic 1-to-5 omnichannel repurposing builder used as instant fallback
 * and structure validator alongside live AI completions.
 */
export function repurposeToOmnichannel(input: {
  sourceContent: string;
  businessName?: string;
  targetAudience?: string;
  primaryOffer?: string;
  brandVoice?: string;
}): RepurposedDraft[] {
  const brand = (input.businessName || 'Your Brand').trim();
  const audience = (input.targetAudience || 'growth-focused customers').trim();
  const offer = (input.primaryOffer || 'DM us to get started today').trim();
  const core = input.sourceContent.trim().replace(/\s+/g, ' ').slice(0, 240);
  const tagBase = slugify(brand, 'brand').replace(/-/g, '');

  const raw: Array<{ platform: SocialChannel; format: string; caption: string; hashtags: string; cta: string }> = [
    {
      platform: 'Instagram',
      format: 'Carousel Post',
      caption: `Stop guessing what works for ${audience}.\n\nHere is the exact takeaway from ${brand}:\n${core}\n\nSave this post and ${offer.toLowerCase()}.`,
      hashtags: `#${tagBase} #MarketingTips #SocialGrowth #SmallBusiness #ContentStrategy`,
      cta: offer,
    },
    {
      platform: 'LinkedIn',
      format: 'Founder Insight',
      caption: `Why do most ${audience} miss this simple lever?\n\n${core}\n\nAt ${brand}, we focus on practical execution that turns attention into measurable revenue:\n• Lead with the real customer problem\n• Keep the offer crystal clear\n• Measure results every week\n\nWant to see how this applies to your team? Reply "PLAYBOOK" or ${offer.toLowerCase()}.`,
      hashtags: `#${tagBase} #GrowthStrategy #B2BMarketing #CustomerAcquisition`,
      cta: 'Reply PLAYBOOK',
    },
    {
      platform: 'TikTok',
      format: '30s Video Script',
      caption: `[HOOK 0-3s] "If you are part of ${audience}, stop scrolling — this saves hours every week."\n\n[BODY 3-20s] ${core}\n\n[CTA 20-30s] "Want the shortcut from ${brand}? Comment START or check the link in bio: ${offer}."`,
      hashtags: `#${tagBase} #TikTokTips #GrowOnTikTok #BusinessOwner`,
      cta: 'Comment START',
    },
    {
      platform: 'X',
      format: 'Concise Post',
      caption: `Quick win for ${audience}:\n\n${core.slice(0, 120)}\n\nNext step: ${offer}.`,
      hashtags: `#${tagBase} #Growth #Marketing`,
      cta: offer,
    },
    {
      platform: 'Facebook',
      format: 'Offer Post',
      caption: `3 reasons ${audience} choose ${brand}:\n\n1. ${core.slice(0, 110)}\n2. Built to deliver fast, measurable results\n3. Simple next step with zero guesswork\n\nReady to try it? Message us today or click to claim: ${offer}.`,
      hashtags: `#${tagBase} #LocalBusiness #CustomerResults`,
      cta: 'Message us today',
    },
  ];

  return raw.map((item) => ({
    ...item,
    score: scoreConversionCopy(item.caption, item.platform),
  }));
}

/**
 * Generates 3 structured A/B ad angles (PAS, Social Proof, Direct Offer).
 */
export function buildDefaultAdVariations(input: {
  offer: string;
  audience: string;
  goal: string;
  businessName?: string;
}): AdVariation[] {
  const brand = (input.businessName || 'Our team').trim();
  const offer = input.offer.trim();
  const audience = input.audience.trim() || 'your ideal customers';
  const goal = input.goal.trim() || 'Leads';
  const ctaLabel =
    goal === 'Sales' ? 'Shop Now' : goal === 'Bookings' ? 'Book Free Call' : goal === 'Traffic' ? 'Learn More' : 'Claim Offer';

  const candidates = [
    {
      angle: 'Problem-Agitate-Solve',
      headline: `Stop losing time on what does not convert`,
      primaryText: `Still struggling to get consistent results for ${audience}?\n\n${brand} built a simpler path: ${offer}.\n\nClick "${ctaLabel}" today to start in under 5 minutes.`,
      ctaLabel,
      visualBrief: 'Split-screen visual: stressed manual workflow vs. calm, clean outcome with bold 4-word headline.',
    },
    {
      angle: 'Outcome & Proof',
      headline: `A faster way for ${audience} to win`,
      primaryText: `Why are ${audience} switching to ${brand}?\n\nClear execution, faster momentum, and measurable ROI with ${offer}.\n\nTap "${ctaLabel}" to see the exact plan.`,
      ctaLabel,
      visualBrief: 'Bright product/result card with 3 short bullet callouts and crisp brand color frame.',
    },
    {
      angle: 'Direct Offer & Action',
      headline: `${offer.slice(0, 56)}`,
      primaryText: `Ready to turn attention into real ${goal.toLowerCase()}?\n\n${brand} is offering ${offer} for ${audience} this week.\n\nClick "${ctaLabel}" now to lock it in.`,
      ctaLabel,
      visualBrief: 'High-contrast offer graphic with clear benefit line, single CTA pill, and minimal text.',
    },
  ];

  return candidates.map((c) => ({
    ...c,
    score: scoreConversionCopy(`${c.headline}\n${c.primaryText}`, 'Instagram'),
  }));
}

/**
 * Validates a public campaign landing URL and generates clean attribution UTM links
 * for standard marketing channels.
 */
export function buildUtmAttributionLinks(input: {
  baseUrl: string;
  campaignName: string;
  contentLabel?: string;
}): { ok: true; links: UtmBuildResult[] } | { ok: false; error: string } {
  const checked = validatePublicWebsiteUrl(input.baseUrl);
  if (!checked.ok) return checked;

  const campaign = campaignKey(input.campaignName) || 'launch-campaign';
  const content = input.contentLabel ? slugify(input.contentLabel, '') : '';

  const channels: Array<{ channel: string; source: string; medium: string }> = [
    { channel: 'Instagram Bio / Stories', source: 'instagram', medium: 'social' },
    { channel: 'TikTok Bio / Video', source: 'tiktok', medium: 'social' },
    { channel: 'LinkedIn Post / DM', source: 'linkedin', medium: 'social' },
    { channel: 'Meta Paid Ads', source: 'meta', medium: 'paid_social' },
    { channel: 'Google Search Ads', source: 'google', medium: 'cpc' },
    { channel: 'Email Newsletter', source: 'email', medium: 'newsletter' },
  ];

  const links = channels.map((ch) => {
    const u = new URL(checked.url);
    u.searchParams.set('utm_source', ch.source);
    u.searchParams.set('utm_medium', ch.medium);
    u.searchParams.set('utm_campaign', campaign);
    if (content) u.searchParams.set('utm_content', content);
    return {
      channel: ch.channel,
      source: ch.source,
      medium: ch.medium,
      campaign,
      url: u.toString(),
    };
  });

  return { ok: true, links };
}

/**
 * Computes healthy margin guidance for Owner SaaS pricing plans.
 */
export function computePlanMarginGuidance(input: {
  monthlyPriceUsd: number;
  maxAiCreditsPerMonth: number;
  estimatedCostPerCreditUsd?: number;
}) {
  const costPerCredit = input.estimatedCostPerCreditUsd ?? 0.008;
  const maxEstimatedAiCostUsd = Math.round(input.maxAiCreditsPerMonth * costPerCredit * 100) / 100;
  const worstCaseMarginUsd = Math.round((input.monthlyPriceUsd - maxEstimatedAiCostUsd) * 100) / 100;
  const worstCaseMarginPct =
    input.monthlyPriceUsd > 0 ? Math.round((worstCaseMarginUsd / input.monthlyPriceUsd) * 1000) / 10 : 0;
  return {
    maxEstimatedAiCostUsd,
    worstCaseMarginUsd,
    worstCaseMarginPct,
    healthy: worstCaseMarginPct >= 55,
  };
}
