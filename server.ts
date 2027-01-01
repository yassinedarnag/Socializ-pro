import { workspaceSubscriptions } from './src/db/schema.ts';
import { endPaidPlans } from './src/services/accountDeletion.ts';
import { registerSupportRoutes } from './src/routes/supportRoutes.ts';
import { registerMyAccountRoutes } from './src/routes/myAccountRoutes.ts';
import { registerOwnerLegalRoutes, registerPublicLegalRoutes } from './src/routes/legalRoutes.ts';
import { GoogleGenAI } from '@google/genai';
import crypto from 'node:crypto';
import 'dotenv/config';
import { and, desc, eq, sql } from 'drizzle-orm';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import {
  accounts,
  aiAgents,
  aiProviders,
  announcements,
  approvals,
  auditLogs,
  brands,
  budgets,
  campaigns,
  clients,
  contentAssets,
  contracts,
  decisions,
  departments,
  humanStaff,
  integrations,
  invoices,
  jobRuns,
  journalEntries,
  knowledgeChunks,
  knowledgeItems,
  mcpServers,
  mediaAssets,
  meetings,
  messages,
  notifications,
  objectives,
  opportunities,
  positions,
  posts,
  procurements,
  projects,
  proposals,
  ragQueryLogs,
  scheduledJobs,
  seoItems,
  socialAccounts,
  sops,
  taskExecutions,
  tasks,
  tickets,
  trainingExamples,
  trainingJobs,
  webhookDeliveries,
  webhookEndpoints,
  workflowRuns,
  workflows,
  workspaceGuardrails,
  workspaceMembers,
  workspaces,
} from './src/db/schema.ts';
import { ensureUserWorkspace, seedWorkspaceIfNeeded } from './src/db/seed.ts';
import { getOrCreateUser } from './src/db/users.ts';
import { enforceProductAccess, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { registerProtectedAuthRoutes, registerPublicAuthRoutes } from './src/lib/localAuth.ts';
import { checkAgentSpendCap, ensureWorkspaceGuardrails, startBackgroundJobScheduler } from './src/lib/agentPlatform.ts';
import { registerEnterpriseRoutes, registerInboundWebhookRoute } from './src/routes/enterpriseRoutes.ts';
import {
  buildReversingJournalEntry,
  computeFinancialStatements,
  evaluateAutonomyGate,
  getIncompleteDependencies,
  hasTaskDependencyCycle,
  validateJournalEntryInput,
} from './src/utils/bosMetrics.ts';
import {
  normalizeImportRows,
  validateWorkspaceBackupPayload,
  type ImportEntityType,
} from './src/utils/importExport.ts';
import {
  buildOllamaModelfile,
  buildRagPromptContext,
  evaluateRagAnswer,
  formatTrainingDatasetJsonl,
  validateExternalAiEndpoint,
  type RetrievalMode,
} from './src/utils/ragEngine.ts';
import {
  ensureDefaultAiProviders,
  ensureWorkspaceChunksIndexed,
  generateProviderCompletion,
  indexKnowledgeDocument,
  isProviderEnvConfigured,
  resolveWorkspaceProvider,
  runHybridRagSearch,
  testProviderConnection,
} from './src/lib/aiRouter.ts';
import {
  analyzeWorkspaceIntelligence,
  computeSecurityPosture,
  evaluateWorkflowTriggerCondition,
} from './src/utils/intelligenceEngine.ts';
import { loadServerConfig } from './src/config/env.ts';
import { checkDatabaseHealth, classifyDbError, closeDatabasePool } from './src/db/helpers.ts';
import { stopBackgroundJobScheduler } from './src/lib/agentPlatform.ts';
import { logger } from './src/lib/logger.ts';
import { closeAllSseClients } from './src/lib/realtimeBus.ts';
import { globalErrorHandler } from './src/middleware/errorHandler.ts';
import { captureRawBody, createRateLimiter, securityHeadersAndTiming } from './src/middleware/security.ts';
import {
  registerPublicApprovalBoardRoutes,
  registerPublicLeadCaptureRoutes,
  registerSaasRoutes,
  registerStripeWebhookRoute,
} from './src/routes/saasRoutes.ts';
import { isPlatformStaffRole } from './src/config/features.ts';
import { registerGuideRoutes } from './src/routes/guideRoutes.ts';
import { registerHomeRoutes } from './src/routes/homeRoutes.ts';
import { registerWhatIfRoutes } from './src/routes/whatIfRoutes.ts';
import { registerForecastRoutes } from './src/routes/forecastRoutes.ts';
import { registerExperimentRoutes } from './src/routes/experimentRoutes.ts';
import { startExperimentWatch, stopExperimentWatch } from './src/services/experimentService.ts';
import { registerCreativeRoutes, registerPublicPictureRoutes } from './src/routes/creativeRoutes.ts';
import { registerCompetitorRoutes } from './src/routes/competitorRoutes.ts';
import { startCompetitorWatch, stopCompetitorWatch } from './src/services/competitorService.ts';
import { registerSeoRoutes } from './src/routes/seoRoutes.ts';
import { registerShopRoutes } from './src/routes/shopRoutes.ts';
import { registerPublicReviewRoutes, registerReviewRoutes } from './src/routes/reviewRoutes.ts';
import { registerLoyaltyRoutes, registerPublicLoyaltyRoutes } from './src/routes/loyaltyRoutes.ts';
import { registerLeadAlertRoutes } from './src/routes/leadAlertRoutes.ts';
import { registerEmailRoutes, registerPublicEmailRoutes } from './src/routes/emailRoutes.ts';
import { startEmailSender, stopEmailSender } from './src/services/emailService.ts';
import { registerPublicPageRoutes, registerWebsiteRoutes } from './src/routes/websiteRoutes.ts';
import { registerAccountRoutes } from './src/routes/accountRoutes.ts';
import { listCustomerWorkspaces } from './src/services/teamService.ts';
import { registerGrowthRoutes } from './src/routes/growthRoutes.ts';
import type { RouteHelpers } from './src/routes/workspaceGuards.ts';
import { startHealthMonitor, stopHealthMonitor } from './src/services/businessHealthService.ts';
import { startPostPublisher, stopPostPublisher } from './src/services/postPublisher.ts';
import { ensureDefaultSaasPlans } from './src/services/saasPlatformService.ts';

const config = loadServerConfig();
const PORT = config.port;
const isProduction = config.isProduction;

function newId(prefix: string) {
  return `${prefix}-${crypto.randomUUID().slice(0, 12)}`;
}

function sha256Short(text: string) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
}

function getGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeModelAndThinking(requestedModel?: string, requestedThinking?: string) {
  const allowed = new Set(['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']);
  const model = requestedModel && allowed.has(requestedModel) ? requestedModel : 'gemini-helium';
  let thinkingLevel = requestedThinking || 'low';
  if (model === 'gemini-4-hydrogen' && thinkingLevel === 'minimal') {
    thinkingLevel = 'low';
  }
  return { model, thinkingLevel };
}

function extractInteractionText(interaction: unknown): string {
  const anyInt = interaction as { outputs?: Array<{ type?: string; text?: string }>; output_text?: string };
  if (typeof anyInt?.output_text === 'string' && anyInt.output_text.trim()) {
    return anyInt.output_text.trim();
  }
  const outputs = anyInt?.outputs;
  if (Array.isArray(outputs)) {
    const parts: string[] = [];
    for (const o of outputs) {
      if (o && typeof o.text === 'string' && (o.type === 'text' || !o.type)) {
        parts.push(o.text);
      }
    }
    return parts.join('\n').trim();
  }
  return '';
}

function handleDbError(res: Response, error: unknown, context: string) {
  logger.error(`Database error in ${context}`, { context, err: error });
  const classified = classifyDbError(error);
  res.status(classified.httpStatus).json({
    error: classified.message,
    ...(classified.code ? { code: classified.code } : {}),
  });
}

async function verifyWorkspaceAccess(workspaceId: string, ownerUid: string) {
  if (!workspaceId) return null;
  const [ws] = await db
    .select()
    .from(workspaces)
    .where(and(eq(workspaces.id, workspaceId), eq(workspaces.ownerUid, ownerUid)))
    .limit(1);
  return ws ?? null;
}

async function writeAudit(
  workspaceId: string,
  actorUid: string,
  actorName: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string,
) {
  try {
    await db.insert(auditLogs).values({
      id: newId('aud'),
      workspaceId,
      actorUid,
      actorName,
      action,
      entityType,
      entityId,
      details,
    });
  } catch (err) {
    console.error('Audit log write failed:', err);
  }
}

async function writeNotification(
  workspaceId: string,
  title: string,
  body: string,
  category: string = 'info',
) {
  try {
    await db.insert(notifications).values({
      id: newId('ntf'),
      workspaceId,
      title,
      body,
      category,
      read: false,
    });
  } catch (err) {
    console.error('Notification write failed:', err);
  }
}

/**
 * Releases only the campaign or contract this approval was raised for. Approvals created
 * before entity links existed are matched on amount, and only if exactly one record fits.
 */
async function releaseApprovedEntity(approval: typeof approvals.$inferSelect) {
  const { workspaceId, entityId, amountUsd } = approval;
  const kind = approval.entityType ?? ({ budget_spend: 'campaign', contract: 'contract' }[approval.category] || null);
  if (kind === 'campaign') {
    const waiting = and(eq(campaigns.workspaceId, workspaceId), eq(campaigns.status, 'pending_approval'));
    let targetId = entityId;
    if (!targetId && amountUsd !== null && !approval.taskId) {
      const rows = await db.select({ id: campaigns.id }).from(campaigns).where(and(waiting, eq(campaigns.budgetUsd, amountUsd)));
      if (rows.length === 1) targetId = rows[0].id;
    }
    if (targetId) await db.update(campaigns).set({ status: 'approved' }).where(and(waiting, eq(campaigns.id, targetId)));
  } else if (kind === 'contract') {
    const waiting = and(eq(contracts.workspaceId, workspaceId), eq(contracts.status, 'awaiting_approval'));
    let targetId = entityId;
    if (!targetId && amountUsd !== null && !approval.taskId) {
      const rows = await db.select({ id: contracts.id }).from(contracts).where(and(waiting, eq(contracts.valueUsd, amountUsd)));
      if (rows.length === 1) targetId = rows[0].id;
    }
    if (targetId) await db.update(contracts).set({ status: 'active' }).where(and(waiting, eq(contracts.id, targetId)));
  }
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  // Behind a proxy, every visitor seems to come from the proxy and would share one rate limit.
  if (config.trustedProxyHops > 0) app.set('trust proxy', config.trustedProxyHops);
  app.use(express.json({ limit: config.jsonBodyLimit, verify: captureRawBody }));

  // Iframe-safe HTTP security headers, request correlation ID, and server timing
  app.use(securityHeadersAndTiming());

  // Bounded in-memory sliding-window rate limiter (per authenticated uid or client IP)
  const rateLimiter = createRateLimiter({ windowMs: config.rateLimitWindowMs });
  const applyRateLimit = rateLimiter.middleware;

  // Public health check (no auth required, zero secrets exposed)
  app.get('/api/health', async (_req: Request, res: Response) => {
    const dbHealth = await checkDatabaseHealth();
    res.json({
      ok: dbHealth.ok,
      service: 'MULTIVERSE ADVANCE BOS',
      database: dbHealth.ok ? 'reachable' : 'unreachable',
      pgVectorEnabled: dbHealth.pgVectorEnabled,
      dbLatencyMs: dbHealth.latencyMs,
      aiConfigured: config.capabilities.gemini || config.capabilities.ollama || config.capabilities.openai_compat,
      timestamp: new Date().toISOString(),
    });
  });

  // Public readiness probe (returns 503 when PostgreSQL is unavailable)
  app.get('/api/ready', async (_req: Request, res: Response) => {
    const dbHealth = await checkDatabaseHealth();
    res.status(dbHealth.ok ? 200 : 503).json({
      ready: dbHealth.ok,
      database: dbHealth.ok ? 'ready' : 'unavailable',
      pgVectorEnabled: dbHealth.pgVectorEnabled,
      latencyMs: dbHealth.latencyMs,
      timestamp: new Date().toISOString(),
    });
  });

  // Public HMAC-signed inbound webhook receiver (verified via server env secret)
  registerInboundWebhookRoute(app);

  // Payment confirmations from Stripe (verified by signature)
  registerStripeWebhookRoute(app);

  // Public email/username + password authentication routes (Google Sign-In remains optional)
  await registerPublicAuthRoutes(app, applyRateLimit);

  // Public rate-limited lead-capture form endpoints (only public Brand Kit fields exposed)
  registerPublicLeadCaptureRoutes(app, applyRateLimit);

  // Public rate-limited client content approval board endpoints
  registerPublicApprovalBoardRoutes(app, applyRateLimit);

  // Customers' public landing pages (/p/...) and their visit counter
  registerPublicPageRoutes(app, applyRateLimit);
  registerPublicLegalRoutes(app, applyRateLimit);
  registerPublicEmailRoutes(app, applyRateLimit);
  registerPublicLoyaltyRoutes(app, applyRateLimit);
  registerPublicReviewRoutes(app, applyRateLimit);
  registerPublicPictureRoutes(app, applyRateLimit);

  // Protect all remaining /api/* routes with local session or Firebase Auth verification and rate limits
  app.use('/api', requireAuth, enforceProductAccess);
  registerProtectedAuthRoutes(app);
  registerOwnerLegalRoutes(app);
  registerMyAccountRoutes(app, applyRateLimit);
  registerSupportRoutes(app, applyRateLimit);
  app.use('/api', applyRateLimit('general', 240));
  const aiRouteLimiter = applyRateLimit('ai', 45);
  app.use(
    [
      '/api/command',
      '/api/rag/ask',
      '/api/agents/communicate',
      '/api/agents/council-debate',
      '/api/agents/swarm',
      '/api/ai/consensus',
      '/api/decisions/score',
      '/api/extract/structured',
      '/api/knowledge/graph-rag',
      '/api/analytics/nl2sql',
      '/api/media',
      '/api/content/generate',
      '/api/intelligence/briefing',
      '/api/social/generate-post',
      '/api/campaigns/suggest-brief',
      '/api/clients/:id/ai-brief',
      '/api/seo/:id/analyze',
      '/api/opportunities/:id/analyze',
      '/api/finance/ai-analyze',
      '/api/departments/:id/ai-brief',
      '/api/operations/generate-sop',
      '/api/tasks/run-ready',
      '/api/agent/run-tools',
      '/api/knowledge/rag/stream',
      '/api/ai/deep-research',
      '/api/customer/onboarding/scan-website',
      '/api/customer/growth-plan/generate',
      '/api/customer/posts/quick-create',
      '/api/customer/repurpose',
      '/api/customer/ad-variations',
      '/api/customer/leads/:id/ai-followup',
      '/api/customer/roi/ai-coach',
      '/api/customer/reviews/generate',
      '/api/customer/health/explain',
      '/api/customer/forecast/explain',
      '/api/customer/what-if/explain',
      '/api/customer/studio/storyboard',
      '/api/customer/competitors/:id/compare',
      '/api/customer/pictures/slides',
      '/api/customer/experiments/:id/suggest',
    ],
    aiRouteLimiter,
  );

  // Authenticated bootstrap: upsert user, ensure default workspace, load full snapshot
  app.get('/api/bootstrap', async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || 'user@multiverse.local';
      const displayName = (req.user as { name?: string }).name || email.split('@')[0] || 'Owner';

      const role = req.user!.role || 'customer';

      const dbUser = await getOrCreateUser(uid, email, displayName, role);
      if (!isPlatformStaffRole(role)) {
        // The customer portal loads its own data. The rest of this payload is for the company tools.
        const mine = await listCustomerWorkspaces(uid, email, displayName);
        const active = mine.find((w) => w.id === req.query.workspaceId) ?? mine[0];
        if (!active) {
          res.status(404).json({ error: 'No workspace found for this user.' });
          return;
        }
        res.json({
          user: { uid, email: dbUser.email, displayName: dbUser.displayName, role: 'customer' },
          workspaces: mine.map(({ id, name }) => ({ id, name })),
          activeWorkspaceId: active.id,
        });
        return;
      }
      const userWorkspaces = await ensureUserWorkspace(uid, email, displayName, role);

      const requestedWsId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId : '';
      const activeWs =
        userWorkspaces.find((w) => w.id === requestedWsId) ?? userWorkspaces[0];

      if (!activeWs) {
        res.status(404).json({ error: 'No workspace found for this user.' });
        return;
      }

      const wsId = activeWs.id;
      const [
        deptRows,
        posRows,
        agentRows,
        clientRows,
        oppRows,
        projRows,
        taskRows,
        execRows,
        aprRows,
        msgRows,
        mtgRows,
        annRows,
        socRows,
        postRows,
        assetRows,
        brandRows,
        campRows,
        seoRows,
        propRows,
        contRows,
        tktRows,
        accRows,
        jeRows,
        invRows,
        bdgRows,
        staffRows,
        procRows,
        sopRows,
        wfRows,
        wfRunRows,
        intRows,
        knRows,
        chunkRows,
        providerRows,
        ragLogRows,
        trainingRows,
        mcpRows,
        jobRows,
        jobRunRows,
        whRows,
        whDelRows,
        memberRows,
        trainingJobRows,
        mediaRows,
        guardrailsRow,
        objRows,
        decRows,
        ntfRows,
        audRows,
      ] = await Promise.all([
        db.select().from(departments).where(eq(departments.workspaceId, wsId)).orderBy(departments.sortOrder),
        db.select().from(positions).where(eq(positions.workspaceId, wsId)),
        db.select().from(aiAgents).where(eq(aiAgents.workspaceId, wsId)).orderBy(aiAgents.employeeCode),
        db.select().from(clients).where(eq(clients.workspaceId, wsId)).orderBy(desc(clients.createdAt)),
        db.select().from(opportunities).where(eq(opportunities.workspaceId, wsId)).orderBy(desc(opportunities.createdAt)),
        db.select().from(projects).where(eq(projects.workspaceId, wsId)).orderBy(desc(projects.createdAt)),
        db.select().from(tasks).where(eq(tasks.workspaceId, wsId)).orderBy(desc(tasks.createdAt)),
        db.select().from(taskExecutions).where(eq(taskExecutions.workspaceId, wsId)).orderBy(desc(taskExecutions.createdAt)),
        db.select().from(approvals).where(eq(approvals.workspaceId, wsId)).orderBy(desc(approvals.createdAt)),
        db.select().from(messages).where(eq(messages.workspaceId, wsId)).orderBy(desc(messages.createdAt)),
        db.select().from(meetings).where(eq(meetings.workspaceId, wsId)).orderBy(desc(meetings.createdAt)),
        db.select().from(announcements).where(eq(announcements.workspaceId, wsId)).orderBy(desc(announcements.createdAt)),
        db.select().from(socialAccounts).where(eq(socialAccounts.workspaceId, wsId)),
        db.select().from(posts).where(eq(posts.workspaceId, wsId)).orderBy(desc(posts.createdAt)),
        db.select().from(contentAssets).where(eq(contentAssets.workspaceId, wsId)).orderBy(desc(contentAssets.createdAt)),
        db.select().from(brands).where(eq(brands.workspaceId, wsId)),
        db.select().from(campaigns).where(eq(campaigns.workspaceId, wsId)).orderBy(desc(campaigns.createdAt)),
        db.select().from(seoItems).where(eq(seoItems.workspaceId, wsId)).orderBy(desc(seoItems.createdAt)),
        db.select().from(proposals).where(eq(proposals.workspaceId, wsId)).orderBy(desc(proposals.createdAt)),
        db.select().from(contracts).where(eq(contracts.workspaceId, wsId)).orderBy(desc(contracts.createdAt)),
        db.select().from(tickets).where(eq(tickets.workspaceId, wsId)).orderBy(desc(tickets.createdAt)),
        db.select().from(accounts).where(eq(accounts.workspaceId, wsId)).orderBy(accounts.code),
        db.select().from(journalEntries).where(eq(journalEntries.workspaceId, wsId)).orderBy(desc(journalEntries.entryDate)),
        db.select().from(invoices).where(eq(invoices.workspaceId, wsId)).orderBy(desc(invoices.issuedAt)),
        db.select().from(budgets).where(eq(budgets.workspaceId, wsId)),
        db.select().from(humanStaff).where(eq(humanStaff.workspaceId, wsId)),
        db.select().from(procurements).where(eq(procurements.workspaceId, wsId)).orderBy(desc(procurements.createdAt)),
        db.select().from(sops).where(eq(sops.workspaceId, wsId)).orderBy(desc(sops.updatedAt)),
        db.select().from(workflows).where(eq(workflows.workspaceId, wsId)),
        db.select().from(workflowRuns).where(eq(workflowRuns.workspaceId, wsId)).orderBy(desc(workflowRuns.startedAt)),
        db.select().from(integrations).where(eq(integrations.workspaceId, wsId)),
        db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, wsId)).orderBy(desc(knowledgeItems.updatedAt)),
        db.select({
          id: knowledgeChunks.id,
          workspaceId: knowledgeChunks.workspaceId,
          documentId: knowledgeChunks.documentId,
          chunkIndex: knowledgeChunks.chunkIndex,
          heading: knowledgeChunks.heading,
          content: knowledgeChunks.content,
          scope: knowledgeChunks.scope,
          tokenCount: knowledgeChunks.tokenCount,
          contentHash: knowledgeChunks.contentHash,
          embeddingModel: knowledgeChunks.embeddingModel,
          embeddingJson: knowledgeChunks.embeddingJson,
          createdAt: knowledgeChunks.createdAt,
        }).from(knowledgeChunks).where(eq(knowledgeChunks.workspaceId, wsId)).orderBy(knowledgeChunks.documentId, knowledgeChunks.chunkIndex),
        ensureDefaultAiProviders(wsId),
        db.select().from(ragQueryLogs).where(eq(ragQueryLogs.workspaceId, wsId)).orderBy(desc(ragQueryLogs.createdAt)).limit(60),
        db.select().from(trainingExamples).where(eq(trainingExamples.workspaceId, wsId)).orderBy(desc(trainingExamples.createdAt)),
        db.select().from(mcpServers).where(eq(mcpServers.workspaceId, wsId)).orderBy(desc(mcpServers.createdAt)),
        db.select().from(scheduledJobs).where(eq(scheduledJobs.workspaceId, wsId)).orderBy(desc(scheduledJobs.createdAt)),
        db.select().from(jobRuns).where(eq(jobRuns.workspaceId, wsId)).orderBy(desc(jobRuns.startedAt)).limit(40),
        db.select().from(webhookEndpoints).where(eq(webhookEndpoints.workspaceId, wsId)).orderBy(desc(webhookEndpoints.createdAt)),
        db.select().from(webhookDeliveries).where(eq(webhookDeliveries.workspaceId, wsId)).orderBy(desc(webhookDeliveries.createdAt)).limit(40),
        db.select().from(workspaceMembers).where(eq(workspaceMembers.workspaceId, wsId)).orderBy(desc(workspaceMembers.createdAt)),
        db.select().from(trainingJobs).where(eq(trainingJobs.workspaceId, wsId)).orderBy(desc(trainingJobs.createdAt)),
        db.select().from(mediaAssets).where(eq(mediaAssets.workspaceId, wsId)).orderBy(desc(mediaAssets.createdAt)).limit(40),
        ensureWorkspaceGuardrails(wsId),
        db.select().from(objectives).where(eq(objectives.workspaceId, wsId)),
        db.select().from(decisions).where(eq(decisions.workspaceId, wsId)).orderBy(desc(decisions.createdAt)),
        db.select().from(notifications).where(eq(notifications.workspaceId, wsId)).orderBy(desc(notifications.createdAt)),
        db.select().from(auditLogs).where(eq(auditLogs.workspaceId, wsId)).orderBy(desc(auditLogs.createdAt)).limit(150),
      ]);

      res.json({
        user: {
          uid: dbUser.uid,
          email: dbUser.email,
          displayName: dbUser.displayName,
          role: dbUser.role,
        },
        aiConfigured: Boolean(process.env.GEMINI_API_KEY),
        workspaces: userWorkspaces,
        activeWorkspaceId: wsId,
        departments: deptRows,
        positions: posRows,
        agents: agentRows,
        clients: clientRows,
        opportunities: oppRows,
        projects: projRows,
        tasks: taskRows,
        taskExecutions: execRows,
        approvals: aprRows,
        messages: msgRows,
        meetings: mtgRows,
        announcements: annRows,
        socialAccounts: socRows,
        posts: postRows,
        contentAssets: assetRows,
        brands: brandRows,
        campaigns: campRows,
        seoItems: seoRows,
        proposals: propRows,
        contracts: contRows,
        tickets: tktRows,
        accounts: accRows,
        journalEntries: jeRows,
        invoices: invRows,
        budgets: bdgRows,
        humanStaff: staffRows,
        procurements: procRows,
        sops: sopRows,
        workflows: wfRows,
        workflowRuns: wfRunRows,
        integrations: intRows,
        knowledgeItems: knRows,
        knowledgeChunks: chunkRows.map((c) => ({
          id: c.id,
          workspaceId: c.workspaceId,
          documentId: c.documentId,
          chunkIndex: c.chunkIndex,
          heading: c.heading,
          content: c.content,
          scope: c.scope,
          tokenCount: c.tokenCount,
          contentHash: c.contentHash,
          hasEmbedding: Array.isArray(c.embeddingJson) && c.embeddingJson.length > 0,
          embeddingModel: c.embeddingModel,
          createdAt: c.createdAt,
        })),
        aiProviders: providerRows.map((p) => ({
          ...p,
          envConfigured: isProviderEnvConfigured(p),
        })),
        ragQueryLogs: ragLogRows,
        trainingExamples: trainingRows,
        mcpServers: mcpRows,
        scheduledJobs: jobRows,
        jobRuns: jobRunRows,
        webhookEndpoints: whRows,
        webhookDeliveries: whDelRows,
        workspaceMembers: memberRows,
        trainingJobs: trainingJobRows,
        mediaAssets: mediaRows,
        guardrails: guardrailsRow,
        pgVectorEnabled: true,
        objectives: objRows,
        decisions: decRows,
        notifications: ntfRows,
        auditLogs: audRows,
      });
    } catch (error) {
      handleDbError(res, error, 'GET /api/bootstrap');
    }
  });

  // Global Search scoped strictly to authorized workspace
  app.get('/api/search', async (req: AuthRequest, res: Response) => {
    try {
      const wsId = String(req.query.workspaceId || '');
      const q = String(req.query.q || '').trim().toLowerCase();
      const ws = await verifyWorkspaceAccess(wsId, req.user!.uid);
      if (!ws) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (!q) {
        res.json({ hits: [] });
        return;
      }

      const [ag, dp, tk, cl, pr, iv, cm, ps, sp, kn, op, tc, ca, mt, hs] = await Promise.all([
        db.select().from(aiAgents).where(eq(aiAgents.workspaceId, wsId)),
        db.select().from(departments).where(eq(departments.workspaceId, wsId)),
        db.select().from(tasks).where(eq(tasks.workspaceId, wsId)),
        db.select().from(clients).where(eq(clients.workspaceId, wsId)),
        db.select().from(projects).where(eq(projects.workspaceId, wsId)),
        db.select().from(invoices).where(eq(invoices.workspaceId, wsId)),
        db.select().from(campaigns).where(eq(campaigns.workspaceId, wsId)),
        db.select().from(posts).where(eq(posts.workspaceId, wsId)),
        db.select().from(sops).where(eq(sops.workspaceId, wsId)),
        db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, wsId)),
        db.select().from(opportunities).where(eq(opportunities.workspaceId, wsId)),
        db.select().from(tickets).where(eq(tickets.workspaceId, wsId)),
        db.select().from(contentAssets).where(eq(contentAssets.workspaceId, wsId)),
        db.select().from(meetings).where(eq(meetings.workspaceId, wsId)),
        db.select().from(humanStaff).where(eq(humanStaff.workspaceId, wsId)),
      ]);

      const hits: Array<{ type: string; id: string; title: string; subtitle: string; module: string }> = [];
      for (const a of ag) {
        if (`${a.name} ${a.role} ${a.employeeCode}`.toLowerCase().includes(q)) {
          hits.push({ type: 'agent', id: a.id, title: a.name, subtitle: `${a.employeeCode} · ${a.role}`, module: 'workforce' });
        }
      }
      for (const d of dp) {
        if (`${d.name} ${d.shortName} ${d.mission}`.toLowerCase().includes(q)) {
          hits.push({ type: 'department', id: d.id, title: d.name, subtitle: d.monthlyTarget, module: 'departments' });
        }
      }
      for (const t of tk) {
        if (`${t.title} ${t.taskCode} ${t.description}`.toLowerCase().includes(q)) {
          hits.push({ type: 'task', id: t.id, title: t.title, subtitle: `${t.taskCode} · ${t.status}`, module: 'tasks' });
        }
      }
      for (const c of cl) {
        if (`${c.name} ${c.industry} ${c.code}`.toLowerCase().includes(q)) {
          hits.push({ type: 'client', id: c.id, title: c.name, subtitle: `${c.code} · ${c.industry}`, module: 'crm' });
        }
      }
      for (const p of pr) {
        if (`${p.name} ${p.status}`.toLowerCase().includes(q)) {
          hits.push({ type: 'project', id: p.id, title: p.name, subtitle: `${p.progressPct}% · ${p.status}`, module: 'operations' });
        }
      }
      for (const i of iv) {
        if (`${i.number} ${i.counterparty} ${i.category}`.toLowerCase().includes(q)) {
          hits.push({ type: 'invoice', id: i.id, title: `${i.number} — ${i.counterparty}`, subtitle: `$${i.amountUsd} · ${i.status}`, module: 'finance' });
        }
      }
      for (const c of cm) {
        if (`${c.name} ${c.objective} ${c.channels}`.toLowerCase().includes(q)) {
          hits.push({ type: 'campaign', id: c.id, title: c.name, subtitle: `${c.status} · $${c.budgetUsd}`, module: 'marketing' });
        }
      }
      for (const p of ps) {
        if (`${p.caption} ${p.platform} ${p.handle}`.toLowerCase().includes(q)) {
          hits.push({ type: 'post', id: p.id, title: `${p.platform}: ${p.caption.slice(0, 60)}`, subtitle: `${p.status} · ${p.publishMode}`, module: 'social' });
        }
      }
      for (const s of sp) {
        if (`${s.title} ${s.content}`.toLowerCase().includes(q)) {
          hits.push({ type: 'sop', id: s.id, title: s.title, subtitle: `SOP v${s.version} · ${s.category}`, module: 'operations' });
        }
      }
      for (const k of kn) {
        if (`${k.title} ${k.summary} ${k.scope}`.toLowerCase().includes(q)) {
          hits.push({ type: 'knowledge', id: k.id, title: k.title, subtitle: k.scope, module: 'support' });
        }
      }
      for (const o of op) {
        if (`${o.title} ${o.stage}`.toLowerCase().includes(q)) {
          hits.push({ type: 'deal', id: o.id, title: o.title, subtitle: `$${o.valueUsd} · ${o.stage}`, module: 'sales' });
        }
      }
      for (const t of tc) {
        if (`${t.code} ${t.subject} ${t.description}`.toLowerCase().includes(q)) {
          hits.push({ type: 'ticket', id: t.id, title: `${t.code} — ${t.subject}`, subtitle: `${t.priority} · ${t.status}`, module: 'support' });
        }
      }
      for (const c of ca) {
        if (`${c.title} ${c.assetType} ${c.body}`.toLowerCase().includes(q)) {
          hits.push({ type: 'content', id: c.id, title: c.title, subtitle: `${c.assetType} · ${c.status}`, module: 'content' });
        }
      }
      for (const m of mt) {
        if (`${m.title} ${m.objective}`.toLowerCase().includes(q)) {
          hits.push({ type: 'meeting', id: m.id, title: m.title, subtitle: m.status, module: 'communication' });
        }
      }
      for (const h of hs) {
        if (`${h.fullName} ${h.jobTitle} ${h.email}`.toLowerCase().includes(q)) {
          hits.push({ type: 'staff', id: h.id, title: h.fullName, subtitle: `${h.jobTitle} · ${h.role}`, module: 'hr' });
        }
      }

      res.json({ hits: hits.slice(0, 40) });
    } catch (error) {
      handleDbError(res, error, 'GET /api/search');
    }
  });

  // Admin Health & Backup Export
  app.get('/api/admin/health', async (req: AuthRequest, res: Response) => {
    try {
      const wsId = String(req.query.workspaceId || '');
      const ws = await verifyWorkspaceAccess(wsId, req.user!.uid);
      if (!ws) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [intRows, failedTasks, pendingAprs, provRows, tblRes] = await Promise.all([
        db.select().from(integrations).where(eq(integrations.workspaceId, wsId)),
        db.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.workspaceId, wsId), eq(tasks.status, 'failed'))),
        db.select({ id: approvals.id }).from(approvals).where(and(eq(approvals.workspaceId, wsId), eq(approvals.status, 'pending'))),
        db.select({ status: aiProviders.status }).from(aiProviders).where(eq(aiProviders.workspaceId, wsId)),
        db.execute(sql`SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'`),
      ]);
      const tableCount = Number((tblRes.rows?.[0] as { cnt?: number } | undefined)?.cnt ?? 0);
      const activeProviders = provRows.filter((p) => p.status === 'active' || p.status === 'connected').length;
      res.json({
        database: 'reachable',
        tableCount,
        aiConfigured: Boolean(process.env.GEMINI_API_KEY) || activeProviders > 0,
        activeProviders,
        totalProviders: provRows.length,
        failedTaskCount: failedTasks.length,
        pendingApprovalCount: pendingAprs.length,
        integrationsConfigured: intRows.filter((i) => i.status === 'configured').length,
        integrationsTotal: intRows.length,
        checkedAt: new Date().toISOString(),
      });
    } catch (error) {
      handleDbError(res, error, 'GET /api/admin/health');
    }
  });

  app.get('/api/export/workspace', async (req: AuthRequest, res: Response) => {
    try {
      const wsId = String(req.query.workspaceId || '');
      const ws = await verifyWorkspaceAccess(wsId, req.user!.uid);
      if (!ws) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [deptRows, agentRows, clientRows, taskRows, invRows, jeRows, postRows, assetRows, audRows] = await Promise.all([
        db.select().from(departments).where(eq(departments.workspaceId, wsId)),
        db.select().from(aiAgents).where(eq(aiAgents.workspaceId, wsId)),
        db.select().from(clients).where(eq(clients.workspaceId, wsId)),
        db.select().from(tasks).where(eq(tasks.workspaceId, wsId)),
        db.select().from(invoices).where(eq(invoices.workspaceId, wsId)),
        db.select().from(journalEntries).where(eq(journalEntries.workspaceId, wsId)),
        db.select().from(posts).where(eq(posts.workspaceId, wsId)),
        db.select().from(contentAssets).where(eq(contentAssets.workspaceId, wsId)),
        db.select().from(auditLogs).where(eq(auditLogs.workspaceId, wsId)),
      ]);
      await writeAudit(wsId, req.user!.uid, req.user!.email || 'Owner', 'workspace.exported', 'workspace', wsId, 'Exported JSON backup snapshot.');
      res.setHeader('Content-Disposition', `attachment; filename="${ws.slug}-backup.json"`);
      res.json({ exportedAt: new Date().toISOString(), workspace: ws, departments: deptRows, agents: agentRows, clients: clientRows, tasks: taskRows, invoices: invRows, journalEntries: jeRows, posts: postRows, contentAssets: assetRows, auditLogs: audRows });
    } catch (error) {
      handleDbError(res, error, 'GET /api/export/workspace');
    }
  });

  // Workspaces (create new customer SaaS workspace)
  app.post('/api/workspaces', async (req: AuthRequest, res: Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || 'owner@multiverse.local';
      const displayName = (req.user as { name?: string }).name || email.split('@')[0] || 'Owner';
      const { name, industry, plan, monthlyFee } = req.body || {};
      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Workspace name is required.' });
        return;
      }
      const wsId = newId('ws');
      const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
      const [created] = await db
        .insert(workspaces)
        .values({
          id: wsId,
          ownerUid: uid,
          name: name.trim(),
          slug,
          type: 'customer_workspace',
          industry: String(industry || 'General Business'),
          plan: String(plan || 'Growth SaaS'),
          monthlyFee: Number(monthlyFee) || 990,
          currency: 'USD',
          timezone: 'Africa/Casablanca',
          status: 'active',
        })
        .returning();
      await seedWorkspaceIfNeeded(wsId, uid, email, displayName, name.trim(), 'customer_workspace');
      await writeAudit(wsId, uid, displayName, 'workspace.created', 'workspace', wsId, `Created customer workspace ${name.trim()}.`);
      res.status(201).json(created);
    } catch (error) {
      handleDbError(res, error, 'POST /api/workspaces');
    }
  });

  // Departments
  app.post('/api/departments', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, name, shortName, color, mission, monthlyTarget, monthlyBudget } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (!name) {
        res.status(400).json({ error: 'Department name is required.' });
        return;
      }
      const [row] = await db
        .insert(departments)
        .values({
          id: newId('dept'),
          workspaceId,
          name: String(name).trim(),
          shortName: String(shortName || name).trim().slice(0, 20),
          color: String(color || 'blue'),
          icon: 'building',
          mission: String(mission || ''),
          responsibilities: mission ? [String(mission)] : [],
          monthlyTarget: String(monthlyTarget || ''),
          monthlyBudget: Number(monthlyBudget) || 0,
          seatCount: 1,
          sortOrder: 99,
        })
        .returning();
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', 'department.created', 'department', row.id, `Created department ${row.name}.`);
      res.status(201).json(row);
    } catch (error) {
      handleDbError(res, error, 'POST /api/departments');
    }
  });

  app.patch('/api/departments/:id', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, name, mission, monthlyTarget, monthlyBudget, status, directorAgentId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const patch: Record<string, unknown> = {};
      if (name !== undefined) patch.name = String(name);
      if (mission !== undefined) patch.mission = String(mission);
      if (monthlyTarget !== undefined) patch.monthlyTarget = String(monthlyTarget);
      if (monthlyBudget !== undefined) patch.monthlyBudget = Number(monthlyBudget) || 0;
      if (status !== undefined) patch.status = String(status);
      if (directorAgentId !== undefined) patch.directorAgentId = directorAgentId || null;
      const [row] = await db
        .update(departments)
        .set(patch)
        .where(and(eq(departments.id, String(req.params.id)), eq(departments.workspaceId, workspaceId)))
        .returning();
      if (!row) {
        res.status(404).json({ error: 'Department not found.' });
        return;
      }
      res.json(row);
    } catch (error) {
      handleDbError(res, error, 'PATCH /api/departments/:id');
    }
  });

  app.delete('/api/departments/:id', async (req: AuthRequest, res: Response) => {
    try {
      const wsId = String(req.query.workspaceId || '');
      const deptId = String(req.params.id);
      if (!(await verifyWorkspaceAccess(wsId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [row] = await db
        .delete(departments)
        .where(and(eq(departments.id, deptId), eq(departments.workspaceId, wsId)))
        .returning();
      if (!row) {
        res.status(404).json({ error: 'Department not found.' });
        return;
      }
      await writeAudit(wsId, req.user!.uid, req.user!.email || 'Owner', 'department.deleted', 'department', deptId, `Deleted department ${row.name}.`);
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, 'DELETE /api/departments/:id');
    }
  });

  // AI Agents CRUD & status transitions
  app.post('/api/agents', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      if (!(await verifyWorkspaceAccess(b.workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (!b.name || !b.role) {
        res.status(400).json({ error: 'Agent name and role are required.' });
        return;
      }
      const existing = await db.select({ id: aiAgents.id }).from(aiAgents).where(eq(aiAgents.workspaceId, b.workspaceId));
      const { model, thinkingLevel } = normalizeModelAndThinking(b.model, b.thinkingLevel);
      const [row] = await db
        .insert(aiAgents)
        .values({
          id: newId('ag'),
          workspaceId: b.workspaceId,
          employeeCode: `AI-${String(existing.length + 1).padStart(3, '0')}`,
          name: String(b.name).trim(),
          shortTitle: String(b.shortTitle || b.role).trim().slice(0, 18),
          role: String(b.role).trim(),
          tier: String(b.tier || 'specialist'),
          departmentId: b.departmentId || null,
          managerId: b.managerId || null,
          model,
          thinkingLevel,
          autonomyLevel: String(b.autonomyLevel || 'supervised'),
          status: 'active',
          jobDescription: String(b.jobDescription || ''),
          responsibilities: Array.isArray(b.responsibilities) ? b.responsibilities : [],
          instructions: String(b.instructions || `You are ${b.name}, ${b.role}. Base outputs strictly on provided workspace data.`),
          objectives: Array.isArray(b.objectives) ? b.objectives : [],
          toolPermissions: Array.isArray(b.toolPermissions) ? b.toolPermissions : ['read_records', 'draft_content'],
          knowledgeScopes: Array.isArray(b.knowledgeScopes) ? b.knowledgeScopes : ['Company Policies'],
          memoryNotes: [],
          avatarSeed: String(b.avatarSeed || 'ops'),
          accentColor: String(b.accentColor || 'orange'),
          costPerRunUsd: Number(b.costPerRunUsd) || 0.004,
        })
        .returning();
      await writeAudit(b.workspaceId, req.user!.uid, req.user!.email || 'Owner', 'agent.created', 'ai_agent', row.id, `Created AI agent ${row.name} (${row.role}) using ${row.model}.`);
      res.status(201).json(row);
    } catch (error) {
      handleDbError(res, error, 'POST /api/agents');
    }
  });

  app.patch('/api/agents/:id', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      if (!(await verifyWorkspaceAccess(b.workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const patch: Record<string, unknown> = {};
      if (b.name !== undefined) patch.name = String(b.name).trim();
      if (b.role !== undefined) {
        patch.role = String(b.role).trim();
        if (b.shortTitle === undefined) patch.shortTitle = String(b.role).trim().slice(0, 18);
      }
      if (b.shortTitle !== undefined) patch.shortTitle = String(b.shortTitle).trim().slice(0, 18);
      if (b.tier !== undefined) patch.tier = String(b.tier);
      if (b.jobDescription !== undefined) patch.jobDescription = String(b.jobDescription);
      if (b.departmentId !== undefined) patch.departmentId = b.departmentId || null;
      if (b.managerId !== undefined) patch.managerId = b.managerId || null;
      if (b.model !== undefined || b.thinkingLevel !== undefined) {
        const norm = normalizeModelAndThinking(b.model, b.thinkingLevel);
        patch.model = norm.model;
        patch.thinkingLevel = norm.thinkingLevel;
      }
      if (b.autonomyLevel !== undefined) patch.autonomyLevel = String(b.autonomyLevel);
      if (b.status !== undefined) patch.status = String(b.status);
      if (b.instructions !== undefined) patch.instructions = String(b.instructions);
      if (b.toolPermissions !== undefined && Array.isArray(b.toolPermissions)) patch.toolPermissions = b.toolPermissions;
      if (b.knowledgeScopes !== undefined && Array.isArray(b.knowledgeScopes)) patch.knowledgeScopes = b.knowledgeScopes;
      if (b.memoryNotes !== undefined && Array.isArray(b.memoryNotes)) patch.memoryNotes = b.memoryNotes;
      const [row] = await db
        .update(aiAgents)
        .set(patch)
        .where(and(eq(aiAgents.id, String(req.params.id)), eq(aiAgents.workspaceId, b.workspaceId)))
        .returning();
      if (!row) {
        res.status(404).json({ error: 'AI agent not found.' });
        return;
      }
      await writeAudit(b.workspaceId, req.user!.uid, req.user!.email || 'Owner', 'agent.updated', 'ai_agent', row.id, `Updated AI agent ${row.name} (${Object.keys(patch).join(', ')}).`);
      res.json(row);
    } catch (error) {
      handleDbError(res, error, 'PATCH /api/agents/:id');
    }
  });

  app.delete('/api/agents/:id', async (req: AuthRequest, res: Response) => {
    try {
      const wsId = String(req.query.workspaceId || '');
      if (!(await verifyWorkspaceAccess(wsId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      await db.delete(aiAgents).where(and(eq(aiAgents.id, String(req.params.id)), eq(aiAgents.workspaceId, wsId)));
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, 'DELETE /api/agents/:id');
    }
  });

  // Tasks CRUD + Idempotency + Cycle Detection + Real Execution
  app.post('/api/tasks', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      if (!(await verifyWorkspaceAccess(b.workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (!b.title) {
        res.status(400).json({ error: 'Task title is required.' });
        return;
      }
      const wsTasks = await db.select().from(tasks).where(eq(tasks.workspaceId, b.workspaceId));
      const deps: string[] = Array.isArray(b.dependencies) ? b.dependencies : [];
      const taskId = newId('tsk');
      if (deps.length > 0 && hasTaskDependencyCycle(taskId, deps, wsTasks)) {
        res.status(400).json({ error: 'Task dependency cycle detected.' });
        return;
      }
      const [agent] = b.assigneeId
        ? await db.select().from(aiAgents).where(and(eq(aiAgents.id, b.assigneeId), eq(aiAgents.workspaceId, b.workspaceId)))
        : [null];
      const gate = evaluateAutonomyGate(
        agent ?? { autonomyLevel: 'supervised' },
        {
          category: String(b.category || 'routine'),
          estimatedCostUsd: Number(b.estimatedCostUsd) || 0,
          requiresApproval: Boolean(b.requiresApproval),
        },
        1000,
      );

      let approvalId: string | null = null;
      if (gate.requiresApproval) {
        approvalId = newId('apr');
        await db.insert(approvals).values({
          id: approvalId,
          workspaceId: b.workspaceId,
          title: `Approval: ${String(b.title).trim()}`,
          description: String(b.description || gate.reason),
          category: String(b.category || 'budget_spend'),
          amountUsd: Number(b.estimatedCostUsd) || null,
          departmentId: b.departmentId || null,
          requesterId: b.assigneeId || null,
          taskId,
          riskLevel: (Number(b.estimatedCostUsd) || 0) >= 1000 ? 'high' : 'medium',
          rationale: gate.reason,
          impactSummary: 'Required before task execution proceeds.',
          status: 'pending',
        });
      }

      const [row] = await db
        .insert(tasks)
        .values({
          id: taskId,
          workspaceId: b.workspaceId,
          taskCode: `MV-${100 + wsTasks.length + 1}`,
          title: String(b.title).trim(),
          description: String(b.description || ''),
          objective: String(b.objective || ''),
          departmentId: b.departmentId || null,
          assigneeId: b.assigneeId || null,
          managerId: b.managerId || null,
          clientId: b.clientId || null,
          projectId: b.projectId || null,
          priority: String(b.priority || 'medium'),
          category: String(b.category || 'routine'),
          status: gate.requiresApproval ? 'awaiting_approval' : b.assigneeId ? 'assigned' : 'pending',
          dueDate: String(b.dueDate || ''),
          dependencies: deps,
          estimatedCostUsd: Number(b.estimatedCostUsd) || 0,
          requiresApproval: gate.requiresApproval,
          approvalId,
          idempotencyKey: b.idempotencyKey ? String(b.idempotencyKey) : null,
        })
        .returning();
      await writeAudit(b.workspaceId, req.user!.uid, req.user!.email || 'Owner', 'task.created', 'task', row.id, `Created task ${row.taskCode}: ${row.title}`);
      res.status(201).json(row);
    } catch (error) {
      handleDbError(res, error, 'POST /api/tasks');
    }
  });

  app.patch('/api/tasks/:id', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      if (!(await verifyWorkspaceAccess(b.workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const patch: Record<string, unknown> = {};
      if (b.status !== undefined) {
        patch.status = String(b.status);
        if (b.status === 'completed') patch.completedAt = new Date();
      }
      if (b.assigneeId !== undefined) patch.assigneeId = b.assigneeId || null;
      if (b.clientId !== undefined) patch.clientId = b.clientId || null;
      if (b.priority !== undefined) patch.priority = String(b.priority);
      if (b.title !== undefined) patch.title = String(b.title);
      if (b.description !== undefined) patch.description = String(b.description);
      if (b.objective !== undefined) patch.objective = String(b.objective);
      if (b.category !== undefined) patch.category = String(b.category);
      if (b.estimatedCostUsd !== undefined) patch.estimatedCostUsd = Math.max(0, Number(b.estimatedCostUsd) || 0);
      if (b.dueDate !== undefined) patch.dueDate = String(b.dueDate);
      if (b.error !== undefined) patch.error = b.error;
      if (b.dependencies !== undefined && Array.isArray(b.dependencies)) {
        const taskId = String(req.params.id);
        const deps = b.dependencies.map((d: unknown) => String(d)).filter((d: string) => d && d !== taskId);
        const wsTasks = await db.select().from(tasks).where(eq(tasks.workspaceId, b.workspaceId));
        if (deps.length > 0 && hasTaskDependencyCycle(taskId, deps, wsTasks)) {
          res.status(400).json({ error: 'Task dependency cycle detected.' });
          return;
        }
        patch.dependencies = deps;
      }
      const [row] = await db
        .update(tasks)
        .set(patch)
        .where(and(eq(tasks.id, String(req.params.id)), eq(tasks.workspaceId, b.workspaceId)))
        .returning();
      if (!row) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      res.json(row);
    } catch (error) {
      handleDbError(res, error, 'PATCH /api/tasks/:id');
    }
  });

  app.delete('/api/tasks/:id', async (req: AuthRequest, res: Response) => {
    try {
      const wsId = String(req.query.workspaceId || '');
      if (!(await verifyWorkspaceAccess(wsId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      await db.delete(tasks).where(and(eq(tasks.id, String(req.params.id)), eq(tasks.workspaceId, wsId)));
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, 'DELETE /api/tasks/:id');
    }
  });

  // Real AI Task Execution (with PostgreSQL lock, dependency check, autonomy gate & SHA-256 verification)
  app.post('/api/tasks/:id/execute', async (req: AuthRequest, res: Response) => {
    const startMs = Date.now();
    const taskId = String(req.params.id);
    const { workspaceId, agentId: overrideAgentId } = req.body || {};
    try {
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, workspaceId)));
      if (!task) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      if (task.lockedBy) {
        res.status(409).json({ error: 'Task is already locked and executing.' });
        return;
      }
      const allTasks = await db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId));
      const blockers = getIncompleteDependencies(task, allTasks);
      if (blockers.length > 0) {
        res.status(409).json({
          error: `Blocked by incomplete dependencies: ${blockers.map((b) => b.title).join(', ')}`,
        });
        return;
      }
      const targetAgentId = overrideAgentId || task.assigneeId;
      const [agent] = targetAgentId
        ? await db.select().from(aiAgents).where(and(eq(aiAgents.id, targetAgentId), eq(aiAgents.workspaceId, workspaceId)))
        : [null];
      if (!agent) {
        res.status(400).json({ error: 'Assign an AI employee before executing this task.' });
        return;
      }
      if (agent.status === 'paused') {
        res.status(409).json({ error: `${agent.name} is currently paused.` });
        return;
      }
      if (task.requiresApproval && task.status === 'awaiting_approval') {
        res.status(409).json({ error: 'Task is waiting for human approval before execution.' });
        return;
      }
      const budgetCheck = await checkAgentSpendCap(workspaceId, agent.id, Number(agent.costPerRunUsd ?? 0));
      if (!budgetCheck.allowed) {
        res.status(402).json({
          error: `${agent.name} blocked by spend cap: ${budgetCheck.reason}`,
          spentThisMonthUsd: budgetCheck.spentThisMonthUsd,
          monthlyCapUsd: budgetCheck.monthlyCapUsd,
        });
        return;
      }
      const activeProvider = await resolveWorkspaceProvider(workspaceId, req.body?.providerId ? String(req.body.providerId) : undefined);

      const lockToken = newId('lock');
      await db.update(tasks).set({ lockedBy: lockToken, status: 'in_progress' }).where(eq(tasks.id, taskId));
      await db.update(aiAgents).set({ status: 'executing' }).where(eq(aiAgents.id, agent.id));

      try {
        const ragResult = await runHybridRagSearch({
          workspaceId,
          query: `${task.title} ${task.objective || ''} ${task.description || ''}`,
          mode: 'hybrid',
          topK: 5,
          allowedScopes: agent.knowledgeScopes.length ? agent.knowledgeScopes : undefined,
          providerId: activeProvider.id,
        });
        const { contextText: authorizedKnowledge, usedCitations } = buildRagPromptContext(ragResult.ranked, 5000);
        const memoryBlock = (agent.memoryNotes || []).length
          ? `AGENT PERSISTENT MEMORY:\n${agent.memoryNotes.map((m) => `- ${m}`).join('\n')}`
          : '';

        const { model: geminiModel } = normalizeModelAndThinking(agent.model, agent.thinkingLevel);
        const modelOverride = activeProvider.providerType === 'gemini' ? geminiModel : activeProvider.chatModel;
        const prompt = [
          `TASK: ${task.taskCode} — ${task.title}`,
          task.objective ? `OBJECTIVE: ${task.objective}` : '',
          task.description ? `DETAILS: ${task.description}` : '',
          memoryBlock,
          authorizedKnowledge ? `AUTHORIZED COMPANY KNOWLEDGE (Hybrid RAG — cite inline as [KB-n]):\n${authorizedKnowledge}` : '',
          'Provide a structured, verifiable deliverable with: Executive Summary, Actionable Output, Risks/Caveats, and Recommended Next Step. Do NOT invent metrics or claim external APIs were executed.',
        ]
          .filter(Boolean)
          .join('\n\n');

        if (usedCitations.length > 0) {
          await db.insert(ragQueryLogs).values({
            id: newId('rag'),
            workspaceId,
            query: `${task.taskCode}: ${task.title}`,
            providerId: activeProvider.id,
            providerName: activeProvider.name,
            model: modelOverride,
            retrievalMode: ragResult.usedDenseEmbedding ? 'hybrid' : 'bm25',
            chunksRetrieved: usedCitations.length,
            citedDocIds: Array.from(new Set(usedCitations.map((c) => c.chunk.documentId))),
            topScore: usedCitations[0]?.finalScore ?? null,
            answer: `Injected ${usedCitations.length} scope-authorized chunk(s) into ${agent.name}.`,
            latencyMs: ragResult.latencyMs,
            status: 'succeeded',
          });
        }

        const gen = await generateProviderCompletion(activeProvider, agent.instructions, prompt, { modelOverride });
        const outputText = gen.text;
        const model = gen.model;
        if (!outputText) {
          throw new Error('Model returned an empty output.');
        }

        const latencyMs = Date.now() - startMs;
        const hash = sha256Short(`${taskId}:${agent.id}:${outputText}`);
        const [execRow] = await db
          .insert(taskExecutions)
          .values({
            id: newId('exe'),
            workspaceId,
            taskId,
            agentId: agent.id,
            model,
            status: 'completed',
            outputSummary: outputText.slice(0, 220),
            fullOutput: outputText,
            latencyMs,
            estimatedCostUsd: agent.costPerRunUsd,
            verificationHash: hash,
          })
          .returning();
        const [updatedTask] = await db
          .update(tasks)
          .set({
            status: 'completed',
            output: outputText,
            error: null,
            verificationHash: hash,
            lockedBy: null,
            completedAt: new Date(),
          })
          .where(eq(tasks.id, taskId))
          .returning();
        await db.update(aiAgents).set({ status: 'active' }).where(eq(aiAgents.id, agent.id));
        await writeAudit(workspaceId, req.user!.uid, agent.name, 'task.executed', 'task', taskId, `Completed ${task.taskCode} in ${latencyMs}ms (hash ${hash}).`);
        await writeNotification(workspaceId, `Task Completed: ${task.taskCode}`, `${agent.name} completed "${task.title}" (${latencyMs}ms).`, 'success');
        res.json({ task: updatedTask, execution: execRow });
      } catch (runErr) {
        const msg = runErr instanceof Error ? runErr.message : 'AI execution error';
        const latencyMs = Date.now() - startMs;
        const hash = sha256Short(`${taskId}:ERR:${msg}`);
        await db.insert(taskExecutions).values({
          id: newId('exe'),
          workspaceId,
          taskId,
          agentId: agent.id,
          model: agent.model,
          status: 'failed',
          outputSummary: 'Execution failed',
          fullOutput: '',
          errorMessage: msg,
          latencyMs,
          estimatedCostUsd: 0,
          verificationHash: hash,
        });
        await db
          .update(tasks)
          .set({ status: 'failed', error: msg, lockedBy: null, retryCount: task.retryCount + 1 })
          .where(eq(tasks.id, taskId));
        await db.update(aiAgents).set({ status: 'error' }).where(eq(aiAgents.id, agent.id));
        await writeNotification(workspaceId, `AI Execution Failed: ${task.taskCode}`, `${agent.name} encountered an error: ${msg}`, 'error');
        await writeAudit(workspaceId, req.user!.uid, agent.name, 'task.failed', 'task', taskId, msg);
        res.status(502).json({ error: msg });
      }
    } catch (error) {
      handleDbError(res, error, 'POST /api/tasks/:id/execute');
    }
  });

  // Human-in-the-Loop Approvals Decision
  app.post('/api/approvals/:id/decide', async (req: AuthRequest, res: Response) => {
    try {
      const aprId = String(req.params.id);
      const { workspaceId, decision, note } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const allowed = new Set(['approved', 'rejected', 'changes_requested']);
      if (!allowed.has(decision)) {
        res.status(400).json({ error: 'Invalid approval decision.' });
        return;
      }
      const [existing] = await db.select().from(approvals).where(and(eq(approvals.id, aprId), eq(approvals.workspaceId, workspaceId)));
      if (!existing) {
        res.status(404).json({ error: 'Approval request not found.' });
        return;
      }
      const [updated] = await db
        .update(approvals)
        .set({
          status: decision,
          decisionNote: note ? String(note) : null,
          decidedByUid: req.user!.uid,
          decidedAt: new Date(),
        })
        .where(eq(approvals.id, aprId))
        .returning();

      if (existing.taskId) {
        await db
          .update(tasks)
          .set({
            status: decision === 'approved' ? 'assigned' : decision === 'rejected' ? 'cancelled' : 'pending',
            requiresApproval: decision === 'approved' ? false : existing.status === 'pending',
          })
          .where(eq(tasks.id, existing.taskId));
      }
      if (decision === 'approved') {
        await releaseApprovedEntity(existing);
      }

      const actorName = (req.user as { name?: string }).name || req.user!.email || 'Owner';
      await writeAudit(workspaceId, req.user!.uid, actorName, `approval.${decision}`, 'approval', aprId, `${existing.title}${note ? ` — ${note}` : ''}`);
      await writeNotification(workspaceId, `Approval ${decision}: ${existing.title}`, note || `Decided by ${actorName}.`, decision === 'approved' ? 'success' : 'warning');
      res.json(updated);
    } catch (error) {
      handleDbError(res, error, 'POST /api/approvals/:id/decide');
    }
  });

  // Global AI Command Center (Multi-Provider + RAG-Grounded + Intelligence-Aware)
  app.post('/api/command', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, prompt } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Command prompt is required.' });
        return;
      }
      const cleanPrompt = prompt.trim().slice(0, 1200);
      const provider = await resolveWorkspaceProvider(workspaceId);
      if (!provider) {
        res.status(503).json({ error: 'No AI provider is configured. Set GEMINI_API_KEY or configure Ollama / OpenAI-compatible provider.' });
        return;
      }

      const [deptRows, agentRows, accRows, jeRows, invRows, taskRows, execRows, aprRows, tktRows, bdgRows, knRows, ragRows, trRows] = await Promise.all([
        db.select().from(departments).where(eq(departments.workspaceId, workspaceId)),
        db.select().from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId)),
        db.select().from(accounts).where(eq(accounts.workspaceId, workspaceId)),
        db.select().from(journalEntries).where(eq(journalEntries.workspaceId, workspaceId)),
        db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId)),
        db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId)),
        db.select().from(taskExecutions).where(eq(taskExecutions.workspaceId, workspaceId)),
        db.select().from(approvals).where(eq(approvals.workspaceId, workspaceId)),
        db.select().from(tickets).where(eq(tickets.workspaceId, workspaceId)),
        db.select().from(budgets).where(eq(budgets.workspaceId, workspaceId)),
        db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId)),
        db.select().from(ragQueryLogs).where(eq(ragQueryLogs.workspaceId, workspaceId)),
        db.select().from(trainingExamples).where(eq(trainingExamples.workspaceId, workspaceId)),
      ]);

      const financials = computeFinancialStatements(
        accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
        jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
        invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
      );
      const failedTasks = taskRows.filter((t) => t.status === 'failed');
      const overdueInvoices = invRows.filter((i) => i.status !== 'paid' && (i.status === 'overdue' || (i.dueDate && i.dueDate < new Date().toISOString().slice(0, 10))));

      const completion = await generateProviderCompletion(
        provider,
        `You are the MULTIVERSE ADVANCE Global Command Router.
Classify the owner request into strictly one JSON object matching these keys:
{
  "intent": "create_task" | "create_campaign" | "create_client" | "analyze_expenses" | "find_overdue_invoices" | "investigate_failed_jobs" | "risk_scan" | "search_knowledge" | "executive_summary" | "clarify",
  "summary": string,
  "taskTitle"?: string,
  "taskDescription"?: string,
  "departmentName"?: string,
  "assigneeName"?: string,
  "priority"?: "low" | "medium" | "high" | "critical",
  "campaignName"?: string,
  "campaignBudgetUsd"?: number,
  "clientName"?: string,
  "clientIndustry"?: string,
  "clientMonthlyValueUsd"?: number,
  "knowledgeQuery"?: string,
  "clarificationQuestion"?: string
}
Return ONLY raw JSON with no markdown fences.`,
        JSON.stringify({
          command: cleanPrompt,
          departments: deptRows.map((d) => d.name),
          agents: agentRows.map((a) => ({ name: a.name, role: a.role })),
        }),
        { jsonMode: true },
      );

      let parsed: {
        intent: string;
        summary: string;
        taskTitle?: string;
        taskDescription?: string;
        departmentName?: string;
        assigneeName?: string;
        priority?: string;
        campaignName?: string;
        campaignBudgetUsd?: number;
        clientName?: string;
        clientIndustry?: string;
        clientMonthlyValueUsd?: number;
        knowledgeQuery?: string;
        clarificationQuestion?: string;
      };
      try {
        const cleanedJson = completion.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
        parsed = JSON.parse(cleanedJson);
      } catch {
        parsed = { intent: 'clarify', summary: completion.text.slice(0, 300), clarificationQuestion: completion.text.slice(0, 400) };
      }

      let executedAction: string | null = null;
      let details = '';
      let createdEntity: unknown = null;

      if (parsed.intent === 'create_task') {
        const dept = deptRows.find((d) => parsed.departmentName && d.name.toLowerCase().includes(parsed.departmentName.toLowerCase())) ?? deptRows[0];
        const agent = agentRows.find((a) => parsed.assigneeName && (a.name.toLowerCase().includes(parsed.assigneeName.toLowerCase()) || a.role.toLowerCase().includes(parsed.assigneeName.toLowerCase()))) ?? agentRows[0];
        const taskId = newId('tsk');
        const [t] = await db
          .insert(tasks)
          .values({
            id: taskId,
            workspaceId,
            taskCode: `MV-${100 + taskRows.length + 1}`,
            title: parsed.taskTitle?.trim() || cleanPrompt.slice(0, 80),
            description: parsed.taskDescription || cleanPrompt,
            objective: parsed.summary || cleanPrompt,
            departmentId: dept?.id ?? null,
            assigneeId: agent?.id ?? null,
            priority: parsed.priority || 'medium',
            status: agent ? 'assigned' : 'pending',
          })
          .returning();
        executedAction = 'Created task in PostgreSQL';
        details = `${t.taskCode}: "${t.title}" assigned to ${agent?.name || 'Unassigned'} (${dept?.shortName || 'General'}).`;
        createdEntity = t;
        await writeAudit(workspaceId, req.user!.uid, 'AI Command Center', 'command.create_task', 'task', t.id, details);
      } else if (parsed.intent === 'create_client') {
        const [c] = await db
          .insert(clients)
          .values({
            id: newId('cli'),
            workspaceId,
            code: `CL-${Date.now().toString().slice(-5)}`,
            name: parsed.clientName?.trim() || cleanPrompt.slice(0, 60),
            industry: parsed.clientIndustry || 'General',
            tier: 'Growth',
            monthlyValueUsd: Math.max(0, Number(parsed.clientMonthlyValueUsd) || 0),
            pipelineStage: 'new_lead',
            status: 'onboarding',
            notes: `Created via AI Command Center: ${cleanPrompt}`,
          })
          .returning();
        executedAction = 'Created client lead in CRM';
        details = `Client "${c.name}" added to CRM pipeline (${c.industry}).`;
        createdEntity = c;
        await writeAudit(workspaceId, req.user!.uid, 'AI Command Center', 'command.create_client', 'client', c.id, details);
      } else if (parsed.intent === 'create_campaign') {
        const budget = Math.max(0, Number(parsed.campaignBudgetUsd) || 1500);
        const requiresApr = budget >= 1000;
        const [c] = await db
          .insert(campaigns)
          .values({
            id: newId('cmp'),
            workspaceId,
            name: parsed.campaignName || cleanPrompt.slice(0, 70),
            objective: parsed.summary || cleanPrompt,
            budgetUsd: budget,
            status: requiresApr ? 'pending_approval' : 'approved',
          })
          .returning();
        if (requiresApr) {
          await db.insert(approvals).values({
            id: newId('apr'),
            workspaceId,
            title: `Campaign Budget: ${c.name}`,
            description: `Requested via AI Command Center ($${budget}).`,
            category: 'budget_spend',
            amountUsd: budget,
            entityType: 'campaign',
            entityId: c.id,
            riskLevel: 'high',
            rationale: 'Exceeds $1,000 autonomous spend threshold.',
            status: 'pending',
          });
        }
        executedAction = requiresApr ? 'Created campaign draft + Approval request' : 'Created campaign draft';
        details = `"${c.name}" ($${budget.toLocaleString()}) — status: ${c.status}.`;
        createdEntity = c;
      } else if (parsed.intent === 'analyze_expenses') {
        const expenseLines = financials.trialBalance.filter((l) => l.accountType === 'expense' && l.netBalance > 0);
        executedAction = 'Analyzed actual PostgreSQL ledger';
        details = `Total Posted Revenue: $${financials.revenue.toLocaleString()} | Total Posted Expenses: $${financials.expenses.toLocaleString()} | Net Profit: $${financials.netProfit.toLocaleString()} | Trial Balance Balanced: ${financials.isBalanced ? 'Yes' : 'No'}.\n${expenseLines.length ? expenseLines.map((e) => `• ${e.code} ${e.name}: $${e.netBalance.toLocaleString()}`).join('\n') : 'No posted expense lines yet.'}`;
      } else if (parsed.intent === 'find_overdue_invoices') {
        executedAction = 'Queried overdue invoices';
        details = overdueInvoices.length
          ? overdueInvoices.map((i) => `• ${i.number} (${i.counterparty}): $${i.amountUsd.toLocaleString()} due ${i.dueDate}`).join('\n')
          : 'Zero overdue unpaid invoices found in this workspace.';
      } else if (parsed.intent === 'investigate_failed_jobs') {
        executedAction = 'Inspected failed AI tasks';
        details = failedTasks.length
          ? failedTasks.map((t) => `• ${t.taskCode} "${t.title}": ${t.error || 'Unknown error'}`).join('\n')
          : 'Zero failed AI tasks currently recorded.';
      } else if (parsed.intent === 'risk_scan') {
        const report = analyzeWorkspaceIntelligence({
          accounts: accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
          journalEntries: jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
          invoices: invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
          budgets: bdgRows.map((b) => ({ ...b, createdAt: b.createdAt.toISOString() })),
          agents: agentRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
          tasks: taskRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), completedAt: t.completedAt?.toISOString() ?? null })),
          taskExecutions: execRows.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
          approvals: aprRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString(), decidedAt: a.decidedAt?.toISOString() ?? null })),
          tickets: tktRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString() })),
          knowledgeItems: knRows.map((k) => ({ ...k, updatedAt: k.updatedAt.toISOString(), lastIndexedAt: k.lastIndexedAt?.toISOString() ?? null })),
          ragQueryLogs: ragRows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
          trainingExamples: trRows.map((t) => ({ ...t, lastEvalAt: t.lastEvalAt?.toISOString() ?? null, createdAt: t.createdAt.toISOString() })),
        });
        executedAction = `Live Anomaly & Risk Scan (Score ${report.overallHealthScore}/100 · Grade ${report.grade})`;
        details = report.insights.length
          ? `${report.summary}\n${report.insights.slice(0, 5).map((i) => `• [${i.severity.toUpperCase()}] ${i.title} — ${i.evidence}`).join('\n')}`
          : report.summary;
      } else if (parsed.intent === 'search_knowledge') {
        const ragRes = await runHybridRagSearch({ workspaceId, query: parsed.knowledgeQuery || cleanPrompt, mode: 'hybrid', topK: 4, providerId: provider.id });
        executedAction = 'Hybrid RAG Knowledge Search';
        details = ragRes.ranked.length
          ? ragRes.ranked.map((r) => `[${r.citationId}] ${r.chunk.documentTitle} (score ${r.finalScore.toFixed(2)})\n${r.chunk.content.slice(0, 180)}…`).join('\n\n')
          : 'No matching Knowledge Base chunks found. Upload or sync SOPs in the KB & RAG Hub.';
      } else if (parsed.intent === 'executive_summary') {
        executedAction = 'Generated live workspace summary';
        details = `Agents: ${agentRows.length} | Departments: ${deptRows.length} | Tasks: ${taskRows.length} (${taskRows.filter((t) => t.status === 'completed').length} completed, ${failedTasks.length} failed) | Revenue: $${financials.revenue.toLocaleString()} | Cash: $${financials.cashBalance.toLocaleString()} | Open Receivables: $${financials.receivablesOpen.toLocaleString()} | KB Docs: ${knRows.length}.`;
      } else {
        executedAction = 'Clarification requested';
        details = parsed.clarificationQuestion || 'Please specify the target department, task title, or financial metric you want analyzed.';
      }

      res.json({
        intent: parsed.intent,
        summary: parsed.summary,
        executedAction,
        details,
        createdEntity,
        provider: `${completion.providerName} · ${completion.model}`,
        latencyMs: completion.latencyMs,
      });
    } catch (error) {
      handleDbError(res, error, 'POST /api/command');
    }
  });

  // Real AI Agent-to-Agent Communication (Multi-Provider)
  app.post('/api/agents/communicate', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, fromAgentId, toAgentId, channel, topic } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const provider = await resolveWorkspaceProvider(workspaceId);
      if (!provider) {
        res.status(503).json({ error: 'No AI provider is configured.' });
        return;
      }
      const [from] = await db.select().from(aiAgents).where(and(eq(aiAgents.id, fromAgentId), eq(aiAgents.workspaceId, workspaceId)));
      const [to] = await db.select().from(aiAgents).where(and(eq(aiAgents.id, toAgentId), eq(aiAgents.workspaceId, workspaceId)));
      if (!from || !to) {
        res.status(404).json({ error: 'One or both agents not found.' });
        return;
      }
      const completion = await generateProviderCompletion(
        provider,
        from.instructions,
        `Write a concise, actionable internal memo to ${to.name} (${to.role}) regarding: ${String(topic || 'Quarterly coordination')}. Under 160 words.`,
      );
      const [msg] = await db
        .insert(messages)
        .values({
          id: newId('msg'),
          workspaceId,
          channel: String(channel || '#management'),
          channelType: 'direct',
          senderId: from.id,
          senderName: `${from.name} (${from.shortTitle})`,
          recipientId: to.id,
          subject: String(topic || 'Agent Coordination Memo'),
          body: completion.text,
          read: false,
        })
        .returning();
      res.status(201).json(msg);
    } catch (error) {
      handleDbError(res, error, 'POST /api/agents/communicate');
    }
  });

  // Real Content Studio AI Writer (Multi-Provider + RAG-ready)
  app.post('/api/content/generate', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, title, assetType, brandName, prompt, authorAgentId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const provider = await resolveWorkspaceProvider(workspaceId);
      if (!provider) {
        res.status(503).json({ error: 'No AI provider is configured.' });
        return;
      }
      const ragRes = await runHybridRagSearch({
        workspaceId,
        query: `${title || ''} ${prompt || ''}`.trim(),
        mode: 'hybrid',
        topK: 3,
        providerId: provider.id,
      }).catch(() => ({ ranked: [] }));
      const ragBlock = ragRes.ranked.length > 0
        ? `\n\nAuthorized Company Knowledge Context:\n${ragRes.ranked.map((r) => `[${r.citationId}] ${r.chunk.documentTitle}: ${r.chunk.content.slice(0, 350)}`).join('\n')}`
        : '';
      const completion = await generateProviderCompletion(
        provider,
        `You are a senior content strategist for ${brandName || 'MULTIVERSE ADVANCE'}. Produce ready-to-review ${assetType || 'article'} drafts with zero fabricated statistics or fake claims.${ragBlock}`,
        `Title: ${title || 'Untitled Draft'}\nBrief: ${String(prompt || '').slice(0, 2000)}`,
      );
      const [asset] = await db
        .insert(contentAssets)
        .values({
          id: newId('cnt'),
          workspaceId,
          title: String(title || 'AI Draft'),
          assetType: String(assetType || 'article'),
          brandName: String(brandName || ''),
          body: completion.text,
          status: 'ai_review',
          authorAgentId: authorAgentId || null,
          version: 1,
        })
        .returning();
      res.status(201).json(asset);
    } catch (error) {
      handleDbError(res, error, 'POST /api/content/generate');
    }
  });

  // Double-entry Journal Entry Creation (strict validation)
  app.post('/api/journal-entries', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, entryDate, reference, description, debitAccountCode, creditAccountCode, amountUsd } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const accRows = await db.select().from(accounts).where(eq(accounts.workspaceId, workspaceId));
      const check = validateJournalEntryInput(accRows, String(debitAccountCode), String(creditAccountCode), Number(amountUsd));
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      const [row] = await db
        .insert(journalEntries)
        .values({
          id: newId('je'),
          workspaceId,
          entryDate: String(entryDate || new Date().toISOString().slice(0, 10)),
          reference: String(reference || `JE-${Date.now().toString().slice(-5)}`),
          description: String(description || 'Posted journal entry'),
          debitAccountCode: String(debitAccountCode),
          creditAccountCode: String(creditAccountCode),
          amountUsd: Number(amountUsd),
          status: 'posted',
          createdByUid: req.user!.uid,
        })
        .returning();
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', 'journal.posted', 'journal_entry', row.id, `${row.reference}: DR ${row.debitAccountCode} / CR ${row.creditAccountCode} $${row.amountUsd}`);
      res.status(201).json(row);
    } catch (error) {
      handleDbError(res, error, 'POST /api/journal-entries');
    }
  });

  // Campaigns (auto approval gate when budget >= $1,000)
  app.post('/api/campaigns', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      if (!(await verifyWorkspaceAccess(b.workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const budget = Number(b.budgetUsd) || 0;
      const requiresApr = budget >= 1000;
      const [row] = await db
        .insert(campaigns)
        .values({
          id: newId('cmp'),
          workspaceId: b.workspaceId,
          clientId: b.clientId || null,
          name: String(b.name || 'Untitled Campaign'),
          objective: String(b.objective || ''),
          audience: String(b.audience || ''),
          channels: String(b.channels || 'LinkedIn'),
          budgetUsd: budget,
          ownerAgentId: b.ownerAgentId || null,
          status: requiresApr ? 'pending_approval' : 'approved',
        })
        .returning();
      if (requiresApr) {
        await db.insert(approvals).values({
          id: newId('apr'),
          workspaceId: b.workspaceId,
          title: `Campaign Budget: ${row.name}`,
          description: `Approve $${budget.toLocaleString()} spend on ${row.channels}.`,
          category: 'budget_spend',
          amountUsd: budget,
          entityType: 'campaign',
          entityId: row.id,
          riskLevel: 'high',
          rationale: 'Campaign budget meets/exceeds $1,000 approval threshold.',
          status: 'pending',
        });
      }
      res.status(201).json(row);
    } catch (error) {
      handleDbError(res, error, 'POST /api/campaigns');
    }
  });

  // Run Automation Workflow (evaluates real live PostgreSQL conditions)
  app.post('/api/workflows/:id/run', async (req: AuthRequest, res: Response) => {
    try {
      const wfId = String(req.params.id);
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [wf] = await db.select().from(workflows).where(and(eq(workflows.id, wfId), eq(workflows.workspaceId, workspaceId)));
      if (!wf) {
        res.status(404).json({ error: 'Workflow not found.' });
        return;
      }
      const [taskRows, invRows, cmpRows, cliRows, bdgRows, knRows] = await Promise.all([
        db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId)),
        db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId)),
        db.select().from(campaigns).where(eq(campaigns.workspaceId, workspaceId)),
        db.select({ id: clients.id }).from(clients).where(eq(clients.workspaceId, workspaceId)),
        db.select().from(budgets).where(eq(budgets.workspaceId, workspaceId)),
        db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId)),
      ]);
      const outcome = evaluateWorkflowTriggerCondition(wf.triggerEvent, {
        tasks: taskRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), completedAt: t.completedAt?.toISOString() ?? null })),
        invoices: invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
        campaigns: cmpRows.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
        clientsCount: cliRows.length,
        budgets: bdgRows.map((b) => ({ ...b, createdAt: b.createdAt.toISOString() })),
        knowledgeItems: knRows.map((k) => ({ ...k, updatedAt: k.updatedAt.toISOString(), lastIndexedAt: k.lastIndexedAt?.toISOString() ?? null })),
      });
      const [run] = await db
        .insert(workflowRuns)
        .values({
          id: newId('wfr'),
          workspaceId,
          workflowId: wfId,
          status: outcome.status === 'warning' ? 'succeeded' : 'succeeded',
          outputSummary: outcome.summary,
          finishedAt: new Date(),
        })
        .returning();
      await db
        .update(workflows)
        .set({ executionsCount: wf.executionsCount + 1, lastStatus: outcome.status, updatedAt: new Date() })
        .where(eq(workflows.id, wfId));
      if (outcome.shouldAlert) {
        await writeNotification(workspaceId, `Automation: ${wf.name}`, outcome.summary, 'warning');
      }
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', 'workflow.executed', 'workflow', wfId, outcome.summary);
      res.status(201).json({ ...run, outcome });
    } catch (error) {
      handleDbError(res, error, 'POST /api/workflows/:id/run');
    }
  });

  // Allowlisted Generic Workspace Collection Create/Update endpoints for remaining modules
  const collectionMap: Record<string, { table: any; prefix: string }> = {
    clients: { table: clients, prefix: 'cli' },
    opportunities: { table: opportunities, prefix: 'opp' },
    projects: { table: projects, prefix: 'prj' },
    messages: { table: messages, prefix: 'msg' },
    meetings: { table: meetings, prefix: 'mtg' },
    announcements: { table: announcements, prefix: 'ann' },
    'social-accounts': { table: socialAccounts, prefix: 'soc' },
    posts: { table: posts, prefix: 'pst' },
    'content-assets': { table: contentAssets, prefix: 'cnt' },
    brands: { table: brands, prefix: 'brd' },
    'seo-items': { table: seoItems, prefix: 'seo' },
    proposals: { table: proposals, prefix: 'prp' },
    contracts: { table: contracts, prefix: 'con' },
    tickets: { table: tickets, prefix: 'tkt' },
    invoices: { table: invoices, prefix: 'inv' },
    budgets: { table: budgets, prefix: 'bdg' },
    'human-staff': { table: humanStaff, prefix: 'hs' },
    procurements: { table: procurements, prefix: 'prc' },
    sops: { table: sops, prefix: 'sop' },
    workflows: { table: workflows, prefix: 'wf' },
    integrations: { table: integrations, prefix: 'int' },
    'knowledge-items': { table: knowledgeItems, prefix: 'kn' },
    objectives: { table: objectives, prefix: 'obj' },
    decisions: { table: decisions, prefix: 'dec' },
    notifications: { table: notifications, prefix: 'ntf' },
    positions: { table: positions, prefix: 'pos' },
  };

  // Only the approval and publishing code may write these.
  const SERVER_MANAGED_POST_FIELDS = ['publishMode', 'approvedAt', 'publishStartedAt', 'publishedAt', 'externalPostId', 'publishedUrl', 'publishError'];

  app.post('/api/resources/:collection', async (req: AuthRequest, res: Response) => {
    try {
      const col = String(req.params.collection);
      const spec = collectionMap[col];
      if (!spec) {
        res.status(404).json({ error: `Unsupported resource: ${col}` });
        return;
      }
      const payload = { ...(req.body || {}) };
      const workspaceId = String(payload.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      delete payload.createdAt;
      delete payload.updatedAt;
      delete payload.issuedAt;
      const rowData: Record<string, unknown> = {
        ...payload,
        id: newId(spec.prefix),
        workspaceId,
      };
      if (col === 'clients' && !rowData.code) {
        rowData.code = `CL-${Math.floor(100 + Math.random() * 899)}`;
      }
      if (col === 'tickets' && !rowData.code) {
        rowData.code = `CS-${Math.floor(200 + Math.random() * 799)}`;
      }
      if (col === 'posts') {
        for (const f of SERVER_MANAGED_POST_FIELDS) delete rowData[f];
        rowData.publishMode = 'manual_draft';
      }
      const insertedRows = (await db.insert(spec.table).values(rowData).returning()) as Array<Record<string, unknown>>;
      const inserted = insertedRows[0];
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', `${col}.created`, col, String(inserted?.id ?? ''), `Created ${col} record.`);
      res.status(201).json(inserted);
    } catch (error) {
      handleDbError(res, error, `POST /api/resources/${req.params.collection}`);
    }
  });

  app.patch('/api/resources/:collection/:id', async (req: AuthRequest, res: Response) => {
    try {
      const col = String(req.params.collection);
      const spec = collectionMap[col];
      if (!spec) {
        res.status(404).json({ error: `Unsupported resource: ${col}` });
        return;
      }
      const payload = { ...(req.body || {}) };
      const workspaceId = String(payload.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      delete payload.id;
      delete payload.workspaceId;
      delete payload.createdAt;
      if (col === 'posts') {
        for (const f of SERVER_MANAGED_POST_FIELDS) delete payload[f];
        // Generic edits never count as approval to auto-publish.
        payload.approvedAt = null;
      }
      if (col === 'social-accounts') {
        delete payload.connectionStatus;
        delete payload.permissions;
        delete payload.lastSyncAt;
      }
      const [updated] = await db
        .update(spec.table)
        .set(payload)
        .where(and(eq(spec.table.id, String(req.params.id)), eq(spec.table.workspaceId, workspaceId)))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Record not found.' });
        return;
      }
      res.json(updated);
    } catch (error) {
      handleDbError(res, error, `PATCH /api/resources/${req.params.collection}/:id`);
    }
  });

  app.delete('/api/resources/:collection/:id', async (req: AuthRequest, res: Response) => {
    try {
      const col = String(req.params.collection);
      const spec = collectionMap[col];
      if (!spec) {
        res.status(404).json({ error: `Unsupported resource: ${col}` });
        return;
      }
      const wsId = String(req.query.workspaceId || '');
      if (!(await verifyWorkspaceAccess(wsId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      await db.delete(spec.table).where(and(eq(spec.table.id, String(req.params.id)), eq(spec.table.workspaceId, wsId)));
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, `DELETE /api/resources/${req.params.collection}/:id`);
    }
  });

  // Update Workspace Metadata
  app.patch('/api/workspaces/:id', async (req: AuthRequest, res: Response) => {
    try {
      const wsId = String(req.params.id);
      if (!(await verifyWorkspaceAccess(wsId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const b = req.body || {};
      const patch: Record<string, unknown> = {};
      if (b.name !== undefined && String(b.name).trim()) patch.name = String(b.name).trim();
      if (b.industry !== undefined) patch.industry = String(b.industry).trim();
      if (b.currency !== undefined) patch.currency = String(b.currency).trim().toUpperCase().slice(0, 6);
      if (b.timezone !== undefined) patch.timezone = String(b.timezone).trim();
      if (b.plan !== undefined) patch.plan = String(b.plan).trim();
      const [updated] = await db.update(workspaces).set(patch).where(eq(workspaces.id, wsId)).returning();
      await writeAudit(wsId, req.user!.uid, req.user!.email || 'Owner', 'workspace.updated', 'workspace', wsId, `Updated workspace settings (${Object.keys(patch).join(', ')}).`);
      res.json(updated);
    } catch (error) {
      handleDbError(res, error, 'PATCH /api/workspaces/:id');
    }
  });

  // Add Custom Chart of Accounts Entry
  app.post('/api/accounts', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, code, name, accountType } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const cleanCode = String(code || '').trim();
      const cleanName = String(name || '').trim();
      const allowedTypes = new Set(['asset', 'liability', 'equity', 'revenue', 'expense']);
      if (!cleanCode || !cleanName || !allowedTypes.has(String(accountType))) {
        res.status(400).json({ error: 'Valid account code, name, and accountType are required.' });
        return;
      }
      const existing = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.workspaceId, workspaceId), eq(accounts.code, cleanCode)));
      if (existing.length > 0) {
        res.status(409).json({ error: `Account code ${cleanCode} already exists.` });
        return;
      }
      const [row] = await db.insert(accounts).values({
        id: newId('acc'),
        workspaceId,
        code: cleanCode,
        name: cleanName,
        accountType: String(accountType),
      }).returning();
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', 'account.created', 'account', row.id, `Added GL account ${cleanCode} — ${cleanName}.`);
      res.status(201).json(row);
    } catch (error) {
      handleDbError(res, error, 'POST /api/accounts');
    }
  });

  app.patch('/api/accounts/:id', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, name } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const cleanName = String(name || '').trim();
      if (!cleanName) {
        res.status(400).json({ error: 'Account name is required.' });
        return;
      }
      const [row] = await db
        .update(accounts)
        .set({ name: cleanName })
        .where(and(eq(accounts.id, String(req.params.id)), eq(accounts.workspaceId, workspaceId)))
        .returning();
      if (!row) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', 'account.updated', 'account', row.id, `Renamed GL account ${row.code} to ${cleanName}.`);
      res.json(row);
    } catch (error) {
      handleDbError(res, error, 'PATCH /api/accounts/:id');
    }
  });

  // Mark Notifications / Messages Read
  app.post('/api/notifications/mark-all-read', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      await db.update(notifications).set({ read: true }).where(eq(notifications.workspaceId, workspaceId));
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, 'POST /api/notifications/mark-all-read');
    }
  });

  app.post('/api/messages/mark-all-read', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      await db.update(messages).set({ read: true }).where(eq(messages.workspaceId, workspaceId));
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, 'POST /api/messages/mark-all-read');
    }
  });

  // Full Workspace JSON Backup Restore / Merge (workspace-isolated, remaps IDs)
  app.post('/api/import/workspace-backup', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, backup } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const checked = validateWorkspaceBackupPayload(backup);
      if (!checked.ok) {
        res.status(400).json({ error: checked.error });
        return;
      }
      const accRows = await db.select().from(accounts).where(eq(accounts.workspaceId, workspaceId));
      const validCodes = new Set(accRows.map((a) => a.code));
      const summary: Record<string, number> = {};
      const actor = req.user!.email || 'Owner';

      const insertRows = async (
        key: string,
        table: any,
        prefix: string,
        mapper: (r: Record<string, unknown>) => Record<string, unknown> | null,
      ) => {
        const rows = checked.sections[key];
        if (!rows?.length) return;
        let count = 0;
        for (const r of rows.slice(0, 200)) {
          const mapped = mapper(r);
          if (!mapped) continue;
          await db.insert(table).values({ ...mapped, id: newId(prefix), workspaceId });
          count++;
        }
        if (count > 0) summary[key] = count;
      };

      await insertRows('clients', clients, 'cli', (r) =>
        r.name ? { code: `CL-${Math.floor(100 + Math.random() * 899)}`, name: String(r.name), industry: String(r.industry || ''), contactName: String(r.contactName || ''), email: String(r.email || ''), tier: String(r.tier || 'Growth'), monthlyValueUsd: Number(r.monthlyValueUsd) || 0, pipelineStage: String(r.pipelineStage || 'qualified'), status: String(r.status || 'onboarding'), onboardingStep: Number(r.onboardingStep) || 1, notes: String(r.notes || '') } : null,
      );
      await insertRows('agents', aiAgents, 'ag', (r) =>
        r.name && r.role ? { employeeCode: `AI-${Math.floor(100 + Math.random() * 899)}`, name: String(r.name), shortTitle: String(r.shortTitle || r.role).slice(0, 18), role: String(r.role), tier: String(r.tier || 'specialist'), model: normalizeModelAndThinking(String(r.model || 'gemini-helium')).model, thinkingLevel: 'low', autonomyLevel: String(r.autonomyLevel || 'supervised'), status: 'active', instructions: String(r.instructions || `You are ${r.name}, ${r.role}.`), jobDescription: String(r.jobDescription || '') } : null,
      );
      await insertRows('tasks', tasks, 'tsk', (r) =>
        r.title ? { taskCode: `MV-${Math.floor(200 + Math.random() * 799)}`, title: String(r.title), description: String(r.description || ''), objective: String(r.objective || ''), priority: String(r.priority || 'medium'), category: String(r.category || 'routine'), status: String(r.status || 'pending'), dueDate: String(r.dueDate || ''), estimatedCostUsd: Number(r.estimatedCostUsd) || 0 } : null,
      );
      await insertRows('invoices', invoices, 'inv', (r) =>
        r.number && r.counterparty && Number(r.amountUsd) > 0 ? { number: String(r.number), counterparty: String(r.counterparty), type: String(r.type || 'receivable'), category: String(r.category || 'Services'), amountUsd: Number(r.amountUsd), currency: String(r.currency || 'USD'), status: String(r.status || 'sent'), dueDate: String(r.dueDate || '') } : null,
      );
      await insertRows('journalEntries', journalEntries, 'je', (r) => {
        const dr = String(r.debitAccountCode || '');
        const cr = String(r.creditAccountCode || '');
        const amt = Number(r.amountUsd);
        if (!validCodes.has(dr) || !validCodes.has(cr) || dr === cr || !(amt > 0)) return null;
        return { entryDate: String(r.entryDate || new Date().toISOString().slice(0, 10)), reference: String(r.reference || `IMP-${Date.now().toString().slice(-4)}`), description: String(r.description || 'Restored journal entry'), debitAccountCode: dr, creditAccountCode: cr, amountUsd: amt, status: 'posted', createdByUid: req.user!.uid };
      });
      await insertRows('posts', posts, 'pst', (r) =>
        r.platform && r.caption ? { platform: String(r.platform), handle: String(r.handle || '@multiverse_advance'), caption: String(r.caption), hashtags: String(r.hashtags || ''), status: 'draft', scheduledFor: String(r.scheduledFor || ''), publishMode: 'manual_draft' } : null,
      );
      await insertRows('contentAssets', contentAssets, 'cnt', (r) =>
        r.title && r.body ? { title: String(r.title), assetType: String(r.assetType || 'article'), brandName: String(r.brandName || ''), body: String(r.body), status: String(r.status || 'draft'), version: Number(r.version) || 1 } : null,
      );
      await insertRows('sops', sops, 'sop', (r) =>
        r.title && r.content ? { title: String(r.title), category: String(r.category || 'Procedure'), content: String(r.content), version: String(r.version || '1.0') } : null,
      );
      await insertRows('knowledgeItems', knowledgeItems, 'kn', (r) =>
        r.title && r.summary ? { title: String(r.title), scope: String(r.scope || 'Company Policies'), summary: String(r.summary) } : null,
      );

      await writeAudit(workspaceId, req.user!.uid, actor, 'workspace.backup_restored', 'workspace', workspaceId, `Restored backup counts: ${JSON.stringify(summary)}`);
      res.status(201).json({ ok: true, restored: summary });
    } catch (error) {
      handleDbError(res, error, 'POST /api/import/workspace-backup');
    }
  });

  // Bulk Validated CSV / JSON Entity Import
  app.post('/api/import/:entityType', async (req: AuthRequest, res: Response) => {
    try {
      const entityType = String(req.params.entityType) as ImportEntityType;
      const { workspaceId, rows } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'No rows supplied for import.' });
        return;
      }
      if (rows.length > 500) {
        res.status(400).json({ error: 'Maximum 500 rows per import batch.' });
        return;
      }

      const accRows = entityType === 'journal_entries'
        ? await db.select().from(accounts).where(eq(accounts.workspaceId, workspaceId))
        : [];
      const validCodes = new Set(accRows.map((a) => a.code));
      const { validRows, errors } = normalizeImportRows(entityType, rows, validCodes);
      const actor = req.user!.email || 'Owner';
      let importedCount = 0;

      for (const r of validRows) {
        if (entityType === 'clients') {
          await db.insert(clients).values({
            id: newId('cli'), workspaceId, code: `CL-${Math.floor(100 + Math.random() * 899)}`,
            name: String(r.name), industry: String(r.industry || ''), contactName: String(r.contactName || ''),
            email: String(r.email || ''), phone: String(r.phone || ''), tier: String(r.tier || 'Growth'),
            monthlyValueUsd: Number(r.monthlyValueUsd) || 0, leadSource: String(r.leadSource || 'Import'),
            pipelineStage: String(r.pipelineStage || 'qualified'), status: String(r.status || 'onboarding'),
            onboardingStep: String(r.status) === 'active' ? 8 : 1, notes: String(r.notes || ''),
          });
        } else if (entityType === 'tasks') {
          const tId = newId('tsk');
          const gate = evaluateAutonomyGate(
            { autonomyLevel: 'supervised' },
            { category: String(r.category || 'routine'), estimatedCostUsd: Number(r.estimatedCostUsd) || 0, requiresApproval: false },
            1000,
          );
          let aprId: string | null = null;
          if (gate.requiresApproval) {
            aprId = newId('apr');
            await db.insert(approvals).values({
              id: aprId, workspaceId, title: `Approval: ${String(r.title)}`, description: gate.reason,
              category: String(r.category || 'budget_spend'), amountUsd: Number(r.estimatedCostUsd) || null,
              taskId: tId, riskLevel: 'high', rationale: gate.reason, status: 'pending',
            });
          }
          await db.insert(tasks).values({
            id: tId, workspaceId, taskCode: `MV-${Math.floor(200 + Math.random() * 799)}`,
            title: String(r.title), description: String(r.description || ''), objective: String(r.objective || ''),
            priority: String(r.priority || 'medium'), category: String(r.category || 'routine'),
            status: gate.requiresApproval ? 'awaiting_approval' : String(r.status || 'pending'),
            dueDate: String(r.dueDate || ''), estimatedCostUsd: Number(r.estimatedCostUsd) || 0,
            requiresApproval: gate.requiresApproval, approvalId: aprId,
          });
        } else if (entityType === 'agents') {
          const norm = normalizeModelAndThinking(String(r.model || 'gemini-helium'));
          await db.insert(aiAgents).values({
            id: newId('ag'), workspaceId, employeeCode: `AI-${Math.floor(100 + Math.random() * 899)}`,
            name: String(r.name), shortTitle: String(r.role).slice(0, 18), role: String(r.role),
            tier: String(r.tier || 'specialist'), model: norm.model, thinkingLevel: norm.thinkingLevel,
            autonomyLevel: String(r.autonomyLevel || 'supervised'), status: 'active',
            jobDescription: String(r.jobDescription || ''),
            instructions: String(r.instructions || `You are ${r.name}, ${r.role}. Base analysis strictly on provided workspace data.`),
            accentColor: String(r.accentColor || 'orange'),
          });
        } else if (entityType === 'invoices') {
          await db.insert(invoices).values({
            id: newId('inv'), workspaceId, number: String(r.number), counterparty: String(r.counterparty),
            type: String(r.type || 'receivable'), category: String(r.category || 'Services'),
            amountUsd: Number(r.amountUsd), currency: String(r.currency || 'USD'),
            status: String(r.status || 'sent'), dueDate: String(r.dueDate || ''),
          });
        } else if (entityType === 'journal_entries') {
          await db.insert(journalEntries).values({
            id: newId('je'), workspaceId, entryDate: String(r.entryDate), reference: String(r.reference),
            description: String(r.description), debitAccountCode: String(r.debitAccountCode),
            creditAccountCode: String(r.creditAccountCode), amountUsd: Number(r.amountUsd),
            status: 'posted', createdByUid: req.user!.uid,
          });
        } else if (entityType === 'posts') {
          await db.insert(posts).values({
            id: newId('pst'), workspaceId, platform: String(r.platform),
            handle: String(r.handle || '@multiverse_advance'), caption: String(r.caption),
            hashtags: String(r.hashtags || ''), status: String(r.status || 'draft'),
            scheduledFor: String(r.scheduledFor || ''), publishMode: 'manual_draft',
          });
        } else if (entityType === 'sops') {
          await db.insert(sops).values({
            id: newId('sop'), workspaceId, title: String(r.title), content: String(r.content),
            category: String(r.category || 'Procedure'), version: String(r.version || '1.0'),
          });
        } else if (entityType === 'knowledge_items') {
          await db.insert(knowledgeItems).values({
            id: newId('kn'), workspaceId, title: String(r.title), summary: String(r.summary),
            scope: String(r.scope || 'Company Policies'),
          });
        } else if (entityType === 'human_staff') {
          await db.insert(humanStaff).values({
            id: newId('hs'), workspaceId, fullName: String(r.fullName), jobTitle: String(r.jobTitle),
            email: String(r.email), role: String(r.role || 'admin'), status: String(r.status || 'active'),
          });
        } else if (entityType === 'opportunities') {
          await db.insert(opportunities).values({
            id: newId('opp'), workspaceId, title: String(r.title), valueUsd: Number(r.valueUsd),
            stage: String(r.stage || 'proposal'), probabilityPct: Number(r.probabilityPct) || 50,
            expectedCloseDate: String(r.expectedCloseDate || ''),
          });
        } else if (entityType === 'seo_items') {
          await db.insert(seoItems).values({
            id: newId('seo'), workspaceId, keyword: String(r.keyword),
            auditIssue: String(r.auditIssue || ''), recommendation: String(r.recommendation || ''),
            priority: String(r.priority || 'medium'), status: String(r.status || 'open'),
          });
        } else if (entityType === 'campaigns') {
          const budget = Number(r.budgetUsd) || 0;
          const gated = budget >= 1000;
          const cmpId = newId('cmp');
          await db.insert(campaigns).values({
            id: cmpId, workspaceId, name: String(r.name), objective: String(r.objective || ''),
            audience: String(r.audience || ''), channels: String(r.channels || 'LinkedIn'),
            budgetUsd: budget, status: gated ? 'pending_approval' : 'approved',
          });
          if (gated) {
            await db.insert(approvals).values({
              id: newId('apr'), workspaceId, title: `Campaign Budget: ${String(r.name)}`,
              description: `Imported campaign budget $${budget} requires approval.`, category: 'budget_spend',
              amountUsd: budget, entityType: 'campaign', entityId: cmpId, riskLevel: 'high', rationale: 'Exceeds $1,000 autonomous spend gate.', status: 'pending',
            });
          }
        } else {
          res.status(400).json({ error: `Unsupported import entity type: ${entityType}` });
          return;
        }
        importedCount++;
      }

      await writeAudit(workspaceId, req.user!.uid, actor, `import.${entityType}`, entityType, workspaceId, `Imported ${importedCount} row(s), ${errors.length} validation error(s).`);
      await writeNotification(workspaceId, `Import Complete: ${entityType}`, `Imported ${importedCount} record(s) into PostgreSQL (${errors.length} skipped).`, errors.length ? 'warning' : 'success');
      res.status(201).json({ importedCount, skippedCount: errors.length, errors });
    } catch (error) {
      handleDbError(res, error, `POST /api/import/${req.params.entityType}`);
    }
  });

  // AI Manager Breakdown: decompose a complex goal into subtasks in PostgreSQL
  app.post('/api/tasks/breakdown', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, goal, departmentId, managerId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (!goal || !String(goal).trim()) {
        res.status(400).json({ error: 'Goal description is required.' });
        return;
      }
      const activeProvider = await resolveWorkspaceProvider(workspaceId);
      const [wsAgents, wsTasks] = await Promise.all([
        db.select().from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId)),
        db.select({ id: tasks.id }).from(tasks).where(eq(tasks.workspaceId, workspaceId)),
      ]);
      const gen = await generateProviderCompletion(
        activeProvider,
        'Decompose the manager goal into 3 to 5 clear, sequential, actionable business subtasks. Return strict JSON object {"subtasks": [{"title": "...", "description": "...", "objective": "...", "priority": "low|medium|high|critical", "assigneeRoleHint": "..."}]}.',
        JSON.stringify({ goal: String(goal).trim(), roles: wsAgents.map((a) => ({ id: a.id, role: a.role })) }),
        { jsonMode: true },
      );
      const parsed = JSON.parse(gen.text) as {
        subtasks: Array<{ title: string; description: string; objective?: string; priority: string; assigneeRoleHint?: string }>;
      };
      const created = [];
      let prevId: string | null = null;
      for (let i = 0; i < (parsed.subtasks || []).slice(0, 5).length; i++) {
        const s = parsed.subtasks[i];
        const tId = newId('tsk');
        const matched = wsAgents.find((a) => s.assigneeRoleHint && a.role.toLowerCase().includes(s.assigneeRoleHint.toLowerCase())) ?? wsAgents[0];
        const [row] = await db.insert(tasks).values({
          id: tId,
          workspaceId,
          taskCode: `MV-${100 + wsTasks.length + i + 1}`,
          title: s.title,
          description: s.description,
          objective: s.objective || '',
          departmentId: departmentId || matched?.departmentId || null,
          assigneeId: matched?.id ?? null,
          managerId: managerId || null,
          priority: s.priority || 'medium',
          category: 'routine',
          status: 'assigned',
          dependencies: prevId ? [prevId] : [],
        }).returning();
        prevId = tId;
        created.push(row);
      }
      await writeAudit(workspaceId, req.user!.uid, 'AI Manager', 'task.breakdown', 'task', workspaceId, `Decomposed goal into ${created.length} linked subtasks.`);
      res.status(201).json({ subtasks: created });
    } catch (error) {
      handleDbError(res, error, 'POST /api/tasks/breakdown');
    }
  });

  // AI Meeting Minutes Generator
  app.post('/api/meetings/:id/generate-minutes', async (req: AuthRequest, res: Response) => {
    try {
      const mtgId = String(req.params.id);
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const activeProvider = await resolveWorkspaceProvider(workspaceId);
      const [mtg] = await db.select().from(meetings).where(and(eq(meetings.id, mtgId), eq(meetings.workspaceId, workspaceId)));
      if (!mtg) {
        res.status(404).json({ error: 'Meeting not found.' });
        return;
      }
      const gen = await generateProviderCompletion(
        activeProvider,
        'Generate concise, realistic executive meeting minutes with summary, concrete decisions, and action items based solely on the meeting title, objective, and agenda. Do not invent financial figures. Return strict JSON {"discussionSummary": "...", "decisions": ["..."], "actionItems": ["..."]}.',
        JSON.stringify({ title: mtg.title, objective: mtg.objective, agenda: mtg.agenda }),
        { jsonMode: true },
      );
      const parsed = JSON.parse(gen.text) as { discussionSummary: string; decisions: string[]; actionItems: string[] };
      const [updated] = await db.update(meetings).set({
        discussionSummary: parsed.discussionSummary,
        decisions: parsed.decisions || [],
        actionItems: parsed.actionItems || [],
        status: 'completed',
      }).where(eq(meetings.id, mtgId)).returning();
      res.json(updated);
    } catch (error) {
      handleDbError(res, error, 'POST /api/meetings/:id/generate-minutes');
    }
  });

  // AI Customer Support Ticket Triage & Draft Reply (Multi-Provider + RAG-grounded!)
  app.post('/api/tickets/:id/triage', async (req: AuthRequest, res: Response) => {
    try {
      const tktId = String(req.params.id);
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [tkt] = await db.select().from(tickets).where(and(eq(tickets.id, tktId), eq(tickets.workspaceId, workspaceId)));
      if (!tkt) {
        res.status(404).json({ error: 'Ticket not found.' });
        return;
      }
      const activeProvider = await resolveWorkspaceProvider(workspaceId);
      const ragRes = await runHybridRagSearch({ workspaceId, query: `${tkt.subject} ${tkt.description}`, mode: 'hybrid', topK: 3, providerId: activeProvider.id });
      const { contextText } = buildRagPromptContext(ragRes.ranked, 3000);
      const gen = await generateProviderCompletion(
        activeProvider,
        'Draft a polite, concise customer support reply for human review grounded in the provided knowledge snippets. Cite [KB-n] if applicable. Do not claim refunds, credits, or external changes were already issued.',
        `KNOWLEDGE:\n${contextText || '(No snippets)'}\n\nTicket ${tkt.code}: ${tkt.subject}\nDetails: ${tkt.description}`,
      );
      const [updated] = await db.update(tickets).set({
        status: 'in_progress',
        resolutionNote: gen.text,
      }).where(eq(tickets.id, tktId)).returning();
      res.json(updated);
    } catch (error) {
      handleDbError(res, error, 'POST /api/tickets/:id/triage');
    }
  });

  // ===========================================================================
  // Knowledge Base, Hybrid RAG, Open-Source AI (Ollama/vLLM/OpenAI-Compat) & Training Routes
  // ===========================================================================
  app.post('/api/knowledge/documents', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const title = String(b.title || '').trim();
      const summary = String(b.summary || '').trim();
      const content = String(b.content || summary).trim();
      if (!title || !content) {
        res.status(400).json({ error: 'Document title and content are required.' });
        return;
      }
      const docId = newId('kn');
      const tags = Array.isArray(b.tags)
        ? b.tags.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 12)
        : String(b.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 12);

      const [created] = await db
        .insert(knowledgeItems)
        .values({
          id: docId,
          workspaceId,
          title,
          scope: String(b.scope || 'Company Policies').trim(),
          category: String(b.category || 'policy').trim(),
          departmentIds: Array.isArray(b.departmentIds) ? b.departmentIds : [],
          summary: summary || content.slice(0, 220),
          content,
          tags,
          sourceType: String(b.sourceType || 'manual'),
          sourceRef: String(b.sourceRef || ''),
          version: 1,
          status: String(b.status || 'published'),
          authorId: req.user!.uid,
          embeddingStatus: 'pending',
        })
        .returning();

      const indexInfo = await indexKnowledgeDocument(workspaceId, docId, {
        providerId: b.providerId ? String(b.providerId) : undefined,
        skipEmbeddings: Boolean(b.skipEmbeddings),
      });
      await writeAudit(
        workspaceId,
        req.user!.uid,
        req.user!.name || req.user!.email || 'Owner',
        'knowledge.created',
        'knowledge',
        docId,
        `Indexed "${title}" into ${indexInfo.chunkCount} chunk(s) (${indexInfo.embeddingStatus}).`,
      );
      const [refreshed] = await db.select().from(knowledgeItems).where(eq(knowledgeItems.id, docId));
      res.status(201).json({ document: refreshed ?? created, ...indexInfo });
    } catch (error) {
      handleDbError(res, error, 'POST /api/knowledge/documents');
    }
  });

  app.patch('/api/knowledge/documents/:id', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      const docId = String(req.params.id);
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [existing] = await db
        .select()
        .from(knowledgeItems)
        .where(and(eq(knowledgeItems.id, docId), eq(knowledgeItems.workspaceId, workspaceId)));
      if (!existing) {
        res.status(404).json({ error: 'Knowledge document not found.' });
        return;
      }
      const patch: Record<string, unknown> = {
        updatedAt: new Date(),
        version: (existing.version || 1) + 1,
      };
      if (b.title !== undefined) patch.title = String(b.title).trim();
      if (b.scope !== undefined) patch.scope = String(b.scope).trim();
      if (b.category !== undefined) patch.category = String(b.category).trim();
      if (b.summary !== undefined) patch.summary = String(b.summary).trim();
      if (b.content !== undefined) patch.content = String(b.content).trim();
      if (b.status !== undefined) patch.status = String(b.status);
      if (b.tags !== undefined) {
        patch.tags = Array.isArray(b.tags)
          ? b.tags.map((t: unknown) => String(t).trim()).filter(Boolean)
          : String(b.tags).split(',').map((t) => t.trim()).filter(Boolean);
      }

      await db.update(knowledgeItems).set(patch).where(and(eq(knowledgeItems.id, docId), eq(knowledgeItems.workspaceId, workspaceId)));
      const indexInfo = await indexKnowledgeDocument(workspaceId, docId, {
        providerId: b.providerId ? String(b.providerId) : undefined,
        skipEmbeddings: Boolean(b.skipEmbeddings),
      });
      const [updated] = await db.select().from(knowledgeItems).where(eq(knowledgeItems.id, docId));
      res.json({ document: updated, ...indexInfo });
    } catch (error) {
      handleDbError(res, error, 'PATCH /api/knowledge/documents/:id');
    }
  });

  app.delete('/api/knowledge/documents/:id', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.query.workspaceId || '');
      const docId = String(req.params.id);
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      await db.delete(knowledgeItems).where(and(eq(knowledgeItems.id, docId), eq(knowledgeItems.workspaceId, workspaceId)));
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, 'DELETE /api/knowledge/documents/:id');
    }
  });

  app.post('/api/knowledge/documents/:id/reindex', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      const docId = String(req.params.id);
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const indexInfo = await indexKnowledgeDocument(workspaceId, docId, {
        providerId: b.providerId ? String(b.providerId) : undefined,
        skipEmbeddings: Boolean(b.skipEmbeddings),
      });
      res.json({ ok: true, ...indexInfo });
    } catch (error) {
      handleDbError(res, error, 'POST /api/knowledge/documents/:id/reindex');
    }
  });

  app.post('/api/knowledge/reindex-all', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const docs = await db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId));
      let totalChunks = 0;
      let hybridDocs = 0;
      for (const doc of docs) {
        const info = await indexKnowledgeDocument(workspaceId, doc.id, {
          providerId: b.providerId ? String(b.providerId) : undefined,
          skipEmbeddings: Boolean(b.skipEmbeddings),
        });
        totalChunks += info.chunkCount;
        if (info.embeddingStatus === 'indexed_hybrid') hybridDocs += 1;
      }
      await writeAudit(
        workspaceId,
        req.user!.uid,
        req.user!.name || req.user!.email || 'Owner',
        'knowledge.reindexed',
        'knowledge',
        workspaceId,
        `Reindexed ${docs.length} docs (${totalChunks} chunks; ${hybridDocs} with dense vectors).`,
      );
      res.json({ ok: true, documentsIndexed: docs.length, totalChunks, hybridDocs });
    } catch (error) {
      handleDbError(res, error, 'POST /api/knowledge/reindex-all');
    }
  });

  app.post('/api/knowledge/sync-sops', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [sopRows, existingDocs] = await Promise.all([
        db.select().from(sops).where(eq(sops.workspaceId, workspaceId)),
        db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId)),
      ]);
      const byRef = new Map(existingDocs.filter((d) => d.sourceRef).map((d) => [d.sourceRef, d]));
      let syncedCount = 0;
      for (const sop of sopRows) {
        const ref = `sop:${sop.id}`;
        const body = (sop.content || '').trim();
        const summary = body.split('\n').filter(Boolean).slice(0, 2).join(' · ').slice(0, 220) || sop.category;
        const md = `# ${sop.title}\nCategory: ${sop.category} · Version: ${sop.version}\n\n${body}`;
        const existing = byRef.get(ref);
        if (existing) {
          await db.update(knowledgeItems).set({
            title: `SOP: ${sop.title}`,
            summary,
            content: md,
            version: (existing.version || 1) + 1,
            updatedAt: new Date(),
          }).where(eq(knowledgeItems.id, existing.id));
          await indexKnowledgeDocument(workspaceId, existing.id, { skipEmbeddings: true });
        } else {
          const docId = newId('kn');
          await db.insert(knowledgeItems).values({
            id: docId,
            workspaceId,
            title: `SOP: ${sop.title}`,
            scope: 'Standard Operating Procedures',
            category: 'sop',
            summary,
            content: md,
            tags: ['sop', sop.category.toLowerCase()],
            sourceType: 'synced_sop',
            sourceRef: ref,
            version: 1,
            status: 'published',
            authorId: req.user!.uid,
          });
          await indexKnowledgeDocument(workspaceId, docId, { skipEmbeddings: true });
        }
        syncedCount += 1;
      }
      res.json({ ok: true, syncedCount });
    } catch (error) {
      handleDbError(res, error, 'POST /api/knowledge/sync-sops');
    }
  });

  app.get('/api/knowledge/chunks', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.query.workspaceId || '');
      const documentId = req.query.documentId ? String(req.query.documentId) : '';
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const rows = documentId
        ? await db.select().from(knowledgeChunks).where(and(eq(knowledgeChunks.workspaceId, workspaceId), eq(knowledgeChunks.documentId, documentId))).orderBy(knowledgeChunks.chunkIndex)
        : await db.select().from(knowledgeChunks).where(eq(knowledgeChunks.workspaceId, workspaceId)).orderBy(knowledgeChunks.documentId, knowledgeChunks.chunkIndex);
      res.json({
        chunks: rows.map((c) => ({
          id: c.id,
          workspaceId: c.workspaceId,
          documentId: c.documentId,
          chunkIndex: c.chunkIndex,
          heading: c.heading,
          content: c.content,
          scope: c.scope,
          tokenCount: c.tokenCount,
          contentHash: c.contentHash,
          hasEmbedding: Array.isArray(c.embeddingJson) && c.embeddingJson.length > 0,
          embeddingModel: c.embeddingModel,
          createdAt: c.createdAt,
        })),
      });
    } catch (error) {
      handleDbError(res, error, 'GET /api/knowledge/chunks');
    }
  });

  app.post('/api/rag/search', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      const query = String(b.query || '').trim();
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (!query) {
        res.status(400).json({ error: 'Search query is required.' });
        return;
      }
      const mode = (['hybrid', 'vector', 'bm25'].includes(String(b.mode)) ? String(b.mode) : 'hybrid') as RetrievalMode;
      const result = await runHybridRagSearch({
        workspaceId,
        query,
        mode,
        topK: Number(b.topK || 6),
        allowedScopes: Array.isArray(b.allowedScopes) && b.allowedScopes.length ? b.allowedScopes : undefined,
        providerId: b.providerId ? String(b.providerId) : undefined,
      });
      res.json({
        query,
        mode,
        usedDenseEmbedding: result.usedDenseEmbedding,
        embeddingModel: result.embeddingModel,
        latencyMs: result.latencyMs,
        results: result.ranked.map((r) => ({
          citationId: r.citationId,
          chunkId: r.chunk.id,
          documentId: r.chunk.documentId,
          documentTitle: r.chunk.documentTitle,
          heading: r.chunk.heading,
          scope: r.chunk.scope,
          content: r.chunk.content,
          tokenCount: r.chunk.tokenCount,
          bm25Score: r.bm25Score,
          vectorScore: r.vectorScore,
          rrfScore: r.rrfScore,
          finalScore: r.finalScore,
        })),
      });
    } catch (error) {
      handleDbError(res, error, 'POST /api/rag/search');
    }
  });

  app.post('/api/rag/ask', async (req: AuthRequest, res: Response) => {
    const start = Date.now();
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      const query = String(b.query || '').trim();
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (!query) {
        res.status(400).json({ error: 'Question is required.' });
        return;
      }
      const mode = (['hybrid', 'vector', 'bm25'].includes(String(b.mode)) ? String(b.mode) : 'hybrid') as RetrievalMode;
      const provider = await resolveWorkspaceProvider(workspaceId, b.providerId ? String(b.providerId) : undefined);
      const searchRes = await runHybridRagSearch({
        workspaceId,
        query,
        mode,
        topK: Number(b.topK || 6),
        allowedScopes: Array.isArray(b.allowedScopes) && b.allowedScopes.length ? b.allowedScopes : undefined,
        providerId: provider.id,
      });
      const { contextText, usedCitations } = buildRagPromptContext(searchRes.ranked, 8000);
      const systemInstruction =
        'You are the MULTIVERSE ADVANCE Knowledge & RAG Engine. Answer accurately using ONLY the retrieved knowledge snippets below. Cite sources inline as [KB-1], [KB-2], etc. If the provided snippets do not contain the answer, clearly state what is missing instead of inventing facts.';
      const userPrompt = usedCitations.length
        ? `RETRIEVED COMPANY KNOWLEDGE:\n${contextText}\n\nUSER QUESTION:\n${query}`
        : `No knowledge base snippets matched.\n\nUSER QUESTION:\n${query}`;

      try {
        const gen = await generateProviderCompletion(provider, systemInstruction, userPrompt, {
          modelOverride: b.model ? String(b.model) : undefined,
        });
        const totalMs = Date.now() - start;
        const [logRow] = await db
          .insert(ragQueryLogs)
          .values({
            id: newId('rag'),
            workspaceId,
            query,
            providerId: provider.id,
            providerName: provider.name,
            model: gen.model,
            retrievalMode: searchRes.usedDenseEmbedding ? mode : 'bm25',
            chunksRetrieved: usedCitations.length,
            citedDocIds: Array.from(new Set(usedCitations.map((c) => c.chunk.documentId))),
            topScore: usedCitations[0]?.finalScore ?? null,
            answer: gen.text,
            latencyMs: totalMs,
            status: 'succeeded',
          })
          .returning();

        res.json({
          logId: logRow.id,
          answer: gen.text,
          providerName: provider.name,
          model: gen.model,
          retrievalMode: searchRes.usedDenseEmbedding ? mode : 'bm25',
          retrievalLatencyMs: searchRes.latencyMs,
          generationLatencyMs: gen.latencyMs,
          totalLatencyMs: totalMs,
          usedDenseEmbedding: searchRes.usedDenseEmbedding,
          citations: usedCitations.map((r) => ({
            citationId: r.citationId,
            chunkId: r.chunk.id,
            documentId: r.chunk.documentId,
            documentTitle: r.chunk.documentTitle,
            heading: r.chunk.heading,
            scope: r.chunk.scope,
            content: r.chunk.content,
            bm25Score: r.bm25Score,
            vectorScore: r.vectorScore,
            finalScore: r.finalScore,
          })),
        });
      } catch (genErr) {
        const msg = genErr instanceof Error ? genErr.message : 'Generation failed';
        await db.insert(ragQueryLogs).values({
          id: newId('rag'),
          workspaceId,
          query,
          providerId: provider.id,
          providerName: provider.name,
          model: provider.chatModel,
          retrievalMode: searchRes.usedDenseEmbedding ? mode : 'bm25',
          chunksRetrieved: usedCitations.length,
          citedDocIds: Array.from(new Set(usedCitations.map((c) => c.chunk.documentId))),
          topScore: usedCitations[0]?.finalScore ?? null,
          answer: '',
          latencyMs: Date.now() - start,
          status: 'failed',
          errorMessage: msg,
        });
        res.status(502).json({ error: msg });
      }
    } catch (error) {
      handleDbError(res, error, 'POST /api/rag/ask');
    }
  });

  app.post('/api/rag/logs/:id/feedback', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      const logId = String(req.params.id);
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const feedback = b.feedback === 'helpful' ? 'helpful' : 'needs_work';
      const [log] = await db
        .update(ragQueryLogs)
        .set({ feedback })
        .where(and(eq(ragQueryLogs.id, logId), eq(ragQueryLogs.workspaceId, workspaceId)))
        .returning();
      if (!log) {
        res.status(404).json({ error: 'RAG log not found.' });
        return;
      }
      let promotedExample = null;
      if (b.promoteToTraining && log.answer.trim()) {
        const [ex] = await db
          .insert(trainingExamples)
          .values({
            id: newId('trn'),
            workspaceId,
            sourceDocId: log.citedDocIds[0] || null,
            question: log.query,
            idealAnswer: log.answer,
            category: 'rag_promoted',
            difficulty: 'medium',
            tags: ['rag', 'verified'],
            status: 'approved',
          })
          .returning();
        promotedExample = ex;
      }
      res.json({ ok: true, log, promotedExample });
    } catch (error) {
      handleDbError(res, error, 'POST /api/rag/logs/:id/feedback');
    }
  });

  // Multi-Provider Open-Source AI Registry (Gemini, Ollama, vLLM, LM Studio, LocalAI, Groq, Together, OpenRouter)
  app.post('/api/ai-providers', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const name = String(b.name || '').trim();
      const providerType = String(b.providerType || 'ollama').trim();
      const rawUrl = String(b.baseUrl || 'env:OLLAMA_BASE_URL').trim();
      if (!name) {
        res.status(400).json({ error: 'Provider name is required.' });
        return;
      }
      if (providerType !== 'gemini') {
        const check = validateExternalAiEndpoint(rawUrl);
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
      }
      const apiKeyEnvVar = String(b.apiKeyEnvVar || '').trim();
      if (apiKeyEnvVar && !/^[A-Z][A-Z0-9_]{1,64}$/.test(apiKeyEnvVar)) {
        res.status(400).json({ error: 'API key env var must be an uppercase env variable name (e.g. OPENAI_COMPAT_API_KEY), never a raw key.' });
        return;
      }
      if (b.isDefault) {
        await db.update(aiProviders).set({ isDefault: false }).where(eq(aiProviders.workspaceId, workspaceId));
      }
      const [created] = await db
        .insert(aiProviders)
        .values({
          id: newId('aip'),
          workspaceId,
          name,
          providerType,
          baseUrl: providerType === 'gemini' ? 'server:GEMINI_API_KEY' : rawUrl,
          chatModel: String(b.chatModel || 'llama3.2').trim(),
          embeddingModel: String(b.embeddingModel || 'nomic-embed-text').trim(),
          apiKeyEnvVar,
          contextWindow: Math.max(2048, Number(b.contextWindow || 8192)),
          isDefault: Boolean(b.isDefault),
          status: isProviderEnvConfigured({ providerType, baseUrl: rawUrl, apiKeyEnvVar }) ? 'configured' : 'not_connected',
          notes: String(b.notes || '').trim(),
        })
        .returning();
      res.status(201).json({ ...created, envConfigured: isProviderEnvConfigured(created) });
    } catch (error) {
      handleDbError(res, error, 'POST /api/ai-providers');
    }
  });

  app.patch('/api/ai-providers/:id', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      const id = String(req.params.id);
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [existing] = await db.select().from(aiProviders).where(and(eq(aiProviders.id, id), eq(aiProviders.workspaceId, workspaceId)));
      if (!existing) {
        res.status(404).json({ error: 'AI provider not found.' });
        return;
      }
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      if (b.name !== undefined) patch.name = String(b.name).trim();
      if (b.chatModel !== undefined) patch.chatModel = String(b.chatModel).trim();
      if (b.embeddingModel !== undefined) patch.embeddingModel = String(b.embeddingModel).trim();
      if (b.contextWindow !== undefined) patch.contextWindow = Math.max(2048, Number(b.contextWindow));
      if (b.notes !== undefined) patch.notes = String(b.notes).trim();
      if (b.baseUrl !== undefined && existing.providerType !== 'gemini') {
        const check = validateExternalAiEndpoint(String(b.baseUrl));
        if (!check.ok) {
          res.status(400).json({ error: check.error });
          return;
        }
        patch.baseUrl = check.normalizedUrl;
      }
      if (b.apiKeyEnvVar !== undefined) {
        const envName = String(b.apiKeyEnvVar).trim();
        if (envName && !/^[A-Z][A-Z0-9_]{1,64}$/.test(envName)) {
          res.status(400).json({ error: 'Invalid env variable identifier.' });
          return;
        }
        patch.apiKeyEnvVar = envName;
      }
      if (b.isDefault === true) {
        await db.update(aiProviders).set({ isDefault: false }).where(eq(aiProviders.workspaceId, workspaceId));
        patch.isDefault = true;
      }
      const [updated] = await db.update(aiProviders).set(patch).where(and(eq(aiProviders.id, id), eq(aiProviders.workspaceId, workspaceId))).returning();
      res.json({ ...updated, envConfigured: isProviderEnvConfigured(updated) });
    } catch (error) {
      handleDbError(res, error, 'PATCH /api/ai-providers/:id');
    }
  });

  app.delete('/api/ai-providers/:id', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.query.workspaceId || '');
      const id = String(req.params.id);
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      await db.delete(aiProviders).where(and(eq(aiProviders.id, id), eq(aiProviders.workspaceId, workspaceId)));
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, 'DELETE /api/ai-providers/:id');
    }
  });

  app.post('/api/ai-providers/:id/test', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.body?.workspaceId || '');
      const id = String(req.params.id);
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [provider] = await db.select().from(aiProviders).where(and(eq(aiProviders.id, id), eq(aiProviders.workspaceId, workspaceId)));
      if (!provider) {
        res.status(404).json({ error: 'AI provider not found.' });
        return;
      }
      const result = await testProviderConnection(provider);
      await db.update(aiProviders).set({
        status: result.status,
        lastLatencyMs: result.latencyMs,
        discoveredModels: result.discoveredModels,
        lastCheckedAt: new Date(),
      }).where(eq(aiProviders.id, id));
      res.json(result);
    } catch (error) {
      handleDbError(res, error, 'POST /api/ai-providers/:id/test');
    }
  });

  // Training, Evaluation, Dataset JSONL Export & Ollama Modelfile Export
  app.post('/api/training/examples', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const question = String(b.question || '').trim();
      const idealAnswer = String(b.idealAnswer || '').trim();
      if (!question || !idealAnswer) {
        res.status(400).json({ error: 'Question and ideal answer are required.' });
        return;
      }
      const [created] = await db
        .insert(trainingExamples)
        .values({
          id: newId('trn'),
          workspaceId,
          departmentId: b.departmentId || null,
          agentId: b.agentId || null,
          sourceDocId: b.sourceDocId || null,
          question,
          idealAnswer,
          contextSnippet: String(b.contextSnippet || '').trim(),
          category: String(b.category || 'general').trim(),
          difficulty: String(b.difficulty || 'medium').trim(),
          tags: Array.isArray(b.tags) ? b.tags : [],
          status: String(b.status || 'approved'),
        })
        .returning();
      res.status(201).json(created);
    } catch (error) {
      handleDbError(res, error, 'POST /api/training/examples');
    }
  });

  app.patch('/api/training/examples/:id', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      const id = String(req.params.id);
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const patch: Record<string, unknown> = {};
      if (b.question !== undefined) patch.question = String(b.question).trim();
      if (b.idealAnswer !== undefined) patch.idealAnswer = String(b.idealAnswer).trim();
      if (b.category !== undefined) patch.category = String(b.category).trim();
      if (b.difficulty !== undefined) patch.difficulty = String(b.difficulty).trim();
      if (b.status !== undefined) patch.status = String(b.status).trim();
      const [updated] = await db.update(trainingExamples).set(patch).where(and(eq(trainingExamples.id, id), eq(trainingExamples.workspaceId, workspaceId))).returning();
      if (!updated) {
        res.status(404).json({ error: 'Training example not found.' });
        return;
      }
      res.json(updated);
    } catch (error) {
      handleDbError(res, error, 'PATCH /api/training/examples/:id');
    }
  });

  app.delete('/api/training/examples/:id', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.query.workspaceId || '');
      const id = String(req.params.id);
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      await db.delete(trainingExamples).where(and(eq(trainingExamples.id, id), eq(trainingExamples.workspaceId, workspaceId)));
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, 'DELETE /api/training/examples/:id');
    }
  });

  app.post('/api/training/generate-from-doc', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      const documentId = String(b.documentId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [doc] = await db.select().from(knowledgeItems).where(and(eq(knowledgeItems.id, documentId), eq(knowledgeItems.workspaceId, workspaceId)));
      if (!doc) {
        res.status(404).json({ error: 'Knowledge document not found.' });
        return;
      }
      const provider = await resolveWorkspaceProvider(workspaceId, b.providerId ? String(b.providerId) : undefined);
      const count = Math.min(8, Math.max(2, Number(b.count || 4)));
      const gen = await generateProviderCompletion(
        provider,
        'Generate high-quality, factual Q&A training and evaluation pairs strictly grounded in the provided document. Return JSON object {"pairs": [{"question": "...", "idealAnswer": "...", "difficulty": "easy|medium|hard"}]}. Include [KB-1] inline in each idealAnswer.',
        `DOCUMENT TITLE: ${doc.title}\nSCOPE: ${doc.scope}\nCONTENT:\n${(doc.content || doc.summary).slice(0, 7000)}\n\nGenerate ${count} diverse pairs.`,
        { jsonMode: true },
      );
      const parsed = JSON.parse(gen.text) as { pairs?: Array<{ question?: string; idealAnswer?: string; difficulty?: string }> };
      const inserted = [];
      for (const p of (parsed.pairs || []).slice(0, count)) {
        if (!p.question || !p.idealAnswer) continue;
        const [row] = await db.insert(trainingExamples).values({
          id: newId('trn'),
          workspaceId,
          sourceDocId: doc.id,
          question: String(p.question).trim(),
          idealAnswer: String(p.idealAnswer).trim(),
          contextSnippet: (doc.content || doc.summary).slice(0, 400),
          category: doc.category || 'general',
          difficulty: String(p.difficulty || 'medium'),
          tags: ['auto_generated', doc.category || 'policy'],
          status: 'pending_review',
        }).returning();
        inserted.push(row);
      }
      res.status(201).json({ count: inserted.length, model: gen.model, examples: inserted });
    } catch (error) {
      handleDbError(res, error, 'POST /api/training/generate-from-doc');
    }
  });

  app.post('/api/training/evaluate', async (req: AuthRequest, res: Response) => {
    try {
      const b = req.body || {};
      const workspaceId = String(b.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const provider = await resolveWorkspaceProvider(workspaceId, b.providerId ? String(b.providerId) : undefined);
      const allEx = await db.select().from(trainingExamples).where(and(eq(trainingExamples.workspaceId, workspaceId), eq(trainingExamples.status, 'approved')));
      const sample = allEx.slice(0, Math.min(6, Math.max(1, Number(b.limit || 5))));
      if (sample.length === 0) {
        res.status(400).json({ error: 'No approved training examples to evaluate.' });
        return;
      }

      const results = [];
      let totalScore = 0;
      let passedCount = 0;
      for (const ex of sample) {
        const searchRes = await runHybridRagSearch({ workspaceId, query: ex.question, mode: 'hybrid', topK: 4, providerId: provider.id });
        const { contextText } = buildRagPromptContext(searchRes.ranked, 4500);
        const gen = await generateProviderCompletion(
          provider,
          'Answer accurately using ONLY the provided knowledge snippets. Cite inline as [KB-1], [KB-2], etc.',
          `KNOWLEDGE:\n${contextText || '(No snippets found)'}\n\nQUESTION: ${ex.question}`,
        );
        const evalScore = evaluateRagAnswer(ex.idealAnswer, gen.text);
        await db.update(trainingExamples).set({
          lastEvalScore: evalScore.scorePct,
          lastEvalModel: gen.model,
          lastEvalOutput: gen.text.slice(0, 1200),
          lastEvalAt: new Date(),
        }).where(eq(trainingExamples.id, ex.id));
        totalScore += evalScore.scorePct;
        if (evalScore.passed) passedCount += 1;
        results.push({ id: ex.id, question: ex.question, ...evalScore, model: gen.model, answerPreview: gen.text.slice(0, 260) });
      }
      res.json({
        evaluatedCount: results.length,
        avgScorePct: Math.round(totalScore / results.length),
        passRatePct: Math.round((passedCount / results.length) * 100),
        providerName: provider.name,
        results,
      });
    } catch (error) {
      handleDbError(res, error, 'POST /api/training/evaluate');
    }
  });

  app.get('/api/training/export', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.query.workspaceId || '');
      const fmt = (['chatml', 'alpaca', 'openai'].includes(String(req.query.format)) ? String(req.query.format) : 'chatml') as 'chatml' | 'alpaca' | 'openai';
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const rows = await db.select().from(trainingExamples).where(and(eq(trainingExamples.workspaceId, workspaceId), eq(trainingExamples.status, 'approved')));
      const jsonl = formatTrainingDatasetJsonl(
        rows.map((r) => ({ question: r.question, idealAnswer: r.idealAnswer, contextSnippet: r.contextSnippet, category: r.category })),
        fmt,
      );
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="multiverse-training-${fmt}.jsonl"`);
      res.send(jsonl);
    } catch (error) {
      handleDbError(res, error, 'GET /api/training/export');
    }
  });

  app.get('/api/training/modelfile', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.query.workspaceId || '');
      const agentId = String(req.query.agentId || '');
      const baseModel = String(req.query.baseModel || 'llama3.2');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [agent] = agentId
        ? await db.select().from(aiAgents).where(and(eq(aiAgents.id, agentId), eq(aiAgents.workspaceId, workspaceId)))
        : [null];
      const docs = await db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId));
      const scopedDocs = agent && agent.knowledgeScopes.length
        ? docs.filter((d) => agent.knowledgeScopes.includes(d.scope))
        : docs;
      const modelfile = buildOllamaModelfile({
        baseModel,
        agentName: agent?.name || 'MULTIVERSE Assistant',
        role: agent?.role || 'Company Operations Specialist',
        instructions: agent?.instructions || 'Be precise, structured, and honest. Ground every response in company policy.',
        knowledgeRules: scopedDocs.slice(0, 10).map((d) => `${d.title}: ${d.summary}`),
      });
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="Modelfile-${(agent?.employeeCode || 'BOS').toLowerCase()}"`);
      res.send(modelfile);
    } catch (error) {
      handleDbError(res, error, 'GET /api/training/modelfile');
    }
  });

  // Task SHA-256 Output Integrity Verification
  app.post('/api/tasks/:id/verify', async (req: AuthRequest, res: Response) => {
    try {
      const taskId = String(req.params.id);
      const workspaceId = String(req.body?.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.workspaceId, workspaceId)));
      if (!task) {
        res.status(404).json({ error: 'Task not found.' });
        return;
      }
      if (!task.output || !task.assigneeId || !task.verificationHash) {
        res.status(400).json({ error: 'Task does not have a verifiable AI output yet.' });
        return;
      }
      const recomputed = sha256Short(`${taskId}:${task.assigneeId}:${task.output}`);
      res.json({
        verified: recomputed === task.verificationHash,
        storedHash: task.verificationHash,
        recomputedHash: recomputed,
      });
    } catch (error) {
      handleDbError(res, error, 'POST /api/tasks/:id/verify');
    }
  });

  // Audit Log Compliance CSV Export
  app.get('/api/audit-logs/export', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.query.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const rows = await db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.workspaceId, workspaceId))
        .orderBy(desc(auditLogs.createdAt))
        .limit(1000);
      const esc = (v: unknown) => {
        const s = String(v ?? '');
        return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const csv = [
        'timestamp,actor,action,entity_type,entity_id,details',
        ...rows.map((r) =>
          [r.createdAt.toISOString(), r.actorName, r.action, r.entityType, r.entityId, r.details].map(esc).join(','),
        ),
      ].join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="multiverse-audit-logs.csv"');
      res.send(csv);
    } catch (error) {
      handleDbError(res, error, 'GET /api/audit-logs/export');
    }
  });

  // Protected SaaS Customer Workspace Delete (HQ internal_company cannot be deleted)
  app.delete('/api/workspaces/:id', async (req: AuthRequest, res: Response) => {
    try {
      const wsId = String(req.params.id);
      const ws = await verifyWorkspaceAccess(wsId, req.user!.uid);
      if (!ws) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (ws.type === 'internal_company') {
        res.status(400).json({ error: 'The primary HQ internal company workspace cannot be deleted.' });
        return;
      }
      // A plan must not go on charging for a business that is gone.
      await endPaidPlans(await db.select().from(workspaceSubscriptions).where(eq(workspaceSubscriptions.workspaceId, wsId)));
      await db.delete(workspaces).where(and(eq(workspaces.id, wsId), eq(workspaces.ownerUid, req.user!.uid)));
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, 'DELETE /api/workspaces/:id');
    }
  });

  // Live Business Intelligence & Anomaly Scan (parallelized PostgreSQL analysis)
  app.get('/api/intelligence/brief', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.query.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [accRows, jeRows, invRows, bdgRows, agentRows, taskRows, execRows, aprRows, tktRows, knRows, ragRows, trRows, wfRows] = await Promise.all([
        db.select().from(accounts).where(eq(accounts.workspaceId, workspaceId)),
        db.select().from(journalEntries).where(eq(journalEntries.workspaceId, workspaceId)),
        db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId)),
        db.select().from(budgets).where(eq(budgets.workspaceId, workspaceId)),
        db.select().from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId)),
        db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId)),
        db.select().from(taskExecutions).where(eq(taskExecutions.workspaceId, workspaceId)),
        db.select().from(approvals).where(eq(approvals.workspaceId, workspaceId)),
        db.select().from(tickets).where(eq(tickets.workspaceId, workspaceId)),
        db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId)),
        db.select().from(ragQueryLogs).where(eq(ragQueryLogs.workspaceId, workspaceId)),
        db.select().from(trainingExamples).where(eq(trainingExamples.workspaceId, workspaceId)),
        db.select().from(workflows).where(eq(workflows.workspaceId, workspaceId)),
      ]);
      const report = analyzeWorkspaceIntelligence({
        accounts: accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
        journalEntries: jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
        invoices: invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
        budgets: bdgRows.map((b) => ({ ...b, createdAt: b.createdAt.toISOString() })),
        agents: agentRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
        tasks: taskRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), completedAt: t.completedAt?.toISOString() ?? null })),
        taskExecutions: execRows.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
        approvals: aprRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString(), decidedAt: a.decidedAt?.toISOString() ?? null })),
        tickets: tktRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString() })),
        knowledgeItems: knRows.map((k) => ({ ...k, updatedAt: k.updatedAt.toISOString(), lastIndexedAt: k.lastIndexedAt?.toISOString() ?? null })),
        ragQueryLogs: ragRows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
        trainingExamples: trRows.map((t) => ({ ...t, lastEvalAt: t.lastEvalAt?.toISOString() ?? null, createdAt: t.createdAt.toISOString() })),
        workflows: wfRows.map((w) => ({ ...w, updatedAt: w.updatedAt.toISOString() })),
      });
      res.json(report);
    } catch (error) {
      handleDbError(res, error, 'GET /api/intelligence/brief');
    }
  });

  // AI Executive Briefing (multi-provider synthesis grounded on actual intelligence metrics)
  app.post('/api/intelligence/briefing', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const provider = await resolveWorkspaceProvider(workspaceId);
      if (!provider) {
        res.status(503).json({ error: 'No AI provider is configured.' });
        return;
      }
      const [accRows, jeRows, invRows, bdgRows, agentRows, taskRows, execRows, aprRows, tktRows, knRows, ragRows, trRows] = await Promise.all([
        db.select().from(accounts).where(eq(accounts.workspaceId, workspaceId)),
        db.select().from(journalEntries).where(eq(journalEntries.workspaceId, workspaceId)),
        db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId)),
        db.select().from(budgets).where(eq(budgets.workspaceId, workspaceId)),
        db.select().from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId)),
        db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId)),
        db.select().from(taskExecutions).where(eq(taskExecutions.workspaceId, workspaceId)),
        db.select().from(approvals).where(eq(approvals.workspaceId, workspaceId)),
        db.select().from(tickets).where(eq(tickets.workspaceId, workspaceId)),
        db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId)),
        db.select().from(ragQueryLogs).where(eq(ragQueryLogs.workspaceId, workspaceId)),
        db.select().from(trainingExamples).where(eq(trainingExamples.workspaceId, workspaceId)),
      ]);
      const report = analyzeWorkspaceIntelligence({
        accounts: accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
        journalEntries: jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
        invoices: invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
        budgets: bdgRows.map((b) => ({ ...b, createdAt: b.createdAt.toISOString() })),
        agents: agentRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
        tasks: taskRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), completedAt: t.completedAt?.toISOString() ?? null })),
        taskExecutions: execRows.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
        approvals: aprRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString(), decidedAt: a.decidedAt?.toISOString() ?? null })),
        tickets: tktRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString() })),
        knowledgeItems: knRows.map((k) => ({ ...k, updatedAt: k.updatedAt.toISOString(), lastIndexedAt: k.lastIndexedAt?.toISOString() ?? null })),
        ragQueryLogs: ragRows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
        trainingExamples: trRows.map((t) => ({ ...t, lastEvalAt: t.lastEvalAt?.toISOString() ?? null, createdAt: t.createdAt.toISOString() })),
      });
      const completion = await generateProviderCompletion(
        provider,
        'You are the Executive Chief of Staff AI for MULTIVERSE ADVANCE. Write a concise, sharp, strictly evidence-based executive briefing (max 200 words) with: 1) Overall Health Pulse, 2) Top 3 Immediate Priorities, 3) Recommended Owner Action. Never invent numbers not present in the JSON.',
        JSON.stringify(report),
      );
      await writeAudit(workspaceId, req.user!.uid, 'Intelligence Engine', 'intelligence.briefing', 'workspace', workspaceId, `Generated briefing via ${completion.providerName} (${completion.model})`);
      res.json({
        briefing: completion.text,
        provider: `${completion.providerName} · ${completion.model}`,
        latencyMs: completion.latencyMs,
        report,
      });
    } catch (error) {
      handleDbError(res, error, 'POST /api/intelligence/briefing');
    }
  });

  // Server-Side Workspace Security Posture Check
  app.post('/api/security/audit-check', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [provRows, aprRows, taskRows, audRows] = await Promise.all([
        db.select().from(aiProviders).where(eq(aiProviders.workspaceId, workspaceId)),
        db.select().from(approvals).where(eq(approvals.workspaceId, workspaceId)),
        db.select({ status: tasks.status, verificationHash: tasks.verificationHash }).from(tasks).where(eq(tasks.workspaceId, workspaceId)),
        db.select({ id: auditLogs.id }).from(auditLogs).where(eq(auditLogs.workspaceId, workspaceId)),
      ]);
      const report = computeSecurityPosture({
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        aiProviders: provRows,
        approvals: aprRows,
        tasks: taskRows,
        auditLogs: audRows,
        authEnforced: true,
        rateLimiterActive: true,
        securityHeadersActive: true,
      });
      res.json(report);
    } catch (error) {
      handleDbError(res, error, 'POST /api/security/audit-check');
    }
  });

  // AI Social Post Generator (Multi-Provider + Brand + RAG-grounded)
  app.post('/api/social/generate-post', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, platform, topic, scheduledFor } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      if (!topic || typeof topic !== 'string' || !topic.trim()) {
        res.status(400).json({ error: 'Topic is required.' });
        return;
      }
      const provider = await resolveWorkspaceProvider(workspaceId);
      if (!provider) {
        res.status(503).json({ error: 'No AI provider is configured.' });
        return;
      }
      const [brandRows, socialRows] = await Promise.all([
        db.select().from(brands).where(eq(brands.workspaceId, workspaceId)),
        db.select().from(socialAccounts).where(eq(socialAccounts.workspaceId, workspaceId)),
      ]);
      const ragRes = await runHybridRagSearch({
        workspaceId,
        query: `${platform || ''} ${topic}`.trim(),
        mode: 'hybrid',
        topK: 3,
        providerId: provider.id,
      }).catch(() => ({ ranked: [] }));
      const brand = brandRows[0];
      const ragBlock = ragRes.ranked.length
        ? `\nKnowledge Base Context:\n${ragRes.ranked.map((r) => `[${r.citationId}] ${r.chunk.documentTitle}: ${r.chunk.content.slice(0, 260)}`).join('\n')}`
        : '';
      const completion = await generateProviderCompletion(
        provider,
        `You are a senior social media strategist for ${brand?.name || 'MULTIVERSE ADVANCE'}. Tone: ${brand?.toneOfVoice || 'Clear, authoritative, practical'}. Return JSON strictly: {"caption": string, "hashtags": string}. Zero fabricated stats or unverified claims.${ragBlock}`,
        `Platform: ${String(platform || 'LinkedIn')}\nTopic: ${topic.trim().slice(0, 500)}`,
        { jsonMode: true },
      );
      let caption = completion.text;
      let hashtags = '#AIBOS #Operations';
      try {
        const parsed = JSON.parse(completion.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()) as { caption?: string; hashtags?: string };
        if (parsed.caption) caption = parsed.caption;
        if (parsed.hashtags) hashtags = parsed.hashtags;
      } catch {
        // Keep raw completion text if provider did not emit strict JSON
      }
      const handle = socialRows.find((s) => s.platform === platform)?.handle || '@multiverse_advance';
      const [post] = await db
        .insert(posts)
        .values({
          id: newId('pst'),
          workspaceId,
          platform: String(platform || 'LinkedIn'),
          handle,
          caption: caption.trim(),
          hashtags: hashtags.trim(),
          scheduledFor: String(scheduledFor || '2027-01-10'),
          status: 'draft',
          publishMode: 'manual_draft',
        })
        .returning();
      await writeAudit(workspaceId, req.user!.uid, 'Social AI Writer', 'social.ai_draft', 'post', post.id, `Drafted ${post.platform} post via ${completion.model}`);
      res.status(201).json({ post, provider: `${completion.providerName} · ${completion.model}`, latencyMs: completion.latencyMs });
    } catch (error) {
      handleDbError(res, error, 'POST /api/social/generate-post');
    }
  });

  // CRM Client Account Intelligence Brief
  app.post('/api/clients/:id/ai-brief', async (req: AuthRequest, res: Response) => {
    try {
      const clientId = String(req.params.id);
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [client] = await db.select().from(clients).where(and(eq(clients.id, clientId), eq(clients.workspaceId, workspaceId)));
      if (!client) {
        res.status(404).json({ error: 'Client not found.' });
        return;
      }
      const provider = await resolveWorkspaceProvider(workspaceId);
      if (!provider) {
        res.status(503).json({ error: 'No AI provider is configured.' });
        return;
      }
      const [invRows, oppRows, tktRows, tskRows] = await Promise.all([
        db.select().from(invoices).where(and(eq(invoices.workspaceId, workspaceId), eq(invoices.clientId, clientId))),
        db.select().from(opportunities).where(and(eq(opportunities.workspaceId, workspaceId), eq(opportunities.clientId, clientId))),
        db.select().from(tickets).where(and(eq(tickets.workspaceId, workspaceId), eq(tickets.clientId, clientId))),
        db.select().from(tasks).where(and(eq(tasks.workspaceId, workspaceId), eq(tasks.clientId, clientId))),
      ]);
      const ragRes = await runHybridRagSearch({
        workspaceId,
        query: `${client.name} ${client.industry} retention onboarding`.trim(),
        mode: 'hybrid',
        topK: 2,
        providerId: provider.id,
      }).catch(() => ({ ranked: [] }));
      const completion = await generateProviderCompletion(
        provider,
        `You are an Enterprise Account Intelligence Advisor. Analyze ONLY the supplied real CRM/invoice/ticket/task records (never invent metrics). Produce a crisp brief with: 1) Health Signal, 2) Retention/Billing Risk, 3) Next Best Action (under 180 words).${ragRes.ranked.length ? `\nKB Context:\n${ragRes.ranked.map((r) => `[${r.citationId}] ${r.chunk.documentTitle}: ${r.chunk.content.slice(0, 220)}`).join('\n')}` : ''}`,
        JSON.stringify({
          client: { name: client.name, industry: client.industry, tier: client.tier, status: client.status, monthlyValueUsd: client.monthlyValueUsd, onboardingStep: client.onboardingStep, pipelineStage: client.pipelineStage },
          invoices: invRows.map((i) => ({ number: i.number, amountUsd: i.amountUsd, status: i.status, dueDate: i.dueDate })),
          opportunities: oppRows.map((o) => ({ title: o.title, valueUsd: o.valueUsd, stage: o.stage, probabilityPct: o.probabilityPct })),
          tickets: tktRows.map((t) => ({ code: t.code, subject: t.subject, priority: t.priority, status: t.status })),
          tasks: tskRows.map((t) => ({ code: t.taskCode, title: t.title, status: t.status })),
        }),
      );
      res.json({ brief: completion.text, provider: `${completion.providerName} · ${completion.model}`, latencyMs: completion.latencyMs });
    } catch (error) {
      handleDbError(res, error, 'POST /api/clients/:id/ai-brief');
    }
  });

  // AI SEO Keyword Strategist
  app.post('/api/seo/:id/analyze', async (req: AuthRequest, res: Response) => {
    try {
      const seoId = String(req.params.id);
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [item] = await db.select().from(seoItems).where(and(eq(seoItems.id, seoId), eq(seoItems.workspaceId, workspaceId)));
      if (!item) {
        res.status(404).json({ error: 'SEO item not found.' });
        return;
      }
      const provider = await resolveWorkspaceProvider(workspaceId);
      if (!provider) {
        res.status(503).json({ error: 'No AI provider is configured.' });
        return;
      }
      const ragRes = await runHybridRagSearch({
        workspaceId,
        query: item.keyword,
        mode: 'hybrid',
        topK: 2,
        providerId: provider.id,
      }).catch(() => ({ ranked: [] }));
      const completion = await generateProviderCompletion(
        provider,
        `You are a Technical & Content SEO Strategist. Return strictly raw JSON: {"auditIssue": string, "recommendation": string, "priority": "low"|"medium"|"high"}. Never invent search volume or traffic numbers.${ragRes.ranked.length ? `\nCompany KB:\n${ragRes.ranked.map((r) => `[${r.citationId}] ${r.chunk.documentTitle}`).join('\n')}` : ''}`,
        `Keyword: ${item.keyword}\nExisting note: ${item.auditIssue || 'None'}`,
        { jsonMode: true },
      );
      let parsed = { auditIssue: 'Content depth and structured intent alignment needed.', recommendation: completion.text.slice(0, 280), priority: 'medium' };
      try {
        const clean = JSON.parse(completion.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim());
        parsed = {
          auditIssue: String(clean.auditIssue || parsed.auditIssue).slice(0, 240),
          recommendation: String(clean.recommendation || parsed.recommendation).slice(0, 400),
          priority: ['low', 'medium', 'high'].includes(clean.priority) ? clean.priority : 'medium',
        };
      } catch {
        // Fallback already populated
      }
      const [updated] = await db
        .update(seoItems)
        .set({ auditIssue: parsed.auditIssue, recommendation: parsed.recommendation, priority: parsed.priority, status: 'analyzed' })
        .where(and(eq(seoItems.id, seoId), eq(seoItems.workspaceId, workspaceId)))
        .returning();
      res.json({ item: updated, provider: `${completion.providerName} · ${completion.model}`, latencyMs: completion.latencyMs });
    } catch (error) {
      handleDbError(res, error, 'POST /api/seo/:id/analyze');
    }
  });

  // AI Marketing Campaign Brief Generator
  app.post('/api/campaigns/suggest-brief', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, name, budgetUsd } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const provider = await resolveWorkspaceProvider(workspaceId);
      if (!provider) {
        res.status(503).json({ error: 'No AI provider is configured.' });
        return;
      }
      const completion = await generateProviderCompletion(
        provider,
        'You are a Growth Marketing Director. Return strictly raw JSON: {"objective": string, "audience": string, "channels": string}. Keep concise and practical; zero invented ROI numbers.',
        `Campaign Name: ${String(name || 'New Growth Campaign').slice(0, 120)}\nBudget USD: ${Number(budgetUsd) || 1500}`,
        { jsonMode: true },
      );
      let brief = { objective: completion.text.slice(0, 200), audience: 'B2B decision makers', channels: 'LinkedIn, Email' };
      try {
        const clean = JSON.parse(completion.text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim());
        brief = {
          objective: String(clean.objective || brief.objective).slice(0, 260),
          audience: String(clean.audience || brief.audience).slice(0, 200),
          channels: String(clean.channels || brief.channels).slice(0, 120),
        };
      } catch {
        // Keep safe defaults
      }
      res.json({ brief, provider: `${completion.providerName} · ${completion.model}`, latencyMs: completion.latencyMs });
    } catch (error) {
      handleDbError(res, error, 'POST /api/campaigns/suggest-brief');
    }
  });

  // AI Sales Opportunity Win-Strategy Analyzer
  app.post('/api/opportunities/:id/analyze', async (req: AuthRequest, res: Response) => {
    try {
      const oppId = String(req.params.id);
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [opp] = await db.select().from(opportunities).where(and(eq(opportunities.id, oppId), eq(opportunities.workspaceId, workspaceId)));
      if (!opp) {
        res.status(404).json({ error: 'Opportunity not found.' });
        return;
      }
      const provider = await resolveWorkspaceProvider(workspaceId);
      if (!provider) {
        res.status(503).json({ error: 'No AI provider is configured.' });
        return;
      }
      const completion = await generateProviderCompletion(
        provider,
        'You are a B2B Sales Director. Provide a concise deal win-strategy under 150 words covering: key risk, stakeholder checklist, and concrete next step. Do not invent facts.',
        JSON.stringify({ title: opp.title, stage: opp.stage, valueUsd: opp.valueUsd, probabilityPct: opp.probabilityPct, expectedCloseDate: opp.expectedCloseDate }),
      );
      res.json({ strategy: completion.text, provider: `${completion.providerName} · ${completion.model}`, latencyMs: completion.latencyMs });
    } catch (error) {
      handleDbError(res, error, 'POST /api/opportunities/:id/analyze');
    }
  });

  // Batch Execute All Enabled Automation Workflows against live PostgreSQL data
  app.post('/api/workflows/run-all', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [wfRows, taskRows, invRows, cmpRows, cliRows, bdgRows, knRows] = await Promise.all([
        db.select().from(workflows).where(and(eq(workflows.workspaceId, workspaceId), eq(workflows.enabled, true))),
        db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId)),
        db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId)),
        db.select().from(campaigns).where(eq(campaigns.workspaceId, workspaceId)),
        db.select({ id: clients.id }).from(clients).where(eq(clients.workspaceId, workspaceId)),
        db.select().from(budgets).where(eq(budgets.workspaceId, workspaceId)),
        db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId)),
      ]);
      const mappedState = {
        tasks: taskRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), completedAt: t.completedAt?.toISOString() ?? null })),
        invoices: invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
        campaigns: cmpRows.map((c) => ({ ...c, createdAt: c.createdAt.toISOString() })),
        clientsCount: cliRows.length,
        budgets: bdgRows.map((b) => ({ ...b, createdAt: b.createdAt.toISOString() })),
        knowledgeItems: knRows.map((k) => ({ ...k, updatedAt: k.updatedAt.toISOString(), lastIndexedAt: k.lastIndexedAt?.toISOString() ?? null })),
      };
      const results: Array<{ workflowId: string; name: string; status: string; matchedCount: number; summary: string }> = [];
      let alertCount = 0;
      for (const wf of wfRows) {
        const outcome = evaluateWorkflowTriggerCondition(wf.triggerEvent, mappedState);
        await db.insert(workflowRuns).values({
          id: newId('wfr'),
          workspaceId,
          workflowId: wf.id,
          status: 'succeeded',
          outputSummary: outcome.summary,
          finishedAt: new Date(),
        });
        await db
          .update(workflows)
          .set({ executionsCount: wf.executionsCount + 1, lastStatus: outcome.status, updatedAt: new Date() })
          .where(eq(workflows.id, wf.id));
        if (outcome.shouldAlert) {
          alertCount += 1;
          await writeNotification(workspaceId, `Automation: ${wf.name}`, outcome.summary, 'warning');
        }
        results.push({ workflowId: wf.id, name: wf.name, status: outcome.status, matchedCount: outcome.matchedCount, summary: outcome.summary });
      }
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', 'workflow.run_all', 'workflow', workspaceId, `Executed ${wfRows.length} enabled rules (${alertCount} alert(s)).`);
      res.json({ executedCount: wfRows.length, alertCount, results });
    } catch (error) {
      handleDbError(res, error, 'POST /api/workflows/run-all');
    }
  });

  // AI CFO Financial Analysis (double-entry statements + AR/AP + budgets + Hybrid RAG)
  app.post('/api/finance/ai-analyze', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, focus } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const [accRows, jeRows, invRows, bdgRows, deptRows] = await Promise.all([
        db.select().from(accounts).where(eq(accounts.workspaceId, workspaceId)),
        db.select().from(journalEntries).where(eq(journalEntries.workspaceId, workspaceId)),
        db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId)),
        db.select().from(budgets).where(eq(budgets.workspaceId, workspaceId)),
        db.select().from(departments).where(eq(departments.workspaceId, workspaceId)),
      ]);
      const fsData = computeFinancialStatements(
        accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
        jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
        invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
      );
      const todayIso = new Date().toISOString().slice(0, 10);
      const overdue = invRows.filter((i) => i.status !== 'paid' && (i.status === 'overdue' || (i.dueDate && i.dueDate < todayIso)));
      const deptMap = new Map(deptRows.map((d) => [d.id, d.name]));
      const budgetLines = bdgRows.map((b) => `${deptMap.get(b.departmentId || '') || 'Company'} (${b.period}): spent $${b.spentUsd} / $${b.allocatedUsd}`);
      const rag = await runHybridRagSearch({ workspaceId, query: `finance budget pricing revenue ${focus || ''}`, topK: 4 });
      const ragCtx = rag.ranked.map((r) => `[${r.citationId}] ${r.chunk.documentTitle}: ${r.chunk.content.slice(0, 260)}`).join('\n');
      const provider = await resolveWorkspaceProvider(workspaceId);
      const started = Date.now();
      const prompt = [
        `Focus: ${focus || 'Full CFO health review'}`,
        `Trial Balance Balanced: ${fsData.isBalanced} (DR $${fsData.totalDebits} / CR $${fsData.totalCredits})`,
        `Revenue: $${fsData.revenue} | Expenses: $${fsData.expenses} | Net Profit: $${fsData.netProfit}`,
        `Cash: $${fsData.cashBalance} | Assets: $${fsData.assets} | Liabilities: $${fsData.liabilities} | Equity: $${fsData.equity}`,
        `Open AR: $${fsData.receivablesOpen} | Open AP: $${fsData.payablesOpen} | Overdue Invoices (${overdue.length}): ${overdue.slice(0, 6).map((o) => `${o.number} ${o.counterparty} $${o.amountUsd} due ${o.dueDate}`).join('; ') || 'none'}`,
        `Budgets:\n${budgetLines.join('\n') || 'none'}`,
        ragCtx ? `Authorized Financial Context:\n${ragCtx}` : '',
      ].filter(Boolean).join('\n\n');
      const out = await generateProviderCompletion(
        provider,
        'You are the AI CFO of MULTIVERSE ADVANCE. Produce a crisp, factual executive financial analysis strictly from the provided PostgreSQL double-entry numbers: (1) Health & Liquidity Assessment, (2) Top Risks & Variances, (3) 3 Immediate Cash/Margin Actions. Never invent numbers.',
        prompt,
      );
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', 'finance.ai_analyze', 'finance', workspaceId, `CFO analysis generated via ${provider.name}.`);
      res.json({ analysis: out.text, provider: provider.name, latencyMs: Date.now() - started });
    } catch (error) {
      handleDbError(res, error, 'POST /api/finance/ai-analyze');
    }
  });

  // Proper Double-Entry Journal Entry Reversal (preserves audit trail, never deletes history)
  app.post('/api/journal-entries/:id/reverse', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.body?.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const id = String(req.params.id);
      const [original] = await db
        .select()
        .from(journalEntries)
        .where(and(eq(journalEntries.id, id), eq(journalEntries.workspaceId, workspaceId)))
        .limit(1);
      if (!original) {
        res.status(404).json({ error: 'Journal entry not found.' });
        return;
      }
      if (original.status !== 'posted') {
        res.status(409).json({ error: `Cannot reverse an entry with status "${original.status}".` });
        return;
      }
      const revData = buildReversingJournalEntry(original);
      const [reversal] = await db
        .insert(journalEntries)
        .values({
          id: newId('je'),
          workspaceId,
          entryDate: revData.entryDate,
          reference: revData.reference,
          description: revData.description,
          debitAccountCode: revData.debitAccountCode,
          creditAccountCode: revData.creditAccountCode,
          amountUsd: revData.amountUsd,
          status: 'posted',
          createdByUid: req.user!.uid,
        })
        .returning();
      await db
        .update(journalEntries)
        .set({ status: 'reversed' })
        .where(and(eq(journalEntries.id, id), eq(journalEntries.workspaceId, workspaceId)));
      await writeAudit(
        workspaceId,
        req.user!.uid,
        req.user!.email || 'Owner',
        'journal.reversed',
        'journal_entry',
        id,
        `Reversed ${original.reference} ($${original.amountUsd}) with balanced entry ${reversal.reference}.`,
      );
      res.status(201).json({ originalId: id, reversal });
    } catch (error) {
      handleDbError(res, error, 'POST /api/journal-entries/:id/reverse');
    }
  });

  // Safe GL Account Deletion (blocks deletion if referenced by journal entries)
  app.delete('/api/accounts/:id', async (req: AuthRequest, res: Response) => {
    try {
      const workspaceId = String(req.query.workspaceId || '');
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const id = String(req.params.id);
      const [acc] = await db
        .select()
        .from(accounts)
        .where(and(eq(accounts.id, id), eq(accounts.workspaceId, workspaceId)))
        .limit(1);
      if (!acc) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      const [used] = await db
        .select({ id: journalEntries.id })
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.workspaceId, workspaceId),
            sql`(${journalEntries.debitAccountCode} = ${acc.code} OR ${journalEntries.creditAccountCode} = ${acc.code})`,
          ),
        )
        .limit(1);
      if (used) {
        res.status(409).json({ error: `Account ${acc.code} cannot be deleted because journal entries reference it.` });
        return;
      }
      await db.delete(accounts).where(and(eq(accounts.id, id), eq(accounts.workspaceId, workspaceId)));
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', 'account.deleted', 'account', id, `Deleted GL account ${acc.code} (${acc.name}).`);
      res.json({ ok: true });
    } catch (error) {
      handleDbError(res, error, 'DELETE /api/accounts/:id');
    }
  });

  // AI Department Strategy Brief
  app.post('/api/departments/:id/ai-brief', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const id = String(req.params.id);
      const [dept] = await db
        .select()
        .from(departments)
        .where(and(eq(departments.id, id), eq(departments.workspaceId, workspaceId)))
        .limit(1);
      if (!dept) {
        res.status(404).json({ error: 'Department not found.' });
        return;
      }
      const [deptAgents, deptTasks, deptProjects, deptSops] = await Promise.all([
        db.select().from(aiAgents).where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.departmentId, id))),
        db.select().from(tasks).where(and(eq(tasks.workspaceId, workspaceId), eq(tasks.departmentId, id))),
        db.select().from(projects).where(and(eq(projects.workspaceId, workspaceId), eq(projects.departmentId, id))),
        db.select().from(sops).where(and(eq(sops.workspaceId, workspaceId), eq(sops.departmentId, id))),
      ]);
      const rag = await runHybridRagSearch({ workspaceId, query: `${dept.name} ${dept.mission} SOP targets`, topK: 3 });
      const provider = await resolveWorkspaceProvider(workspaceId);
      const started = Date.now();
      const summaryPrompt = [
        `Department: ${dept.name} (${dept.shortName}) | Monthly Budget: $${dept.monthlyBudget} | Target: ${dept.monthlyTarget || 'unset'}`,
        `Mission: ${dept.mission}`,
        `AI Staff (${deptAgents.length}): ${deptAgents.map((a) => `${a.name} (${a.role}, ${a.status})`).join(', ') || 'none'}`,
        `Tasks (${deptTasks.length}): ${deptTasks.filter((t) => t.status === 'completed').length} completed, ${deptTasks.filter((t) => t.status === 'failed').length} failed, ${deptTasks.filter((t) => t.status === 'awaiting_approval').length} awaiting approval`,
        `Projects (${deptProjects.length}): ${deptProjects.map((p) => `${p.name} (${p.progressPct}%)`).join(', ') || 'none'}`,
        `SOPs (${deptSops.length}): ${deptSops.map((s) => s.title).join(', ') || 'none'}`,
        rag.ranked.length ? `Knowledge Base:\n${rag.ranked.map((r) => `- ${r.chunk.documentTitle}: ${r.chunk.content.slice(0, 220)}`).join('\n')}` : '',
      ].filter(Boolean).join('\n');
      const out = await generateProviderCompletion(
        provider,
        'You are the Executive Operations Director inside MULTIVERSE ADVANCE. Provide a tight 3-section brief for this department: (1) Current Readiness & Bottlenecks, (2) Staffing/SOP Gaps, (3) Top 3 High-Leverage Actions for this week.',
        summaryPrompt,
      );
      res.json({ brief: out.text, provider: provider.name, latencyMs: Date.now() - started });
    } catch (error) {
      handleDbError(res, error, 'POST /api/departments/:id/ai-brief');
    }
  });

  // AI Draft Standard Operating Procedure (SOP) & optionally persist directly to PostgreSQL
  app.post('/api/operations/generate-sop', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, title, departmentId, category, saveImmediately } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const cleanTitle = String(title || '').trim();
      if (!cleanTitle) {
        res.status(400).json({ error: 'SOP title is required.' });
        return;
      }
      const rag = await runHybridRagSearch({ workspaceId, query: cleanTitle, topK: 4 });
      const provider = await resolveWorkspaceProvider(workspaceId);
      const out = await generateProviderCompletion(
        provider,
        'You are an Enterprise Operations Architect. Draft a clear, actionable Standard Operating Procedure (SOP) with sections: Purpose, Scope & Owners, Required Inputs, Step-by-Step Procedure, Approval Gates & Quality Checks, and Failure Escalation.',
        `SOP Title: ${cleanTitle}\nCategory: ${category || 'Procedure'}\n${rag.ranked.length ? `Related Workspace Knowledge:\n${rag.ranked.map((r) => `- ${r.chunk.documentTitle}: ${r.chunk.content.slice(0, 260)}`).join('\n')}` : ''}`,
      );
      let savedSop = null;
      if (saveImmediately) {
        const [inserted] = await db
          .insert(sops)
          .values({
            id: newId('sop'),
            workspaceId,
            title: cleanTitle,
            departmentId: departmentId || null,
            category: String(category || 'Procedure'),
            content: out.text,
            version: '1.0',
          })
          .returning();
        savedSop = inserted;
        await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', 'sop.ai_generated', 'sop', inserted.id, `AI drafted SOP "${cleanTitle}" via ${provider.name}.`);
      }
      res.json({ title: cleanTitle, content: out.text, sop: savedSop, provider: provider.name });
    } catch (error) {
      handleDbError(res, error, 'POST /api/operations/generate-sop');
    }
  });

  // Procurement Decision Gate (Approve / Reject vendor requests with audit log)
  app.patch('/api/procurements/:id/decide', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, decision } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const allowed = new Set(['ordered', 'delivered', 'rejected', 'pending_approval']);
      if (!allowed.has(String(decision))) {
        res.status(400).json({ error: 'Invalid procurement status.' });
        return;
      }
      const id = String(req.params.id);
      const [updated] = await db
        .update(procurements)
        .set({ status: String(decision) })
        .where(and(eq(procurements.id, id), eq(procurements.workspaceId, workspaceId)))
        .returning();
      if (!updated) {
        res.status(404).json({ error: 'Procurement request not found.' });
        return;
      }
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', `procurement.${decision}`, 'procurement', id, `Procurement ${updated.supplier} ($${updated.amountUsd}) marked ${decision}.`);
      res.json(updated);
    } catch (error) {
      handleDbError(res, error, 'PATCH /api/procurements/:id/decide');
    }
  });

  // Batch Run Ready Tasks (only unblocked routine tasks; sensitive/expensive tasks still gate to human approval)
  app.post('/api/tasks/run-ready', async (req: AuthRequest, res: Response) => {
    try {
      const { workspaceId, limit } = req.body || {};
      if (!(await verifyWorkspaceAccess(workspaceId, req.user!.uid))) {
        res.status(403).json({ error: 'Workspace access denied.' });
        return;
      }
      const maxCount = Math.min(Math.max(Number(limit) || 3, 1), 5);
      const [allTasks, allAgents] = await Promise.all([
        db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId)),
        db.select().from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId)),
      ]);
      const agentMap = new Map(allAgents.map((a) => [a.id, a]));
      const mappedTasks = allTasks.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), completedAt: t.completedAt?.toISOString() ?? null }));
      const ready = mappedTasks.filter((t) => {
        if (t.status !== 'pending' && t.status !== 'assigned') return false;
        return getIncompleteDependencies(t, mappedTasks).length === 0;
      });
      const provider = await resolveWorkspaceProvider(workspaceId);
      const results: Array<{ taskId: string; taskCode: string; status: string; summary: string }> = [];
      let completedCount = 0;
      let gatedCount = 0;

      for (const task of ready.slice(0, maxCount)) {
        const agent = agentMap.get(task.assigneeId || '') || allAgents[0];
        if (!agent) {
          results.push({ taskId: task.id, taskCode: task.taskCode, status: 'skipped', summary: 'No AI agent configured.' });
          continue;
        }
        const gate = evaluateAutonomyGate(agent, task, 1000);
        if (gate.requiresApproval) {
          const [apr] = await db
            .insert(approvals)
            .values({
              id: newId('apr'),
              workspaceId,
              title: `Execute ${task.taskCode}: ${task.title}`,
              category: task.category,
              taskId: task.id,
              departmentId: task.departmentId,
              requesterId: agent.id,
              amountUsd: task.estimatedCostUsd || 0,
              riskLevel: task.estimatedCostUsd >= 1000 ? 'high' : 'medium',
              status: 'pending',
              description: task.description || task.title,
              rationale: gate.reason,
            })
            .returning();
          await db.update(tasks).set({ status: 'awaiting_approval', approvalId: apr.id }).where(eq(tasks.id, task.id));
          gatedCount += 1;
          results.push({ taskId: task.id, taskCode: task.taskCode, status: 'awaiting_approval', summary: gate.reason });
          continue;
        }
        const started = Date.now();
        try {
          const rag = await runHybridRagSearch({ workspaceId, query: `${task.title} ${task.description}`, topK: 3, allowedScopes: agent.knowledgeScopes });
          const out = await generateProviderCompletion(
            provider,
            `${agent.instructions}\nRole: ${agent.role}\nDeliver concise, verifiable work product.`,
            `Task ${task.taskCode}: ${task.title}\nObjective: ${task.objective || task.description}\n${rag.ranked.length ? `Knowledge:\n${rag.ranked.map((r) => `[${r.citationId}] ${r.chunk.documentTitle}: ${r.chunk.content.slice(0, 220)}`).join('\n')}` : ''}`,
          );
          const latencyMs = Date.now() - started;
          const vHash = sha256Short(`${task.id}:${out.text}`);
          await db.insert(taskExecutions).values({
            id: newId('exe'),
            workspaceId,
            taskId: task.id,
            agentId: agent.id,
            model: out.model || provider.chatModel,
            status: 'completed',
            latencyMs,
            estimatedCostUsd: 0,
            outputSummary: out.text.slice(0, 220),
            fullOutput: out.text,
            verificationHash: vHash,
          });
          await db.update(tasks).set({ status: 'completed', output: out.text, verificationHash: vHash, completedAt: new Date() }).where(eq(tasks.id, task.id));
          completedCount += 1;
          results.push({ taskId: task.id, taskCode: task.taskCode, status: 'completed', summary: `Completed in ${latencyMs}ms (#${vHash}).` });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Execution failed';
          await db.update(tasks).set({ status: 'failed', error: msg }).where(eq(tasks.id, task.id));
          results.push({ taskId: task.id, taskCode: task.taskCode, status: 'failed', summary: msg });
        }
      }
      await writeAudit(workspaceId, req.user!.uid, req.user!.email || 'Owner', 'task.batch_run_ready', 'task', workspaceId, `Batch ran ${results.length} ready task(s): ${completedCount} completed, ${gatedCount} approval-gated.`);
      res.json({ scannedReady: ready.length, executedCount: results.length, completedCount, gatedCount, results });
    } catch (error) {
      handleDbError(res, error, 'POST /api/tasks/run-ready');
    }
  });

  // Enterprise 2027 modules (SSE, Guardrails, MCP, Agentic Tools, Streaming RAG, PDF/DOCX/URL, Jobs, Webhooks, RBAC, Training, Multimodal)
  registerEnterpriseRoutes(app, {
    verifyWorkspaceAccess: async (req, workspaceId) => {
      if (!req.user?.uid) return false;
      const ws = await verifyWorkspaceAccess(workspaceId, req.user.uid);
      return Boolean(ws);
    },
    writeAudit: async (workspaceId, req, action, entityType, entityId, details) => {
      await writeAudit(
        workspaceId,
        req.user?.uid || 'system',
        req.user?.email || 'Owner',
        action,
        entityType,
        entityId,
        details,
      );
    },
  });

  // SaaS Owner Console + Separate Customer Growth Studio APIs
  const customerHelpers: RouteHelpers = {
    writeAudit: async (workspaceId, req, action, entityType, entityId, details) => {
      await writeAudit(
        workspaceId,
        req.user?.uid || 'system',
        req.user?.name || req.user?.email || 'Owner',
        action,
        entityType,
        entityId,
        details,
      );
    },
  };
  registerSaasRoutes(app, customerHelpers);
  registerGrowthRoutes(app, customerHelpers);
  registerAccountRoutes(app, customerHelpers);
  registerWebsiteRoutes(app, customerHelpers);
  registerEmailRoutes(app, customerHelpers);
  registerLeadAlertRoutes(app, customerHelpers);
  registerLoyaltyRoutes(app, customerHelpers);
  registerReviewRoutes(app, customerHelpers);
  registerShopRoutes(app, customerHelpers);
  registerSeoRoutes(app, customerHelpers);
  registerCompetitorRoutes(app, customerHelpers);
  registerCreativeRoutes(app, customerHelpers);
  registerExperimentRoutes(app, customerHelpers);
  registerForecastRoutes(app);
  registerHomeRoutes(app);
  registerGuideRoutes(app, customerHelpers);
  registerWhatIfRoutes(app, customerHelpers);

  // Catch-all 404 for unknown API paths
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global Express error handler (handles malformed JSON, payload limits, DB errors cleanly)
  app.use(globalErrorHandler);

  // Serve Vite dev middleware or static dist bundle
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  await ensureDefaultSaasPlans().catch((err) => {
    logger.warn('Could not seed default SaaS plans on startup', { err });
  });

  startBackgroundJobScheduler();
  startPostPublisher();
  startHealthMonitor();
  startCompetitorWatch();
  startExperimentWatch();
  startEmailSender();

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    logger.info('MULTIVERSE ADVANCE BOS server started', { port: PORT, nodeEnv: config.nodeEnv });
  });

  let shuttingDown = false;
  const gracefulShutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Graceful shutdown initiated', { signal });

    stopBackgroundJobScheduler();
    stopPostPublisher();
    stopHealthMonitor();
    stopCompetitorWatch();
    stopExperimentWatch();
    stopEmailSender();
    rateLimiter.stopCleanup();
    const closedSse = closeAllSseClients(signal);
    logger.info('Closed active SSE subscribers', { closedSse });

    const forceTimer = setTimeout(() => {
      logger.warn('Forced shutdown after timeout', { timeoutMs: config.shutdownTimeoutMs });
      process.exit(1);
    }, config.shutdownTimeoutMs);
    forceTimer.unref();

    httpServer.close(async () => {
      try {
        await closeDatabasePool();
        logger.info('Database pool closed cleanly');
      } catch (err) {
        logger.error('Failed to close database pool cleanly', { err });
      } finally {
        clearTimeout(forceTimer);
        process.exit(0);
      }
    });
  };

  process.once('SIGTERM', gracefulShutdown);
  process.once('SIGINT', gracefulShutdown);
}

startServer().catch((err) => {
  logger.error('Failed to start server', { err });
  process.exit(1);
});
