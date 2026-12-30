// Pure business logic for SaaS monetization, unit economics, quotas, marketing ROI, and customer growth plans.

export type MarginHealthBand = 'healthy' | 'watch' | 'negative';
export type QuotaStatus = 'ok' | 'warning' | 'exceeded';

export interface TenantUnitInput {
  workspaceId: string;
  workspaceName: string;
  planName: string;
  subscriptionStatus: string;
  billingCycle: string;
  monthlyFeeUsd: number;
  aiCostUsd: number;
  postsCreated: number;
  aiCreditsUsed: number;
}

export interface TenantEconomics {
  workspaceId: string;
  workspaceName: string;
  planName: string;
  subscriptionStatus: string;
  effectiveMrrUsd: number;
  aiCostUsd: number;
  grossMarginUsd: number;
  grossMarginPct: number | null;
  marginBand: MarginHealthBand;
  costPerPostUsd: number | null;
}

export interface SaasPortfolioSummary {
  totalTenants: number;
  payingTenants: number;
  trialingTenants: number;
  totalMrrUsd: number;
  projectedArrUsd: number;
  totalAiCostUsd: number;
  totalGrossMarginUsd: number;
  portfolioMarginPct: number | null;
  arpuUsd: number | null;
  tenants: TenantEconomics[];
}

function round2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

export function computeSaasUnitEconomics(inputs: TenantUnitInput[]): SaasPortfolioSummary {
  let totalMrr = 0;
  let totalAiCost = 0;
  let payingTenants = 0;
  let trialingTenants = 0;

  const tenants: TenantEconomics[] = inputs.map((t) => {
    const isPaying = t.subscriptionStatus === 'active' || t.subscriptionStatus === 'past_due';
    const isTrial = t.subscriptionStatus === 'trialing';
    const effectiveMrr = isPaying ? Math.max(0, round2(t.monthlyFeeUsd)) : 0;
    const aiCost = Math.max(0, round2(t.aiCostUsd));
    const grossMarginUsd = round2(effectiveMrr - aiCost);
    const grossMarginPct = effectiveMrr > 0 ? round2((grossMarginUsd / effectiveMrr) * 100) : null;

    let marginBand: MarginHealthBand = 'healthy';
    if (grossMarginUsd < 0) marginBand = 'negative';
    else if (grossMarginPct !== null && grossMarginPct < 60) marginBand = 'watch';
    else if (effectiveMrr === 0 && aiCost > 0) marginBand = 'negative';

    if (isPaying && effectiveMrr > 0) payingTenants += 1;
    if (isTrial) trialingTenants += 1;
    totalMrr += effectiveMrr;
    totalAiCost += aiCost;

    const costPerPostUsd = t.postsCreated > 0 ? round2(aiCost / t.postsCreated) : null;

    return {
      workspaceId: t.workspaceId,
      workspaceName: t.workspaceName,
      planName: t.planName,
      subscriptionStatus: t.subscriptionStatus,
      effectiveMrrUsd: effectiveMrr,
      aiCostUsd: aiCost,
      grossMarginUsd,
      grossMarginPct,
      marginBand,
      costPerPostUsd,
    };
  });

  const totalMrrUsd = round2(totalMrr);
  const totalAiCostUsd = round2(totalAiCost);
  const totalGrossMarginUsd = round2(totalMrrUsd - totalAiCostUsd);
  const portfolioMarginPct = totalMrrUsd > 0 ? round2((totalGrossMarginUsd / totalMrrUsd) * 100) : null;
  const arpuUsd = payingTenants > 0 ? round2(totalMrrUsd / payingTenants) : null;

  return {
    totalTenants: inputs.length,
    payingTenants,
    trialingTenants,
    totalMrrUsd,
    projectedArrUsd: round2(totalMrrUsd * 12),
    totalAiCostUsd,
    totalGrossMarginUsd,
    portfolioMarginPct,
    arpuUsd,
    tenants,
  };
}

export interface QuotaEvaluation {
  used: number;
  limit: number;
  remaining: number;
  pct: number;
  status: QuotaStatus;
}

export function evaluateQuotaUsage(used: number, limit: number): QuotaEvaluation {
  const safeUsed = Math.max(0, Math.floor(Number.isFinite(used) ? used : 0));
  const safeLimit = Math.max(1, Math.floor(Number.isFinite(limit) ? limit : 1));
  const remaining = Math.max(0, safeLimit - safeUsed);
  const pct = Math.min(100, round2((safeUsed / safeLimit) * 100));

  let status: QuotaStatus = 'ok';
  if (safeUsed >= safeLimit) status = 'exceeded';
  else if (pct >= 80) status = 'warning';

  return { used: safeUsed, limit: safeLimit, remaining, pct, status };
}

export interface CampaignMetricRow {
  platform: string;
  adSpendUsd: number;
  impressions: number;
  clicks: number;
  leads: number;
  conversions: number;
  revenueUsd: number;
}

export interface MarketingRoiSummary {
  totalSpendUsd: number;
  totalRevenueUsd: number;
  netProfitUsd: number;
  totalImpressions: number;
  totalClicks: number;
  totalLeads: number;
  totalConversions: number;
  roas: number | null;
  roiPct: number | null;
  ctrPct: number | null;
  cplUsd: number | null;
  cpaUsd: number | null;
  conversionRatePct: number | null;
  byPlatform: Array<{
    platform: string;
    spendUsd: number;
    revenueUsd: number;
    netProfitUsd: number;
    leads: number;
    roas: number | null;
  }>;
}

export function computeMarketingRoi(rows: CampaignMetricRow[]): MarketingRoiSummary {
  let spend = 0;
  let revenue = 0;
  let impressions = 0;
  let clicks = 0;
  let leads = 0;
  let conversions = 0;

  const platformMap = new Map<string, { spend: number; revenue: number; leads: number }>();

  for (const r of rows) {
    const s = Math.max(0, Number(r.adSpendUsd || 0));
    const rev = Math.max(0, Number(r.revenueUsd || 0));
    const imp = Math.max(0, Number(r.impressions || 0));
    const clk = Math.max(0, Number(r.clicks || 0));
    const ld = Math.max(0, Number(r.leads || 0));
    const conv = Math.max(0, Number(r.conversions || 0));

    spend += s;
    revenue += rev;
    impressions += imp;
    clicks += clk;
    leads += ld;
    conversions += conv;

    const pKey = (r.platform || 'Other').trim() || 'Other';
    const curr = platformMap.get(pKey) ?? { spend: 0, revenue: 0, leads: 0 };
    curr.spend += s;
    curr.revenue += rev;
    curr.leads += ld;
    platformMap.set(pKey, curr);
  }

  const totalSpendUsd = round2(spend);
  const totalRevenueUsd = round2(revenue);
  const netProfitUsd = round2(totalRevenueUsd - totalSpendUsd);

  return {
    totalSpendUsd,
    totalRevenueUsd,
    netProfitUsd,
    totalImpressions: impressions,
    totalClicks: clicks,
    totalLeads: leads,
    totalConversions: conversions,
    roas: totalSpendUsd > 0 ? round2(totalRevenueUsd / totalSpendUsd) : null,
    roiPct: totalSpendUsd > 0 ? round2((netProfitUsd / totalSpendUsd) * 100) : null,
    ctrPct: impressions > 0 ? round2((clicks / impressions) * 100) : null,
    cplUsd: leads > 0 ? round2(totalSpendUsd / leads) : null,
    cpaUsd: conversions > 0 ? round2(totalSpendUsd / conversions) : null,
    conversionRatePct: leads > 0 ? round2((conversions / leads) * 100) : null,
    byPlatform: Array.from(platformMap.entries())
      .map(([platform, v]) => ({
        platform,
        spendUsd: round2(v.spend),
        revenueUsd: round2(v.revenue),
        netProfitUsd: round2(v.revenue - v.spend),
        leads: v.leads,
        roas: v.spend > 0 ? round2(v.revenue / v.spend) : null,
      }))
      .sort((a, b) => b.netProfitUsd - a.netProfitUsd),
  };
}

export interface BrandKitDraftInput {
  businessName: string;
  industry: string;
  targetAudience: string;
  brandVoice: string;
  primaryOffer: string;
  contentPillars: string[];
  preferredPlatforms: string[];
}

export interface GeneratedPostBlueprint {
  dayOffset: number;
  platform: string;
  format: 'carousel' | 'short_video' | 'story' | 'post' | 'thread';
  pillar: string;
  hook: string;
  caption: string;
  callToAction: string;
  hashtags: string[];
}

export function buildDefaultGrowthPlan(kit: BrandKitDraftInput, days = 7): GeneratedPostBlueprint[] {
  const safeDays = Math.max(1, Math.min(14, Math.floor(days)));
  const brand = kit.businessName.trim() || 'Your Brand';
  const audience = kit.targetAudience.trim() || 'growth-minded buyers';
  const offer = kit.primaryOffer.trim() || 'your core offer';
  const industryTag = (kit.industry || 'growth').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const platforms = kit.preferredPlatforms.length > 0 ? kit.preferredPlatforms : ['Instagram', 'LinkedIn', 'TikTok'];
  const pillars = kit.contentPillars.length > 0
    ? kit.contentPillars
    : ['Problem & Pain Point', 'Customer Proof', 'How-To Guide', 'Behind the Scenes', 'Direct Offer'];

  const templates: Array<{
    format: GeneratedPostBlueprint['format'];
    hook: (p: string) => string;
    body: (p: string) => string;
    cta: string;
  }> = [
    {
      format: 'short_video',
      hook: (p) => `Stop making this costly ${p.toLowerCase()} mistake.`,
      body: () => `Most ${audience} waste hours guessing what works. With ${brand}, ${offer} simplifies execution into one repeatable workflow that protects your margin.`,
      cta: 'Comment "GUIDE" and we will send the quick checklist.',
    },
    {
      format: 'carousel',
      hook: () => `3 practical shifts ${audience} can apply this week`,
      body: (p) => `Slide 1: Cut noise in ${p}. Slide 2: Standardize what converts. Slide 3: Measure cost per lead every Friday with ${brand}.`,
      cta: 'Save this post for your weekly growth review.',
    },
    {
      format: 'post',
      hook: () => `How we turned one offer into predictable weekly inquiries`,
      body: () => `When ${brand} focused on ${offer} for ${audience}, every post pointed to one clear outcome instead of ten scattered links.`,
      cta: 'Send a DM with your goal to see how it fits.',
    },
    {
      format: 'thread',
      hook: () => `The simple formula behind ${brand}'s best-performing campaigns`,
      body: (p) => `1) Lead with a real pain point. 2) Teach one fix around ${p}. 3) Close with a friction-free invitation to try ${offer}.`,
      cta: 'Follow for daily practical growth playbooks.',
    },
    {
      format: 'story',
      hook: () => `Quick poll for ${audience}: what blocks sales most today?`,
      body: () => `Reply with A (consistent leads) or B (turning clicks into buyers). Tomorrow we share our playbook for ${offer}.`,
      cta: 'Tap reply to vote now.',
    },
  ];

  const plan: GeneratedPostBlueprint[] = [];
  for (let i = 0; i < safeDays; i += 1) {
    const t = templates[i % templates.length];
    const platform = platforms[i % platforms.length];
    const pillar = pillars[i % pillars.length];
    plan.push({
      dayOffset: i + 1,
      platform,
      format: t.format,
      pillar,
      hook: t.hook(pillar),
      caption: `${t.hook(pillar)}\n\n${t.body(pillar)}\n\n${t.cta}`,
      callToAction: t.cta,
      hashtags: [`#${industryTag || 'business'}`, '#growthmarketing', `#${platform.toLowerCase().replace(/[^a-z0-9]/g, '')}`],
    });
  }
  return plan;
}

export function validatePublicWebsiteUrl(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'Website URL is required.' };
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { ok: false, error: 'Please enter a valid website URL.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// and https:// URLs are supported.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs must not include embedded credentials.' };
  }
  const host = parsed.hostname.toLowerCase();
  const isPrivate =
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^127\./.test(host) ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (isPrivate) {
    return { ok: false, error: 'Private or local network URLs cannot be scanned.' };
  }
  return { ok: true, url: parsed.toString() };
}

/** Whether a workspace may create and publish content: paid, or still inside its free trial. */
export function evaluateEntitlement(
  sub: { status: string; currentPeriodEnd: Date | string },
  now: Date = new Date(),
): { ok: true } | { ok: false; reason: string } {
  if (sub.status === 'active') return { ok: true };
  if (sub.status === 'trialing') {
    return new Date(sub.currentPeriodEnd).getTime() > now.getTime()
      ? { ok: true }
      : { ok: false, reason: 'Your free trial has ended. Choose a plan to keep creating and publishing.' };
  }
  if (sub.status === 'past_due') return { ok: false, reason: 'Your last payment failed. Update your card to continue.' };
  return { ok: false, reason: 'Your subscription has ended. Choose a plan to continue.' };
}
