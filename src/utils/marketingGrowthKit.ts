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
/** The writing check knows only English words. In another language its score and tips would be wrong, so they are not shown. */
export const canCheckWriting = (text: string) => /\b(the|and|you|your|our|with|is|are|we|for|this|from|us|it|get)\b/i.test(text) && !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(text);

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
 * The same message shaped for five networks, without an AI. Only the customer's own words are used:
 * these texts are published under their name, so nothing is claimed for them.
 */
export function repurposeToOmnichannel(input: {
  sourceContent: string;
  businessName?: string;
  targetAudience?: string;
  primaryOffer?: string;
  brandVoice?: string;
}): RepurposedDraft[] {
  const brand = (input.businessName || '').trim();
  const offer = (input.primaryOffer || '').trim() || 'Send us a message';
  const core = input.sourceContent.trim().replace(/[ \t]+/g, ' ').slice(0, 600);
  const short = core.length > 180 ? `${core.slice(0, 180).replace(/\s+\S*$/, '')}…` : core;
  const tag = brand ? `#${slugify(brand, 'brand').replace(/-/g, '')}` : '';
  const from = brand ? `\n\n${brand}` : '';

  const raw: Array<{ platform: SocialChannel; format: string; caption: string; hashtags: string; cta: string }> = [
    { platform: 'Instagram', format: 'Carousel Post', caption: `${core}\n\n${offer}.\n\nSave this post for later.`, hashtags: tag, cta: offer },
    { platform: 'LinkedIn', format: 'Post', caption: `${core}\n\nWhat is your view? Write it in the comments.\n\n${offer}.${from}`, hashtags: tag, cta: offer },
    { platform: 'TikTok', format: 'Short Video Script', caption: `[START] Say the main point in one sentence.\n\n[MIDDLE] ${short}\n\n[END] ${offer}. Write us a comment.`, hashtags: tag, cta: 'Write us a comment' },
    { platform: 'X', format: 'Concise Post', caption: `${short}\n\n${offer}.`, hashtags: tag, cta: offer },
    { platform: 'Facebook', format: 'Post', caption: `${core}\n\nDo you have a question? Send us a message.\n\n${offer}.${from}`, hashtags: tag, cta: 'Send us a message' },
  ];

  return raw.map((item) => ({
    ...item,
    score: scoreConversionCopy(item.caption, item.platform),
  }));
}

/** Three ads without an AI, each with another angle. They state the offer and nothing that was not checked. */
export function buildDefaultAdVariations(input: {
  offer: string;
  audience: string;
  goal: string;
  businessName?: string;
}): AdVariation[] {
  const brand = (input.businessName || 'our team').trim();
  const offer = input.offer.trim();
  const audience = input.audience.trim();
  const goal = input.goal.trim() || 'Leads';
  const ctaLabel = goal === 'Sales' ? 'Shop Now' : goal === 'Bookings' ? 'Book Now' : goal === 'Traffic' ? 'Learn More' : 'Contact Us';
  const forWhom = audience ? ` for ${audience}` : '';

  const candidates = [
    {
      angle: 'The offer',
      headline: offer.slice(0, 56),
      primaryText: `${offer}${forWhom}, from ${brand}.\n\nClick "${ctaLabel}" to start.`,
      ctaLabel,
      visualBrief: 'A clear picture of the product or service with the offer as a short headline.',
    },
    {
      angle: 'The question',
      headline: `Looking for ${offer.slice(0, 44)}?`,
      primaryText: `What matters most to you?\n\nTell ${brand} what you need, and ask anything about ${offer}.\n\nClick "${ctaLabel}".`,
      ctaLabel,
      visualBrief: 'A person from your team in a real work situation, looking at the camera.',
    },
    {
      angle: 'How it works',
      headline: 'How does it work?',
      primaryText: `See what you get with ${offer} and how to start with ${brand}.\n\nClick "${ctaLabel}".`,
      ctaLabel,
      visualBrief: 'Three simple pictures that show the steps from first contact to the result.',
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
