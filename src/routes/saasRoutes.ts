import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  brandAssets,
  activityEvents,
  businessTransactions,
  clients,
  customerBrandKits,
  customerCampaignMetrics,
  posts,
  saasPlans,
  socialConnections,
  workspaceSubscriptions,
  workspaces,
} from '../db/schema.ts';
import { seedWorkspaceIfNeeded } from '../db/seed.ts';
import { generateSmartCompletionWithFallback } from '../lib/agentPlatform.ts';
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
import { legalLaunchItem } from './legalRoutes.ts';
import { countExamples, removeExamples } from '../services/exampleData.ts';
import { getOwnerCustomer, getOwnerHome, saveOwnerNotes } from '../services/ownerHomeService.ts';
import { launchItems, runLiveChecks } from '../services/launchCheck.ts';
import { requirePicture } from '../services/creativeService.ts';
import { loadBoardVideo, requireVideo } from '../services/videoService.ts';
import { sendFile } from './mediaJobRoutes.ts';
import { NETWORKS, rulesOf } from '../utils/postPreview.ts';
import { isContentLanguage, languageRule } from '../utils/languages.ts';
import { isSchedule } from '../utils/postTime.ts';
import { computeMarketingRoi } from '../utils/saasGrowthEngine.ts';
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
  buildFallbackStoryboard,
} from '../utils/creativeStudioEngine.ts';
import { broadcastWorkspaceEvent } from '../lib/realtimeBus.ts';
import { isPlatformStaffRole } from '../config/features.ts';
import { HttpError, type RequestWithMeta } from '../middleware/security.ts';
import { buildLinkedInAuthUrl, encryptToken, exchangeLinkedInCode, isValidState } from '../services/linkedin.ts';
import { newId, recordActivity } from '../services/businessIntelligenceService.ts';
import { forgetEmailContact } from '../services/emailService.ts';
import { captureFormLead } from '../services/websiteService.ts';
import { campaignKey, normalizeChannel } from '../utils/attribution.ts';
import { roleCan } from '../config/customerRoles.ts';
import { getSeats } from '../services/teamService.ts';
import { requirePaidWs, requireWs, sendError, type RouteHelpers } from './workspaceGuards.ts';
import { nextCode } from '../services/recordCodes.ts';
import { publishPost } from '../services/postPublisher.ts';
import {
  cancelStripeSubscription,
  createBillingPortalUrl,
  handleStripeEvent,
  startPlanPurchase,
  syncStripeSubscription,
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

      const { source, utmCampaign, ...person } = validated.data;
      await captureFormLead(workspaceId, person, { kind: 'form', channel: normalizeChannel(source), campaign: campaignKey(utmCampaign) });
      return res.status(201).json({ ok: true });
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
          imageId: posts.imageId,
          imageAlt: brandAssets.alt,
          hasVideo: sql<boolean>`${posts.videoId} IS NOT NULL`,
        })
        .from(posts)
        .leftJoin(brandAssets, eq(brandAssets.id, posts.imageId))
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

  app.get('/api/public/approval-board/:token/posts/:id/video', applyRateLimit('public_approval_read', 60), async (req: Request, res: Response) => {
    try {
      const token = String(req.params.token || '').trim();
      const [ws] = APPROVAL_TOKEN_RE.test(token) ? await db.select({ id: workspaces.id }).from(workspaces).where(and(eq(workspaces.approvalBoardToken, token), eq(workspaces.status, 'active'))).limit(1) : [];
      if (!ws) throw new HttpError(404, 'Approval board not found.');
      return sendFile(res, await loadBoardVideo(ws.id, String(req.params.id)));
    } catch (err) {
      return sendError(res, err, 'This video is not available.');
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

const POST_STATUS_LABEL: Record<string, string> = { draft: 'a draft', pending_review: 'waiting for review', scheduled: 'approved', published: 'published' };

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

  app.get('/api/owner/launch-check', async (req: AuthReq, res: Response) => {
    if (!requireOwner(req, res)) return;
    try {
      const items = launchItems(process.env, { ip: req.ip ?? '', forwarded: Boolean(req.headers['x-forwarded-for']) });
      res.json({ items: [...items, await legalLaunchItem()] });
    } catch (err) {
      console.error('Launch check failed', err);
      res.status(500).json({ error: 'Could not check the settings.' });
    }
  });

  app.post('/api/owner/launch-check', async (req: AuthReq, res: Response) => {
    if (!requireOwner(req, res)) return;
    res.json({ results: await runLiveChecks() });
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
          maxEmailsPerMonth: assertFiniteNumber(b.maxEmailsPerMonth ?? 1000, 'maxEmailsPerMonth', { min: 0, max: 10_000_000, integer: true }),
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
      if (b.maxEmailsPerMonth !== undefined) patch.maxEmailsPerMonth = assertFiniteNumber(b.maxEmailsPerMonth, 'maxEmailsPerMonth', { min: 0, max: 10_000_000, integer: true });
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
      if (b.planId !== undefined || b.status !== undefined || b.billingCycle !== undefined || b.customMonthlyFeeUsd !== undefined) {
        if (sub.stripeSubscriptionId && sub.status !== 'cancelled') {
          throw Object.assign(new Error('Stripe runs this plan. A change here would not change what the customer pays. They change it themselves, or you end the plan.'), { statusCode: 409 });
        }
        // The old plan is over at Stripe. What is set here from now on has nothing to do with it.
        Object.assign(patch, { stripeSubscriptionId: null, stripeMonthlyUsd: null, stripeLive: null, cancelsOn: null });
      }

      if (b.planId !== undefined) {
        patch.planId = assertNonEmptyString(b.planId, 'planId', { maxLen: 60 });
        const [plan] = await db.select({ id: saasPlans.id }).from(saasPlans).where(eq(saasPlans.id, String(patch.planId))).limit(1);
        if (!plan) throw Object.assign(new Error('This plan does not exist.'), { statusCode: 400 });
      }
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
        // Not if the customer paid in the meantime.
        .where(and(eq(workspaceSubscriptions.id, sub.id), sub.stripeSubscriptionId ? eq(workspaceSubscriptions.stripeSubscriptionId, sub.stripeSubscriptionId) : isNull(workspaceSubscriptions.stripeSubscriptionId), eq(workspaceSubscriptions.status, sub.status)))
        .returning();
      if (!updated) throw Object.assign(new Error('This plan changed just now. Refresh and try again.'), { statusCode: 409 });

      await helpers.writeAudit(workspaceId, req, 'saas.subscription_updated', 'workspace_subscription', sub.id, `Updated subscription (${updated.status}, ${updated.billingCycle}).`);
      return res.json({ subscription: updated });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to update subscription.' });
    }
  });

  /** Ends a paid plan at Stripe first. Our own copy follows from what Stripe then says. */
  app.post('/api/owner/tenants/:workspaceId/end-plan', async (req: AuthReq, res: Response) => {
    if (!requireOwner(req, res)) return;
    try {
      const workspaceId = String(req.params.workspaceId || '');
      const [sub] = await db.select().from(workspaceSubscriptions).where(eq(workspaceSubscriptions.workspaceId, workspaceId)).limit(1);
      if (!sub?.stripeSubscriptionId || sub.status === 'cancelled') throw new HttpError(409, 'There is no running plan at Stripe.');
      await cancelStripeSubscription(sub.stripeSubscriptionId);
      await syncStripeSubscription(sub.stripeSubscriptionId);
      await helpers.writeAudit(workspaceId, req, 'saas.plan_ended', 'workspace_subscription', sub.id, 'The platform owner ended the paid plan at Stripe.');
      return res.json({ ok: true });
    } catch (err) {
      return sendError(res, err, 'The plan could not be ended.');
    }
  });

  const ownerRoute = (fallback: string, fn: (req: AuthReq) => Promise<unknown>) => async (req: AuthReq, res: Response) => {
    if (!requireOwner(req, res)) return;
    try {
      return res.json(await fn(req));
    } catch (err) {
      return sendError(res, err, fallback);
    }
  };
  app.get('/api/owner/home', ownerRoute('Could not load your customers.', (req) => getOwnerHome(req.user!.uid)));
  app.get('/api/owner/customers/:id', ownerRoute('Could not load this customer.', (req) => getOwnerCustomer(req.user!.uid, String(req.params.id))));
  app.put('/api/owner/customers/:id/notes', ownerRoute('The notes could not be saved.', async (req) => {
    await saveOwnerNotes(String(req.params.id), optionalString(req.body?.notes, 'notes', { maxLen: 2000 }) ?? '');
    return { ok: true };
  }));

  const examples = (fn: (wsId: string) => Promise<object>) => async (req: AuthReq, res: Response) => {
    if (!requireOwner(req, res)) return;
    try {
      const [hq] = await db.select({ id: workspaces.id }).from(workspaces).where(and(eq(workspaces.ownerUid, req.user!.uid), eq(workspaces.type, 'internal_company'))).limit(1);
      return res.json(hq ? { ...(await fn(hq.id)), count: await countExamples(hq.id) } : { count: 0 });
    } catch (err) {
      return sendError(res, err, 'The examples could not be read or removed.');
    }
  };
  app.get('/api/owner/examples', examples(async () => ({})));
  app.post('/api/owner/examples/remove', examples(removeExamples));

  // =========================================================
  // CUSTOMER GROWTH STUDIO ROUTES (workspace-isolated)
  // =========================================================

  app.get('/api/customer/overview', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    const role = await requireWs(req, res, workspaceId, 'view');
    if (!role) return;
    try {
      const overview = await getCustomerPortalOverview(workspaceId);
      return res.json({ ...overview, role });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load customer dashboard.' });
    }
  });

  app.put('/api/customer/brand-kit', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId, 'settings'))) return;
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
      if (b.contentLanguage !== undefined && !isContentLanguage(b.contentLanguage)) throw new HttpError(400, 'Choose a language from the list.');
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
          ...(isContentLanguage(b.contentLanguage) && { contentLanguage: b.contentLanguage }),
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
    if (!(await requirePaidWs(req, res, workspaceId, 'settings'))) return;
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
    if (!(await requirePaidWs(req, res, workspaceId, 'content'))) return;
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

  function readSchedule(raw: unknown): string {
    const value = (optionalString(raw, 'scheduledFor', { maxLen: 40 }) ?? '').trim();
    if (!isSchedule(value)) throw new HttpError(400, 'Choose a day from the calendar, and a time if you like.');
    return value;
  }

  /** Writes the text of one post with AI, or from a free template when AI or the credits are not there. */
  async function writePost(overview: Awaited<ReturnType<typeof getCustomerPortalOverview>>, workspaceId: string, platform: string, format: string, topic: string, language: string = overview.brandKit.contentLanguage) {
    const kit = overview.brandKit;
    try {
      if (overview.quotas.aiCredits.remaining < 4) throw new Error('AI credits used up');
      const aiOut = await generateSmartCompletionWithFallback({
        workspaceId,
        tier: 'fast',
        jsonMode: true,
        systemInstruction: `Write a ${platform} ${format} that makes readers want to get in touch. At most ${Math.min(2000, rulesOf(platform).max - 20)} characters, hashtags included. Use only the facts you are given: never invent prices, numbers, reviews, dates or results. Return JSON {"caption":"...","hashtags":"#tag1 #tag2 #tag3"}.${languageRule(language)}`,
        userPrompt: `Brand: ${kit.businessName}\nVoice: ${kit.brandVoice}\nAudience: ${kit.targetAudience}\nOffer: ${kit.primaryOffer}\nTopic / Goal: ${topic}`,
      });
      const parsed = JSON.parse(aiOut.text) as { caption?: unknown; hashtags?: unknown };
      if (typeof parsed.caption !== 'string' || !parsed.caption.trim()) throw new Error('AI returned no text');
      await recordWorkspaceUsageDelta(workspaceId, { aiCreditsUsed: 4, aiCostUsd: aiOut.estimatedCostUsd });
      return { caption: parsed.caption.trim().slice(0, 2200), hashtags: typeof parsed.hashtags === 'string' ? parsed.hashtags.trim().slice(0, 300) : '', generatedBy: aiOut.model || 'ai_router' };
    } catch {
      const tag = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      return {
        // The template is English. In another language only the customer's own words are used.
        caption: language !== 'en' ? topic : `${topic}\n\nBuilt for ${kit.targetAudience || 'our community'} by ${kit.businessName || 'our team'}. Send us a message to learn more about ${kit.primaryOffer || 'our offer'}.`,
        hashtags: `#${tag(kit.industry || 'growth')} #${tag(platform)}`,
        generatedBy: 'smart_template',
      };
    }
  }

  // The text only. The person reads and changes it before anything is saved.
  app.post('/api/customer/posts/write', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId, 'content'))) return;
    try {
      const platform = assertEnumValue(b.platform, 'platform', [...NETWORKS], 'Instagram');
      const format = assertEnumValue(b.format, 'format', ['post', 'carousel', 'short_video', 'ad_copy', 'thread', 'story'], 'post');
      const topic = assertNonEmptyString(b.topic, 'topic', { maxLen: 500 });
      if (b.language !== undefined && !isContentLanguage(b.language)) throw new HttpError(400, 'Choose a language from the list.');
      const language = isContentLanguage(b.language) ? b.language : undefined;
      const { caption, hashtags, generatedBy } = await writePost(await getCustomerPortalOverview(workspaceId), workspaceId, platform, format, topic, language);
      return res.json({ caption, hashtags, source: generatedBy === 'smart_template' ? 'template' : 'ai' });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to write the post.' });
    }
  });

  app.post('/api/customer/posts/quick-create', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId, 'content'))) return;
    try {
      const overview = await getCustomerPortalOverview(workspaceId);
      if (overview.quotas.posts.remaining <= 0) {
        return res.status(402).json({
          error: `Monthly post limit reached (${overview.quotas.posts.used}/${overview.quotas.posts.limit}). Please upgrade your plan.`,
        });
      }

      // One post for several networks: each gets its own copy, which can be changed, approved and published by itself.
      const platforms = Array.isArray(b.platforms)
        ? [...new Set(assertStringArray(b.platforms, 'platforms', { maxItems: NETWORKS.length, maxItemLen: 40 }))].map((name) => assertEnumValue(name, 'platforms', [...NETWORKS]))
        : [assertNonEmptyString(b.platform || 'Instagram', 'platform', { maxLen: 40 })];
      if (platforms.length === 0) throw new HttpError(400, 'Choose at least one network.');
      if (platforms.length > overview.quotas.posts.remaining) throw new HttpError(402, `You have ${overview.quotas.posts.remaining} posts left this month, and this needs ${platforms.length}.`);
      const [platform] = platforms;
      const scheduledFor = readSchedule(b.scheduledFor);
      const topic = optionalString(b.topic, 'topic', { maxLen: 500 }) ?? '';
      const format = assertEnumValue(b.format, 'format', ['post', 'carousel', 'short_video', 'ad_copy', 'thread', 'story'], 'post');
      const useAi = b.useAi !== false && Boolean(topic);
      const imageId = optionalString(b.imageId, 'imageId', { maxLen: 40 }) || null;
      const videoId = optionalString(b.videoId, 'videoId', { maxLen: 40 }) || null;
      if (imageId && videoId) throw new HttpError(400, 'Choose a picture or a video, not both.');
      await requirePicture(workspaceId, imageId);
      await requireVideo(workspaceId, videoId);

      let caption = optionalString(b.caption, 'caption', { maxLen: 2500 }) ?? '';
      let hashtags = optionalString(b.hashtags, 'hashtags', { maxLen: 400 }) ?? '';
      let generatedBy = 'manual';

      if (useAi) {
        ({ caption, hashtags, generatedBy } = await writePost(overview, workspaceId, platform, format, topic));
      }

      if (!caption) {
        return res.status(400).json({ error: 'Provide either a caption or a topic to generate copy.' });
      }

      const created = await db
        .insert(posts)
        .values(platforms.map((name) => ({
          id: `pst-${crypto.randomUUID().slice(0, 10)}`,
          workspaceId,
          platform: name,
          handle: `@${(overview.brandKit.businessName || overview.workspace.name).toLowerCase().replace(/[^a-z0-9]/g, '') || 'brand'}`,
          caption,
          hashtags,
          imageId,
          videoId,
          status: 'draft', // always needs an explicit approval, even with a date
          scheduledFor,
          publishMode: 'manual_draft',
        })))
        .returning();

      await recordWorkspaceUsageDelta(workspaceId, { postsCreated: created.length });
      broadcastWorkspaceEvent({
        type: 'post_created',
        workspaceId,
        entityId: created[0].id,
        summary: `Created ${platforms.join(', ')} post draft${created.length > 1 ? 's' : ''}.`,
      });
      return res.status(201).json({ post: created[0], posts: created, generatedBy });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 500;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Failed to create post.' });
    }
  });

  app.post('/api/customer/leads', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId, 'leads'))) return;
    try {
      const name = assertNonEmptyString(b.name, 'name', { maxLen: 120 });
      const id = `cli-${crypto.randomUUID().slice(0, 10)}`;
      const [created] = await db
        .insert(clients)
        .values({
          id,
          workspaceId,
          code: await nextCode('lead', workspaceId),
          name,
          contactName: optionalString(b.contactName, 'contactName', { maxLen: 100 }) ?? name,
          email: optionalString(b.email, 'email', { maxLen: 160 }) ?? '',
          phone: optionalString(b.phone, 'phone', { maxLen: 40 }) ?? '',
          leadSource: optionalString(b.leadSource, 'leadSource', { maxLen: 60 }) ?? 'Direct',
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
    if (!(await requireWs(req, res, workspaceId, 'view'))) return;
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
    if (!(await requireWs(req, res, workspaceId, 'results'))) return;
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
    if (!(await requirePaidWs(req, res, workspaceId, 'content'))) return;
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
      let aiCostUsd: number | null = 0;

      if (overview.quotas.aiCredits.remaining >= 3) {
        try {
          const result = await generateSmartCompletionWithFallback({
            workspaceId,
            tier: 'fast',
            jsonMode: true,
            systemInstruction: `You are a direct-response social media strategist for ${brand.businessName}. Audience: ${brand.targetAudience || 'buyers'}. Voice: ${brand.brandVoice}. Offer: ${brand.primaryOffer || 'not given'}. Return strictly JSON {"drafts":[{"platform":"Instagram","format":"Carousel","caption":"...","hashtags":"#a #b","cta":"..."}]} with 5 distinct platform-native posts covering Instagram, LinkedIn, TikTok, X, and Facebook. Use only the facts you are given: never invent prices, numbers, results, customers or reviews.${languageRule(brand.contentLanguage)}`,
            userPrompt: `Repurpose this core idea into 5 distinct platform-native posts:\n\n${sourceContent}`,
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
    if (!(await requirePaidWs(req, res, workspaceId, 'content'))) return;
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
      let aiCostUsd: number | null = 0;

      if (overview.quotas.aiCredits.remaining >= 2) {
        try {
          const result = await generateSmartCompletionWithFallback({
            workspaceId,
            tier: 'fast',
            jsonMode: true,
            systemInstruction: `You are a paid social performance marketer for ${overview.brandKit.businessName}. Do NOT invent customer counts, percentages, awards, testimonials, or statistics not explicitly provided in the offer. Return strictly JSON {"variations":[{"angle":"Problem-Agitate-Solve","headline":"...","primaryText":"...","ctaLabel":"...","visualBrief":"..."}]} with 3 angles: Problem-Agitate-Solve, Outcome & Proof, Direct Offer & Action. Keep the names of the angles in English.${languageRule(overview.brandKit.contentLanguage)}`,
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
    if (!(await requireWs(req, res, workspaceId, 'content'))) return;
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
    const role = await requireWs(req, res, workspaceId, 'content');
    if (!role) return;
    try {
      const postId = String(req.params.id || '').trim();
      const patch: Record<string, unknown> = {};
      if (b.platform !== undefined) patch.platform = assertNonEmptyString(b.platform, 'platform', { maxLen: 40 });
      if (b.caption !== undefined) patch.caption = assertNonEmptyString(b.caption, 'caption', { maxLen: 2500 });
      if (b.hashtags !== undefined) patch.hashtags = optionalString(b.hashtags, 'hashtags', { maxLen: 400 }) ?? '';
      if (b.scheduledFor !== undefined) patch.scheduledFor = readSchedule(b.scheduledFor);
      if (b.status !== undefined) {
        patch.status = assertEnumValue(b.status, 'status', ['draft', 'pending_review', 'scheduled', 'published']);
      }
      if (b.imageId !== undefined) {
        patch.imageId = optionalString(b.imageId, 'imageId', { maxLen: 40 }) || null;
        await requirePicture(workspaceId, patch.imageId as string | null);
      }
      if (b.videoId !== undefined) {
        patch.videoId = optionalString(b.videoId, 'videoId', { maxLen: 40 }) || null;
      }
      if (patch.imageId && patch.videoId) throw new HttpError(400, 'Choose a picture or a video, not both.');
      // One takes the place of the other.
      if (patch.videoId) patch.imageId = null;
      if (patch.imageId) patch.videoId = null;
      if (Object.keys(patch).length === 0) {
        return res.status(400).json({ error: 'No fields provided to update.' });
      }
      const wherePost = and(eq(posts.id, postId), eq(posts.workspaceId, workspaceId));
      const [existing] = await db.select().from(posts).where(wherePost).limit(1);
      if (!existing) return res.status(404).json({ error: 'Post not found.' });
      if (existing.status === 'publishing' || existing.externalPostId) {
        return res.status(409).json({ error: 'This post is already on LinkedIn or on its way, so it can no longer be changed here.' });
      }
      // A published post may keep a video that was deleted since.
      if (patch.videoId !== existing.videoId) await requireVideo(workspaceId, patch.videoId as string | null | undefined);
      const mayApprove = roleCan(role, 'approve');
      if (!mayApprove && (patch.status === 'scheduled' || patch.status === 'published')) {
        if (patch.status !== existing.status) return res.status(403).json({ error: `Your role (${role}) cannot approve posts. Send it for review instead.` });
        delete patch.status; // the edit form repeats the current status: that is not a new approval
      }
      // Approval covers the exact text, picture, video and channel that was approved. For people who cannot
      // approve it covers the date as well, or they could move when it goes out.
      const approvedFields = ['platform', 'caption', 'hashtags', 'imageId', 'videoId', ...(mayApprove ? [] : ['scheduledFor' as const])] as const;
      const contentChanged = approvedFields.some((f) => patch[f] !== undefined && patch[f] !== existing[f]);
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
      const newStatus = updated.status !== existing.status ? ` It is now ${POST_STATUS_LABEL[updated.status] ?? updated.status}.` : '';
      await helpers.writeAudit(workspaceId, req, 'customer.post_updated', 'post', updated.id, `Changed a ${updated.platform} post.${newStatus}`);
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
    const role = await requireWs(req, res, workspaceId, 'content');
    if (!role) return;
    const postId = String(req.params.id || '').trim();
    const [deleted] = await db
      .delete(posts)
      .where(and(eq(posts.id, postId), eq(posts.workspaceId, workspaceId), roleCan(role, 'approve') ? ne(posts.status, 'publishing') : inArray(posts.status, ['draft', 'pending_review'])))
      .returning();
    if (!deleted) return res.status(404).json({ error: 'Post not found, or it can no longer be deleted by you.' });
    await helpers.writeAudit(workspaceId, req, 'customer.post_deleted', 'post', deleted.id, `Deleted a ${deleted.platform} post.`);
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
    if (!(await requireWs(req, res, workspaceId, 'approve'))) return;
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
      if (updated.length > 0) await helpers.writeAudit(workspaceId, req, 'customer.posts_approved', 'post', updated[0].id, `Approved ${updated.length} post(s).`);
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
    if (!(await requireWs(req, res, workspaceId, 'leads'))) return;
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
    if (!(await requireWs(req, res, workspaceId, 'leads'))) return;
    const leadId = String(req.params.id || '').trim();
    const [deleted] = await db
      .delete(clients)
      .where(and(eq(clients.id, leadId), eq(clients.workspaceId, workspaceId)))
      .returning();
    if (!deleted) return res.status(404).json({ error: 'Lead not found.' });
    await forgetEmailContact(workspaceId, deleted.email);
    // Messages they sent later are kept in the history; those are personal, so they go too.
    await db.delete(activityEvents).where(and(eq(activityEvents.workspaceId, workspaceId), eq(activityEvents.entityId, deleted.id), eq(activityEvents.type, 'lead.returned')));
    await helpers.writeAudit(workspaceId, req, 'customer.lead_deleted', 'client', deleted.id, `Deleted the lead ${deleted.name}.`);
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
    if (!(await requirePaidWs(req, res, workspaceId, 'leads'))) return;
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
            systemInstruction: `Write a concise, warm ${channel} follow-up message for ${overview.brandKit.businessName || 'our brand'}. Brand voice: ${overview.brandKit.brandVoice}. Primary offer: ${overview.brandKit.primaryOffer || 'our core offer'}. Do NOT invent discounts, testimonials, prices, or promises not given. Return strict JSON {"subject":"...","message":"..."} (subject can be empty string for dm/whatsapp).`,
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
    if (!(await requireWs(req, res, workspaceId, 'leads'))) return;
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
    if (!(await requireWs(req, res, workspaceId, 'results'))) return;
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
    if (!(await requireWs(req, res, workspaceId, 'billing'))) return;
    try {
      const planSlug = assertNonEmptyString(b.planSlug, 'planSlug', { maxLen: 40 });
      const cycle = assertEnumValue(b.billingCycle, 'billingCycle', ['monthly', 'annual'], 'monthly');
      const [plan] = await db
        .select()
        .from(saasPlans)
        .where(and(eq(saasPlans.slug, planSlug), eq(saasPlans.isActive, true)))
        .limit(1);
      if (!plan) return res.status(404).json({ error: 'Selected plan not found.' });
      const seats = await getSeats(workspaceId);
      if (seats.used > plan.maxTeamSeats) {
        return res.status(409).json({ error: `${plan.name} includes ${plan.maxTeamSeats} seats, and your team has ${seats.used}. Remove ${seats.used - plan.maxTeamSeats} first.` });
      }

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
    if (!(await requireWs(req, res, workspaceId, 'billing'))) return;
    try {
      return res.json({ url: await createBillingPortalUrl(await ensureWorkspaceSubscription(workspaceId)) });
    } catch (err) {
      return sendError(res, err, 'Could not open billing.');
    }
  });

  // LinkedIn: connect, disconnect, publish
  app.post('/api/customer/linkedin/start', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.body?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId, 'settings'))) return;
    try {
      return res.json({ url: buildLinkedInAuthUrl(req.user!.uid, workspaceId) });
    } catch (err) {
      return sendError(res, err, 'Could not start the LinkedIn connection.');
    }
  });

  app.post('/api/customer/linkedin/complete', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.body?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId, 'settings'))) return;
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
    if (!(await requireWs(req, res, workspaceId, 'settings'))) return;
    await db.delete(socialConnections).where(and(eq(socialConnections.workspaceId, workspaceId), eq(socialConnections.platform, 'linkedin')));
    await helpers.writeAudit(workspaceId, req, 'customer.linkedin_disconnected', 'social_connection', 'linkedin', 'Disconnected LinkedIn.');
    return res.json({ ok: true });
  });

  app.post('/api/customer/posts/:id/publish', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.body?.workspaceId || '').trim();
    if (!(await requirePaidWs(req, res, workspaceId, 'approve'))) return;
    try {
      const post = await publishPost(workspaceId, String(req.params.id), { inBackground: true });
      if (post.status === 'publishing') {
        await helpers.writeAudit(workspaceId, req, 'customer.post_publish_started', 'post', post.id, 'Started to publish a video to LinkedIn.');
        return res.status(202).json({ post });
      }
      if (post.status !== 'published') return res.status(502).json({ error: post.publishError, post });
      await helpers.writeAudit(workspaceId, req, 'customer.post_published', 'post', post.id, 'Published a post to LinkedIn.');
      return res.json({ post });
    } catch (err) {
      return sendError(res, err, 'Could not publish this post.');
    }
  });

  // The private link clients use to approve posts. Rotating it cuts off the old link.
  app.post('/api/customer/approval-link', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.body?.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId, 'approve'))) return;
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
    if (!(await requirePaidWs(req, res, workspaceId, 'results'))) return;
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
    if (!(await requirePaidWs(req, res, workspaceId, 'content'))) return;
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
            systemInstruction: `Write a crisp ${durationSec}-second vertical Reel/TikTok storyboard for ${overview.brandKit.businessName}. Voice: ${overview.brandKit.brandVoice}. Offer: ${overview.brandKit.primaryOffer || 'not given'}. Do NOT invent fake metrics or testimonials. Return strict JSON {"hook":"...","caption":"...","scenes":[{"scene":1,"durationSec":4,"visual":"...","voiceover":"...","onScreenText":"..."}]}` ,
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
}
