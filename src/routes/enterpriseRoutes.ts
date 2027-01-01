import { fetchPublic } from '../lib/publicFetch.ts';
import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { getWorkspaceRole } from '../services/teamService.ts';
import { and, desc, eq, lt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  agentMemories,
  aiProviders,
  auditLogs,
  contracts,
  invoices,
  jobRuns,
  knowledgeItems,
  knowledgeVectors,
  mcpServers,
  mediaAssets,
  notifications,
  ragQueryLogs,
  scheduledJobs,
  swarmRuns,
  trainingExamples,
  trainingJobs,
  webhookDeliveries,
  webhookEndpoints,
  workspaceGuardrails,
  workspaceMembers,
  workspaces,
} from '../db/schema.ts';
import {
  buildProviderRoutingPlan,
  buildTrainingConfigs,
  redactPiiAndSecrets,
  scanPromptInjection,
  stripHtmlToText,
  type RouteTaskTier,
} from '../utils/aiGuardrails.ts';
import { MULTIVERSE_MODEL_CATALOG } from '../utils/aiModelsCatalog.ts';
import { runDeterministicRedTeamSuite } from '../utils/frontier2028.ts';
import { validateExternalAiEndpoint } from '../utils/ragEngine.ts';
import {
  buildWorkspaceKnowledgeGraph,
  createAgentMemory,
  curateDpoPreferencePair,
  detectKnowledgeDuplicates,
  diarizeAndAnalyzeMeeting,
  dispatchWorkspaceWebhook,
  editOrTransformImage,
  ensureWorkspaceGuardrails,
  executeScheduledJobById,
  exportDpoDataset,
  expandSearchQueryWithAi,
  extractStructuredOcr,
  extractStructuredSchema,
  extractUploadedDocumentText,
  generateJingleConcept,
  generateOpenSource3dAsset,
  generateOpenSourceImageAsset,
  generateOpenSourceMusicAsset,
  generateOpenSourceVideoAsset,
  generateVideoStoryboard,
  getWorkspaceA2aCard,
  getWorkspaceObservabilityMetrics,
  listAgentMemories,
  planComputerUseWorkflow,
  probeMcpServer,
  pullOllamaModel,
  recallRelevantMemories,
  rerankChunks,
  runAgentWithTools,
  runCalibratedDecision,
  runCashflowForecast,
  runDeepResearchAgent,
  runExecutiveCouncilDebate,
  runFinancialIrrModeling,
  runGraphRagQuery,
  runMultiAgentSwarm,
  runMultiModelConsensus,
  runNaturalLanguageToSql,
  runSafetyModerationScan,
  runTabularDiagnostics,
  runTrainingJobBenchmark,
  streamProviderCompletion,
  synthesizeBriefingSpeech,
  synthesizeExpressiveDubbing,
  synthesizePodcastDialogue,
  transcribeAudioMedia,
  translateAndSpeak,
  translateBatchText,
  verifyAnswerFaithfulness,
} from '../lib/agentPlatform.ts';
import {
  indexKnowledgeDocument,
  isProviderEnvConfigured,
  runHybridRagSearch,
  testProviderConnection,
} from '../lib/aiRouter.ts';
import { broadcastWorkspaceEvent, registerSseClient } from '../lib/realtimeBus.ts';
import { readMediaFile, saveMedia } from '../services/mediaStore.ts';
import { getSafeConfigDiagnostics, getWebhookSigningSecret } from '../config/env.ts';
import { nextCode } from '../services/recordCodes.ts';
import { checkDatabaseHealth, getDatabaseTableStats } from '../db/helpers.ts';
import { sharedAppCache } from '../lib/cache.ts';
import { requirePermission, resolveWorkspaceAccess } from '../middleware/rbac.ts';
import type { RequestWithMeta } from '../middleware/security.ts';
import { assertFiniteNumber, assertNonEmptyString, optionalString } from '../middleware/validate.ts';
import { estimateModelCost, estimateTokenCount, sharedAiModelManager } from '../services/aiModelManager.ts';
import { getWorkspaceCohortRetention, getWorkspaceExecutiveDigest } from '../services/analyticsService.ts';
import { probeOpenSourceEndpoints, verifyWebhookSignature } from '../services/integrationClients.ts';

interface AuthReq extends Request {
  user?: { uid: string; email?: string; displayName?: string };
}

export function registerInboundWebhookRoute(app: Express) {
  // Public signed inbound webhook receiver — verifies HMAC-SHA256 using server env secret
  app.post('/api/webhooks/inbound/:endpointId', async (req: Request, res: Response) => {
    try {
      const endpointId = String(req.params.endpointId || '').trim();
      const [ep] = await db
        .select()
        .from(webhookEndpoints)
        .where(and(eq(webhookEndpoints.id, endpointId), eq(webhookEndpoints.direction, 'inbound'), eq(webhookEndpoints.enabled, true)));
      if (!ep) {
        return res.status(404).json({ error: 'Inbound webhook endpoint not found or disabled.' });
      }
      const envName = ep.signingKeyEnvVar.trim();
      const secret = getWebhookSigningSecret(envName);
      if (!secret) {
        return res.status(503).json({ error: `Signing secret env var ${envName || 'WEBHOOK_SIGNING_SECRET'} is not configured on the server.` });
      }
      const rawBytes = (req as RequestWithMeta).rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
      const providedHeader = String(req.headers['x-multiverse-signature'] || '');
      if (!verifyWebhookSignature(rawBytes, providedHeader, secret)) {
        return res.status(401).json({ error: 'Invalid webhook HMAC signature.' });
      }

      const eventType = String((req.body as { eventType?: string })?.eventType || 'external.event').slice(0, 80);
      await db.insert(webhookDeliveries).values({
        id: `whd-${crypto.randomBytes(6).toString('hex')}`,
        workspaceId: ep.workspaceId,
        endpointId: ep.id,
        eventType,
        direction: 'inbound',
        statusCode: 200,
        ok: true,
        payloadSummary: rawBytes.toString('utf8').slice(0, 240),
        responseBody: 'accepted',
        attempt: 1,
      });
      await db.update(webhookEndpoints).set({ lastStatus: 'succeeded', lastTriggeredAt: new Date() }).where(eq(webhookEndpoints.id, ep.id));
      await db.insert(notifications).values({
        id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
        workspaceId: ep.workspaceId,
        title: `Inbound Webhook: ${ep.name}`,
        body: `Received signed event "${eventType}".`,
        category: 'info',
      });
      broadcastWorkspaceEvent({ type: 'webhook.received', workspaceId: ep.workspaceId, entityId: ep.id, summary: eventType });
      return res.json({ ok: true, accepted: true, eventType });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Inbound webhook error' });
    }
  });
}

const SCHEDULED_JOB_TYPES = ['overdue_invoice_scan', 'knowledge_sync_sops', 'workflow_rule_sweep', 'executive_briefing', 'rag_eval_health', 'webhook_dispatch'];

export function registerEnterpriseRoutes(
  app: Express,
  helpers: {
    verifyWorkspaceAccess: (req: AuthReq, workspaceId: string) => Promise<boolean>;
    writeAudit: (workspaceId: string, req: AuthReq, action: string, entityType: string, entityId: string, details: string) => Promise<void>;
  },
) {
  const requireWs = async (req: AuthReq, res: Response, workspaceId: string) => {
    if (!workspaceId) {
      res.status(400).json({ error: 'workspaceId is required.' });
      return false;
    }
    const ok = await helpers.verifyWorkspaceAccess(req, workspaceId);
    if (!ok) {
      res.status(403).json({ error: 'Forbidden: workspace access denied.' });
      return false;
    }
    return true;
  };

  // 1. Real-Time SSE Push Stream (authenticated via standard Bearer header / query guarded)
  app.get('/api/events/stream', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    // Customer teammates use this route too, so it checks the team and not only the owner.
    if (!req.user?.uid || !(await getWorkspaceRole(workspaceId, req.user.uid))) {
      return res.status(403).json({ error: 'You do not have access to this workspace.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ workspaceId, ok: true })}\n\n`);

    const clientId = `sse-${crypto.randomBytes(6).toString('hex')}`;
    const cleanup = registerSseClient(clientId, workspaceId, req.user.uid, res);
    req.on('close', cleanup);
  });

  // 2. Guardrails & Compliance (GDPR / SOC2)
  app.get('/api/guardrails', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const row = await ensureWorkspaceGuardrails(workspaceId);
    return res.json({ guardrails: row });
  });

  app.patch('/api/guardrails', requirePermission('guardrails:manage'), async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const current = await ensureWorkspaceGuardrails(workspaceId);

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    for (const k of [
      'piiRedactionEnabled',
      'promptFirewallEnabled',
      'allowExternalWebSearch',
      'allowMcpTools',
      'requireApprovalOnMutations',
      'autoRoutingEnabled',
      'rerankingEnabled',
      'hydeEnabled',
    ]) {
      if (typeof b[k] === 'boolean') patch[k] = b[k];
    }
    if (b.defaultMonthlyAgentCapUsd !== undefined) {
      patch.defaultMonthlyAgentCapUsd = Math.max(1, Math.min(100000, Number(b.defaultMonthlyAgentCapUsd) || 25));
    }
    if (b.logRetentionDays !== undefined) {
      patch.logRetentionDays = Math.max(7, Math.min(3650, Math.round(Number(b.logRetentionDays) || 90)));
    }

    await db.update(workspaceGuardrails).set(patch).where(eq(workspaceGuardrails.id, current.id));
    await helpers.writeAudit(workspaceId, req, 'guardrails.updated', 'guardrails', current.id, 'Updated AI safety, routing, and retention policy.');
    const [updated] = await db.select().from(workspaceGuardrails).where(eq(workspaceGuardrails.id, current.id));
    return res.json({ guardrails: updated });
  });

  app.post('/api/guardrails/scan', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const text = String(b.text || '');
    const pii = redactPiiAndSecrets(text, { redactEmails: Boolean(b.redactEmails) });
    const injection = scanPromptInjection(text);
    return res.json({ pii, injection });
  });

  app.get('/api/compliance/export', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
    const [docs, logs, jobs, hooks, members, grd] = await Promise.all([
      db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId)),
      db.select().from(auditLogs).where(eq(auditLogs.workspaceId, workspaceId)),
      db.select().from(scheduledJobs).where(eq(scheduledJobs.workspaceId, workspaceId)),
      db.select().from(webhookEndpoints).where(eq(webhookEndpoints.workspaceId, workspaceId)),
      db.select().from(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId)),
      db.select().from(workspaceGuardrails).where(eq(workspaceGuardrails.workspaceId, workspaceId)),
    ]);
    await helpers.writeAudit(workspaceId, req, 'compliance.exported', 'workspace', workspaceId, 'Exported GDPR governance bundle.');
    return res.json({
      exportedAt: new Date().toISOString(),
      workspace: ws,
      guardrails: grd[0] ?? null,
      counts: { knowledgeDocs: docs.length, auditLogs: logs.length, scheduledJobs: jobs.length, webhooks: hooks.length, members: members.length },
      knowledgeItems: docs,
      auditLogs: logs,
      scheduledJobs: jobs,
      webhookEndpoints: hooks,
      workspaceMembers: members,
    });
  });

  app.post('/api/compliance/purge-logs', requirePermission('compliance:purge'), async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const grd = await ensureWorkspaceGuardrails(workspaceId);
    const days = Math.max(7, Number(b.olderThanDays ?? grd.logRetentionDays ?? 90));
    const cutoff = new Date(Date.now() - days * 86_400_000);
    await db.delete(ragQueryLogs).where(and(eq(ragQueryLogs.workspaceId, workspaceId), lt(ragQueryLogs.createdAt, cutoff)));
    await db.delete(webhookDeliveries).where(and(eq(webhookDeliveries.workspaceId, workspaceId), lt(webhookDeliveries.createdAt, cutoff)));
    await db.delete(jobRuns).where(and(eq(jobRuns.workspaceId, workspaceId), lt(jobRuns.startedAt, cutoff)));
    await helpers.writeAudit(workspaceId, req, 'compliance.purged_logs', 'workspace', workspaceId, `Purged operational logs older than ${days} days.`);
    return res.json({ ok: true, olderThanDays: days, cutoff: cutoff.toISOString() });
  });

  // 3. MCP Servers Registry
  app.get('/api/mcp-servers', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const rows = await db.select().from(mcpServers).where(eq(mcpServers.workspaceId, workspaceId)).orderBy(desc(mcpServers.createdAt));
    return res.json({ mcpServers: rows });
  });

  app.post('/api/mcp-servers', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const endpointUrl = String(b.endpointUrl || '').trim();
    const check = validateExternalAiEndpoint(endpointUrl);
    if (!check.ok) return res.status(400).json({ error: check.error });
    const id = `mcp-${crypto.randomBytes(6).toString('hex')}`;
    const authEnvVar = String(b.authEnvVar || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
    await db.insert(mcpServers).values({
      id,
      workspaceId,
      name: String(b.name || 'MCP Server').trim().slice(0, 80),
      endpointUrl: check.normalizedUrl,
      authEnvVar,
      transport: b.transport === 'streamable_http' ? 'streamable_http' : 'http_jsonrpc',
      enabled: b.enabled !== false,
      allowedTools: Array.isArray(b.allowedTools) ? b.allowedTools.map(String) : [],
      notes: String(b.notes || '').slice(0, 400),
    });
    await helpers.writeAudit(workspaceId, req, 'mcp.created', 'mcp_server', id, `Registered MCP server ${b.name || id}.`);
    const [row] = await db.select().from(mcpServers).where(eq(mcpServers.id, id));
    return res.status(201).json({ mcpServer: row });
  });

  app.patch('/api/mcp-servers/:id', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const patch: Record<string, unknown> = {};
    if (b.name !== undefined) patch.name = String(b.name).trim().slice(0, 80);
    if (b.enabled !== undefined) patch.enabled = Boolean(b.enabled);
    if (b.notes !== undefined) patch.notes = String(b.notes).slice(0, 400);
    if (Array.isArray(b.allowedTools)) patch.allowedTools = b.allowedTools.map(String);
    if (b.endpointUrl !== undefined) {
      const check = validateExternalAiEndpoint(String(b.endpointUrl));
      if (!check.ok) return res.status(400).json({ error: check.error });
      patch.endpointUrl = check.normalizedUrl;
    }
    if (b.authEnvVar !== undefined) patch.authEnvVar = String(b.authEnvVar).trim().toUpperCase().replace(/[^A-Z0-9_]/g, '');
    await db.update(mcpServers).set(patch).where(and(eq(mcpServers.id, String(req.params.id)), eq(mcpServers.workspaceId, workspaceId)));
    const [row] = await db.select().from(mcpServers).where(and(eq(mcpServers.id, String(req.params.id)), eq(mcpServers.workspaceId, workspaceId)));
    return res.json({ mcpServer: row });
  });

  app.delete('/api/mcp-servers/:id', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    await db.delete(mcpServers).where(and(eq(mcpServers.id, String(req.params.id)), eq(mcpServers.workspaceId, workspaceId)));
    return res.json({ ok: true });
  });

  app.post('/api/mcp-servers/:id/probe', async (req: AuthReq, res: Response) => {
    const workspaceId = String((req.body as Record<string, unknown>)?.workspaceId || req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const [srv] = await db.select().from(mcpServers).where(and(eq(mcpServers.id, String(req.params.id)), eq(mcpServers.workspaceId, workspaceId)));
    if (!srv) return res.status(404).json({ error: 'MCP server not found.' });
    const result = await probeMcpServer(srv);
    await db
      .update(mcpServers)
      .set({ status: result.status, lastLatencyMs: result.latencyMs, discoveredTools: result.tools, lastCheckedAt: new Date() })
      .where(eq(mcpServers.id, srv.id));
    return res.json(result);
  });

  // 4. Agentic Tool-Calling + Web Search Grounding
  app.post('/api/agent/run-tools', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const prompt = String(b.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'prompt is required.' });
    try {
      const result = await runAgentWithTools({
        workspaceId,
        prompt,
        enableWebSearch: Boolean(b.enableWebSearch),
        allowedScopes: Array.isArray(b.allowedScopes) ? b.allowedScopes.map(String) : undefined,
      });
      await helpers.writeAudit(workspaceId, req, 'agent.tool_run', 'agent_run', 'operator', `Ran tool loop (${result.toolTrace.length} tool call(s), ${result.webSources.length} web source(s)).`);
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Agent tool execution failed.' });
    }
  });

  // 5. SSE Streaming RAG Answer (HyDE + pgvector + Rerank + Faithfulness Verification)
  app.post('/api/knowledge/rag/stream', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const query = String(b.query || '').trim();
    if (!query) return res.status(400).json({ error: 'query is required.' });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    const emit = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const guardrails = await ensureWorkspaceGuardrails(workspaceId);
      const useHyde = b.hyde !== undefined ? Boolean(b.hyde) : guardrails.hydeEnabled;
      const useRerank = b.rerank !== undefined ? Boolean(b.rerank) : guardrails.rerankingEnabled;

      const expandedQuery = useHyde ? await expandSearchQueryWithAi(workspaceId, query, b.providerId ? String(b.providerId) : undefined) : query;
      if (useHyde) emit('status', { phase: 'hyde', message: 'Expanded query with hypothetical passage.' });

      const rag = await runHybridRagSearch({
        workspaceId,
        query: expandedQuery,
        mode: (b.mode === 'bm25' || b.mode === 'vector' ? b.mode : 'hybrid'),
        topK: useRerank ? 10 : Math.min(10, Number(b.topK ?? 6)),
        allowedScopes: Array.isArray(b.allowedScopes) ? b.allowedScopes.map(String) : undefined,
        providerId: b.providerId ? String(b.providerId) : undefined,
      });

      let finalRanked = rag.ranked;
      let rerankerUsed = 'none';
      if (useRerank && finalRanked.length > 1) {
        const rr = await rerankChunks({ workspaceId, query, candidates: finalRanked, providerId: b.providerId ? String(b.providerId) : undefined, topK: Number(b.topK ?? 6) });
        finalRanked = rr.ranked;
        rerankerUsed = rr.rerankerUsed;
      }

      const contextText = finalRanked
        .map((r) => `[${r.citationId}] ${r.chunk.documentTitle} — ${r.chunk.heading}\n${r.chunk.content}`)
        .join('\n\n');

      emit('citations', {
        citations: finalRanked.map((r) => ({
          citationId: r.citationId,
          documentTitle: r.chunk.documentTitle,
          heading: r.chunk.heading,
          scope: r.chunk.scope,
          score: r.finalScore,
          snippet: r.chunk.content.slice(0, 220),
        })),
        rerankerUsed,
        usedDenseEmbedding: rag.usedDenseEmbedding,
        hydeUsed: useHyde,
      });

      const streamed = await streamProviderCompletion({
        workspaceId,
        providerId: b.providerId ? String(b.providerId) : undefined,
        tier: 'balanced',
        systemInstruction:
          'You are the MULTIVERSE ADVANCE Knowledge Assistant. Answer accurately strictly from the cited company passages. Cite sources inline as [KB-1], [KB-2], etc. If passages are insufficient, say so clearly.',
        userPrompt: `Question: ${query}\n\nRetrieved Company Passages:\n${contextText || '(No matching passages found.)'}`,
        onToken: (delta) => emit('delta', { text: delta }),
      });

      const faithfulness = await verifyAnswerFaithfulness({
        workspaceId,
        answer: streamed.fullText,
        contextText,
        providerId: b.providerId ? String(b.providerId) : undefined,
      });

      const logId = `rql-${crypto.randomBytes(6).toString('hex')}`;
      await db.insert(ragQueryLogs).values({
        id: logId,
        workspaceId,
        query,
        providerId: b.providerId ? String(b.providerId) : null,
        providerName: streamed.providerName,
        model: streamed.model,
        retrievalMode: b.mode === 'bm25' || b.mode === 'vector' ? b.mode : 'hybrid',
        chunksRetrieved: finalRanked.length,
        citedDocIds: Array.from(new Set(finalRanked.map((r) => r.chunk.documentId))),
        topScore: finalRanked[0]?.finalScore ?? null,
        answer: streamed.fullText,
        latencyMs: streamed.latencyMs,
        status: 'succeeded',
      });

      emit('done', {
        logId,
        model: streamed.model,
        providerName: streamed.providerName,
        latencyMs: streamed.latencyMs,
        rerankerUsed,
        faithfulness,
      });
      res.end();
    } catch (err) {
      emit('error', { message: err instanceof Error ? err.message : 'Streaming RAG failed.' });
      res.end();
    }
  });

  // 6. Rich Document Upload (PDF / DOCX / TXT / MD) & SSRF-Safe URL Ingestion
  app.post('/api/knowledge/upload-file', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const filename = String(b.filename || 'document.txt').trim();
    const base64Data = String(b.base64Data || '').trim();
    if (!base64Data) return res.status(400).json({ error: 'base64Data is required.' });
    try {
      const parsed = await extractUploadedDocumentText({
        filename,
        mimeType: String(b.mimeType || 'text/plain'),
        base64Data,
      });
      if (!parsed.text) return res.status(400).json({ error: 'No readable text could be extracted from file.' });
      const id = `kb-${crypto.randomBytes(6).toString('hex')}`;
      const title = String(b.title || filename.replace(/\.[^.]+$/, '')).slice(0, 140);
      await db.insert(knowledgeItems).values({
        id,
        workspaceId,
        title,
        scope: String(b.scope || 'Company Policies'),
        category: String(b.category || 'policy'),
        summary: parsed.text.slice(0, 220),
        content: parsed.text,
        sourceType: 'upload',
        sourceRef: filename,
        status: 'published',
      });
      const idx = await indexKnowledgeDocument(workspaceId, id, { skipEmbeddings: false });
      await helpers.writeAudit(workspaceId, req, 'knowledge.uploaded', 'knowledge', id, `Parsed ${filename} via ${parsed.parser} (${idx.chunkCount} chunks).`);
      broadcastWorkspaceEvent({ type: 'knowledge.indexed', workspaceId, entityId: id, summary: title });
      return res.status(201).json({ id, title, parser: parsed.parser, pages: parsed.pages, ...idx });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'File parsing failed.' });
    }
  });

  app.post('/api/knowledge/ingest-url', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const url = String(b.url || '').trim();
    const check = validateExternalAiEndpoint(url);
    if (!check.ok) return res.status(400).json({ error: check.error });
    try {
      const r = await fetchPublic(check.normalizedUrl, { timeoutMs: 12_000 });
      if (r.status !== 200) return res.status(502).json({ error: `Failed to fetch URL (HTTP ${r.status}).` });
      const extracted = stripHtmlToText(r.body);
      if (extracted.text.length < 30) return res.status(400).json({ error: 'Page contained too little readable text.' });
      const id = `kb-${crypto.randomBytes(6).toString('hex')}`;
      const title = String(b.title || extracted.title).slice(0, 140);
      await db.insert(knowledgeItems).values({
        id,
        workspaceId,
        title,
        scope: String(b.scope || 'Research'),
        category: String(b.category || 'research'),
        summary: extracted.text.slice(0, 220),
        content: extracted.text,
        sourceType: 'web_note',
        sourceRef: check.normalizedUrl,
        status: 'published',
      });
      const idx = await indexKnowledgeDocument(workspaceId, id, { skipEmbeddings: false });
      await helpers.writeAudit(workspaceId, req, 'knowledge.ingested_url', 'knowledge', id, `Crawled ${check.normalizedUrl} (${idx.chunkCount} chunks).`);
      return res.status(201).json({ id, title, url: check.normalizedUrl, ...idx });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'URL ingestion failed.' });
    }
  });

  // 7. Calibrated Decision & Scoring Engine
  app.post('/api/decisions/score', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const decisionType = (['lead_score', 'invoice_fraud', 'ticket_triage', 'deliverable_qa'].includes(String(b.decisionType))
      ? String(b.decisionType)
      : 'deliverable_qa') as 'lead_score' | 'invoice_fraud' | 'ticket_triage' | 'deliverable_qa';
    try {
      const out = await runCalibratedDecision({
        workspaceId,
        decisionType,
        subject: String(b.subject || 'Untitled Evaluation').slice(0, 200),
        details: String(b.details || '').slice(0, 5000),
        providerId: b.providerId ? String(b.providerId) : undefined,
      });
      return res.json(out);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Decision scoring failed.' });
    }
  });

  // 8. Durable Background Scheduler & Job Queue
  app.get('/api/jobs', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const [jobs, runs] = await Promise.all([
      db.select().from(scheduledJobs).where(eq(scheduledJobs.workspaceId, workspaceId)).orderBy(desc(scheduledJobs.createdAt)),
      db.select().from(jobRuns).where(eq(jobRuns.workspaceId, workspaceId)).orderBy(desc(jobRuns.startedAt)).limit(40),
    ]);
    return res.json({ scheduledJobs: jobs, jobRuns: runs });
  });

  app.post('/api/jobs', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const jobType = String(b.jobType || 'workflow_rule_sweep');
    if (!SCHEDULED_JOB_TYPES.includes(jobType)) return res.status(400).json({ error: `There is no job of the type "${jobType}".` });
    const id = `job-${crypto.randomBytes(6).toString('hex')}`;
    const intervalMinutes = Math.max(5, Math.min(10080, Math.round(Number(b.intervalMinutes || 60))));
    await db.insert(scheduledJobs).values({
      id,
      workspaceId,
      name: String(b.name || 'Scheduled Job').trim().slice(0, 120),
      jobType,
      intervalMinutes,
      enabled: b.enabled !== false,
      maxRetries: Math.max(1, Math.min(10, Number(b.maxRetries || 3))),
      nextRunAt: new Date(Date.now() + intervalMinutes * 60_000),
    });
    const [row] = await db.select().from(scheduledJobs).where(eq(scheduledJobs.id, id));
    return res.status(201).json({ job: row });
  });

  app.patch('/api/jobs/:id', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const patch: Record<string, unknown> = {};
    if (b.name !== undefined) patch.name = String(b.name).trim().slice(0, 120);
    if (b.enabled !== undefined) patch.enabled = Boolean(b.enabled);
    if (b.intervalMinutes !== undefined) {
      const m = Math.max(5, Math.min(10080, Math.round(Number(b.intervalMinutes))));
      patch.intervalMinutes = m;
      patch.nextRunAt = new Date(Date.now() + m * 60_000);
    }
    if (b.resetDeadLetter === true) {
      patch.status = 'idle';
      patch.retryCount = 0;
      patch.lastError = null;
    }
    await db.update(scheduledJobs).set(patch).where(and(eq(scheduledJobs.id, String(req.params.id)), eq(scheduledJobs.workspaceId, workspaceId)));
    const [row] = await db.select().from(scheduledJobs).where(and(eq(scheduledJobs.id, String(req.params.id)), eq(scheduledJobs.workspaceId, workspaceId)));
    return res.json({ job: row });
  });

  app.delete('/api/jobs/:id', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    await db.delete(scheduledJobs).where(and(eq(scheduledJobs.id, String(req.params.id)), eq(scheduledJobs.workspaceId, workspaceId)));
    return res.json({ ok: true });
  });

  app.post('/api/jobs/:id/run', async (req: AuthReq, res: Response) => {
    const workspaceId = String((req.body as Record<string, unknown>)?.workspaceId || req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const out = await executeScheduledJobById(workspaceId, String(req.params.id));
      return res.json(out);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Job run failed.';
      return res.status(message.includes('already running') ? 409 : 404).json({ error: message });
    }
  });

  // 9. Two-Way Webhooks Management
  app.get('/api/webhooks', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const [endpoints, deliveries] = await Promise.all([
      db.select().from(webhookEndpoints).where(eq(webhookEndpoints.workspaceId, workspaceId)).orderBy(desc(webhookEndpoints.createdAt)),
      db.select().from(webhookDeliveries).where(eq(webhookDeliveries.workspaceId, workspaceId)).orderBy(desc(webhookDeliveries.createdAt)).limit(40),
    ]);
    return res.json({ webhookEndpoints: endpoints, webhookDeliveries: deliveries });
  });

  app.post('/api/webhooks', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const direction = b.direction === 'inbound' ? 'inbound' : 'outbound';
    let url = String(b.url || '').trim();
    if (direction === 'outbound') {
      const check = validateExternalAiEndpoint(url);
      if (!check.ok) return res.status(400).json({ error: check.error });
      url = check.normalizedUrl;
    }
    const id = `wh-${crypto.randomBytes(6).toString('hex')}`;
    const envVar = String(b.signingKeyEnvVar || 'WEBHOOK_SIGNING_SECRET').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '') || 'WEBHOOK_SIGNING_SECRET';
    await db.insert(webhookEndpoints).values({
      id,
      workspaceId,
      name: String(b.name || 'Webhook').trim().slice(0, 100),
      direction,
      url,
      events: Array.isArray(b.events) ? b.events.map(String) : ['*'],
      signingKeyEnvVar: envVar,
      enabled: b.enabled !== false,
    });
    const [row] = await db.select().from(webhookEndpoints).where(eq(webhookEndpoints.id, id));
    return res.status(201).json({ webhook: row });
  });

  app.delete('/api/webhooks/:id', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    await db.delete(webhookEndpoints).where(and(eq(webhookEndpoints.id, String(req.params.id)), eq(webhookEndpoints.workspaceId, workspaceId)));
    return res.json({ ok: true });
  });

  app.post('/api/webhooks/:id/test', async (req: AuthReq, res: Response) => {
    const workspaceId = String((req.body as Record<string, unknown>)?.workspaceId || req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const out = await dispatchWorkspaceWebhook(workspaceId, 'webhook.test', { test: true }, String(req.params.id));
    if (out.matched === 0) return res.status(404).json({ error: 'This webhook does not exist or is turned off.' });
    return res.json(out);
  });

  // 10. Team RBAC & Enterprise IAM
  app.get('/api/members', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const rows = await db.select().from(workspaceMembers).where(eq(workspaceMembers.workspaceId, workspaceId)).orderBy(desc(workspaceMembers.createdAt));
    return res.json({ workspaceMembers: rows });
  });

  app.post('/api/members', requirePermission('members:manage'), async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const email = String(b.email || '').trim().toLowerCase();
    if (!email.includes('@')) return res.status(400).json({ error: 'Valid email address is required.' });
    const role = ['owner', 'admin', 'cfo', 'manager', 'editor', 'viewer'].includes(String(b.role)) ? String(b.role) : 'viewer';
    const id = `mem-${crypto.randomBytes(6).toString('hex')}`;
    await db.insert(workspaceMembers).values({
      id,
      workspaceId,
      email,
      displayName: String(b.displayName || email.split('@')[0]).slice(0, 80),
      role,
      departmentIds: Array.isArray(b.departmentIds) ? b.departmentIds.map(String) : [],
      status: 'invited',
      mfaRequired: Boolean(b.mfaRequired),
      invitedByUid: req.user?.uid ?? null,
    });
    await helpers.writeAudit(workspaceId, req, 'member.invited', 'workspace_member', id, `Invited ${email} with role ${role}.`);
    const [row] = await db.select().from(workspaceMembers).where(eq(workspaceMembers.id, id));
    return res.status(201).json({ member: row });
  });

  app.patch('/api/members/:id', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const patch: Record<string, unknown> = {};
    if (b.role && ['owner', 'admin', 'cfo', 'manager', 'editor', 'viewer'].includes(String(b.role))) patch.role = String(b.role);
    if (b.status && ['invited', 'active', 'suspended'].includes(String(b.status))) patch.status = String(b.status);
    if (b.mfaRequired !== undefined) patch.mfaRequired = Boolean(b.mfaRequired);
    if (Array.isArray(b.departmentIds)) patch.departmentIds = b.departmentIds.map(String);
    await db.update(workspaceMembers).set(patch).where(and(eq(workspaceMembers.id, String(req.params.id)), eq(workspaceMembers.workspaceId, workspaceId)));
    const [row] = await db.select().from(workspaceMembers).where(and(eq(workspaceMembers.id, String(req.params.id)), eq(workspaceMembers.workspaceId, workspaceId)));
    return res.json({ member: row });
  });

  app.delete('/api/members/:id', requirePermission('members:manage'), async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    await db.delete(workspaceMembers).where(and(eq(workspaceMembers.id, String(req.params.id)), eq(workspaceMembers.workspaceId, workspaceId)));
    return res.json({ ok: true });
  });

  // 11. Fine-Tuning, LoRA Adapter & Model Promotion Registry
  app.get('/api/training-jobs', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const rows = await db.select().from(trainingJobs).where(eq(trainingJobs.workspaceId, workspaceId)).orderBy(desc(trainingJobs.createdAt));
    return res.json({ trainingJobs: rows });
  });

  app.post('/api/training-jobs', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const examples = await db.select().from(trainingExamples).where(and(eq(trainingExamples.workspaceId, workspaceId), eq(trainingExamples.status, 'approved')));
    const name = String(b.name || 'Workspace Adapter v1').trim().slice(0, 100);
    const baseModel = String(b.baseModel || 'llama3.2').trim().slice(0, 120);
    const method = ['ollama_modelfile', 'lora', 'qlora', 'dpo', 'prompt_tuning'].includes(String(b.method)) ? String(b.method) : 'qlora';
    const epochs = Math.max(1, Math.min(20, Number(b.epochs || 3)));
    const learningRate = Math.max(1e-6, Math.min(0.01, Number(b.learningRate || 0.0002)));
    const loraRank = Math.max(4, Math.min(128, Number(b.loraRank || 16)));
    const cfg = buildTrainingConfigs({ name, baseModel, method, epochs, learningRate, loraRank });
    const id = `trj-${crypto.randomBytes(6).toString('hex')}`;
    await db.insert(trainingJobs).values({
      id,
      workspaceId,
      name,
      baseModel,
      providerType: String(b.providerType || 'ollama'),
      method,
      datasetCount: examples.length,
      epochs,
      learningRate,
      loraRank,
      status: 'draft',
      configYaml: method === 'ollama_modelfile' ? cfg.ollamaModelfile : cfg.axolotlYaml,
      adapterRef: String(b.adapterRef || ''),
      notes: String(b.notes || ''),
    });
    const [row] = await db.select().from(trainingJobs).where(eq(trainingJobs.id, id));
    return res.status(201).json({ trainingJob: row, configs: cfg });
  });

  app.post('/api/training-jobs/:id/promote', requirePermission('training:manage'), async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const action = b.action === 'rollback' ? 'rolled_back' : 'promoted';
    await db
      .update(trainingJobs)
      .set({
        status: action,
        promotedAt: action === 'promoted' ? new Date() : null,
        evalScorePct: b.evalScorePct !== undefined ? Number(b.evalScorePct) : undefined,
        adapterRef: b.adapterRef !== undefined ? String(b.adapterRef) : undefined,
      })
      .where(and(eq(trainingJobs.id, String(req.params.id)), eq(trainingJobs.workspaceId, workspaceId)));
    await helpers.writeAudit(workspaceId, req, `training_job.${action}`, 'training_job', String(req.params.id), `Marked adapter job ${action}.`);
    const [row] = await db.select().from(trainingJobs).where(and(eq(trainingJobs.id, String(req.params.id)), eq(trainingJobs.workspaceId, workspaceId)));
    return res.json({ trainingJob: row });
  });

  app.delete('/api/training-jobs/:id', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    await db.delete(trainingJobs).where(and(eq(trainingJobs.id, String(req.params.id)), eq(trainingJobs.workspaceId, workspaceId)));
    return res.json({ ok: true });
  });

  // 12. Multimodal Studio (OCR, Transcription, TTS, Open-Source Image Gen)
  app.get('/api/media-assets', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const rows = await db.select().from(mediaAssets).where(eq(mediaAssets.workspaceId, workspaceId)).orderBy(desc(mediaAssets.createdAt)).limit(50);
    return res.json({ mediaAssets: rows });
  });

  app.get('/api/media-assets/:id/file', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const file = await readMediaFile(workspaceId, String(req.params.id));
    if (!file) return res.status(404).json({ error: 'This file is not stored here.' });
    res.setHeader('Content-Type', file.type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.end(file.data);
  });

  app.delete('/api/media-assets/:id', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    await db.delete(mediaAssets).where(and(eq(mediaAssets.id, String(req.params.id)), eq(mediaAssets.workspaceId, workspaceId)));
    return res.json({ ok: true });
  });

  app.post('/api/media/ocr', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const base64Data = String(b.base64Data || '').trim();
    if (!base64Data) return res.status(400).json({ error: 'base64Data is required.' });
    try {
      const mode = (['invoice', 'receipt', 'contract', 'general'].includes(String(b.extractMode)) ? String(b.extractMode) : 'invoice') as 'invoice' | 'receipt' | 'contract' | 'general';
      const out = await extractStructuredOcr({
        workspaceId,
        mimeType: String(b.mimeType || 'image/png'),
        base64Data,
        extractMode: mode,
        preferOpenSource: Boolean(b.preferOpenSource),
      });
      const id = `med-${crypto.randomBytes(6).toString('hex')}`;
      await db.insert(mediaAssets).values({
        id,
        workspaceId,
        title: String(b.title || `OCR ${mode}`).slice(0, 120),
        mediaType: 'ocr_extract',
        provider: out.provider,
        model: out.model,
        mimeType: String(b.mimeType || 'image/png'),
        extractedText: out.extractedText,
        structuredJson: out.structured,
      });
      return res.json({ id, ...out });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'OCR extraction failed.' });
    }
  });

  app.post('/api/media/transcribe', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const base64Data = String(b.base64Data || '').trim();
    if (!base64Data) return res.status(400).json({ error: 'base64Data is required.' });
    try {
      const out = await transcribeAudioMedia({ base64Data, mimeType: String(b.mimeType || 'audio/webm') });
      const id = `med-${crypto.randomBytes(6).toString('hex')}`;
      await db.insert(mediaAssets).values({
        id,
        workspaceId,
        title: String(b.title || 'Audio Transcript').slice(0, 120),
        mediaType: 'transcript',
        provider: out.provider,
        model: out.model,
        mimeType: String(b.mimeType || 'audio/webm'),
        extractedText: out.text,
      });
      return res.json({ id, ...out });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Audio transcription failed.' });
    }
  });

  app.post('/api/media/tts', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const text = String(b.text || '').trim();
    if (!text) return res.status(400).json({ error: 'text is required.' });
    try {
      const out = await synthesizeBriefingSpeech({ text, voice: b.voice ? String(b.voice) : undefined });
      return res.json(out);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'TTS synthesis failed.' });
    }
  });

  app.post('/api/media/generate-image', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const prompt = String(b.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'prompt is required.' });
    try {
      const out = await generateOpenSourceImageAsset({ prompt, size: b.size ? String(b.size) : '1024x1024' });
      const saved = await saveMedia({
        workspaceId,
        title: String(b.title || prompt.slice(0, 60)),
        mediaType: 'image',
        provider: out.provider,
        model: out.model,
        prompt,
        mimeType: out.mimeType,
      }, out.contentUrl);
      return res.json({ ...out, id: saved.id });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Open-source image generation failed.' });
    }
  });

  // 13. Native pgvector Diagnostics
  app.get('/api/vector/status', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const rows = await db.select().from(knowledgeVectors).where(eq(knowledgeVectors.workspaceId, workspaceId));
    return res.json({
      pgVectorEnabled: (await checkDatabaseHealth()).pgVectorEnabled,
      vectorCount: rows.length,
      models: Array.from(new Set(rows.map((r) => `${r.embeddingModel} (${r.dimensions}d)`))),
    });
  });

  // 14. Open-Source + Multiverse Model Catalog (never returns secret values)
  app.get('/api/models/catalog', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const envFlags: Record<string, boolean> = {
      GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY?.trim()),
      OLLAMA_BASE_URL: Boolean(process.env.OLLAMA_BASE_URL?.trim()),
      OPENAI_COMPAT_API_KEY: Boolean(process.env.OPENAI_COMPAT_API_KEY?.trim()),
      WHISPER_BASE_URL: Boolean(process.env.WHISPER_BASE_URL?.trim()),
      TTS_BASE_URL: Boolean(process.env.TTS_BASE_URL?.trim()),
      IMAGE_GEN_BASE_URL: Boolean(process.env.IMAGE_GEN_BASE_URL?.trim()),
      IMAGE_EDIT_BASE_URL: Boolean(process.env.IMAGE_EDIT_BASE_URL?.trim()),
      VIDEO_GEN_BASE_URL: Boolean(process.env.VIDEO_GEN_BASE_URL?.trim()),
      MUSIC_GEN_BASE_URL: Boolean(process.env.MUSIC_GEN_BASE_URL?.trim()),
      THREE_D_GEN_BASE_URL: Boolean(process.env.THREE_D_GEN_BASE_URL?.trim()),
      NLLB_BASE_URL: Boolean(process.env.NLLB_BASE_URL?.trim()),
    };
    const items = MULTIVERSE_MODEL_CATALOG.map((m) => ({
      ...m,
      configured: Boolean(envFlags[m.envVarHint]),
    }));
    return res.json({ models: items, envFlags });
  });

  // 15. Smart Provider Routing Chain Preview & Sync All
  app.post('/api/routing/preview', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const tier = (['fast', 'balanced', 'deep', 'local', 'vision', 'tools'].includes(String(b.tier))
      ? String(b.tier)
      : 'balanced') as RouteTaskTier;
    const [providers, guardrails] = await Promise.all([
      db.select().from(aiProviders).where(eq(aiProviders.workspaceId, workspaceId)),
      ensureWorkspaceGuardrails(workspaceId),
    ]);
    const plan = buildProviderRoutingPlan(
      providers.map((p) => ({ ...p, envConfigured: isProviderEnvConfigured(p) })),
      {
        tier,
        preferredProviderId: b.preferredProviderId ? String(b.preferredProviderId) : undefined,
        autoRoutingEnabled: guardrails?.autoRoutingEnabled ?? true,
      },
    );
    return res.json({
      tier,
      autoRoutingEnabled: guardrails?.autoRoutingEnabled ?? true,
      chain: plan.map((p, idx) => ({
        order: idx + 1,
        role: idx === 0 ? 'primary' : 'fallback',
        id: p.id,
        name: p.name,
        providerType: p.providerType,
        chatModel: p.chatModel,
        status: p.status,
      })),
    });
  });

  app.post('/api/ai-providers/sync-all', async (req: AuthReq, res: Response) => {
    const workspaceId = String((req.body as Record<string, unknown>)?.workspaceId || req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const providers = await db.select().from(aiProviders).where(eq(aiProviders.workspaceId, workspaceId));
    const results: Array<{ id: string; name: string; status: string; latencyMs: number | null; modelsFound: number; message: string }> = [];
    for (const p of providers) {
      try {
        const probe = await testProviderConnection(p);
        const status = probe.status || (probe.ok ? 'active' : 'error');
        await db
          .update(aiProviders)
          .set({
            status,
            lastLatencyMs: probe.latencyMs ?? null,
            discoveredModels: probe.discoveredModels ?? [],
            lastCheckedAt: new Date(),
          })
          .where(eq(aiProviders.id, p.id));
        results.push({ id: p.id, name: p.name, status, latencyMs: probe.latencyMs ?? null, modelsFound: probe.discoveredModels?.length ?? 0, message: probe.message });
      } catch (err) {
        results.push({ id: p.id, name: p.name, status: 'error', latencyMs: null, modelsFound: 0, message: err instanceof Error ? err.message : 'Probe error' });
      }
    }
    return res.json({ synced: results.length, results });
  });

  // 16. Dual-Speaker Podcast Briefing & Multilingual Translate+Speak
  app.post('/api/media/podcast', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const script = String(b.script || '').trim();
    if (!script) return res.status(400).json({ error: 'script is required.' });
    try {
      const out = await synthesizePodcastDialogue({
        script,
        hostOneVoice: b.hostOneVoice ? String(b.hostOneVoice) : undefined,
        hostTwoVoice: b.hostTwoVoice ? String(b.hostTwoVoice) : undefined,
      });
      const saved = await saveMedia({
        workspaceId,
        title: String(b.title || 'Dual-Speaker Briefing').slice(0, 120),
        mediaType: 'audio_tts',
        provider: out.provider,
        model: out.model,
        prompt: script.slice(0, 400),
        mimeType: out.mimeType,
      }, out.base64Audio);
      return res.json({ ...out, id: saved.id });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Podcast synthesis failed.' });
    }
  });

  app.post('/api/media/translate-speech', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const text = String(b.text || '').trim();
    const targetLanguage = String(b.targetLanguage || 'French').trim().slice(0, 40);
    if (!text) return res.status(400).json({ error: 'text is required.' });
    try {
      const out = await translateAndSpeak({
        workspaceId,
        text,
        targetLanguage,
        voice: b.voice ? String(b.voice) : undefined,
      });
      return res.json(out);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Translation & speech failed.' });
    }
  });

  // 17. Open-Source Video, Storyboard, Music & Jingle Studio
  app.post('/api/media/generate-video', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const prompt = String(b.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'prompt is required.' });
    try {
      const out = await generateOpenSourceVideoAsset({ prompt, durationSec: Number(b.durationSec || 5) });
      const saved = await saveMedia({
        workspaceId,
        title: String(b.title || prompt.slice(0, 60)),
        mediaType: 'video',
        provider: out.provider,
        model: out.model,
        prompt,
        mimeType: out.mimeType,
      }, out.contentUrl);
      return res.json({ ...out, id: saved.id });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Video generation failed.' });
    }
  });

  app.post('/api/media/storyboard', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const brief = String(b.brief || '').trim();
    if (!brief) return res.status(400).json({ error: 'brief is required.' });
    try {
      const out = await generateVideoStoryboard({ workspaceId, brief, platform: String(b.platform || 'Reels / Shorts / TikTok') });
      const id = `med-${crypto.randomBytes(6).toString('hex')}`;
      await db.insert(mediaAssets).values({
        id,
        workspaceId,
        title: String((out.structured as { title?: string }).title || brief.slice(0, 60)).slice(0, 120),
        mediaType: 'video_plan',
        provider: out.provider,
        model: out.model,
        prompt: brief.slice(0, 400),
        mimeType: 'application/json',
        extractedText: out.rawText,
        structuredJson: out.structured,
      });
      return res.json({ id, ...out });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Storyboard generation failed.' });
    }
  });

  app.post('/api/media/generate-music', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const prompt = String(b.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'prompt is required.' });
    try {
      const out = await generateOpenSourceMusicAsset({ prompt, durationSec: Number(b.durationSec || 15) });
      const saved = await saveMedia({
        workspaceId,
        title: String(b.title || prompt.slice(0, 60)),
        mediaType: 'music',
        provider: out.provider,
        model: out.model,
        prompt,
        mimeType: out.mimeType,
      }, out.contentUrl);
      return res.json({ ...out, id: saved.id });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Music generation failed.' });
    }
  });

  app.post('/api/media/jingle-script', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const brief = String(b.brief || '').trim();
    if (!brief) return res.status(400).json({ error: 'brief is required.' });
    try {
      const out = await generateJingleConcept({ workspaceId, brief });
      return res.json(out);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Soundtrack brief failed.' });
    }
  });

  // 18. One-Click OCR JSON → Invoice Draft / Contract Draft / Knowledge Base Doc
  app.post('/api/media/ocr-to-record', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const targetType = String(b.targetType || '').trim();
    const s = (b.structured ?? {}) as Record<string, unknown>;

    try {
      if (targetType === 'invoice') {
        const id = `inv-${crypto.randomBytes(6).toString('hex')}`;
        const amount = Number(s.amountUsd ?? s.totalUsd);
        const from = String(s.counterparty || s.vendor || '').trim();
        if (!(amount > 0) || !from) {
          return res.status(400).json({ error: 'The scan does not show who sent the invoice or the amount. Please enter this invoice by hand.' });
        }
        const number = String(s.invoiceNumber || (await nextCode('invoice', workspaceId))).slice(0, 40);
        const counterparty = from.slice(0, 120);
        await db.insert(invoices).values({
          id,
          workspaceId,
          number,
          counterparty,
          type: 'payable',
          category: String(s.category || 'Operations').slice(0, 60),
          amountUsd: amount,
          currency: String(s.currency || 'USD').slice(0, 8),
          status: 'awaiting_approval',
          dueDate: String(s.dueDate || '').slice(0, 20),
        });
        await helpers.writeAudit(workspaceId, req, 'ocr.created_invoice', 'invoice', id, `Draft invoice ${number} created from OCR scan ($${amount}).`);
        return res.status(201).json({ ok: true, targetType: 'invoice', id, number });
      }
      if (targetType === 'contract') {
        const id = `ctr-${crypto.randomBytes(6).toString('hex')}`;
        const title = String(s.title || `${s.counterparty || 'Scanned'} Contract`).slice(0, 120);
        await db.insert(contracts).values({
          id,
          workspaceId,
          title,
          valueUsd: Math.max(0, Number(s.valueUsd ?? 0) || 0),
          status: 'awaiting_approval',
          startDate: String(s.startDate || '').slice(0, 20),
          renewalDate: String(s.renewalDate || '').slice(0, 20),
        });
        await helpers.writeAudit(workspaceId, req, 'ocr.created_contract', 'contract', id, `Draft contract "${title}" created from OCR scan.`);
        return res.status(201).json({ ok: true, targetType: 'contract', id, title });
      }
      if (targetType === 'knowledge') {
        const id = `kb-${crypto.randomBytes(6).toString('hex')}`;
        const title = String(s.title || s.counterparty || s.vendor || 'OCR Document Extract').slice(0, 140);
        const content = typeof s.text === 'string' && s.text.trim() ? s.text : JSON.stringify(s, null, 2);
        await db.insert(knowledgeItems).values({
          id,
          workspaceId,
          title,
          scope: 'Research',
          category: 'ocr',
          summary: content.slice(0, 200),
          content,
          sourceType: 'upload',
          sourceRef: 'vision-ocr',
          status: 'published',
        });
        const idx = await indexKnowledgeDocument(workspaceId, id, { skipEmbeddings: false });
        return res.status(201).json({ ok: true, targetType: 'knowledge', id, title, ...idx });
      }
      return res.status(400).json({ error: 'targetType must be invoice, contract, or knowledge.' });
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed creating record from OCR.' });
    }
  });

  // 19. Live A/B Benchmark Runner for Fine-Tuning / LoRA Training Jobs
  app.post('/api/training-jobs/:id/benchmark', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const result = await runTrainingJobBenchmark({
        workspaceId,
        jobId: String(req.params.id),
        candidateProviderId: b.candidateProviderId ? String(b.candidateProviderId) : undefined,
        candidateModel: b.candidateModel ? String(b.candidateModel) : undefined,
      });
      await helpers.writeAudit(
        workspaceId,
        req,
        'training_job.benchmarked',
        'training_job',
        String(req.params.id),
        `A/B benchmark: baseline ${result.baselinePct}% vs candidate ${result.candidatePct}% (${result.recommendation}).`,
      );
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'A/B benchmark failed.' });
    }
  });

  // 20. Open-Source Safety / Brand-Safety Moderation Classifier
  app.post('/api/guardrails/moderate', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const text = String(b.text || '').trim();
    if (!text) return res.status(400).json({ error: 'text is required.' });
    try {
      const result = await runSafetyModerationScan({
        workspaceId,
        text,
        channel: b.channel ? String(b.channel) : 'general',
      });
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Moderation scan failed.' });
    }
  });

  // 21. Multi-Model Consensus Arena (parallel Gemini + Open-Source comparison)
  app.post('/api/ai/consensus', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const prompt = String(b.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'prompt is required.' });
    try {
      const result = await runMultiModelConsensus({
        workspaceId,
        prompt,
        providerIds: Array.isArray(b.providerIds) ? b.providerIds.map(String) : undefined,
      });
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Consensus run failed.' });
    }
  });

  // 22. Deterministic Cashflow & Revenue Forecast (real SQL time-series)
  app.post('/api/analytics/forecast', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const result = await runCashflowForecast({
        workspaceId,
        horizonMonths: Number(b.horizonMonths || 3),
      });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Forecast failed.' });
    }
  });

  // 23. pgvector Semantic Duplicate / Conflicting Knowledge Detector
  app.post('/api/knowledge/detect-conflicts', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const result = await detectKnowledgeDuplicates({
        workspaceId,
        threshold: b.threshold !== undefined ? Number(b.threshold) : 0.88,
      });
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Duplicate scan failed.' });
    }
  });

  // 24. Direct Open-Source Ollama Model Pull
  app.post('/api/ai-providers/ollama-pull', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const out = await pullOllamaModel(String(b.model || ''));
      await helpers.writeAudit(workspaceId, req, 'ollama.pulled_model', 'ai_provider', 'ollama', `Pulled open-source model ${out.model}.`);
      return res.json(out);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Ollama pull failed.' });
    }
  });

  // 25. Multi-Speaker Meeting Diarization & Action Items (pyannote-style + structured LLM)
  app.post('/api/media/diarize-meeting', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const transcript = String(b.transcript || '').trim();
    if (!transcript) return res.status(400).json({ error: 'transcript is required.' });
    try {
      const out = await diarizeAndAnalyzeMeeting({
        workspaceId,
        transcript,
        title: b.title ? String(b.title) : undefined,
      });
      await helpers.writeAudit(workspaceId, req, 'meeting.diarized', 'meeting', 'diarization', `Analyzed meeting transcript (${out.speakers.length} speaker(s), ${out.actionItems.length} action item(s)).`);
      return res.json(out);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Meeting analysis failed.' });
    }
  });

  // 26. Zero-Shot Structured Schema Extractor (NuExtract / GLiNER style)
  app.post('/api/extract/structured', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const text = String(b.text || '').trim();
    if (!text) return res.status(400).json({ error: 'text is required.' });
    const rawType = String(b.schemaType || 'lead');
    const schemaType = (['lead', 'invoice', 'contract_terms', 'pii_entities', 'custom_json'].includes(rawType)
      ? rawType
      : 'lead') as 'lead' | 'invoice' | 'contract_terms' | 'pii_entities' | 'custom_json';
    try {
      const out = await extractStructuredSchema({
        workspaceId,
        text,
        schemaType,
        customSchema: b.customSchema ? String(b.customSchema) : undefined,
      });
      return res.json(out);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Extraction failed.' });
    }
  });

  // 27. Workspace Knowledge Graph (real PostgreSQL cross-entity relations)
  app.post('/api/knowledge/graph', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const out = await buildWorkspaceKnowledgeGraph({ workspaceId });
      return res.json(out);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Knowledge graph query failed.' });
    }
  });

  // 28. Open-Source Batch Private Translator (NLLB-200 / TranslateGemma)
  app.post('/api/media/translate-text', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const text = String(b.text || '').trim();
    if (!text) return res.status(400).json({ error: 'text is required.' });
    const targetLanguages = Array.isArray(b.targetLanguages) ? b.targetLanguages.map(String) : ['French', 'Arabic'];
    const glossary = Array.isArray(b.glossary) ? b.glossary.map(String) : [];
    try {
      const out = await translateBatchText({ workspaceId, text, targetLanguages, glossary });
      return res.json(out);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Batch translation failed.' });
    }
  });

  // 29. Open-Source 3D Asset & GLTF Spec Generator (Hunyuan3D-2 / TRELLIS / TripoSR)
  app.post('/api/media/generate-3d', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const prompt = String(b.prompt || '').trim();
    if (!prompt) return res.status(400).json({ error: 'prompt is required.' });
    try {
      const out = await generateOpenSource3dAsset({
        workspaceId,
        prompt,
        style: b.style ? String(b.style) : undefined,
      });
      const id = `med-${crypto.randomBytes(6).toString('hex')}`;
      await db.insert(mediaAssets).values({
        id,
        workspaceId,
        title: `3D: ${prompt.slice(0, 60)}`,
        mediaType: 'video_plan',
        prompt: `[3D] ${prompt}`,
        provider: out.mode === 'rendered' ? 'THREE_D_GEN_BASE_URL' : 'Multiverse 3D Spec',
        model: out.model,
        mimeType: out.mode === 'rendered' ? 'model/gltf-binary' : 'application/json',
        contentUrl: out.assetUrl || '',
        extractedText: out.notice,
        structuredJson: out.spec ?? { assetUrl: out.assetUrl },
      });
      await helpers.writeAudit(workspaceId, req, 'media.generated_3d', 'media', id, `Generated 3D ${out.mode} asset for "${prompt.slice(0, 48)}".`);
      return res.json({ id, ...out });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : '3D generation failed.' });
    }
  });

  // 30. Tabular Anomaly & Statistical Diagnostics (real SQL tables)
  app.post('/api/analytics/tabular-diagnostics', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const rawDs = String(b.dataset || 'invoices');
    const dataset = (['invoices', 'clients', 'opportunities', 'tickets', 'journal_entries'].includes(rawDs)
      ? rawDs
      : 'invoices') as 'invoices' | 'clients' | 'opportunities' | 'tickets' | 'journal_entries';
    try {
      const out = await runTabularDiagnostics({ workspaceId, dataset });
      return res.json(out);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Tabular diagnostics failed.' });
    }
  });

  // 31. Autonomous Deep Research Agent (DeerFlow / Open Deep Research over KB + SQL + Web)
  app.post('/api/ai/deep-research', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const topic = String(b.topic || '').trim();
    if (!topic) return res.status(400).json({ error: 'topic is required.' });
    try {
      const out = await runDeepResearchAgent({
        workspaceId,
        topic,
        includeWeb: Boolean(b.includeWeb),
      });
      await helpers.writeAudit(workspaceId, req, 'ai.deep_research', 'research', 'deep_research', `Deep Research report for "${topic.slice(0, 60)}" (${out.citations.length} KB citations, ${out.coveragePct}% coverage).`);
      return res.json(out);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Deep research failed.' });
    }
  });

  // 32. UI-TARS / Browser-Use Workflow Planner (auditable SOP + Playwright TS export)
  app.post('/api/agent/computer-use-plan', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const goal = String(b.goal || '').trim();
    if (!goal) return res.status(400).json({ error: 'goal is required.' });
    try {
      const out = await planComputerUseWorkflow({
        workspaceId,
        goal,
        targetUrl: b.targetUrl ? String(b.targetUrl) : undefined,
      });
      return res.json(out);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Computer-use workflow planning failed.' });
    }
  });

  // 33. Open-Source Image Edit / Upscale / Background Removal Studio
  app.post('/api/media/edit-image', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const imageBase64 = String(b.imageBase64 || '').trim();
    if (!imageBase64) return res.status(400).json({ error: 'imageBase64 is required.' });
    const rawOp = String(b.operation || 'edit');
    const operation = (['edit', 'upscale', 'remove_bg'].includes(rawOp) ? rawOp : 'edit') as 'edit' | 'upscale' | 'remove_bg';
    try {
      const out = await editOrTransformImage({
        workspaceId,
        imageBase64,
        mimeType: String(b.mimeType || 'image/png'),
        operation,
        instruction: String(b.instruction || ''),
      });
      const saved = await saveMedia({
        workspaceId,
        title: `Image ${operation}: ${String(b.instruction || 'Transform').slice(0, 50)}`,
        mediaType: 'image',
        provider: out.provider,
        model: out.model,
        prompt: String(b.instruction || operation).slice(0, 300),
        mimeType: 'image/png',
      }, out.contentUrl);
      return res.json({ ...out, id: saved.id });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Image edit failed.' });
    }
  });

  // 34. Expressive Voice Dubbing (Chatterbox / F5-TTS / CosyVoice 2 OR Gemini TTS)
  app.post('/api/media/dub-voice', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const text = String(b.text || '').trim();
    if (!text) return res.status(400).json({ error: 'text is required.' });
    const rawEmotion = String(b.emotion || 'executive');
    const emotion = (['executive', 'enthusiastic', 'calm', 'urgent'].includes(rawEmotion) ? rawEmotion : 'executive') as
      | 'executive'
      | 'enthusiastic'
      | 'calm'
      | 'urgent';
    try {
      const out = await synthesizeExpressiveDubbing({
        text,
        emotion,
        voice: b.voice ? String(b.voice) : undefined,
        referenceVoiceNote: b.referenceVoiceNote ? String(b.referenceVoiceNote) : undefined,
      });
      const saved = await saveMedia({
        workspaceId,
        title: `Dub (${emotion}): ${text.slice(0, 48)}`,
        mediaType: 'audio_tts',
        provider: out.provider,
        model: out.model,
        prompt: text.slice(0, 300),
        mimeType: out.mimeType,
      }, out.base64Audio);
      return res.json({ ...out, id: saved.id });
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Voice dubbing failed.' });
    }
  });

  // 35. Persistent Agent Episodic & Semantic Memory (Mem0 / Letta)
  app.get('/api/agents/memories', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const agentId = req.query.agentId ? String(req.query.agentId).trim() : undefined;
    const rows = await listAgentMemories(workspaceId, agentId);
    return res.json({ memories: rows });
  });

  app.post('/api/agents/memories', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const memory = await createAgentMemory({
        workspaceId,
        agentId: b.agentId ? String(b.agentId) : null,
        memoryType: (['episodic', 'semantic', 'procedural', 'preference'].includes(String(b.memoryType))
          ? String(b.memoryType)
          : 'semantic') as 'episodic' | 'semantic' | 'procedural' | 'preference',
        topic: b.topic ? String(b.topic) : 'general',
        content: String(b.content || ''),
        salienceScore: b.salienceScore !== undefined ? Number(b.salienceScore) : 0.85,
      });
      await helpers.writeAudit(workspaceId, req, 'agent_memory.created', 'agent_memory', memory.id, `Saved ${memory.memoryType} memory (${memory.topic}).`);
      return res.status(201).json({ memory });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'Failed saving agent memory.' });
    }
  });

  app.post('/api/agents/memories/recall', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const query = String(b.query || '').trim();
    if (!query) return res.status(400).json({ error: 'query is required.' });
    const memories = await recallRelevantMemories({
      workspaceId,
      query,
      agentId: b.agentId ? String(b.agentId) : undefined,
      limit: Number(b.limit || 6),
    });
    return res.json({ memories });
  });

  app.delete('/api/agents/memories/:id', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    await db.delete(agentMemories).where(and(eq(agentMemories.id, String(req.params.id)), eq(agentMemories.workspaceId, workspaceId)));
    return res.json({ ok: true });
  });

  // 36. A2A Multi-Agent Swarm & Reflection Engine
  app.get('/api/agents/swarm', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const runs = await db.select().from(swarmRuns).where(eq(swarmRuns.workspaceId, workspaceId)).orderBy(desc(swarmRuns.createdAt)).limit(20);
    return res.json({ swarmRuns: runs });
  });

  app.post('/api/agents/swarm', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const objective = String(b.objective || '').trim();
    if (!objective) return res.status(400).json({ error: 'objective is required.' });
    try {
      const result = await runMultiAgentSwarm({
        workspaceId,
        objective,
        maxSpecialists: Number(b.maxSpecialists || 3),
        saveMemory: b.saveMemory !== false,
      });
      await helpers.writeAudit(workspaceId, req, 'agent_swarm.executed', 'swarm_run', result.id, `Executed A2A swarm (${result.specialistSteps.length} specialists) for "${objective.slice(0, 60)}".`);
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Multi-agent swarm run failed.' });
    }
  });

  // 37. GraphRAG Hybrid Multi-Hop Retrieval
  app.post('/api/knowledge/graph-rag', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const query = String(b.query || '').trim();
    if (!query) return res.status(400).json({ error: 'query is required.' });
    try {
      const result = await runGraphRagQuery({ workspaceId, query });
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'GraphRAG query failed.' });
    }
  });

  // 38. Safe Read-Only Natural-Language-to-SQL Business Analyst
  app.post('/api/analytics/nl2sql', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const question = String(b.question || '').trim();
    if (!question) return res.status(400).json({ error: 'question is required.' });
    try {
      const result = await runNaturalLanguageToSql({ workspaceId, question });
      await helpers.writeAudit(workspaceId, req, 'analytics.nl2sql', 'analytics', 'nl2sql', `Read-only SQL query (${result.rowCount} rows) on ${result.referencedTables.join(', ')}.`);
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'NL2SQL execution failed.' });
    }
  });

  // 39. Real-Time LLM & Guardrail Observability Metrics
  app.get('/api/observability/metrics', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const metrics = await getWorkspaceObservabilityMetrics(workspaceId);
      return res.json(metrics);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Observability query failed.' });
    }
  });

  // 40. Automated Red-Team Adversarial Security Stress Test
  app.post('/api/guardrails/red-team', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const report = runDeterministicRedTeamSuite();
    await helpers.writeAudit(workspaceId, req, 'guardrails.red_team', 'guardrails', workspaceId, `Executed adversarial suite: ${report.passedProbes}/${report.totalProbes} probes passed.`);
    return res.json(report);
  });

  // 41. Open A2A Protocol Agent Card Descriptor
  app.get('/api/a2a/agent-card', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https');
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000');
    const card = await getWorkspaceA2aCard(workspaceId, process.env.APP_URL?.trim() || `${proto}://${host}`);
    return res.json(card);
  });

  // 42. Multi-Agent Executive Council Chambers Debate
  app.post('/api/agents/council-debate', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const initiative = String(b.initiative || '').trim();
    if (!initiative) return res.status(400).json({ error: 'initiative is required.' });
    try {
      const result = await runExecutiveCouncilDebate({
        workspaceId,
        initiative,
        budgetUsd: b.budgetUsd !== undefined ? Number(b.budgetUsd) : undefined,
        recordDecision: b.recordDecision !== false,
      });
      await helpers.writeAudit(
        workspaceId,
        req,
        'council.debated',
        'council',
        result.recordedDecisionId || workspaceId,
        `Council debate on "${initiative.slice(0, 60)}" resolved ${result.consensus.resolution} (${result.consensus.overallScore}/100).`,
      );
      return res.json(result);
    } catch (err) {
      return res.status(502).json({ error: err instanceof Error ? err.message : 'Council debate failed.' });
    }
  });

  // 43. DPO Alignment & Preference Pair Curation
  app.post('/api/training/dpo/curate', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const prompt = String(b.prompt || '').trim();
    const chosen = String(b.chosen || '').trim();
    const rejected = String(b.rejected || '').trim();
    if (!prompt || !chosen || !rejected) {
      return res.status(400).json({ error: 'prompt, chosen, and rejected are all required.' });
    }
    try {
      const result = await curateDpoPreferencePair({
        workspaceId,
        domain: String(b.domain || 'general').trim(),
        prompt,
        chosen,
        rejected,
        rationale: String(b.rationale || 'Human executive preference alignment.').trim(),
        source: String(b.source || 'executive_feedback').trim(),
        departmentId: b.departmentId ? String(b.departmentId) : undefined,
        agentId: b.agentId ? String(b.agentId) : undefined,
      });
      await helpers.writeAudit(
        workspaceId,
        req,
        'training.dpo_curated',
        'training_example',
        result.id,
        `Curated DPO alignment pair for domain ${result.pair.domain}.`,
      );
      return res.status(201).json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to curate DPO pair.' });
    }
  });

  // 44. DPO Preference Dataset Export (Axolotl JSONL + Alignment Metrics)
  app.get('/api/training/dpo/export', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const result = await exportDpoDataset(workspaceId);
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to export DPO dataset.' });
    }
  });

  // 45. Frontier Financial IRR & Capital Hurdle Rate Modeling
  app.post('/api/analytics/financial-model', async (req: AuthReq, res: Response) => {
    const b = req.body as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    let result: ReturnType<typeof runFinancialIrrModeling>;
    try {
      result = runFinancialIrrModeling({
        initialOutlay: Number(b.initialOutlay),
        cashflows: Array.isArray(b.cashflows) ? b.cashflows.map(Number) : [],
        discountRate: b.discountRate === undefined ? 0.1 : Number(b.discountRate),
      });
    } catch (err) {
      return res.status(400).json({ error: err instanceof Error ? err.message : 'These numbers cannot be used.' });
    }
    try {
      await helpers.writeAudit(
        workspaceId,
        req,
        'analytics.financial_model',
        'analytics',
        workspaceId,
        `Financial IRR model: Outlay $${result.initialOutlay}, IRR ${result.irrPercentage ?? 'N/A'}%, NPV $${result.npv} (${result.verdict}).`,
      );
      return res.json(result);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Financial model failed.' });
    }
  });

  // 46. Secret-free server capability & modality configuration status
  app.get('/api/system/config-status', async (_req: AuthReq, res: Response) => {
    const status = await sharedAppCache.getOrLoad(
      'system:config-status',
      () => Promise.resolve(getSafeConfigDiagnostics()),
      15_000,
    );
    return res.json(status);
  });

  // 47. PostgreSQL + pgvector health & table row counts
  app.get('/api/system/database-health', async (_req: AuthReq, res: Response) => {
    try {
      const [health, stats] = await Promise.all([
        checkDatabaseHealth(),
        getDatabaseTableStats().catch(() => ({ tableCount: 0, tables: [] })),
      ]);
      return res.status(health.ok ? 200 : 503).json({
        ...health,
        tableCount: stats.tableCount,
        tables: stats.tables,
      });
    } catch (err) {
      return res.status(503).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Database health check failed.',
      });
    }
  });

  // 48. AI Provider Circuit Breaker snapshots & manual reset
  app.get('/api/ai/circuit-breakers', async (_req: AuthReq, res: Response) => {
    return res.json({
      breakers: sharedAiModelManager.getAllSnapshots(),
    });
  });

  app.post('/api/ai/circuit-breakers/:providerId/reset', requirePermission('agents:manage'), async (req: AuthReq, res: Response) => {
    const providerId = String(req.params.providerId || '').trim();
    const workspaceId = String((req.body as Record<string, unknown>)?.workspaceId || req.query.workspaceId || '').trim();
    if (!providerId) {
      return res.status(400).json({ error: 'providerId is required.' });
    }
    const reset = sharedAiModelManager.reset(providerId);
    if (workspaceId) {
      await helpers.writeAudit(
        workspaceId,
        req,
        'ai.circuit_breaker_reset',
        'ai_provider',
        providerId,
        reset ? `Reset circuit breaker for provider ${providerId}.` : `Attempted reset for untracked provider ${providerId}.`,
      );
    }
    return res.json({ ok: true, reset, snapshot: sharedAiModelManager.getSnapshot(providerId) });
  });

  // 49. Token count & model cost estimator
  app.post('/api/ai/estimate-cost', async (req: AuthReq, res: Response) => {
    try {
      const b = req.body as Record<string, unknown>;
      const model = assertNonEmptyString(b.model, 'model', { maxLen: 160 });
      const promptText = optionalString(b.promptText, 'promptText', { maxLen: 200_000 }) ?? '';
      const estimatedInputTokens =
        b.inputTokens !== undefined
          ? assertFiniteNumber(b.inputTokens, 'inputTokens', { min: 0, max: 10_000_000 })
          : estimateTokenCount(promptText);
      const estimatedOutputTokens =
        b.outputTokens !== undefined
          ? assertFiniteNumber(b.outputTokens, 'outputTokens', { min: 0, max: 10_000_000 })
          : Math.max(128, Math.round(estimatedInputTokens * 0.5));
      const estimate = estimateModelCost(model, estimatedInputTokens, estimatedOutputTokens);
      return res.json(estimate);
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode ?? 400;
      return res.status(status).json({ error: err instanceof Error ? err.message : 'Invalid cost estimation request.' });
    }
  });

  // 50. Probe configured open-source AI server endpoints
  app.post('/api/integrations/probe-endpoints', async (req: AuthReq, res: Response) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = String(b.workspaceId || '').trim();
    if (workspaceId && !(await requireWs(req, res, workspaceId))) return;
    const results = await probeOpenSourceEndpoints();
    return res.json({
      probedAt: new Date().toISOString(),
      endpoints: results,
      summary: {
        total: results.length,
        configured: results.filter((r) => r.configured).length,
        reachable: results.filter((r) => r.reachable).length,
      },
    });
  });

  // 51. Customer cohort retention matrix backed by PostgreSQL clients & invoices
  app.get('/api/analytics/cohorts', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    const maxPeriodsRaw = Number(req.query.maxPeriods ?? 6);
    const maxPeriods = Number.isFinite(maxPeriodsRaw) ? Math.max(2, Math.min(24, Math.floor(maxPeriodsRaw))) : 6;
    try {
      const data = await sharedAppCache.getOrLoad(
        `analytics:cohorts:${workspaceId}:${maxPeriods}`,
        () => getWorkspaceCohortRetention(workspaceId, maxPeriods),
        20_000,
      );
      return res.json(data);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to compute cohort retention.' });
    }
  });

  // 52. Unified cross-department executive digest
  app.get('/api/analytics/executive-digest', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!(await requireWs(req, res, workspaceId))) return;
    try {
      const digest = await sharedAppCache.getOrLoad(
        `analytics:digest:${workspaceId}`,
        () => getWorkspaceExecutiveDigest(workspaceId),
        10_000,
      );
      return res.json(digest);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to build executive digest.' });
    }
  });

  // 53. Caller's resolved RBAC role & permissions inside the workspace
  app.get('/api/rbac/permissions', async (req: AuthReq, res: Response) => {
    const workspaceId = String(req.query.workspaceId || '').trim();
    if (!workspaceId) {
      return res.status(400).json({ error: 'workspaceId is required.' });
    }
    const access = await resolveWorkspaceAccess(workspaceId, req.user);
    if (!access) {
      return res.status(403).json({ error: 'Forbidden: workspace access denied.' });
    }
    return res.json(access);
  });
}


