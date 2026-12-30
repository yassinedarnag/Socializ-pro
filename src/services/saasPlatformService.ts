import crypto from 'node:crypto';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  clients,
  customerBrandKits,
  customerCampaignMetrics,
  posts,
  saasPlans,
  socialAccounts,
  socialConnections,
  workspaceSubscriptions,
  workspaceUsageMonthly,
  workspaces,
} from '../db/schema.ts';
import { generateSmartCompletionWithFallback } from '../lib/agentPlatform.ts';
import { isLinkedInConfigured } from './linkedin.ts';
import { safeFetchWithRetry } from './integrationClients.ts';
import {
  buildDefaultGrowthPlan,
  computeMarketingRoi,
  computeSaasUnitEconomics,
  evaluateEntitlement,
  evaluateQuotaUsage,
  validatePublicWebsiteUrl,
  type BrandKitDraftInput,
} from '../utils/saasGrowthEngine.ts';
import { stripHtmlToText } from '../utils/aiGuardrails.ts';

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().slice(0, 10)}`;
}

export function currentPeriodYm(date = new Date()): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export const DEFAULT_SAAS_PLANS = [
  {
    id: 'plan-starter',
    slug: 'starter',
    name: 'Starter',
    audienceLabel: 'For solo creators & local shops',
    monthlyPriceUsd: 29,
    annualPriceUsd: 290,
    maxPostsPerMonth: 30,
    maxAiCreditsPerMonth: 300,
    maxSocialAccounts: 3,
    maxTeamSeats: 2,
    maxEmailsPerMonth: 1000,
    features: [
      '30 scheduled social posts per month',
      'AI Brand Kit & 7-day growth planner',
      '300 AI copy & hook credits per month',
      'Leads inbox & campaign ROI tracker',
    ],
    sortOrder: 1,
  },
  {
    id: 'plan-growth',
    slug: 'growth',
    name: 'Growth',
    audienceLabel: 'For scaling brands & agencies',
    monthlyPriceUsd: 79,
    annualPriceUsd: 790,
    maxPostsPerMonth: 120,
    maxAiCreditsPerMonth: 1200,
    maxSocialAccounts: 8,
    maxTeamSeats: 5,
    maxEmailsPerMonth: 5000,
    features: [
      '120 social posts per month',
      'Website auto-onboarding & multi-format ads',
      '1,200 AI copy, script & visual brief credits',
      'Full ROAS / CPL profit attribution per channel',
    ],
    sortOrder: 2,
  },
  {
    id: 'plan-scale',
    slug: 'scale',
    name: 'Scale',
    audienceLabel: 'For high-volume marketing teams',
    monthlyPriceUsd: 199,
    annualPriceUsd: 1990,
    maxPostsPerMonth: 500,
    maxAiCreditsPerMonth: 5000,
    maxSocialAccounts: 25,
    maxTeamSeats: 20,
    maxEmailsPerMonth: 25000,
    features: [
      '500 posts per month',
      '5,000 AI generation credits per month',
      'Larger monthly AI budget',
    ],
    sortOrder: 3,
  },
] as const;

export async function ensureDefaultSaasPlans() {
  for (const plan of DEFAULT_SAAS_PLANS) {
    await db
      .insert(saasPlans)
      .values({
        id: plan.id,
        slug: plan.slug,
        name: plan.name,
        audienceLabel: plan.audienceLabel,
        monthlyPriceUsd: plan.monthlyPriceUsd,
        annualPriceUsd: plan.annualPriceUsd,
        maxPostsPerMonth: plan.maxPostsPerMonth,
        maxAiCreditsPerMonth: plan.maxAiCreditsPerMonth,
        maxSocialAccounts: plan.maxSocialAccounts,
        maxTeamSeats: plan.maxTeamSeats,
        maxEmailsPerMonth: plan.maxEmailsPerMonth,
        features: [...plan.features],
        isActive: true,
        sortOrder: plan.sortOrder,
      })
      .onConflictDoNothing();
  }
}

export async function ensureWorkspaceSubscription(workspaceId: string, preferredPlanSlug = 'starter', status = 'trialing') {
  await ensureDefaultSaasPlans();
  const [existing] = await db
    .select()
    .from(workspaceSubscriptions)
    .where(eq(workspaceSubscriptions.workspaceId, workspaceId))
    .limit(1);
  if (existing) return existing;

  const [plan] = await db
    .select()
    .from(saasPlans)
    .where(eq(saasPlans.slug, preferredPlanSlug))
    .limit(1);
  const fallbackPlan = plan ?? (await db.select().from(saasPlans).orderBy(asc(saasPlans.sortOrder)).limit(1))[0];
  const now = new Date();
  const periodEnd = new Date(now.getTime() + 14 * 86_400_000);

  const [created] = await db
    .insert(workspaceSubscriptions)
    .values({
      id: newId('sub'),
      workspaceId,
      planId: fallbackPlan.id,
      status,
      billingCycle: 'monthly',
      aiCostBudgetUsd: Math.max(5, Math.round(fallbackPlan.monthlyPriceUsd * 0.25)),
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
    })
    .returning();
  return created;
}

export async function ensureMonthlyUsage(workspaceId: string, periodYm = currentPeriodYm()): Promise<typeof workspaceUsageMonthly.$inferSelect> {
  const [existing] = await db
    .select()
    .from(workspaceUsageMonthly)
    .where(and(eq(workspaceUsageMonthly.workspaceId, workspaceId), eq(workspaceUsageMonthly.periodYm, periodYm)))
    .limit(1);
  if (existing) return existing;

  const [created] = await db.insert(workspaceUsageMonthly).values({ id: newId('use'), workspaceId, periodYm }).onConflictDoNothing().returning();
  // Another request created it a moment ago.
  return created ?? ensureMonthlyUsage(workspaceId, periodYm);
}

export async function recordWorkspaceUsageDelta(
  workspaceId: string,
  delta: Partial<{
    postsCreated: number;
    postsScheduled: number;
    aiCreditsUsed: number;
    aiCostUsd: number;
    imagesGenerated: number;
    videosGenerated: number;
    leadsCaptured: number;
  }>,
) {
  const usage = await ensureMonthlyUsage(workspaceId);
  const [updated] = await db
    .update(workspaceUsageMonthly)
    .set({
      postsCreated: sql`${workspaceUsageMonthly.postsCreated} + ${delta.postsCreated ?? 0}`,
      postsScheduled: sql`${workspaceUsageMonthly.postsScheduled} + ${delta.postsScheduled ?? 0}`,
      aiCreditsUsed: sql`${workspaceUsageMonthly.aiCreditsUsed} + ${delta.aiCreditsUsed ?? 0}`,
      aiCostUsd: sql`${workspaceUsageMonthly.aiCostUsd} + ${delta.aiCostUsd ?? 0}`,
      imagesGenerated: sql`${workspaceUsageMonthly.imagesGenerated} + ${delta.imagesGenerated ?? 0}`,
      videosGenerated: sql`${workspaceUsageMonthly.videosGenerated} + ${delta.videosGenerated ?? 0}`,
      leadsCaptured: sql`${workspaceUsageMonthly.leadsCaptured} + ${delta.leadsCaptured ?? 0}`,
      updatedAt: new Date(),
    })
    .where(eq(workspaceUsageMonthly.id, usage.id))
    .returning();
  return updated;
}

export async function ensureCustomerBrandKit(workspaceId: string, businessNameHint = '') {
  const [existing] = await db
    .select()
    .from(customerBrandKits)
    .where(eq(customerBrandKits.workspaceId, workspaceId))
    .limit(1);
  if (existing) return existing;

  const [created] = await db
    .insert(customerBrandKits)
    .values({
      id: newId('brk'),
      workspaceId,
      businessName: businessNameHint || 'My Brand',
      contentPillars: ['Problem & Pain Point', 'How-To Tips', 'Customer Proof', 'Direct Offer'],
      preferredPlatforms: ['Instagram', 'LinkedIn', 'TikTok'],
      onboardingCompleted: false,
    })
    .returning();
  return created;
}

export async function getOwnerSaasOverview() {
  await ensureDefaultSaasPlans();
  const periodYm = currentPeriodYm();

  const [allPlans, allWorkspaces, allSubs, allUsage] = await Promise.all([
    db.select().from(saasPlans).orderBy(asc(saasPlans.sortOrder)),
    db.select().from(workspaces).orderBy(desc(workspaces.createdAt)),
    db.select().from(workspaceSubscriptions),
    db.select().from(workspaceUsageMonthly).where(eq(workspaceUsageMonthly.periodYm, periodYm)),
  ]);

  const planById = new Map(allPlans.map((p) => [p.id, p]));
  const subByWs = new Map(allSubs.map((s) => [s.workspaceId, s]));
  const usageByWs = new Map(allUsage.map((u) => [u.workspaceId, u]));

  const unitInputs = [];
  const tenantRows = [];

  for (const ws of allWorkspaces) {
    let sub = subByWs.get(ws.id);
    if (!sub) {
      const slug = ws.type === 'internal_company' ? 'scale' : 'starter';
      const defaultStatus = ws.type === 'internal_company' ? 'active' : 'trialing';
      sub = await ensureWorkspaceSubscription(ws.id, slug, defaultStatus);
    }
    const plan = planById.get(sub.planId) ?? allPlans[0];
    const usage = usageByWs.get(ws.id);
    const effectiveFee =
      sub.customMonthlyFeeUsd !== null && sub.customMonthlyFeeUsd !== undefined
        ? Number(sub.customMonthlyFeeUsd)
        : sub.billingCycle === 'annual'
          ? Math.round((plan.annualPriceUsd / 12) * 100) / 100
          : Number(plan.monthlyPriceUsd);

    unitInputs.push({
      workspaceId: ws.id,
      workspaceName: ws.name,
      planName: plan.name,
      subscriptionStatus: sub.status,
      billingCycle: sub.billingCycle,
      monthlyFeeUsd: ws.type === 'internal_company' && sub.customMonthlyFeeUsd === null ? 0 : effectiveFee,
      aiCostUsd: usage?.aiCostUsd ?? 0,
      postsCreated: usage?.postsCreated ?? 0,
      aiCreditsUsed: usage?.aiCreditsUsed ?? 0,
    });

    tenantRows.push({
      workspaceId: ws.id,
      name: ws.name,
      type: ws.type,
      industry: ws.industry,
      status: ws.status,
      createdAt: ws.createdAt.toISOString(),
      subscription: {
        id: sub.id,
        planId: sub.planId,
        planSlug: plan.slug,
        planName: plan.name,
        status: sub.status,
        billingCycle: sub.billingCycle,
        effectiveMonthlyFeeUsd: ws.type === 'internal_company' && sub.customMonthlyFeeUsd === null ? 0 : effectiveFee,
        aiCostBudgetUsd: sub.aiCostBudgetUsd,
        currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
        notes: sub.notes,
      },
      usage: {
        periodYm,
        postsCreated: usage?.postsCreated ?? 0,
        postsLimit: plan.maxPostsPerMonth,
        aiCreditsUsed: usage?.aiCreditsUsed ?? 0,
        aiCreditsLimit: plan.maxAiCreditsPerMonth,
        aiCostUsd: usage?.aiCostUsd ?? 0,
        leadsCaptured: usage?.leadsCaptured ?? 0,
      },
    });
  }

  const portfolio = computeSaasUnitEconomics(unitInputs);
  const econByWs = new Map(portfolio.tenants.map((t) => [t.workspaceId, t]));

  return {
    periodYm,
    plans: allPlans,
    summary: {
      totalTenants: portfolio.totalTenants,
      payingTenants: portfolio.payingTenants,
      trialingTenants: portfolio.trialingTenants,
      totalMrrUsd: portfolio.totalMrrUsd,
      projectedArrUsd: portfolio.projectedArrUsd,
      totalAiCostUsd: portfolio.totalAiCostUsd,
      totalGrossMarginUsd: portfolio.totalGrossMarginUsd,
      portfolioMarginPct: portfolio.portfolioMarginPct,
      arpuUsd: portfolio.arpuUsd,
    },
    tenants: tenantRows.map((row) => ({
      ...row,
      economics: econByWs.get(row.workspaceId) ?? null,
    })),
  };
}

export async function getCustomerPortalOverview(workspaceId: string) {
  await ensureDefaultSaasPlans();
  const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
  if (!ws) throw new Error('Workspace not found.');

  const [plans, sub, usage, brandKit, postRows, socialRows, leadRows, metricRows, connections] = await Promise.all([
    db.select().from(saasPlans).where(eq(saasPlans.isActive, true)).orderBy(asc(saasPlans.sortOrder)),
    ensureWorkspaceSubscription(workspaceId, 'starter', 'trialing'),
    ensureMonthlyUsage(workspaceId),
    ensureCustomerBrandKit(workspaceId, ws.name),
    db.select().from(posts).where(eq(posts.workspaceId, workspaceId)).orderBy(desc(posts.createdAt)),
    db.select().from(socialAccounts).where(eq(socialAccounts.workspaceId, workspaceId)),
    db.select().from(clients).where(eq(clients.workspaceId, workspaceId)).orderBy(desc(clients.createdAt)),
    db.select().from(customerCampaignMetrics).where(eq(customerCampaignMetrics.workspaceId, workspaceId)).orderBy(desc(customerCampaignMetrics.createdAt)),
    // Named columns only: the row also holds an access token.
    db
      .select({ platform: socialConnections.platform, displayName: socialConnections.displayName, expiresAt: socialConnections.expiresAt })
      .from(socialConnections)
      .where(eq(socialConnections.workspaceId, workspaceId)),
  ]);

  const currentPlan = plans.find((p) => p.id === sub.planId) ?? plans[0];
  const roi = computeMarketingRoi(metricRows);
  const postQuota = evaluateQuotaUsage(usage.postsCreated, currentPlan?.maxPostsPerMonth ?? 30);
  const creditQuota = evaluateQuotaUsage(usage.aiCreditsUsed, currentPlan?.maxAiCreditsPerMonth ?? 300);

  const linkedin = connections.find((c) => c.platform === 'linkedin');
  const entitlement = evaluateEntitlement(sub);

  const checklist = [
    { id: 'brand', label: 'Complete your Brand Kit & audience', done: brandKit.onboardingCompleted, section: 'brand' },
    { id: 'plan', label: 'Generate your first 7-day social plan', done: postRows.length >= 3, section: 'studio' },
    { id: 'linkedin', label: 'Connect LinkedIn', done: Boolean(linkedin), section: 'calendar' },
    { id: 'calendar', label: 'Approve at least 1 scheduled post', done: postRows.some((p) => p.status === 'scheduled' || p.status === 'published'), section: 'calendar' },
    { id: 'leads', label: 'Add or capture your first customer lead', done: leadRows.length > 0, section: 'leads' },
    { id: 'roi', label: 'Log a campaign to track real ROAS & profit', done: metricRows.length > 0, section: 'roi' },
  ];

  return {
    workspace: {
      id: ws.id,
      name: ws.name,
      industry: ws.industry,
      currency: ws.currency,
      type: ws.type,
    },
    subscription: {
      id: sub.id,
      status: sub.status,
      billingCycle: sub.billingCycle,
      currentPeriodEnd: sub.currentPeriodEnd.toISOString(),
      plan: currentPlan,
      canManageBilling: Boolean(sub.stripeCustomerId),
      blockedReason: entitlement.ok ? null : entitlement.reason,
    },
    linkedin: {
      available: isLinkedInConfigured(),
      connected: Boolean(linkedin && linkedin.expiresAt.getTime() > Date.now()),
      displayName: linkedin?.displayName ?? null,
      expiresAt: linkedin?.expiresAt.toISOString() ?? null,
    },
    plans,
    quotas: {
      periodYm: usage.periodYm,
      posts: postQuota,
      aiCredits: creditQuota,
      socialAccountsUsed: socialRows.length,
      socialAccountsLimit: currentPlan?.maxSocialAccounts ?? 3,
    },
    brandKit,
    posts: postRows.slice(0, 60),
    socialAccounts: socialRows,
    // Open leads first: thousands of imported buyers must not push them out of the inbox.
    leads: [...leadRows.filter((l) => l.pipelineStage !== 'won'), ...leadRows.filter((l) => l.pipelineStage === 'won')].slice(0, 60),
    campaigns: metricRows,
    roi,
    checklist,
  };
}

export async function scanWebsiteForBrandKit(workspaceId: string, rawUrl: string) {
  const check = validatePublicWebsiteUrl(rawUrl);
  if (!check.ok) {
    throw new Error(check.error);
  }

  let pageText = '';
  let fetched = false;
  let fetchNote = '';

  try {
    const resp = await safeFetchWithRetry(
      check.url,
      {
        method: 'GET',
        headers: { 'User-Agent': 'MultiverseAdvanceBot/1.0 (+brand-onboarding)' },
      },
      { timeoutMs: 7000, maxRetries: 1 },
    );
    let parsedTitle = '';
    if (resp.ok) {
      const html = (await resp.text()).slice(0, 120_000);
      const parsed = stripHtmlToText(html);
      parsedTitle = parsed.title?.trim() || '';
      pageText = [parsedTitle, parsed.text].filter(Boolean).join('\n').slice(0, 5000);
      fetched = pageText.length >= 40;
    } else {
      fetchNote = `Site returned HTTP ${resp.status}. You can still edit fields manually.`;
    }
  } catch (err) {
    fetchNote = err instanceof Error ? err.message : 'Unable to fetch website content right now.';
  }

  const host = new URL(check.url).hostname.replace(/^www\./, '');
  const guessedName = host.split('.')[0]?.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) || 'My Brand';

  let extracted: Partial<BrandKitDraftInput> = {
    businessName: guessedName,
    industry: 'Digital Business',
    targetAudience: 'High-intent customers looking for reliable solutions',
    brandVoice: 'Clear, confident, and outcome-focused',
    primaryOffer: 'Core product or service',
    contentPillars: ['Problem & Pain Point', 'Customer Proof', 'Actionable How-To', 'Direct Offer'],
    preferredPlatforms: ['Instagram', 'LinkedIn', 'TikTok'],
  };

  if (fetched) {
    try {
      const aiRes = await generateSmartCompletionWithFallback({
        workspaceId,
        tier: 'fast',
        jsonMode: true,
        systemInstruction: 'Extract a concise marketing Brand Kit from the website text. Return strict JSON with keys: businessName, industry, targetAudience, brandVoice, primaryOffer, contentPillars (array of 4 short strings), preferredPlatforms (array of 3 from Instagram, TikTok, LinkedIn, X, YouTube, Facebook).',
        userPrompt: `Website URL: ${check.url}\n\nExtracted Text:\n${pageText.slice(0, 3500)}`,
      });
      const parsed = JSON.parse(aiRes.text) as Record<string, unknown>;
      extracted = {
        businessName: String(parsed.businessName || guessedName).slice(0, 100),
        industry: String(parsed.industry || 'Digital Business').slice(0, 80),
        targetAudience: String(parsed.targetAudience || extracted.targetAudience).slice(0, 240),
        brandVoice: String(parsed.brandVoice || extracted.brandVoice).slice(0, 180),
        primaryOffer: String(parsed.primaryOffer || extracted.primaryOffer).slice(0, 240),
        contentPillars: Array.isArray(parsed.contentPillars)
          ? parsed.contentPillars.map(String).filter(Boolean).slice(0, 6)
          : extracted.contentPillars,
        preferredPlatforms: Array.isArray(parsed.preferredPlatforms)
          ? parsed.preferredPlatforms.map(String).filter(Boolean).slice(0, 5)
          : extracted.preferredPlatforms,
      };
      await recordWorkspaceUsageDelta(workspaceId, { aiCreditsUsed: 5, aiCostUsd: aiRes.estimatedCostUsd });
    } catch {
      fetchNote = fetchNote || 'AI extraction unavailable; pre-filled from domain metadata.';
    }
  }

  return {
    url: check.url,
    fetched,
    note: fetchNote || 'Website analyzed successfully.',
    suggested: extracted,
  };
}

export async function generateCustomerGrowthPlan(workspaceId: string, days = 7, saveToCalendar = true) {
  const overview = await getCustomerPortalOverview(workspaceId);
  const safeDays = Math.max(1, Math.min(14, Math.floor(days)));

  if (saveToCalendar && overview.quotas.posts.remaining < safeDays) {
    throw new Error(`Monthly post limit reached (${overview.quotas.posts.used}/${overview.quotas.posts.limit}). Upgrade your plan to schedule more posts.`);
  }

  const kit: BrandKitDraftInput = {
    businessName: overview.brandKit.businessName || overview.workspace.name,
    industry: overview.brandKit.industry || overview.workspace.industry,
    targetAudience: overview.brandKit.targetAudience || 'growth-minded buyers',
    brandVoice: overview.brandKit.brandVoice,
    primaryOffer: overview.brandKit.primaryOffer || 'core service',
    contentPillars: overview.brandKit.contentPillars,
    preferredPlatforms: overview.brandKit.preferredPlatforms,
  };

  let items = buildDefaultGrowthPlan(kit, safeDays);
  let generatedBy = 'deterministic_blueprint';

  try {
    if (overview.quotas.aiCredits.remaining < safeDays * 4) throw new Error('AI credits used up'); // keep the free template
    const aiOut = await generateSmartCompletionWithFallback({
      workspaceId,
      tier: 'fast',
      jsonMode: true,
      systemInstruction: 'You are a conversion-focused social media strategist. Return JSON {"posts":[{"dayOffset":1,"platform":"Instagram","format":"short_video","pillar":"...","hook":"...","caption":"...","callToAction":"...","hashtags":["#a","#b"]}]} with high-converting, specific, non-generic copy.',
      userPrompt: `Create a ${safeDays}-day social growth plan.\nBrand: ${kit.businessName}\nIndustry: ${kit.industry}\nAudience: ${kit.targetAudience}\nVoice: ${kit.brandVoice}\nOffer: ${kit.primaryOffer}\nPillars: ${kit.contentPillars.join(', ')}\nPlatforms: ${kit.preferredPlatforms.join(', ')}`,
    });
    const parsed = JSON.parse(aiOut.text) as { posts?: Array<Record<string, unknown>> };
    if (Array.isArray(parsed.posts) && parsed.posts.length > 0) {
      items = parsed.posts.slice(0, safeDays).map((p, idx) => ({
        dayOffset: Number(p.dayOffset || idx + 1),
        platform: String(p.platform || kit.preferredPlatforms[idx % kit.preferredPlatforms.length] || 'Instagram'),
        format: (['carousel', 'short_video', 'story', 'post', 'thread'].includes(String(p.format)) ? String(p.format) : 'post') as 'carousel' | 'short_video' | 'story' | 'post' | 'thread',
        pillar: String(p.pillar || kit.contentPillars[idx % Math.max(1, kit.contentPillars.length)] || 'Value'),
        hook: String(p.hook || '').slice(0, 220),
        caption: String(p.caption || '').slice(0, 1500),
        callToAction: String(p.callToAction || '').slice(0, 240),
        hashtags: Array.isArray(p.hashtags) ? p.hashtags.map(String).slice(0, 6) : [],
      }));
      generatedBy = aiOut.model || 'ai_router';
    }
    await recordWorkspaceUsageDelta(workspaceId, { aiCreditsUsed: safeDays * 4, aiCostUsd: aiOut.estimatedCostUsd });
  } catch {
    // Gracefully retain deterministic blueprint if AI provider is offline
  }

  const savedPostIds: string[] = [];
  if (saveToCalendar) {
    const now = Date.now();
    for (const item of items) {
      const scheduledDate = new Date(now + item.dayOffset * 86_400_000).toISOString().slice(0, 10);
      const id = newId('pst');
      await db.insert(posts).values({
        id,
        workspaceId,
        platform: item.platform,
        handle: `@${kit.businessName.toLowerCase().replace(/[^a-z0-9]/g, '') || 'brand'}`,
        caption: item.caption || `${item.hook}\n\n${item.callToAction}`,
        hashtags: item.hashtags.join(' '),
        status: 'draft',
        scheduledFor: scheduledDate,
        publishMode: 'manual_draft',
      });
      savedPostIds.push(id);
    }
    await recordWorkspaceUsageDelta(workspaceId, { postsCreated: savedPostIds.length });
  }

  return {
    generatedBy,
    days: safeDays,
    savedCount: savedPostIds.length,
    posts: items,
  };
}
