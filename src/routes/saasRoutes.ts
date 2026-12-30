import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  businessTransactions,
  clients,
  customerBrandKits,
  customerCampaignMetrics,
  posts,
  saasPlans,
  socialConnections,
  workspaceMembers,
  workspaceSubscriptions,
  workspaces,
} from '../db/schema.ts';
import { seedWorkspaceIfNeeded } from '../db/seed.ts';
import { generateSmartCompletionWithFallback } from '../lib/agentPlatform.ts';
import { safeFetchWithRetry } from '../services/integrationClients.ts';
import { stripHtmlToText } from '../utils/aiGuardrails.ts';
import {
  assertEnumValue,
  assertFiniteNumber,
  assertNonEmptyString,
  assertStringArray,
  optionalString,
} from '../middleware/validate.ts';
import {
  currentPeriodYm,
  ensureCustomerBrandKit,
  ensureDefaultSaasPlans,
  ensureWorkspaceSubscription,
  generateCustomerGrowthPlan,
  getCustomerPortalOverview,
  getOwnerSaasOverview,
  recordWorkspaceUsageDelta,
  scanWebsiteForBrandKit,
} from '../services/saasPlatformService.ts';
import { computeMarketingRoi, validatePublicWebsiteUrl } from '../utils/saasGrowthEngine.ts';
import {
  buildDefaultAdVariations,
  buildUtmAttributionLinks,
  repurposeToOmnichannel,
  scoreConversionCopy,
} from '../utils/marketingGrowthKit.ts';
import {
  buildFallbackLeadFollowUp,
  sanitizeLeadCaptureInput,
} from '../utils/customerWorkspaceEngine.ts';
import { buildProfitCoachRecommendations } from '../utils/customerAnalyticsEngine.ts';
import {
  buildFallbackCompetitorAngles,
  buildFallbackStoryboard,
} from '../utils/creativeStudioEngine.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { isPlatformStaffRole } from '../config/features.ts';
import { HttpError, type RequestWithMeta } from '../middleware/security.ts';
import { buildLinkedInAuthUrl, encryptToken, exchangeLinkedInCode, isValidState } from '../services/linkedin.ts';
import { newId, recordActivity } from '../services/businessIntelligenceService.ts';
import { createWorkspaceGuards, sendError, type RouteHelpers } from './workspaceGuards.ts';
import { publishPost } from '../services/postPublisher.ts';
import {
  createBillingPortalUrl,
  handleStripeEvent,
  startPlanPurchase,
  verifyStripeSignature,
} from '../services/stripeBilling.ts';

interface AuthReq extends Request {
  user?: { uid: string; email?: string; displayName?: string; role?: string };
}

function isPlatformOwner(req: AuthReq): boolean {
  return isPlatformStaffRole(req.user?.role);
}

export function registerPublicLeadCaptureRoutes(
  app: Express,
  applyRateLimit: (bucket: string, maxRequests: number) => any,
) {
  app.get('/api/public/lead-form/:workspaceId', applyRateLimit('public_lead_read', 60), async (req: Request, res: Response) => {
    try {
      const workspaceId = String(req.params.workspaceId || '').trim();
      if (!/^ws-[a-zA-Z0-9_-]{3,40}$/.test(workspaceId)) {
        return res.status(404).json({ error: 'Lead capture form not found.' });
      }
      const [ws] = await db
        .select({ id: workspaces.id, name: workspaces.name, industry: workspaces.industry, status: workspaces.status })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1);
      if (!ws || ws.status !== 'active') {
        return res.status(404).json({ error: 'Lead capture form not found.' });
      }
      const [kit] = await db
        .select({
          businessName: customerBrandKits.businessName,
          industry: customerBrandKits.industry,
          primaryOffer: customerBrandKits.primaryOffer,
          primaryColor: customerBrandKits.primaryColor,
        })
        .from(customerBrandKits)
        .where(eq(customerBrandKits.workspaceId, workspaceId))
        .limit(1);

      return res.json({
        workspaceId: ws.id,
        businessName: kit?.businessName || ws.name,
        industry: kit?.industry || ws.industry || '',
        primaryOffer: kit?.primaryOffer || 'Tell us what you need and our team will reach out quickly.',
        primaryColor: /^#[0-9a-fA-F]{6}$/.test(kit?.primaryColor || '') ? kit!.primaryColor : '#f97316',
      });
    } catch {
      return res.status(500).json({ error: 'Unable to load lead capture form.' });
    }
  });

  app.post('/api/public/lead-form/:workspaceId', applyRateLimit('public_lead_submit', 20), async (req: Request, res: Response) => {
    try {
      const workspaceId = String(req.params.workspaceId || '').trim();
      if (!/^ws-[a-zA-Z0-9_-]{3,40}$/.test(workspaceId)) {
        return res.status(404).json({ error: 'Lead capture form not found.' });
      }
      const [ws] = await db
        .select({ id: workspaces.id, status: workspaces.status })
        .from(workspaces)
        .where(eq(workspaces.id, workspaceId))
        .limit(1);
      if (!ws || ws.status !== 'active') {
        return res.status(404).json({ error: 'Lead capture form not found.' });
      }

      const validated = sanitizeLeadCaptureInput((req.body ?? {}) as Record<string, unknown>);
      if (!validated.ok) {
        return res.status(400).json({ error: validated.error });
      }
      if (validated.isBotTrap) {
        return res.status(201).json({ ok: true });
      }

      const { name, email, phone, message, source, utmCampaign } = validated.data;
      const noteParts = [
        utmCampaign ? `Campaign: ${utmCampaign}` : '',
        message ? message : '',
      ].filter(Boolean);

      const id = `cli-${crypto.randomUUID().slice(0, 10)}`;
      await db.insert(clients).values({
        id,
        workspaceId,
        code: `WEB-${Math.floor(1000 + Math.random() * 9000)}`,
        name,
        contactName: name,
        email,
        phone,
        leadSource: source,
        monthlyValueUsd: 0,
        status: 'prospect',
        pipelineStage: 'new_lead',
        nextAction: 'Follow up within 24h',
        notes: noteParts.join(' · ').slice(0, 800),
      });
      await recordWorkspaceUsageDelta(workspaceId, { leadsCaptured: 1 });
      broadcastWorkspaceEvent({
        type: 'lead_captured',
        workspaceId,
        entityId: id,
        summary: `New web lead from ${source}: ${name}`,
      });

      return res.status(201).json({ ok: true, id });
    } catch {
      return res.status(500).json({ error: 'Could not submit your request. Please try again.' });
    }
  });
}

// 24 random bytes. Separate from the workspace id, which appears in public lead-form links.
const APPROVAL_TOKEN_RE = /^[A-Za-z0-9_-]{32}$/;
const newApprovalToken = () => crypto.randomBytes(24).toString('base64url');

/** Stripe calls this directly, so it is authenticated by signature rather than by session. */
export function registerStripeWebhookRoute(app: Express) {
  app.post('/api/webhooks/stripe', async (req: Request, res: Response) => {
    const raw = (req as RequestWithMeta).rawBody;
    const secret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
    if (!raw || !verifyStripeSignature(raw, String(req.headers['stripe-signature'] || ''), secret)) {
      return res.status(400).json({ error: 'Invalid signature.' });
    }
    try {
      await handleStripeEvent(req.body);
      return res.json({ received: true });
    } catch (err) {
      console.error('Stripe webhook failed', err);
      return res.status(500).json({ error: 'Webhook processing failed.' }); // Stripe retries
    }
  });
}

export function registerPublicApprovalBoardRoutes(
  app: Express,
  applyRateLimit: (bucket: string, maxRequests: number) => any,
) {
  app.get('/api/public/approval-board/:token', applyRateLimit('public_approval_read', 60), async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || '').trim();
      if (!APPROVAL_TOKEN_RE.test(token)) {
        return res.status(404).json({ error: 'Approval board not found.' });
      }
      const [ws] = await db
        .select({ id: workspaces.id, name: workspaces.name, status: workspaces.status })
        .from(workspaces)
        .where(eq(workspaces.approvalBoardToken, token))
        .limit(1);
      if (!ws || ws.status !== 'active') {
        return res.status(404).json({ error: 'Approval board not found.' });
      }
      const workspaceId = ws.id;
      const [kit] = await db
        .select({
          businessName: customerBrandKits.businessName,
          primaryColor: customerBrandKits.primaryColor,
        })
        .from(customerBrandKits)
        .where(eq(customerBrandKits.workspaceId, workspaceId))
        .limit(1);

      const boardPosts = await db
        .select({
          id: posts.id,
          platform: posts.platform,
          handle: posts.handle,
          caption: posts.caption,
          hashtags: posts.hashtags,
          scheduledFor: posts.scheduledFor,
          status: posts.status,
        })
        .from(posts)
        .where(and(eq(posts.workspaceId, workspaceId), inArray(posts.status, ['draft', 'pending_review', 'scheduled'])))
        .orderBy(desc(posts.createdAt))
        .limit(40);

      return res.json({
        businessName: kit?.businessName || ws.name,
        primaryColor: /^#[0-9a-fA-F]{6}$/.test(kit?.primaryColor || '') ? kit!.primaryColor : '#f97316',
        posts: boardPosts,
      });
    } catch {
      return res.status(500).json({ error: 'Unable to load approval board.' });
    }
  });

  app.post('/api/public/approval-board/:token/approve', applyRateLimit('public_approval_write', 20), async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || '').trim();
      if (!APPROVAL_TOKEN_RE.test(token)) {
        return res.status(404).json({ error: 'Approval board not found.' });
      }
      const [ws] = await db
        .select({ id: workspaces.id, status: workspaces.status })
        .from(workspaces)
        .where(eq(workspaces.approvalBoardToken, token))
        .limit(1);
      if (!ws || ws.status !== 'active') {
        return res.status(404).json({ error: 'Approval board not found.' });
      }
      const workspaceId = ws.id;
      const b = (req.body ?? {}) as Record<string, unknown>;
      const rawIds = Array.isArray(b.postIds)
        ? b.postIds.filter((x): x is string => typeof x === 'string' && /^pst-[a-zA-Z0-9_-]{3,40}$/.test(x)).slice(0, 40)
        : [];
      if (rawIds.length === 0) {
        return res.status(400).json({ error: 'Select at least one post to update.' });
      }
      const action = b.action === 'request_changes' ? 'request_changes' : 'approve';
      const nextStatus = action === 'approve' ? 'scheduled' : 'draft';

      const updated = await db
        .update(posts)
        .set({ status: nextStatus, approvedAt: action === 'approve' ? new Date() : null, publishError: null })
        .where(
          and(
            eq(posts.workspaceId, workspaceId),
            inArray(posts.id, rawIds),
            // Only posts shown on the board: never ones already published or going out right now.
            inArray(posts.status, ['draft', 'pending_review', 'scheduled']),
          ),
        )
        .returning({ id: posts.id });

      broadcastWorkspaceEvent({
        type: 'posts_client_approved',
        workspaceId,
        summary: `Client ${action === 'approve' ? 'approved' : 'requested edits on'} ${updated.length} post(s).`,
      });

      return res.json({ ok: true, updatedCount: updated.length, status: nextStatus });
    } catch {
      return res.status(500).json({ error: 'Unable to submit approval.' });
    }
  });
}

export function registerSaasRoutes(
  app: Express,
  helpers: RouteHelpers,
) {
  const requireOwner = (req: AuthReq, res: Response): boolean => {
    if (!isPlatformOwner(req)) {
      res.status(403).json({ error: 'Forbidden: platform owner role required.' });
      return false;
    }
    return true;
  };

  const { requireWs, requirePaidWs } = createWorkspaceGuards(helpers);

  // =========================================================
  // OWNER SAAS CONSOLE ROUTES (strictly owner/admin only)
  // =========================================================

  app.get('/api/owner/saas-overview', async (req: AuthReq, res: Response) => {
    if (!requireOwner(req, res)) return;
    try {
      const data = await getOwnerSaasOverview();
      return res.json(data);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load SaaS overview.' });
    }
  });

  app.post('/api/owner/plans', async (req: AuthReq, res: Response) => {
    if (!requireOwner(req, res)) return;
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const name = assertNonEmptyString(b.name, 'name', { maxLen: 60 });
      const slug = assertNonEmptyString(b.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), 'slug', { maxLen: 40 }).toLowerCase();
      const monthlyPriceUsd = assertFiniteNumber(b.monthlyPriceUsd, 'monthlyPriceUsd', { min: 0, max: 100_000 });
      const annualPriceUsd =
        b.annualPriceUsd !== undefined
          ? assertFiniteNumber(b.annualPriceUsd, 'annualPriceUsd', { min: 0, max: 1_000_000 })
          : Math.round(monthlyPriceUsd * 10);
      const id = `plan-${slug}`;
      const [created] = await db
        .insert(saasPlans)
        .values({
          id,
          slug,
          name,
          audienceLabel: optionalString(b.audienceLabel, 'audienceLabel', { maxLen: 120 }) ?? 'For growing teams',
          monthlyPriceUsd,
          annualPriceUsd,
          maxPostsPerMonth: assertFiniteNumber(b.maxPostsPerMonth ?? 60, 'maxPostsPerMonth', { min: 1, max: 50_000, integer: true }),
          maxAiCreditsPerMonth: assertFiniteNumber(b.maxAiCreditsPerMonth ?? 500, 'maxAiCreditsPerMonth', { min: 10, max: 1_000_000, integer: true }),
          maxSocialAccounts: assertFiniteNumber(b.maxSocialAccounts ?? 5, 'maxSocialAccounts', { min: 1, max: 500, integer: true }),
          maxTeamSeats: assertFiniteNumber(b.maxTeamSeats ?? 3, 'maxTeamSeats', { min: 1, max: 500, integer: true }),
          features: Array.isArray(b.features) ? assertStringArray(b.features, 'features', { maxItems: 12 }) : [],
          isActive: true,
          sortOrder: assertFiniteNumber(b.sortOrder ?? 10, 'sortOrder', { min: 0, max: 100, integer: true }),
        })
        .returning();
      return res.status(201).json({ plan: created });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to create plan.' });
    }
  });

  app.patch('/api/owner/plans/:id', async (req: AuthReq, res: Response) => {
    if (!requireOwner(req, res)) return;
    try {
      const b = (req.body ?? {}) as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (b.name !== undefined) patch.name = assertNonEmptyString(b.name, 'name', { maxLen: 60 });
      if (b.audienceLabel !== undefined) patch.audienceLabel = assertNonEmptyString(b.audienceLabel, 'audienceLabel', { maxLen: 120 });
      if (b.monthlyPriceUsd !== undefined) patch.monthlyPriceUsd = assertFiniteNumber(b.monthlyPriceUsd, 'monthlyPriceUsd', { min: 0, max: 100_000 });
      if (b.annualPriceUsd !== undefined) patch.annualPriceUsd = assertFiniteNumber(b.annualPriceUsd, 'annualPriceUsd', { min: 0, max: 1_000_000 });
      if (b.maxPostsPerMonth !== undefined) patch.maxPostsPerMonth = assertFiniteNumber(b.maxPostsPerMonth, 'maxPostsPerMonth', { min: 1, max: 50_000, integer: true });
      if (b.maxAiCreditsPerMonth !== undefined) patch.maxAiCreditsPerMonth = assertFiniteNumber(b.maxAiCreditsPerMonth, 'maxAiCreditsPerMonth', { min: 10, max: 1_000_000, integer: true });
      if (b.maxSocialAccounts !== undefined) patch.maxSocialAccounts = assertFiniteNumber(b.maxSocialAccounts, 'maxSocialAccounts', { min: 1, max: 500, integer: true });
      if (b.maxTeamSeats !== undefined) patch.maxTeamSeats = assertFiniteNumber(b.maxTeamSeats, 'maxTeamSeats', { min: 1, max: 500, integer: true });
      if (typeof b.isActive === 'boolean') patch.isActive = b.isActive;
      const [updated] = await db.update(saasPlans).set(patch).where(eq(saasPlans.id, String(req.params.id))).returning();
      if (!updated) return res.status(404).json({ error: 'Plan not found.' });
      return res.json({ plan: updated });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to update plan.' });
    }
  });

  app.post('/api/owner/tenants', async (req: AuthReq, res: Response) => {
    if (!requireOwner(req, res)) return;
    try {
      await ensureDefaultSaasPlans();
      const b = (req.body ?? {}) as Record<string, unknown>;
      const name = assertNonEmptyString(b.name, 'name', { maxLen: 80 });
      const industry = optionalString(b.industry, 'industry', { maxLen: 80 }) ?? 'Digital Marketing';
      const planSlug = assertEnumValue(b.planSlug, 'planSlug', ['starter', 'growth', 'scale'], 'growth');
      const status = assertEnumValue(b.status, 'status', ['trialing', 'active', 'past_due', 'cancelled'], 'active');
      const wsId = `ws-${crypto.randomUUID().slice(0, 12)}`;
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32) || 'tenant';

      await db.insert(workspaces).values({
        id: wsId,
        ownerUid: req.user!.uid,
        name,
        slug,
        type: 'customer_workspace',
        industry,
        plan: planSlug,
        status: 'active',
      });
      await seedWorkspaceIfNeeded(wsId, req.user!.uid, req.user!.email || 'owner@multiverse.local', req.user!.displayName || 'Owner', name, 'customer_workspace');
      await ensureWorkspaceSubscription(wsId, planSlug, status);
      await ensureCustomerBrandKit(wsId, name);
      await helpers.writeAudit(wsId, req, 'saas.tenant_created', 'workspace', wsId, `Provisioned customer workspace "${name}" on ${planSlug} (${status}).`);

      return res.status(201).json({ workspaceId: wsId, name, planSlug, status });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to create tenant workspace.' });
    }
  });

  app.patch('/api/owner/tenants/:workspaceId/subscription', async (req: AuthReq, res: Response) => {
    if (!requireOwner(req, res)) return;
    try {
      const workspaceId = String(req.params.workspaceId || '').trim();
      const b = (req.body ?? {}) as Record<string, unknown>;
      const sub = await ensureWorkspaceSubscription(workspaceId);
      const patch: Record<string, unknown> = { updatedAt: new Date() };

      if (b.planId !== undefined) patch.planId = assertNonEmptyString(b.planId, 'planId', { maxLen: 60 });
      if (b.status !== undefined) patch.status = assertEnumValue(b.status, 'status', ['trialing', 'active', 'past_due', 'cancelled']);
      if (b.billingCycle !== undefined) patch.billingCycle = assertEnumValue(b.billingCycle, 'billingCycle', ['monthly', 'annual']);
      if (b.customMonthlyFeeUsd !== undefined) {
        patch.customMonthlyFeeUsd =
          b.customMonthlyFeeUsd === null || b.customMonthlyFeeUsd === ''
            ? null
            : assertFiniteNumber(b.customMonthlyFeeUsd, 'customMonthlyFeeUsd', { min: 0, max: 100_000 });
      }
      if (b.aiCostBudgetUsd !== undefined) patch.aiCostBudgetUsd = assertFiniteNumber(b.aiCostBudgetUsd, 'aiCostBudgetUsd', { min: 1, max: 50_000 });
      if (b.notes !== undefined) patch.notes = optionalString(b.notes, 'notes', { maxLen: 500 }) ?? '';

      const [updated] = await db
        .update(workspaceSubscriptions)
        .set(patch)
        .where(eq(workspaceSubscriptions.id, sub.id))
        .returning();

      await helpers.writeAudit(workspaceId, req, 'saas.subscription_updated', 'workspace_subscription', sub.id, `Updated subscription (${updated.status}, ${updated.billingCycle}).`);
      return res.json({ subscription: updated });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to update subscription.' });
    }
  });

  // =========================================================
  // CUSTOMER GROWTH STUDIO ROUTES (workspace-isolated)
  // =========================================================

  app.get('/api/customer/overview', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const overview = await getCustomerPortalOverview(workspaceId);
      return res.json(overview);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load customer dashboard.' });
    }
  });

  app.put('/api/customer/brand-kit', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const existing = await ensureCustomerBrandKit(workspaceId);
      const businessName = assertNonEmptyString(b.businessName, 'businessName', { maxLen: 120 });
      const websiteUrl = optionalString(b.websiteUrl, 'websiteUrl', { maxLen: 300 }) ?? '';
      const industry = optionalString(b.industry, 'industry', { maxLen: 100 }) ?? '';
      const targetAudience = optionalString(b.targetAudience, 'targetAudience', { maxLen: 400 }) ?? '';
      const brandVoice = optionalString(b.brandVoice, 'brandVoice', { maxLen: 300 }) ?? 'Clear, helpful, and conversion-focused';
      const primaryOffer = optionalString(b.primaryOffer, 'primaryOffer', { maxLen: 400 }) ?? '';
      const contentPillars = Array.isArray(b.contentPillars)
        ? assertStringArray(b.contentPillars, 'contentPillars', { maxItems: 8, maxItemLen: 80 })
        : existing.contentPillars;
      const preferredPlatforms = Array.isArray(b.preferredPlatforms)
        ? assertStringArray(b.preferredPlatforms, 'preferredPlatforms', { maxItems: 6, maxItemLen: 40 })
        : existing.preferredPlatforms;
      const primaryColor = /^#[0-9a-fA-F]{6}$/.test(String(b.primaryColor || '')) ? String(b.primaryColor) : existing.primaryColor;
      const weeklyPostGoal =
        b.weeklyPostGoal !== undefined
          ? assertFiniteNumber(b.weeklyPostGoal, 'weeklyPostGoal', { min: 1, max: 35, integer: true })
          : existing.weeklyPostGoal;

      const [updated] = await db
        .update(customerBrandKits)
        .set({
          businessName,
          websiteUrl,
          industry,
          targetAudience,
          brandVoice,
          primaryOffer,
          contentPillars,
          preferredPlatforms,
          primaryColor,
          weeklyPostGoal,
          onboardingCompleted: true,
          updatedAt: new Date(),
        })
        .where(eq(customerBrandKits.id, existing.id))
        .returning();

      return res.json({ brandKit: updated });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to save Brand Kit.' });
    }
  });

  app.post('/api/customer/onboarding/scan-website', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId))) return;
    try {
      const websiteUrl = assertNonEmptyString(b.websiteUrl, 'websiteUrl', { maxLen: 300 });
      const result = await scanWebsiteForBrandKit(workspaceId, websiteUrl);
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Website scan failed.' });
    }
  });

  app.post('/api/customer/growth-plan/generate', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId))) return;
    try {
      const days = b.days !== undefined ? assertFiniteNumber(b.days, 'days', { min: 1, max: 14, integer: true }) : 7;
      const saveToCalendar = b.saveToCalendar !== false;
      const result = await generateCustomerGrowthPlan(workspaceId, days, saveToCalendar);
      await helpers.writeAudit(workspaceId, req, 'customer.growth_plan_generated', 'post', workspaceId, `Generated ${result.days}-day plan (${result.savedCount} saved drafts).`);
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to generate growth plan.' });
    }
  });

  app.post('/api/customer/posts/quick-create', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId))) return;
    try {
      const overview = await getCustomerPortalOverview(workspaceId);
      if (overview.quotas.posts.remaining <= 0) {
        return res.status(402).json({
          error: `Monthly post limit reached (${overview.quotas.posts.used}/${overview.quotas.posts.limit}). Please upgrade your plan.`,
        });
      }

      const platform = assertNonEmptyString(b.platform || 'Instagram', 'platform', { maxLen: 40 });
      const topic = optionalString(b.topic, 'topic', { maxLen: 500 }) ?? '';
      const format = assertEnumValue(b.format, 'format', ['post', 'carousel', 'short_video', 'ad_copy', 'thread', 'story'], 'post');
      const useAi = b.useAi !== false && Boolean(topic);
      const hasCredits = overview.quotas.aiCredits.remaining >= 4;

      let caption = optionalString(b.caption, 'caption', { maxLen: 2500 }) ?? '';
      let hashtags = optionalString(b.hashtags, 'hashtags', { maxLen: 400 }) ?? '';
      let generatedBy = 'manual';

      if (useAi) {
        const kit = overview.brandKit;
        try {
          if (!hasCredits) throw new Error('AI credits used up'); // falls back to the free template
          const aiOut = await generateSmartCompletionWithFallback({
            workspaceId,
            tier: 'fast',
            jsonMode: true,
            systemInstruction: `Write a high-converting ${platform} ${format} that turns readers into paying leads. Return JSON {"caption":"...","hashtags":"#tag1 #tag2 #tag3"}.`,
            userPrompt: `Brand: ${kit.businessName}\nVoice: ${kit.brandVoice}\nAudience: ${kit.targetAudience}\nOffer: ${kit.primaryOffer}\nTopic / Goal: ${topic}`,
          });
          const parsed = JSON.parse(aiOut.text) as { caption?: string; hashtags?: string };
          caption = String(parsed.caption || aiOut.text).slice(0, 2200);
          hashtags = String(parsed.hashtags || '').slice(0, 300);
          generatedBy = aiOut.model || 'ai_router';
          await recordWorkspaceUsageDelta(workspaceId, { aiCreditsUsed: 4, aiCostUsd: aiOut.estimatedCostUsd });
        } catch {
          caption = `${topic}\n\nBuilt for ${kit.targetAudience || 'our community'} by ${kit.businessName || 'our team'}. Send us a message to learn more about ${kit.primaryOffer || 'our offer'}.`;
          hashtags = `#${(kit.industry || 'growth').toLowerCase().replace(/[^a-z0-9]/g, '')} #${platform.toLowerCase().replace(/[^a-z0-9]/g, '')}`;
          generatedBy = 'smart_template';
        }
      }

      if (!caption) {
        return res.status(400).json({ error: 'Provide either a caption or a topic to generate copy.' });
      }

      const id = `pst-${crypto.randomUUID().slice(0, 10)}`;
      const [created] = await db
        .insert(posts)
        .values({
          id,
          workspaceId,
          platform,
          handle: `@${(overview.brandKit.businessName || overview.workspace.name).toLowerCase().replace(/[^a-z0-9]/g, '') || 'brand'}`,
          caption,
          hashtags,
          status: 'draft', // always needs an explicit approval, even with a date
          scheduledFor: optionalString(b.scheduledFor, 'scheduledFor', { maxLen: 40 }) ?? '',
          publishMode: 'manual_draft',
        })
        .returning();

      await recordWorkspaceUsageDelta(workspaceId, { postsCreated: 1 });
      broadcastWorkspaceEvent({
        type: 'post_created',
        workspaceId,
        entityId: created.id,
        summary: `Created ${platform} post draft.`,
      });
      return res.status(201).json({ post: created, generatedBy });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to create post.' });
    }
  });

  app.post('/api/customer/leads', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const name = assertNonEmptyString(b.name, 'name', { maxLen: 120 });
      const id = `cli-${crypto.randomUUID().slice(0, 10)}`;
      const [created] = await db
        .insert(clients)
        .values({
          id,
          workspaceId,
          code: `LD-${Math.floor(1000 + Math.random() * 9000)}`,
          name,
          contactName: optionalString(b.contactName, 'contactName', { maxLen: 100 }) ?? name,
          email: optionalString(b.email, 'email', { maxLen: 160 }) ?? '',
          phone: optionalString(b.phone, 'phone', { maxLen: 40 }) ?? '',
          leadSource: optionalString(b.leadSource, 'leadSource', { maxLen: 60 }) ?? 'Instagram',
          monthlyValueUsd: b.monthlyValueUsd !== undefined ? assertFiniteNumber(b.monthlyValueUsd, 'monthlyValueUsd', { min: 0, max: 1_000_000 }) : 0,
          status: 'prospect',
          pipelineStage: 'new_lead',
          notes: optionalString(b.notes, 'notes', { maxLen: 500 }) ?? '',
          nextAction: optionalString(b.nextAction, 'nextAction', { maxLen: 160 }) ?? '',
        })
        .returning();
      await recordWorkspaceUsageDelta(workspaceId, { leadsCaptured: 1 });
      broadcastWorkspaceEvent({
        type: 'lead_created',
        workspaceId,
        entityId: created.id,
        summary: `New lead added: ${created.name}`,
      });
      return res.status(201).json({ lead: created });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to save lead.' });
    }
  });

  app.get('/api/customer/roi', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const rows = await db
      .select()
      .from(customerCampaignMetrics)
      .where(eq(customerCampaignMetrics.workspaceId, workspaceId))
      .orderBy(desc(customerCampaignMetrics.createdAt));
    return res.json({ campaigns: rows, roi: computeMarketingRoi(rows) });
  });

  app.post('/api/customer/roi', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const [created] = await db
        .insert(customerCampaignMetrics)
        .values({
          id: `cmp-${crypto.randomUUID().slice(0, 10)}`,
          workspaceId,
          platform: assertNonEmptyString(b.platform || 'Instagram', 'platform', { maxLen: 40 }),
          campaignName: assertNonEmptyString(b.campaignName, 'campaignName', { maxLen: 120 }),
          periodYm: optionalString(b.periodYm, 'periodYm', { maxLen: 10 }) ?? currentPeriodYm(),
          adSpendUsd: assertFiniteNumber(b.adSpendUsd ?? 0, 'adSpendUsd', { min: 0, max: 10_000_000 }),
          impressions: assertFiniteNumber(b.impressions ?? 0, 'impressions', { min: 0, max: 100_000_000, integer: true }),
          clicks: assertFiniteNumber(b.clicks ?? 0, 'clicks', { min: 0, max: 10_000_000, integer: true }),
          leads: assertFiniteNumber(b.leads ?? 0, 'leads', { min: 0, max: 1_000_000, integer: true }),
          conversions: assertFiniteNumber(b.conversions ?? 0, 'conversions', { min: 0, max: 1_000_000, integer: true }),
          revenueUsd: assertFiniteNumber(b.revenueUsd ?? 0, 'revenueUsd', { min: 0, max: 50_000_000 }),
        })
        .returning();
      return res.status(201).json({ campaign: created });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to log campaign ROI.' });
    }
  });

  app.post('/api/customer/repurpose', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId))) return;
    try {
      const sourceContent = assertNonEmptyString(b.sourceContent, 'sourceContent', { maxLen: 4000 });
      const saveDrafts = b.saveDrafts !== false;
      const overview = await getCustomerPortalOverview(workspaceId);
      if (saveDrafts && overview.quotas.posts.remaining <= 0) {
        return res.status(402).json({
          error: `Monthly post limit reached (${overview.quotas.posts.used}/${overview.quotas.posts.limit}). Please upgrade your plan.`,
        });
      }

      const brand = overview.brandKit;
      const baseDrafts = repurposeToOmnichannel({
        sourceContent,
        businessName: brand.businessName,
        targetAudience: brand.targetAudience,
        primaryOffer: brand.primaryOffer,
        brandVoice: brand.brandVoice,
      });

      let drafts = baseDrafts;
      let aiUsed = false;
      let aiCostUsd = 0;

      if (overview.quotas.aiCredits.remaining >= 3) {
        try {
          const result = await generateSmartCompletionWithFallback({
            workspaceId,
            tier: 'fast',
            jsonMode: true,
            systemInstruction: `You are a direct-response social media strategist for ${brand.businessName}. Audience: ${brand.targetAudience || 'buyers'}. Voice: ${brand.brandVoice}. Offer: ${brand.primaryOffer || 'DM us'}. Return strictly JSON {"drafts":[{"platform":"Instagram","format":"Carousel","caption":"...","hashtags":"#a #b","cta":"..."}]} with 5 distinct platform-native posts covering Instagram, LinkedIn, TikTok, X, and Facebook.`,
            userPrompt: `Repurpose this core idea into 5 distinct, high-converting platform-native posts:\n\n${sourceContent}`,
          });
          const raw = result.text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
          const decoded = JSON.parse(raw);
          const parsed = Array.isArray(decoded) ? decoded : decoded?.drafts;
          if (Array.isArray(parsed) && parsed.length >= 3) {
            const allowed = new Set(['Instagram', 'LinkedIn', 'TikTok', 'X', 'Facebook', 'YouTube']);
            drafts = parsed.slice(0, 5).map((item: any, idx: number) => {
              const fallback = baseDrafts[idx % baseDrafts.length];
              const platform = allowed.has(item?.platform) ? item.platform : fallback.platform;
              const caption = typeof item?.caption === 'string' && item.caption.trim() ? item.caption.trim().slice(0, 2000) : fallback.caption;
              return {
                platform,
                format: typeof item?.format === 'string' && item.format.trim() ? item.format.trim().slice(0, 60) : fallback.format,
                caption,
                hashtags: typeof item?.hashtags === 'string' ? item.hashtags.slice(0, 300) : fallback.hashtags,
                cta: typeof item?.cta === 'string' ? item.cta.slice(0, 120) : fallback.cta,
                score: scoreConversionCopy(caption, platform),
              };
            });
            aiUsed = true;
            aiCostUsd = result.estimatedCostUsd;
          }
        } catch {
          drafts = baseDrafts;
        }
      }

      const savedPosts: Array<typeof posts.$inferSelect> = [];
      if (saveDrafts) {
        const allowedCount = Math.min(drafts.length, overview.quotas.posts.remaining);
        const today = new Date();
        for (let i = 0; i < allowedCount; i += 1) {
          const d = drafts[i];
          const scheduledDate = new Date(today.getTime() + (i + 1) * 86_400_000).toISOString().slice(0, 10);
          const [row] = await db
            .insert(posts)
            .values({
              id: `pst-${crypto.randomUUID().slice(0, 10)}`,
              workspaceId,
              platform: d.platform,
              handle: `@${(brand.businessName || 'brand').toLowerCase().replace(/[^a-z0-9]/g, '') || 'brand'}`,
              caption: d.caption,
              hashtags: d.hashtags,
              status: 'draft',
              scheduledFor: scheduledDate,
              publishMode: 'manual_draft',
            })
            .returning();
          if (row) savedPosts.push(row);
        }
        await recordWorkspaceUsageDelta(workspaceId, {
          postsCreated: savedPosts.length,
          aiCreditsUsed: aiUsed ? 3 : 0,
          aiCostUsd,
        });
      }

      return res.status(201).json({
        drafts,
        savedCount: savedPosts.length,
        savedPosts,
        source: aiUsed ? 'ai' : 'blueprint',
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to repurpose content.' });
    }
  });

  app.post('/api/customer/ad-variations', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId))) return;
    try {
      const offer = assertNonEmptyString(b.offer, 'offer', { maxLen: 240 });
      const goal = assertEnumValue(b.goal, 'goal', ['Leads', 'Sales', 'Bookings', 'Traffic'], 'Leads');
      const overview = await getCustomerPortalOverview(workspaceId);
      const audience = optionalString(b.audience, 'audience', { maxLen: 240 }) ?? overview.brandKit.targetAudience ?? 'ideal customers';

      const fallbackAds = buildDefaultAdVariations({
        offer,
        audience,
        goal,
        businessName: overview.brandKit.businessName,
      });

      let variations = fallbackAds;
      let aiUsed = false;
      let aiCostUsd = 0;

      if (overview.quotas.aiCredits.remaining >= 2) {
        try {
          const result = await generateSmartCompletionWithFallback({
            workspaceId,
            tier: 'fast',
            jsonMode: true,
            systemInstruction: `You are a paid social performance marketer for ${overview.brandKit.businessName}. Do NOT invent customer counts, percentages, awards, testimonials, or statistics not explicitly provided in the offer. Return strictly JSON {"variations":[{"angle":"Problem-Agitate-Solve","headline":"...","primaryText":"...","ctaLabel":"...","visualBrief":"..."}]} with 3 angles: Problem-Agitate-Solve, Outcome & Proof, Direct Offer & Action.`,
            userPrompt: `Offer: ${offer}\nAudience: ${audience}\nGoal: ${goal}\nBrand voice: ${overview.brandKit.brandVoice}`,
          });
          const raw = result.text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
          const decoded = JSON.parse(raw);
          const parsed = Array.isArray(decoded) ? decoded : decoded?.variations;
          if (Array.isArray(parsed) && parsed.length >= 2) {
            variations = parsed.slice(0, 3).map((item: any, idx: number) => {
              const fb = fallbackAds[idx % fallbackAds.length];
              const headline = typeof item?.headline === 'string' && item.headline.trim() ? item.headline.trim().slice(0, 90) : fb.headline;
              const primaryText = typeof item?.primaryText === 'string' && item.primaryText.trim() ? item.primaryText.trim().slice(0, 800) : fb.primaryText;
              return {
                angle: typeof item?.angle === 'string' && item.angle.trim() ? item.angle.trim().slice(0, 60) : fb.angle,
                headline,
                primaryText,
                ctaLabel: typeof item?.ctaLabel === 'string' && item.ctaLabel.trim() ? item.ctaLabel.trim().slice(0, 32) : fb.ctaLabel,
                visualBrief: typeof item?.visualBrief === 'string' && item.visualBrief.trim() ? item.visualBrief.trim().slice(0, 280) : fb.visualBrief,
                score: scoreConversionCopy(`${headline}\n${primaryText}`, 'Instagram'),
              };
            });
            aiUsed = true;
            aiCostUsd = result.estimatedCostUsd;
          }
        } catch {
          variations = fallbackAds;
        }
      }

      await recordWorkspaceUsageDelta(workspaceId, {
        aiCreditsUsed: aiUsed ? 2 : 0,
        aiCostUsd,
      });

      return res.json({ variations, source: aiUsed ? 'ai' : 'blueprint' });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to generate ad variations.' });
    }
  });

  app.post('/api/customer/utm-link', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const baseUrl = assertNonEmptyString(b.baseUrl, 'baseUrl', { maxLen: 500 });
      const campaignName = assertNonEmptyString(b.campaignName, 'campaignName', { maxLen: 120 });
      const contentLabel = optionalString(b.contentLabel, 'contentLabel', { maxLen: 80 }) ?? undefined;
      const result = buildUtmAttributionLinks({ baseUrl, campaignName, contentLabel });
      if (!result.ok) {
        return res.status(400).json({ error: result.error });
      }
      return res.json({ links: result.links });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Invalid landing URL.' });
    }
  });

  app.patch('/api/customer/posts/:id', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const postId = String(req.params.id || '').trim();
      const patch: Record<string, unknown> = {};
      if (b.platform !== undefined) patch.platform = assertNonEmptyString(b.platform, 'platform', { maxLen: 40 });
      if (b.caption !== undefined) patch.caption = assertNonEmptyString(b.caption, 'caption', { maxLen: 2500 });
      if (b.hashtags !== undefined) patch.hashtags = optionalString(b.hashtags, 'hashtags', { maxLen: 400 }) ?? '';
      if (b.scheduledFor !== undefined) patch.scheduledFor = optionalString(b.scheduledFor, 'scheduledFor', { maxLen: 40 }) ?? '';
      if (b.status !== undefined) {
        patch.status = assertEnumValue(b.status, 'status', ['draft', 'pending_review', 'scheduled', 'published']);
      }
      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ error: 'No fields provided to update.' });
      }
      const wherePost = and(eq(posts.id, postId), eq(posts.workspaceId, workspaceId));
      const [existing] = await db.select().from(posts).where(wherePost).limit(1);
      if (!existing) return res.status(404).json({ error: 'Post not found.' });
      if (existing.status === 'publishing' || existing.externalPostId) {
        return res.status(409).json({ error: 'This post is already on LinkedIn or on its way, so it can no longer be changed here.' });
      }
      // Approval covers the exact text and channel that was approved.
      const contentChanged = (['platform', 'caption', 'hashtags'] as const).some((f) => patch[f] !== undefined && patch[f] !== existing[f]);
      if (patch.status === 'scheduled') {
        if (contentChanged || !existing.approvedAt || existing.status !== 'scheduled') patch.approvedAt = new Date();
        patch.publishError = null;
      } else if (patch.status !== undefined) {
        patch.approvedAt = null;
        // "Published by me": remember when, so reports can count it in the right month.
        if (patch.status === 'published' && existing.status !== 'published') patch.publishedAt = new Date();
        if (patch.status !== 'published') patch.publishedAt = null;
      } else if (contentChanged && existing.approvedAt) {
        patch.approvedAt = null;
        patch.status = 'pending_review';
      }
      const [updated] = await db
        .update(posts)
        .set(patch)
        .where(and(wherePost, eq(posts.status, existing.status)))
        .returning();
      if (!updated) return res.status(409).json({ error: 'This post just changed. Refresh and try again.' });
      broadcastWorkspaceEvent({
        type: 'post_updated',
        workspaceId,
        entityId: updated.id,
        summary: `Updated ${updated.platform} post.`,
      });
      return res.json({ post: updated });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to update post.' });
    }
  });

  app.delete('/api/customer/posts/:id', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || (req.body as Record<string, unknown> | undefined)?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const postId = String(req.params.id || '').trim();
    const [deleted] = await db
      .delete(posts)
      .where(and(eq(posts.id, postId), eq(posts.workspaceId, workspaceId), ne(posts.status, 'publishing')))
      .returning();
    if (!deleted) return res.status(404).json({ error: 'Post not found, or it is being published right now.' });
    broadcastWorkspaceEvent({
      type: 'post_deleted',
      workspaceId,
      entityId: deleted.id,
      summary: `Removed ${deleted.platform} post.`,
    });
    return res.json({ ok: true, deletedId: deleted.id });
  });

  app.post('/api/customer/posts/bulk-approve', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const rawIds = Array.isArray(b.postIds)
        ? b.postIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 100)
        : [];
      const condition =
        rawIds.length > 0
          ? and(eq(posts.workspaceId, workspaceId), inArray(posts.id, rawIds), inArray(posts.status, ['draft', 'pending_review']))
          : and(eq(posts.workspaceId, workspaceId), inArray(posts.status, ['draft', 'pending_review']));
      const updated = await db
        .update(posts)
        .set({ status: 'scheduled', approvedAt: new Date(), publishError: null })
        .where(condition)
        .returning({ id: posts.id });
      broadcastWorkspaceEvent({
        type: 'posts_bulk_approved',
        workspaceId,
        summary: `Approved ${updated.length} post(s) to scheduled.`,
      });
      return res.json({ ok: true, approvedCount: updated.length });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Bulk approve failed.' });
    }
  });

  app.patch('/api/customer/leads/:id', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const leadId = String(req.params.id || '').trim();
      const patch: Record<string, unknown> = {};
      if (b.pipelineStage !== undefined) {
        const pipelineStage = assertEnumValue(
          b.pipelineStage,
          'pipelineStage',
          ['new_lead', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost'],
          'new_lead',
        );
        patch.pipelineStage = pipelineStage;
        patch.status = pipelineStage === 'won' ? 'active' : pipelineStage === 'lost' ? 'churned' : 'prospect';
      }
      if (b.name !== undefined) patch.name = assertNonEmptyString(b.name, 'name', { maxLen: 120 });
      if (b.email !== undefined) patch.email = optionalString(b.email, 'email', { maxLen: 160 }) ?? '';
      if (b.phone !== undefined) patch.phone = optionalString(b.phone, 'phone', { maxLen: 40 }) ?? '';
      if (b.leadSource !== undefined) patch.leadSource = optionalString(b.leadSource, 'leadSource', { maxLen: 60 }) ?? 'Direct';
      if (b.monthlyValueUsd !== undefined) {
        patch.monthlyValueUsd = assertFiniteNumber(b.monthlyValueUsd, 'monthlyValueUsd', { min: 0, max: 1_000_000 });
      }
      if (b.notes !== undefined) patch.notes = optionalString(b.notes, 'notes', { maxLen: 1000 }) ?? '';
      if (b.nextAction !== undefined) patch.nextAction = optionalString(b.nextAction, 'nextAction', { maxLen: 180 }) ?? '';
      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ error: 'No fields provided to update.' });
      }

      const updated = await db.transaction(async (tx) => {
        const byId = and(eq(clients.id, leadId), eq(clients.workspaceId, workspaceId));
        const [before] = await tx.select({ stage: clients.pipelineStage }).from(clients).where(byId).for('update');
        const [row] = await tx.update(clients).set(patch).where(byId).returning();
        if (row && row.pipelineStage !== before.stage) {
          await recordActivity(tx, { workspaceId, type: 'lead.stage_changed', entityType: 'client', entityId: row.id, properties: { from: before.stage, to: row.pipelineStage } });
        }
        return row;
      });
      if (!updated) return res.status(404).json({ error: 'Lead not found.' });
      broadcastWorkspaceEvent({
        type: 'lead_updated',
        workspaceId,
        entityId: updated.id,
        summary: `Updated lead ${updated.name}.`,
      });
      return res.json({ lead: updated });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to update lead.' });
    }
  });

  app.delete('/api/customer/leads/:id', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || (req.body as Record<string, unknown> | undefined)?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const leadId = String(req.params.id || '').trim();
    const [deleted] = await db
      .delete(clients)
      .where(and(eq(clients.id, leadId), eq(clients.workspaceId, workspaceId)))
      .returning();
    if (!deleted) return res.status(404).json({ error: 'Lead not found.' });
    broadcastWorkspaceEvent({
      type: 'lead_deleted',
      workspaceId,
      entityId: deleted.id,
      summary: `Removed lead ${deleted.name}.`,
    });
    return res.json({ ok: true, deletedId: deleted.id });
  });

  app.post('/api/customer/leads/:id/ai-followup', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId))) return;
    try {
      const leadId = String(req.params.id || '').trim();
      const channel = assertEnumValue(b.channel, 'channel', ['email', 'dm', 'whatsapp'], 'email');
      const [lead] = await db
        .select()
        .from(clients)
        .where(and(eq(clients.id, leadId), eq(clients.workspaceId, workspaceId)))
        .limit(1);
      if (!lead) return res.status(404).json({ error: 'Lead not found.' });

      const overview = await getCustomerPortalOverview(workspaceId);
      const fallback = buildFallbackLeadFollowUp({
        leadName: lead.name,
        businessName: overview.brandKit.businessName || overview.workspace.name,
        primaryOffer: overview.brandKit.primaryOffer,
        channel,
        stage: lead.pipelineStage,
      });

      let subject = fallback.subject;
      let message = fallback.message;
      let aiUsed = false;

      if (overview.quotas.aiCredits.remaining >= 1) {
        try {
          const aiRes = await generateSmartCompletionWithFallback({
            workspaceId,
            tier: 'fast',
            jsonMode: true,
            systemInstruction: `Write a concise, warm, high-converting ${channel} follow-up message for ${overview.brandKit.businessName || 'our brand'}. Brand voice: ${overview.brandKit.brandVoice}. Primary offer: ${overview.brandKit.primaryOffer || 'our core offer'}. Do NOT invent discounts, testimonials, prices, or promises not given. Return strict JSON {"subject":"...","message":"..."} (subject can be empty string for dm/whatsapp).`,
            userPrompt: `Lead: ${lead.name}\nSource: ${lead.leadSource}\nStage: ${lead.pipelineStage}\nNotes: ${lead.notes || 'None'}\nNext action: ${lead.nextAction || 'None'}`,
          });
          const raw = aiRes.text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
          const parsed = JSON.parse(raw) as { subject?: string; message?: string };
          if (typeof parsed.message === 'string' && parsed.message.trim().length > 10) {
            subject = typeof parsed.subject === 'string' ? parsed.subject.trim().slice(0, 140) : '';
            message = parsed.message.trim().slice(0, 1400);
            aiUsed = true;
            await recordWorkspaceUsageDelta(workspaceId, {
              aiCreditsUsed: 1,
              aiCostUsd: aiRes.estimatedCostUsd,
            });
          }
        } catch {
          // Honest deterministic fallback below (0 AI credits charged)
        }
      }

      return res.json({
        channel,
        subject,
        message,
        source: aiUsed ? 'ai' : 'blueprint',
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to draft follow-up.' });
    }
  });

  app.post('/api/customer/leads/:id/convert-to-revenue', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const leadId = String(req.params.id || '').trim();
      const revenueUsd = assertFiniteNumber(b.revenueUsd, 'revenueUsd', { min: 1, max: 50_000_000 });
      const campaignName =
        optionalString(b.campaignName, 'campaignName', { maxLen: 120 }) ?? '';

      const byId = and(eq(clients.id, leadId), eq(clients.workspaceId, workspaceId));
      const { lead, updatedLead, metric } = await db.transaction(async (tx) => {
        const [lead] = await tx.select().from(clients).where(byId).for('update');
        if (!lead) throw new HttpError(404, 'Lead not found.');
        // One won lead is one sale. The unique source also stops a double click counting twice.
        const [sale] = await tx
          .insert(businessTransactions)
          .values({
            id: newId('txn'),
            workspaceId,
            clientId: lead.id,
            amountUsd: revenueUsd,
            occurredOn: new Date().toISOString().slice(0, 10),
            description: `Won: ${lead.name}`.slice(0, 200),
            source: 'won_lead',
            sourceRef: lead.id,
          })
          .onConflictDoNothing()
          .returning();
        if (!sale) {
          throw new HttpError(409, 'The first sale for this lead is already recorded. Add further sales in Business Review.');
        }
        const [updatedLead] = await tx
          .update(clients)
          .set({ pipelineStage: 'won', status: 'active', monthlyValueUsd: revenueUsd })
          .where(byId)
          .returning();
        if (lead.pipelineStage !== 'won') {
          await recordActivity(tx, { workspaceId, type: 'lead.stage_changed', entityType: 'client', entityId: lead.id, properties: { from: lead.pipelineStage, to: 'won' } });
        }
        const [metric] = await tx
          .insert(customerCampaignMetrics)
          .values({
            id: `cmp-${crypto.randomUUID().slice(0, 10)}`,
            workspaceId,
            platform: lead.leadSource || 'Direct',
            campaignName: campaignName || `Won deal: ${lead.name}`.slice(0, 120),
            periodYm: currentPeriodYm(),
            adSpendUsd: 0,
            impressions: 0,
            clicks: 0,
            leads: 1,
            conversions: 1,
            revenueUsd,
          })
          .returning();
        return { lead, updatedLead, metric };
      });

      await helpers.writeAudit(workspaceId, req, 'customer.lead_converted', 'client', lead.id, `Converted lead "${lead.name}" to $${revenueUsd} attributed revenue on ${lead.leadSource || 'Direct'}.`);
      broadcastWorkspaceEvent({
        type: 'lead_converted',
        workspaceId,
        entityId: lead.id,
        summary: `Closed deal: ${lead.name} ($${revenueUsd})`,
      });
      return res.json({ lead: updatedLead, campaign: metric });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to convert lead.' });
    }
  });

  app.delete('/api/customer/roi/:id', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || (req.body as Record<string, unknown> | undefined)?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const id = String(req.params.id || '').trim();
    const [deleted] = await db
      .delete(customerCampaignMetrics)
      .where(and(eq(customerCampaignMetrics.id, id), eq(customerCampaignMetrics.workspaceId, workspaceId)))
      .returning();
    if (!deleted) return res.status(404).json({ error: 'Campaign entry not found.' });
    return res.json({ ok: true, deletedId: deleted.id });
  });

  // Never changes the plan itself: that happens when Stripe confirms payment.
  app.post('/api/customer/upgrade-plan', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const planSlug = assertNonEmptyString(b.planSlug, 'planSlug', { maxLen: 40 });
      const cycle = assertEnumValue(b.billingCycle, 'billingCycle', ['monthly', 'annual'], 'monthly');
      const [plan] = await db
        .select()
        .from(saasPlans)
        .where(and(eq(saasPlans.slug, planSlug), eq(saasPlans.isActive, true)))
        .limit(1);
      if (!plan) return res.status(404).json({ error: 'Selected plan not found.' });

      const subscription = await ensureWorkspaceSubscription(workspaceId);
      const result = await startPlanPurchase({ workspaceId, plan, cycle, subscription, email: req.user?.email });
      await helpers.writeAudit(workspaceId, req, 'customer.plan_requested', 'workspace_subscription', subscription.id, `Requested ${plan.name} (${cycle}).`);
      return res.json(result);
    } catch (err) {
      return sendError(res, err, 'Could not start the payment.');
    }
  });

  app.post('/api/customer/billing-portal', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.body?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      return res.json({ url: await createBillingPortalUrl(await ensureWorkspaceSubscription(workspaceId)) });
    } catch (err) {
      return sendError(res, err, 'Could not open billing.');
    }
  });

  // LinkedIn: connect, disconnect, publish
  app.post('/api/customer/linkedin/start', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.body?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      return res.json({ url: buildLinkedInAuthUrl(req.user!.uid, workspaceId) });
    } catch (err) {
      return sendError(res, err, 'Could not start the LinkedIn connection.');
    }
  });

  app.post('/api/customer/linkedin/complete', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.body?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const code = assertNonEmptyString(req.body?.code, 'code', { maxLen: 2000 });
      const state = assertNonEmptyString(req.body?.state, 'state', { maxLen: 2000 });
      if (!isValidState(state, req.user!.uid, workspaceId)) {
        return res.status(400).json({ error: 'This LinkedIn sign-in has expired. Please connect again.' });
      }
      const account = await exchangeLinkedInCode(code);
      const values = {
        externalId: account.externalId,
        displayName: account.displayName.slice(0, 120),
        accessTokenEnc: encryptToken(account.accessToken, workspaceId),
        expiresAt: account.expiresAt,
        updatedAt: new Date(),
      };
      await db
        .insert(socialConnections)
        .values({ id: `${workspaceId}:linkedin`, workspaceId, platform: 'linkedin', ...values })
        .onConflictDoUpdate({ target: socialConnections.id, set: values });
      await helpers.writeAudit(workspaceId, req, 'customer.linkedin_connected', 'social_connection', 'linkedin', 'Connected a LinkedIn account.');
      return res.json({ displayName: values.displayName, expiresAt: values.expiresAt.toISOString() });
    } catch (err) {
      return sendError(res, err, 'Could not connect LinkedIn.');
    }
  });

  app.delete('/api/customer/linkedin', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    await db.delete(socialConnections).where(and(eq(socialConnections.workspaceId, workspaceId), eq(socialConnections.platform, 'linkedin')));
    return res.json({ ok: true });
  });

  app.post('/api/customer/posts/:id/publish', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.body?.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId))) return;
    try {
      const post = await publishPost(workspaceId, String(req.params.id));
      if (post.status !== 'published') return res.status(502).json({ error: post.publishError, post });
      return res.json({ post });
    } catch (err) {
      return sendError(res, err, 'Could not publish this post.');
    }
  });

  // The private link clients use to approve posts. Rotating it cuts off the old link.
  app.post('/api/customer/approval-link', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.body?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const byId = eq(workspaces.id, workspaceId);
    const fresh = { approvalBoardToken: newApprovalToken() };
    if (req.body?.rotate === true) await db.update(workspaces).set(fresh).where(byId);
    else await db.update(workspaces).set(fresh).where(and(byId, isNull(workspaces.approvalBoardToken)));
    const [ws] = await db.select({ token: workspaces.approvalBoardToken }).from(workspaces).where(byId).limit(1);
    return res.json({ token: ws.token });
  });

  // Phase 2: AI Profit Coach (grounded strictly in real DB campaign rows)
  app.post('/api/customer/roi/ai-coach', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId))) return;
    try {
      const overview = await getCustomerPortalOverview(workspaceId);
      const campaigns = overview.campaigns;
      const roi = overview.roi;
      const fallbackRecs = buildProfitCoachRecommendations(campaigns, roi);
      const question = optionalString(b.question, 'question', { maxLen: 400 }) ?? 'Where should I cut waste and where should I double down?';

      if (campaigns.length === 0) {
        return res.json({
          summary: 'No campaigns or won deals are logged yet. Record your first campaign spend or convert a won lead to unlock data-backed Profit Coach analysis.',
          recommendations: fallbackRecs,
          source: 'blueprint',
        });
      }

      let summary = fallbackRecs.map((r) => `• ${r.title}: ${r.detail}`).join('\n');
      let recommendations = fallbackRecs;
      let aiUsed = false;

      if (overview.quotas.aiCredits.remaining >= 2) {
        try {
          const compact = campaigns.slice(0, 20).map((c) => ({
            period: c.periodYm,
            platform: c.platform,
            name: c.campaignName,
            spendUsd: c.adSpendUsd,
            leads: c.leads,
            conversions: c.conversions,
            revenueUsd: c.revenueUsd,
          }));
          const aiRes = await generateSmartCompletionWithFallback({
            workspaceId,
            tier: 'fast',
            jsonMode: true,
            systemInstruction: `You are a blunt, numbers-first marketing CFO for ${overview.brandKit.businessName || overview.workspace.name}. Analyze ONLY the provided campaign rows. NEVER invent numbers, benchmarks, or external results. Return strict JSON {"summary":"...","actions":[{"title":"...","detail":"..."}]}` ,
            userPrompt: `Blended KPIs: Spend $${roi.totalSpendUsd}, Revenue $${roi.totalRevenueUsd}, Profit $${roi.netProfitUsd}, ROAS ${roi.roas ?? 'N/A'}, CPL ${roi.cplUsd ?? 'N/A'}.\nRows: ${JSON.stringify(compact)}\nQuestion: ${question}`,
          });
          const raw = aiRes.text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
          const parsed = JSON.parse(raw) as { summary?: string; actions?: Array<{ title?: string; detail?: string }> };
          if (typeof parsed.summary === 'string' && parsed.summary.trim().length > 15) {
            summary = parsed.summary.trim().slice(0, 1200);
            if (Array.isArray(parsed.actions) && parsed.actions.length > 0) {
              recommendations = parsed.actions.slice(0, 4).map((a, idx) => ({
                id: `ai-${idx}`,
                severity: idx === 0 ? 'action' : 'info',
                title: String(a.title || `Action ${idx + 1}`).slice(0, 100),
                detail: String(a.detail || '').slice(0, 360),
              }));
            }
            aiUsed = true;
            await recordWorkspaceUsageDelta(workspaceId, { aiCreditsUsed: 2, aiCostUsd: aiRes.estimatedCostUsd });
          }
        } catch {
          // Honest deterministic fallback (0 AI credits charged)
        }
      }

      return res.json({ summary, recommendations, source: aiUsed ? 'ai' : 'blueprint' });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Profit Coach failed.' });
    }
  });

  // Phase 3: Short-Video / Reel Storyboard Generator
  app.post('/api/customer/studio/storyboard', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId))) return;
    try {
      const topic = assertNonEmptyString(b.topic, 'topic', { maxLen: 260 });
      const durationSec = b.durationSec !== undefined
        ? assertFiniteNumber(b.durationSec, 'durationSec', { min: 15, max: 90, integer: true })
        : 30;
      const overview = await getCustomerPortalOverview(workspaceId);
      const fallback = buildFallbackStoryboard({
        topic,
        businessName: overview.brandKit.businessName || overview.workspace.name,
        primaryOffer: overview.brandKit.primaryOffer,
        durationSec,
      });

      let result = fallback;
      let aiUsed = false;

      if (overview.quotas.aiCredits.remaining >= 2) {
        try {
          const aiRes = await generateSmartCompletionWithFallback({
            workspaceId,
            tier: 'fast',
            jsonMode: true,
            systemInstruction: `Write a crisp ${durationSec}-second vertical Reel/TikTok storyboard for ${overview.brandKit.businessName}. Voice: ${overview.brandKit.brandVoice}. Offer: ${overview.brandKit.primaryOffer || 'DM us'}. Do NOT invent fake metrics or testimonials. Return strict JSON {"hook":"...","caption":"...","scenes":[{"scene":1,"durationSec":4,"visual":"...","voiceover":"...","onScreenText":"..."}]}` ,
            userPrompt: `Topic: ${topic}\nAudience: ${overview.brandKit.targetAudience || 'buyers'}\nTarget duration: ${durationSec}s`,
          });
          const raw = aiRes.text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
          const parsed = JSON.parse(raw) as { hook?: string; caption?: string; scenes?: Array<Record<string, unknown>> };
          if (Array.isArray(parsed.scenes) && parsed.scenes.length >= 3) {
            const scenes = parsed.scenes.slice(0, 6).map((sc, idx) => ({
              scene: idx + 1,
              durationSec: Math.max(2, Math.min(30, Math.round(Number(sc.durationSec) || Math.round(durationSec / parsed.scenes!.length)))),
              visual: String(sc.visual || '').slice(0, 220),
              voiceover: String(sc.voiceover || '').slice(0, 320),
              onScreenText: String(sc.onScreenText || '').slice(0, 80),
            }));
            result = {
              totalDurationSec: scenes.reduce((acc, s) => acc + s.durationSec, 0),
              hook: typeof parsed.hook === 'string' && parsed.hook.trim() ? parsed.hook.trim().slice(0, 220) : fallback.hook,
              caption: typeof parsed.caption === 'string' && parsed.caption.trim() ? parsed.caption.trim().slice(0, 600) : fallback.caption,
              scenes,
            };
            aiUsed = true;
            await recordWorkspaceUsageDelta(workspaceId, { aiCreditsUsed: 2, aiCostUsd: aiRes.estimatedCostUsd });
          }
        } catch {
          // Retain deterministic storyboard (0 credits charged)
        }
      }

      return res.json({ ...result, source: aiUsed ? 'ai' : 'blueprint' });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Storyboard generation failed.' });
    }
  });

  // Phase 3: SSRF-safe Competitor Offer Analyzer
  app.post('/api/customer/competitors/analyze', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId))) return;
    try {
      const rawUrl = assertNonEmptyString(b.url, 'url', { maxLen: 400 });
      const check = validatePublicWebsiteUrl(rawUrl);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const overview = await getCustomerPortalOverview(workspaceId);

      let pageTitle = '';
      let pageText = '';
      let fetched = false;
      let note = '';

      try {
        const resp = await safeFetchWithRetry(
          check.url,
          { method: 'GET', headers: { 'User-Agent': 'MultiverseAdvanceBot/1.0 (+offer-research)' } },
          { timeoutMs: 7000, maxRetries: 1 },
        );
        if (resp.ok) {
          const html = (await resp.text()).slice(0, 120_000);
          const parsed = stripHtmlToText(html);
          pageTitle = (parsed.title || '').trim().slice(0, 140);
          pageText = [pageTitle, parsed.text].filter(Boolean).join('\n').slice(0, 4500);
          fetched = pageText.length >= 40;
          note = fetched ? 'Fetched public page text cleanly.' : 'Page returned minimal readable text; using domain fallback.';
        } else {
          note = `Competitor page returned HTTP ${resp.status}. Generated differentiation framework from URL only.`;
        }
      } catch (err) {
        note = err instanceof Error ? `${err.message}. Generated differentiation framework from URL only.` : 'Could not fetch page text.';
      }

      let detectedPositioning = fetched
        ? `${pageTitle || check.url} — ${pageText.slice(0, 200).replace(/\s+/g, ' ')}…`
        : `Unable to read live copy from ${check.url}. Use the counter-angles below as a positioning template.`;
      let weaknesses = [
        'Verify whether their primary headline names a specific buyer outcome.',
        'Check how many clicks it takes from landing page to booking or checkout.',
        'Compare clarity of their offer guarantee and social proof placement.',
      ];
      let counterAngles = buildFallbackCompetitorAngles({
        url: check.url,
        pageTitle,
        businessName: overview.brandKit.businessName || overview.workspace.name,
        primaryOffer: overview.brandKit.primaryOffer,
      });
      let aiUsed = false;

      if (fetched && overview.quotas.aiCredits.remaining >= 3) {
        try {
          const aiRes = await generateSmartCompletionWithFallback({
            workspaceId,
            tier: 'fast',
            jsonMode: true,
            systemInstruction: `You are a competitive positioning strategist for ${overview.brandKit.businessName}. Analyze ONLY the provided competitor page text. Do NOT invent competitor revenue, traffic, ad spend, or unstated claims. Return strict JSON {"detectedPositioning":"...","weaknesses":["...","...","..."],"counterAngles":[{"angle":"...","hook":"...","differentiator":"..."}]}` ,
            userPrompt: `Our offer: ${overview.brandKit.primaryOffer || 'our core offer'}\nOur audience: ${overview.brandKit.targetAudience || 'buyers'}\nCompetitor URL: ${check.url}\nExtracted page text:\n${pageText.slice(0, 3500)}`,
          });
          const raw = aiRes.text.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
          const parsed = JSON.parse(raw) as {
            detectedPositioning?: string;
            weaknesses?: string[];
            counterAngles?: Array<{ angle?: string; hook?: string; differentiator?: string }>;
          };
          if (typeof parsed.detectedPositioning === 'string' && parsed.detectedPositioning.trim()) {
            detectedPositioning = parsed.detectedPositioning.trim().slice(0, 400);
            if (Array.isArray(parsed.weaknesses) && parsed.weaknesses.length > 0) {
              weaknesses = parsed.weaknesses.slice(0, 4).map((w) => String(w).slice(0, 220));
            }
            if (Array.isArray(parsed.counterAngles) && parsed.counterAngles.length >= 2) {
              counterAngles = parsed.counterAngles.slice(0, 3).map((a, idx) => ({
                angle: String(a.angle || `Angle ${idx + 1}`).slice(0, 60),
                hook: String(a.hook || '').slice(0, 200),
                differentiator: String(a.differentiator || '').slice(0, 280),
              }));
            }
            aiUsed = true;
            await recordWorkspaceUsageDelta(workspaceId, { aiCreditsUsed: 3, aiCostUsd: aiRes.estimatedCostUsd });
          }
        } catch {
          // Honest deterministic fallback (0 credits charged)
        }
      }

      return res.json({
        url: check.url,
        fetched,
        pageTitle,
        detectedPositioning,
        weaknesses,
        counterAngles,
        source: aiUsed ? 'ai' : 'blueprint',
        note,
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Competitor analysis failed.' });
    }
  });

  // Phase 4: Team Members CRUD (enforcing subscription maxTeamSeats)
  app.get('/api/customer/team', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const [sub, members, plans] = await Promise.all([
        ensureWorkspaceSubscription(workspaceId),
        db.select().from(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId)).orderBy(desc(workspaceMembers.createdAt)),
        db.select().from(saasPlans),
      ]);
      const plan = plans.find((p) => p.id === sub.planId) ?? plans[0];
      const maxSeats = plan?.maxTeamSeats ?? 2;
      return res.json({
        members,
        seats: { used: members.length + 1, limit: maxSeats, remaining: Math.max(0, maxSeats - (members.length + 1)) },
      });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load team.' });
    }
  });

  app.post('/api/customer/team', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const email = assertNonEmptyString(b.email, 'email', { maxLen: 160 }).toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      const displayName = optionalString(b.displayName, 'displayName', { maxLen: 80 }) ?? email.split('@')[0];
      const role = assertEnumValue(b.role, 'role', ['admin', 'manager', 'editor', 'viewer'], 'editor');

      const [sub, existingMembers, plans] = await Promise.all([
        ensureWorkspaceSubscription(workspaceId),
        db.select().from(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId)),
        db.select().from(saasPlans),
      ]);
      const plan = plans.find((p) => p.id === sub.planId) ?? plans[0];
      const maxSeats = plan?.maxTeamSeats ?? 2;
      if (existingMembers.length + 1 >= maxSeats) {
        return res.status(402).json({
          error: `Seat limit reached (${existingMembers.length + 1}/${maxSeats} seats including owner). Upgrade your plan to invite more teammates.`,
        });
      }
      if (existingMembers.some((m) => m.email.toLowerCase() === email)) {
        return res.status(409).json({ error: 'This email is already on your team list.' });
      }

      const [created] = await db
        .insert(workspaceMembers)
        .values({
          id: `mem-${crypto.randomUUID().slice(0, 10)}`,
          workspaceId,
          email,
          displayName,
          role,
          status: 'invited',
          invitedByUid: req.user?.uid ?? null,
        })
        .returning();

      await helpers.writeAudit(workspaceId, req, 'customer.team_invited', 'workspace_member', created.id, `Recorded team invite for ${email} (${role}). Outbound email delivery requires SMTP credentials.`);
      broadcastWorkspaceEvent({ type: 'team_updated', workspaceId, entityId: created.id, summary: `Invited ${email}` });
      return res.status(201).json({
        member: created,
        notice: 'Saved to your list. Teammates cannot sign in to this workspace yet.',
      });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to invite team member.' });
    }
  });

  app.delete('/api/customer/team/:id', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || (req.body as Record<string, unknown> | undefined)?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const memberId = String(req.params.id || '').trim();
    const [deleted] = await db
      .delete(workspaceMembers)
      .where(and(eq(workspaceMembers.id, memberId), eq(workspaceMembers.workspaceId, workspaceId)))
      .returning();
    if (!deleted) return res.status(404).json({ error: 'Team member not found.' });
    broadcastWorkspaceEvent({ type: 'team_updated', workspaceId, entityId: deleted.id, summary: `Removed ${deleted.email}` });
    return res.json({ ok: true, deletedId: deleted.id });
  });
}
