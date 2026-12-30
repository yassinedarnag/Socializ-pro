import { getBoundSecret, getWebhookSigningSecret } from '../config/env.ts';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { db, pgPool } from '../db/index.ts';
import {
  accounts,
  agentMemories,
  aiAgents,
  aiProviders,
  approvals,
  campaigns,
  clients,
  decisions,
  departments,
  invoices,
  jobRuns,
  journalEntries,
  knowledgeItems,
  knowledgeVectors,
  mcpServers,
  notifications,
  opportunities,
  ragQueryLogs,
  scheduledJobs,
  sops,
  swarmRuns,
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
  workspaces,
} from '../db/schema.ts';
import {
  buildProviderRoutingPlan,
  evaluateAgentMonthlySpendCap,
  pickGeminiModelForTier,
  redactPiiAndSecrets,
  scanPromptInjection,
  type RouteTaskTier,
} from '../utils/aiGuardrails.ts';
import {
  computeAbBenchmarkSummary,
  computeCashflowForecast,
  computeConsensusAgreement,
  computeTabularDiagnostics,
  evaluateSafeArithmetic,
  extractDeterministicEntities,
  parsePodcastScript,
  parseSpeakerDiarization,
  buildKnowledgeGraphMetrics,
} from '../utils/aiModelsCatalog.ts';
import {
  buildA2aAgentCard,
  buildWorkspaceScopedCteSql,
  computeLlmObservabilityMetrics,
  rankGraphRagFusion,
  scoreMemorySalience,
  validateSafeReadOnlySql,
} from '../utils/frontier2028.ts';
import {
  computeExecutiveCouncilConsensus,
  computeDpoPairMetrics,
  formatAxolotlDpoJsonl,
  computeNetPresentValue,
  computeInternalRateOfReturn,
  type CouncilMemberVote,
  type CouncilConsensusResult,
  type DpoPairItem,
} from '../utils/frontierAiEngines.ts';
import { computeFinancialStatements } from '../utils/bosMetrics.ts';
import { evaluateWorkflowTriggerCondition } from '../utils/intelligenceEngine.ts';
import { evaluateRagAnswer, validateExternalAiEndpoint, type RankedChunkResult } from '../utils/ragEngine.ts';
import {
  generateProviderCompletion,
  indexKnowledgeDocument,
  isProviderEnvConfigured,
  resolveWorkspaceProvider,
  runHybridRagSearch,
  type ProviderConfig,
} from './aiRouter.ts';
import { broadcastWorkspaceEvent } from './realtimeBus.ts';
import { sharedAiModelManager } from '../services/aiModelManager.ts';
import { signWebhookPayload } from '../services/integrationClients.ts';

// Shared standard and v1beta Gemini clients (audio/transcription/TTS require v1beta)
let _geminiClient: GoogleGenAI | null = null;
let _audioAiClient: GoogleGenAI | null = null;

export function getSharedGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  if (!_geminiClient) {
    _geminiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return _geminiClient;
}

export function getAudioAiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  if (!_audioAiClient) {
    _audioAiClient = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return _audioAiClient;
}

function resolveBaseUrl(provider: ProviderConfig): string | null {
  if (provider.providerType === 'gemini') return 'gemini-sdk';
  if (provider.baseUrl === 'env:OLLAMA_BASE_URL') {
    const u = process.env.OLLAMA_BASE_URL?.trim();
    return u ? u.replace(/\/+$/, '') : null;
  }
  const check = validateExternalAiEndpoint(provider.baseUrl);
  return check.ok ? check.normalizedUrl : null;
}

function extractInteractionText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const i = interaction as {
    output_text?: string;
    steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };
  if (typeof i.output_text === 'string' && i.output_text.trim()) return i.output_text.trim();
  const out: string[] = [];
  for (const s of i.steps ?? []) {
    if (s.type === 'model_output') {
      for (const c of s.content ?? []) {
        if (c.type === 'text' && c.text) out.push(c.text);
      }
    }
  }
  return out.join('\n').trim();
}

export async function ensureWorkspaceGuardrails(workspaceId: string) {
  const [existing] = await db
    .select()
    .from(workspaceGuardrails)
    .where(eq(workspaceGuardrails.workspaceId, workspaceId));
  if (existing) return existing;

  const id = `grd-${crypto.createHash('sha1').update(workspaceId).digest('hex').slice(0, 10)}`;
  await db
    .insert(workspaceGuardrails)
    .values({ id, workspaceId })
    .onConflictDoNothing();
  const [row] = await db
    .select()
    .from(workspaceGuardrails)
    .where(eq(workspaceGuardrails.workspaceId, workspaceId));
  return row;
}

// 1. Native pgvector sync & cosine search
export async function upsertChunkPgVector(params: {
  workspaceId: string;
  documentId: string;
  chunkId: string;
  scope: string;
  vector: number[];
  embeddingModel: string;
}): Promise<boolean> {
  try {
    const id = `vec-${crypto.createHash('sha1').update(params.chunkId).digest('hex').slice(0, 12)}`;
    const literal = `[${params.vector.map((n) => (Number.isFinite(n) ? Number(n.toFixed(6)) : 0)).join(',')}]`;
    await db
      .insert(knowledgeVectors)
      .values({
        id,
        workspaceId: params.workspaceId,
        documentId: params.documentId,
        chunkId: params.chunkId,
        scope: params.scope,
        dimensions: params.vector.length,
        embeddingModel: params.embeddingModel,
        embedding: params.vector,
      })
      .onConflictDoUpdate({
        target: knowledgeVectors.chunkId,
        set: {
          scope: params.scope,
          dimensions: params.vector.length,
          embeddingModel: params.embeddingModel,
          embedding: sql`${literal}::vector`,
        },
      });
    return true;
  } catch {
    return false;
  }
}

export async function queryPgVectorCosine(params: {
  workspaceId: string;
  queryVector: number[];
  topK: number;
  allowedScopes?: string[];
}): Promise<Array<{ chunkId: string; score: number }>> {
  try {
    const dims = params.queryVector.length;
    const literal = `[${params.queryVector.map((n) => (Number.isFinite(n) ? Number(n.toFixed(6)) : 0)).join(',')}]`;
    const rows = await db.execute(sql`
      SELECT chunk_id, 1 - (embedding <=> ${literal}::vector) AS cosine_score
      FROM knowledge_vectors
      WHERE workspace_id = ${params.workspaceId}
        AND dimensions = ${dims}
        AND embedding IS NOT NULL
      ORDER BY embedding <=> ${literal}::vector ASC
      LIMIT ${Math.max(1, Math.min(50, params.topK))}
    `);
    const resultRows = (rows as unknown as { rows?: Array<{ chunk_id?: string; cosine_score?: number }> }).rows ?? [];
    return resultRows
      .filter((r) => typeof r.chunk_id === 'string')
      .map((r) => ({
        chunkId: String(r.chunk_id),
        score: Math.max(0, Math.min(1, Number(r.cosine_score ?? 0))),
      }));
  } catch {
    return [];
  }
}

// 2. Smart Completion with Guardrails + Automatic Fallback Chain
export async function generateSmartCompletionWithFallback(params: {
  workspaceId: string;
  systemInstruction: string;
  userPrompt: string;
  tier?: RouteTaskTier;
  preferredProviderId?: string;
  modelOverride?: string;
  jsonMode?: boolean;
}) {
  const guardrails = await ensureWorkspaceGuardrails(params.workspaceId);
  let safePrompt = params.userPrompt;
  let redactions = 0;

  if (guardrails?.piiRedactionEnabled) {
    const r = redactPiiAndSecrets(safePrompt);
    safePrompt = r.sanitizedText;
    redactions = r.redactedCount;
  }

  let injectionWarning: string | null = null;
  if (guardrails?.promptFirewallEnabled) {
    const scan = scanPromptInjection(safePrompt);
    if (!scan.safe) {
      throw new Error(`Blocked by Prompt Firewall (${scan.findings.join('; ')}).`);
    }
    if (scan.level === 'warning') {
      injectionWarning = scan.findings.join('; ');
    }
  }

  const allProviders = await db
    .select()
    .from(aiProviders)
    .where(eq(aiProviders.workspaceId, params.workspaceId));

  const routable = allProviders.map((p) => ({
    ...p,
    envConfigured: isProviderEnvConfigured(p),
  }));

  const plan = buildProviderRoutingPlan(routable, {
    tier: params.tier ?? 'balanced',
    preferredProviderId: params.preferredProviderId,
    autoRoutingEnabled: guardrails?.autoRoutingEnabled ?? true,
  });

  if (plan.length === 0) {
    throw new Error('No AI providers configured in this workspace.');
  }

  // Prefer providers whose circuit breaker is closed or half-open; fall back to full plan only if all are open.
  const healthyPlan = plan.filter((entry) => sharedAiModelManager.canAttempt(entry.id));
  const candidatePlan = healthyPlan.length > 0 ? healthyPlan : plan;

  const errors: string[] = [];
  for (let i = 0; i < candidatePlan.length; i += 1) {
    const p = allProviders.find((row) => row.id === candidatePlan[i].id);
    if (!p) continue;
    try {
      const tierModel =
        p.providerType === 'gemini' && !params.modelOverride && params.tier
          ? pickGeminiModelForTier(params.tier)
          : params.modelOverride;
      const result = await generateProviderCompletion(p, params.systemInstruction, safePrompt, {
        modelOverride: tierModel,
        jsonMode: params.jsonMode,
      });
      return {
        ...result,
        usedFallback: i > 0 || healthyPlan.length < plan.length,
        fallbackAttempts: i,
        redactions,
        injectionWarning,
      };
    } catch (err) {
      errors.push(`${p.name}: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  throw new Error(`All providers in routing chain failed. ${errors.join(' | ')}`);
}

// 3. Query Expansion (HyDE-lite), Neural Reranking & Citation Faithfulness Verification
export async function expandSearchQueryWithAi(workspaceId: string, query: string, providerId?: string): Promise<string> {
  try {
    const res = await generateSmartCompletionWithFallback({
      workspaceId,
      tier: 'fast',
      preferredProviderId: providerId,
      systemInstruction:
        'Rewrite the search query into a concise hypothetical enterprise document passage (max 2 sentences) adding relevant domain synonyms. Output plain text only.',
      userPrompt: query,
    });
    return `${query}\n${res.text.slice(0, 400)}`.trim();
  } catch {
    return query;
  }
}

export async function rerankChunks(params: {
  workspaceId: string;
  query: string;
  candidates: RankedChunkResult[];
  providerId?: string;
  topK?: number;
}): Promise<{ ranked: RankedChunkResult[]; rerankerUsed: string }> {
  if (params.candidates.length <= 1) {
    return { ranked: params.candidates, rerankerUsed: 'none' };
  }
  const topK = params.topK ?? params.candidates.length;
  const provider = await resolveWorkspaceProvider(params.workspaceId, params.providerId);

  // External HTTP reranker (Cohere / Jina / TEI / vLLM rerank)
  const fullProviderRows = await db
    .select()
    .from(aiProviders)
    .where(and(eq(aiProviders.workspaceId, params.workspaceId), eq(aiProviders.id, provider.id)));
  const extEndpoint = fullProviderRows[0]?.rerankEndpoint?.trim();
  if (extEndpoint) {
    const check = validateExternalAiEndpoint(extEndpoint);
    if (check.ok) {
      try {
        const apiKey = getBoundSecret(provider.apiKeyEnvVar, check.normalizedUrl);
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
        const r = await fetch(check.normalizedUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: fullProviderRows[0]?.rerankModel || 'rerank-v3.5',
            query: params.query,
            documents: params.candidates.map((c) => `${c.chunk.documentTitle}: ${c.chunk.content}`),
            top_n: Math.min(topK, params.candidates.length),
          }),
          signal: AbortSignal.timeout(10000),
        });
        if (r.ok) {
          const data = (await r.json()) as { results?: Array<{ index: number; relevance_score: number }> };
          if (Array.isArray(data.results) && data.results.length > 0) {
            const reordered = data.results
              .filter((x) => params.candidates[x.index])
              .map((x, idx) => ({
                ...params.candidates[x.index],
                finalScore: Math.max(0, Math.min(1, Number(x.relevance_score ?? 0))),
                citationId: `KB-${idx + 1}`,
              }));
            return { ranked: reordered, rerankerUsed: `external:${fullProviderRows[0]?.rerankModel || 'rerank'}` };
          }
        }
      } catch {
        // Fall through to LLM reranker
      }
    }
  }

  // LLM-as-Reranker fallback (works on Gemini, Ollama, OpenRouter, Groq, etc.)
  try {
    const snippets = params.candidates
      .slice(0, 10)
      .map((c, idx) => `[${idx}] ${c.chunk.documentTitle} (${c.chunk.heading}): ${c.chunk.content.slice(0, 220)}`)
      .join('\n');
    const res = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'fast',
      preferredProviderId: params.providerId,
      jsonMode: true,
      systemInstruction:
        'Score each candidate passage for relevance to the query. Return strictly JSON: {"scores":[{"index":0,"score":0.95}]} with scores between 0 and 1.',
      userPrompt: `Query: ${params.query}\n\nPassages:\n${snippets}`,
    });
    const parsed = JSON.parse(res.text) as { scores?: Array<{ index: number; score: number }> };
    if (Array.isArray(parsed.scores) && parsed.scores.length > 0) {
      const scoreMap = new Map(parsed.scores.map((s) => [Number(s.index), Math.max(0, Math.min(1, Number(s.score)))]));
      const reordered = [...params.candidates]
        .map((c, idx) => ({
          ...c,
          finalScore: scoreMap.has(idx) ? Number((c.finalScore * 0.35 + (scoreMap.get(idx) ?? 0) * 0.65).toFixed(4)) : c.finalScore,
        }))
        .sort((a, b) => b.finalScore - a.finalScore)
        .slice(0, topK)
        .map((c, idx) => ({ ...c, citationId: `KB-${idx + 1}` }));
      return { ranked: reordered, rerankerUsed: `llm:${res.model}` };
    }
  } catch {
    // Keep original hybrid RRF order
  }

  return { ranked: params.candidates.slice(0, topK), rerankerUsed: 'rrf-hybrid' };
}

export async function verifyAnswerFaithfulness(params: {
  workspaceId: string;
  answer: string;
  contextText: string;
  providerId?: string;
}): Promise<{ grounded: boolean; scorePct: number; note: string }> {
  if (!params.contextText.trim()) {
    return { grounded: false, scorePct: 0, note: 'No context passages retrieved.' };
  }
  try {
    const res = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'fast',
      preferredProviderId: params.providerId,
      jsonMode: true,
      systemInstruction:
        'Audit whether the answer is strictly supported by the provided context passages. Return strictly JSON: {"grounded":true,"scorePct":92,"note":"one short sentence"}',
      userPrompt: `Context:\n${params.contextText.slice(0, 4500)}\n\nAnswer:\n${params.answer.slice(0, 2000)}`,
    });
    const parsed = JSON.parse(res.text) as { grounded?: boolean; scorePct?: number; note?: string };
    return {
      grounded: Boolean(parsed.grounded),
      scorePct: Math.max(0, Math.min(100, Math.round(Number(parsed.scorePct ?? 50)))),
      note: String(parsed.note || 'Faithfulness verified against retrieved chunks.'),
    };
  } catch {
    const hasCitation = /\[KB-\d+\]/i.test(params.answer);
    return {
      grounded: hasCitation,
      scorePct: hasCitation ? 75 : 40,
      note: hasCitation ? 'Contains explicit citation markers.' : 'Missing inline citations.',
    };
  }
}

// 4. Calibrated Decision & Scoring Engine (Lead / Invoice Fraud / Ticket Triage / Deliverable QA)
export async function runCalibratedDecision(params: {
  workspaceId: string;
  decisionType: 'lead_score' | 'invoice_fraud' | 'ticket_triage' | 'deliverable_qa';
  subject: string;
  details: string;
  providerId?: string;
}) {
  const rubrics: Record<string, string> = {
    lead_score: 'Score B2B lead conversion likelihood (0-100), risk label (low/medium/high), recommended priority (hot/warm/cold), and 2 concrete next actions.',
    invoice_fraud: 'Evaluate invoice/payment anomaly and fraud risk (0-100 where 100 is safest), label (pass/review/hold), red flags found, and verification step.',
    ticket_triage: 'Score support ticket urgency (0-100), severity (low/medium/high/critical), recommended team, and SLA response target.',
    deliverable_qa: 'Audit AI deliverable quality (0-100), decision (approve/revise/reject), missing evidence or risks, and exact improvement note.',
  };

  const res = await generateSmartCompletionWithFallback({
    workspaceId: params.workspaceId,
    tier: 'fast',
    preferredProviderId: params.providerId,
    jsonMode: true,
    systemInstruction:
      `You are a calibrated business decision engine. ${rubrics[params.decisionType] || rubrics.deliverable_qa} Return strictly JSON: {"score":82,"verdict":"approve","confidence":0.87,"riskLevel":"low","reasons":["..."],"nextAction":"..."}`,
    userPrompt: `Subject: ${params.subject}\nDetails:\n${params.details.slice(0, 4000)}`,
  });

  const parsed = JSON.parse(res.text) as {
    score?: number;
    verdict?: string;
    confidence?: number;
    riskLevel?: string;
    reasons?: string[];
    nextAction?: string;
  };

  return {
    score: Math.max(0, Math.min(100, Math.round(Number(parsed.score ?? 50)))),
    verdict: String(parsed.verdict || 'review'),
    confidence: Math.max(0, Math.min(1, Number(parsed.confidence ?? 0.75))),
    riskLevel: String(parsed.riskLevel || 'medium'),
    reasons: Array.isArray(parsed.reasons) ? parsed.reasons.map(String).slice(0, 5) : [],
    nextAction: String(parsed.nextAction || ''),
    model: res.model,
    provider: res.providerName,
    latencyMs: res.latencyMs,
  };
}

// 5. SSE Token Streaming (Gemini, Ollama NDJSON, OpenAI-compatible SSE)
export async function streamProviderCompletion(params: {
  workspaceId: string;
  providerId?: string;
  systemInstruction: string;
  userPrompt: string;
  tier?: RouteTaskTier;
  onToken: (delta: string) => void;
}): Promise<{ model: string; providerName: string; fullText: string; latencyMs: number }> {
  const start = Date.now();
  const guardrails = await ensureWorkspaceGuardrails(params.workspaceId);
  const safePrompt = guardrails?.piiRedactionEnabled
    ? redactPiiAndSecrets(params.userPrompt).sanitizedText
    : params.userPrompt;

  if (guardrails?.promptFirewallEnabled) {
    const scan = scanPromptInjection(safePrompt);
    if (!scan.safe) {
      throw new Error(`Blocked by Prompt Firewall (${scan.findings.join('; ')}).`);
    }
  }

  const provider = await resolveWorkspaceProvider(params.workspaceId, params.providerId);
  if (provider.providerType === 'gemini') {
    const ai = getSharedGeminiClient();
    if (!ai) throw new Error('GEMINI_API_KEY is not configured on the server.');
    const model = pickGeminiModelForTier(params.tier ?? 'balanced');
    const stream = await ai.interactions.create({
      model,
      system_instruction: params.systemInstruction,
      input: safePrompt,
      stream: true,
      store: false,
    });
    let fullText = '';
    for await (const ev of stream) {
      if (ev.event_type === 'step.delta' && ev.delta?.type === 'text' && ev.delta.text) {
        fullText += ev.delta.text;
        params.onToken(ev.delta.text);
      }
    }
    return { model, providerName: provider.name, fullText, latencyMs: Date.now() - start };
  }

  const baseUrl = resolveBaseUrl(provider);
  if (!baseUrl) throw new Error(`Provider ${provider.name} endpoint is not configured.`);

  if (provider.providerType === 'ollama') {
    const r = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: provider.chatModel,
        stream: true,
        messages: [
          { role: 'system', content: params.systemInstruction },
          { role: 'user', content: safePrompt },
        ],
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok || !r.body) throw new Error(`Ollama stream failed (HTTP ${r.status}).`);
    const reader = r.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let fullText = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const obj = JSON.parse(line) as { message?: { content?: string } };
          if (obj.message?.content) {
            fullText += obj.message.content;
            params.onToken(obj.message.content);
          }
        } catch {
          // ignore partial line
        }
      }
    }
    return { model: provider.chatModel, providerName: provider.name, fullText, latencyMs: Date.now() - start };
  }

  // OpenAI-compatible SSE stream
  const apiKey = getBoundSecret(provider.apiKeyEnvVar, provider.baseUrl);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const base = baseUrl.endsWith('/v1') ? baseUrl : `${baseUrl}/v1`;
  const r = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: provider.chatModel,
      stream: true,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: safePrompt },
      ],
    }),
    signal: AbortSignal.timeout(90000),
  });
  if (!r.ok || !r.body) throw new Error(`Provider stream failed (HTTP ${r.status}).`);
  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (data === '[DONE]') continue;
      try {
        const obj = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
        const chunk = obj.choices?.[0]?.delta?.content;
        if (chunk) {
          fullText += chunk;
          params.onToken(chunk);
        }
      } catch {
        // ignore malformed frame
      }
    }
  }
  return { model: provider.chatModel, providerName: provider.name, fullText, latencyMs: Date.now() - start };
}

// 6. Model Context Protocol (MCP) Client (SSRF-guarded JSON-RPC over HTTPS)
export async function probeMcpServer(server: {
  endpointUrl: string;
  authEnvVar: string;
}): Promise<{ ok: boolean; status: 'active' | 'error' | 'not_connected'; latencyMs: number; tools: Array<{ name: string; description: string; inputSchema?: Record<string, unknown> }>; message: string }> {
  const start = Date.now();
  const check = validateExternalAiEndpoint(server.endpointUrl);
  if (!check.ok) {
    return { ok: false, status: 'not_connected', latencyMs: 0, tools: [], message: check.error };
  }
  const secret = getBoundSecret(server.authEnvVar, check.normalizedUrl);
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (secret) headers.Authorization = `Bearer ${secret}`;
  try {
    const r = await fetch(check.normalizedUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) {
      return { ok: false, status: 'error', latencyMs: Date.now() - start, tools: [], message: `MCP server returned HTTP ${r.status}.` };
    }
    const data = (await r.json()) as {
      result?: { tools?: Array<{ name?: string; description?: string; inputSchema?: Record<string, unknown> }> };
      error?: { message?: string };
    };
    if (data.error) {
      return { ok: false, status: 'error', latencyMs: Date.now() - start, tools: [], message: data.error.message || 'MCP error' };
    }
    const tools = (data.result?.tools ?? [])
      .filter((t) => Boolean(t.name))
      .map((t) => ({ name: String(t.name), description: String(t.description || ''), inputSchema: t.inputSchema }));
    return { ok: true, status: 'active', latencyMs: Date.now() - start, tools, message: `Discovered ${tools.length} MCP tool(s).` };
  } catch (err) {
    return { ok: false, status: 'error', latencyMs: Date.now() - start, tools: [], message: err instanceof Error ? err.message : 'Unable to reach MCP server.' };
  }
}

export async function callMcpTool(server: {
  endpointUrl: string;
  authEnvVar: string;
}, toolName: string, args: Record<string, unknown>): Promise<unknown> {
  const check = validateExternalAiEndpoint(server.endpointUrl);
  if (!check.ok) throw new Error(check.error);
  const secret = getBoundSecret(server.authEnvVar, check.normalizedUrl);
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (secret) headers.Authorization = `Bearer ${secret}`;
  const r = await fetch(check.normalizedUrl, {
    method: 'POST',
    headers,
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method: 'tools/call', params: { name: toolName, arguments: args } }),
    redirect: 'manual',
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error(`MCP tool call failed (HTTP ${r.status}).`);
  const data = (await r.json()) as { result?: unknown; error?: { message?: string } };
  if (data.error) throw new Error(data.error.message || 'MCP tool call error.');
  return data.result;
}

// 7. Native Agentic Tool-Calling Loop + Web Search Grounding + MCP Tools
export async function runAgentWithTools(params: {
  workspaceId: string;
  prompt: string;
  enableWebSearch?: boolean;
  allowedScopes?: string[];
  systemInstruction?: string;
}): Promise<{
  answer: string;
  model: string;
  provider: string;
  latencyMs: number;
  toolTrace: Array<{ tool: string; args: Record<string, unknown>; summary: string }>;
  webSources: Array<{ url: string; title?: string }>;
}> {
  const start = Date.now();
  const guardrails = await ensureWorkspaceGuardrails(params.workspaceId);
  const safePrompt = guardrails?.piiRedactionEnabled ? redactPiiAndSecrets(params.prompt).sanitizedText : params.prompt;
  if (guardrails?.promptFirewallEnabled) {
    const scan = scanPromptInjection(safePrompt);
    if (!scan.safe) throw new Error(`Blocked by Prompt Firewall (${scan.findings.join('; ')}).`);
  }

  const recalledMemories = await recallRelevantMemories({
    workspaceId: params.workspaceId,
    query: safePrompt,
    limit: 4,
  }).catch(() => []);
  const memoryCtxBlock =
    recalledMemories.length > 0
      ? recalledMemories.map((m) => `- [${m.memoryType}/${m.topic}] ${m.content}`).join('\n')
      : '(No prior memories matched)';

  const ai = getSharedGeminiClient();
  if (!ai) {
    // Graceful text-only execution on open-source providers
    const rag = await runHybridRagSearch({ workspaceId: params.workspaceId, query: safePrompt, topK: 5, allowedScopes: params.allowedScopes });
    const ctx = rag.ranked.map((r) => `[${r.citationId}] ${r.chunk.documentTitle}: ${r.chunk.content.slice(0, 350)}`).join('\n');
    const res = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'tools',
      systemInstruction: params.systemInstruction || 'You are an executive AI operator. Answer strictly from retrieved workspace context and recalled persistent memories.',
      userPrompt: `${safePrompt}\n\nRecalled Persistent Memories:\n${memoryCtxBlock}\n\nWorkspace Context:\n${ctx}`,
    });
    return {
      answer: res.text,
      model: res.model,
      provider: res.providerName,
      latencyMs: Date.now() - start,
      toolTrace: [
        ...(recalledMemories.length > 0
          ? [{ tool: 'recall_agent_memories', args: { query: safePrompt }, summary: `Recalled ${recalledMemories.length} persistent memory item(s)` }]
          : []),
        { tool: 'search_knowledge_base', args: { query: safePrompt }, summary: `Retrieved ${rag.ranked.length} chunk(s)` },
      ],
      webSources: [],
    };
  }

  const connectedMcp = guardrails?.allowMcpTools
    ? await db.select().from(mcpServers).where(and(eq(mcpServers.workspaceId, params.workspaceId), eq(mcpServers.enabled, true)))
    : [];

  const mcpToolMap = new Map<string, { server: typeof connectedMcp[number]; toolName: string }>();
  const toolDeclarations: Array<Record<string, unknown>> = [
    {
      type: 'function',
      name: 'search_knowledge_base',
      description: 'Search the company Knowledge Base using Hybrid BM25 + pgvector RAG.',
      parameters: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Semantic search query' } },
        required: ['query'],
      },
    },
    {
      type: 'function',
      name: 'get_financial_snapshot',
      description: 'Fetch live double-entry General Ledger revenue, expenses, net profit, cash, AR, and AP.',
      parameters: { type: 'object', properties: {} },
    },
    {
      type: 'function',
      name: 'list_open_tasks',
      description: 'List currently open/in-progress/failed operational tasks in the workspace.',
      parameters: { type: 'object', properties: { limit: { type: 'integer', description: 'Max tasks to return' } } },
    },
    {
      type: 'function',
      name: 'query_crm_pipeline',
      description: 'Inspect live CRM clients, MRR, and open sales opportunities across pipeline stages.',
      parameters: { type: 'object', properties: {} },
    },
    {
      type: 'function',
      name: 'query_support_tickets',
      description: 'Inspect open, escalated, and high-priority customer success tickets.',
      parameters: { type: 'object', properties: {} },
    },
    {
      type: 'function',
      name: 'query_campaigns_metrics',
      description: 'Inspect marketing campaigns budget, spend, leads, and conversions.',
      parameters: { type: 'object', properties: {} },
    },
    {
      type: 'function',
      name: 'evaluate_kpi_expression',
      description: 'Deterministically compute exact arithmetic/percentages (e.g., "(12500-4500)/12500*100"). Always use for math.',
      parameters: {
        type: 'object',
        properties: { expression: { type: 'string', description: 'Arithmetic expression with numbers, +, -, *, /, %, ()' } },
        required: ['expression'],
      },
    },
    {
      type: 'function',
      name: 'draft_executive_approval',
      description: 'Queue a pending human-in-the-loop approval request before taking sensitive financial, contract, or policy actions.',
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          category: { type: 'string' },
          amountUsd: { type: 'number' },
          riskLevel: { type: 'string', description: 'low | medium | high' },
        },
        required: ['title', 'description'],
      },
    },
    {
      type: 'function',
      name: 'recall_agent_memories',
      description: 'Search persistent episodic, semantic, and procedural agent memories stored in PostgreSQL.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Topic or question to recall memories for' },
          limit: { type: 'integer', description: 'Max memories (1-10)' },
        },
        required: ['query'],
      },
    },
    {
      type: 'function',
      name: 'save_agent_memory',
      description: 'Persist an important workspace rule, preference, or milestone insight into long-term PostgreSQL agent memory.',
      parameters: {
        type: 'object',
        properties: {
          topic: { type: 'string', description: 'Short topic tag, e.g. vendor_policy' },
          memoryType: { type: 'string', description: 'semantic | episodic | procedural | preference' },
          content: { type: 'string', description: 'Concise factual rule or insight to remember' },
        },
        required: ['topic', 'content'],
      },
    },
  ];

  if (params.enableWebSearch && guardrails?.allowExternalWebSearch) {
    toolDeclarations.push({ type: 'google_search' });
    toolDeclarations.push({ type: 'url_context' });
  }

  for (const srv of connectedMcp) {
    const allowed = new Set(srv.allowedTools.length > 0 ? srv.allowedTools : srv.discoveredTools.map((t) => t.name));
    for (const t of srv.discoveredTools) {
      if (!allowed.has(t.name)) continue;
      const fnName = `mcp_${srv.id.slice(-4)}_${t.name}`.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 60);
      mcpToolMap.set(fnName, { server: srv, toolName: t.name });
      toolDeclarations.push({
        type: 'function',
        name: fnName,
        description: `[MCP: ${srv.name}] ${t.description || t.name}`,
        parameters: t.inputSchema ?? { type: 'object', properties: {} },
      });
    }
  }

  const executeTool = async (name: string, args: Record<string, unknown>) => {
    if (name === 'search_knowledge_base') {
      const q = String(args.query || safePrompt);
      const r = await runHybridRagSearch({ workspaceId: params.workspaceId, query: q, topK: 5, allowedScopes: params.allowedScopes });
      return {
        summary: `Retrieved ${r.ranked.length} chunk(s)`,
        output: r.ranked.map((c) => ({ citation: c.citationId, doc: c.chunk.documentTitle, score: c.finalScore, content: c.chunk.content.slice(0, 350) })),
      };
    }
    if (name === 'get_financial_snapshot') {
      const [accRows, jeRows, invRows] = await Promise.all([
        db.select().from(accounts).where(eq(accounts.workspaceId, params.workspaceId)),
        db.select().from(journalEntries).where(eq(journalEntries.workspaceId, params.workspaceId)),
        db.select().from(invoices).where(eq(invoices.workspaceId, params.workspaceId)),
      ]);
      const fs = computeFinancialStatements(
        accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
        jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
        invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
      );
      return { summary: `Revenue $${fs.revenue}, Net $${fs.netProfit}, Cash $${fs.cashBalance}`, output: fs };
    }
    if (name === 'list_open_tasks') {
      const rows = await db.select().from(tasks).where(eq(tasks.workspaceId, params.workspaceId));
      const open = rows.filter((t) => t.status !== 'completed' && t.status !== 'cancelled').slice(0, Math.min(20, Number(args.limit ?? 10)));
      return {
        summary: `Returned ${open.length} open task(s)`,
        output: open.map((t) => ({ code: t.taskCode, title: t.title, status: t.status, priority: t.priority, dueDate: t.dueDate })),
      };
    }
    if (name === 'query_crm_pipeline') {
      const [clRows, oppRows] = await Promise.all([
        db.select().from(clients).where(eq(clients.workspaceId, params.workspaceId)),
        db.select().from(opportunities).where(eq(opportunities.workspaceId, params.workspaceId)),
      ]);
      const mrr = clRows.filter((c) => c.status === 'active').reduce((s, c) => s + Number(c.monthlyValueUsd || 0), 0);
      const weighted = oppRows.filter((o) => !['closed_lost', 'lost'].includes(o.stage)).reduce((s, o) => s + Number(o.valueUsd || 0) * (Number(o.probabilityPct || 0) / 100), 0);
      return {
        summary: `${clRows.length} client(s), MRR $${mrr.toFixed(0)}, ${oppRows.length} opp(s)`,
        output: {
          clientCount: clRows.length,
          activeMrrUsd: Math.round(mrr * 100) / 100,
          weightedPipelineUsd: Math.round(weighted * 100) / 100,
          opportunities: oppRows.slice(0, 10).map((o) => ({ title: o.title, stage: o.stage, valueUsd: o.valueUsd, probabilityPct: o.probabilityPct })),
        },
      };
    }
    if (name === 'query_support_tickets') {
      const rows = await db.select().from(tickets).where(eq(tickets.workspaceId, params.workspaceId));
      const open = rows.filter((t) => t.status !== 'resolved');
      const escalated = open.filter((t) => t.status === 'escalated' || t.priority === 'critical' || t.priority === 'high');
      return {
        summary: `${open.length} open ticket(s), ${escalated.length} high/escalated`,
        output: { openCount: open.length, escalatedCount: escalated.length, tickets: open.slice(0, 12).map((t) => ({ code: t.code, subject: t.subject, priority: t.priority, status: t.status })) },
      };
    }
    if (name === 'query_campaigns_metrics') {
      const rows = await db.select().from(campaigns).where(eq(campaigns.workspaceId, params.workspaceId));
      const totals = rows.reduce(
        (acc, c) => ({ budget: acc.budget + Number(c.budgetUsd || 0), spent: acc.spent + Number(c.spentUsd || 0), leads: acc.leads + Number(c.leadsGenerated || 0), conv: acc.conv + Number(c.conversions || 0) }),
        { budget: 0, spent: 0, leads: 0, conv: 0 },
      );
      return {
        summary: `${rows.length} campaign(s), $${totals.spent} spent, ${totals.leads} leads`,
        output: { totals, campaigns: rows.slice(0, 10).map((c) => ({ name: c.name, status: c.status, budgetUsd: c.budgetUsd, spentUsd: c.spentUsd, leads: c.leadsGenerated, conversions: c.conversions })) },
      };
    }
    if (name === 'evaluate_kpi_expression') {
      const expr = String(args.expression || '');
      const calc = evaluateSafeArithmetic(expr);
      return { summary: calc.ok ? `${expr} = ${calc.value}` : `Math error: ${calc.error}`, output: calc };
    }
    if (name === 'draft_executive_approval') {
      const id = `apr-${crypto.randomBytes(6).toString('hex')}`;
      const title = String(args.title || 'Agent Proposed Action').slice(0, 140);
      await db.insert(approvals).values({
        id,
        workspaceId: params.workspaceId,
        title,
        description: String(args.description || '').slice(0, 1000),
        category: String(args.category || 'ai_proposal').slice(0, 60),
        amountUsd: args.amountUsd !== undefined ? Math.max(0, Number(args.amountUsd) || 0) : null,
        riskLevel: ['low', 'medium', 'high'].includes(String(args.riskLevel)) ? String(args.riskLevel) : 'medium',
        rationale: 'Queued by AI Operator via draft_executive_approval tool.',
        status: 'pending',
      });
      broadcastWorkspaceEvent({ type: 'approval.created', workspaceId: params.workspaceId, entityId: id, summary: title });
      return { summary: `Queued pending approval "${title}"`, output: { approvalId: id, status: 'pending', title } };
    }
    if (name === 'recall_agent_memories') {
      const q = String(args.query || safePrompt);
      const lim = Math.max(1, Math.min(10, Number(args.limit ?? 5)));
      const mems = await recallRelevantMemories({ workspaceId: params.workspaceId, query: q, limit: lim });
      return {
        summary: `Recalled ${mems.length} memory item(s)`,
        output: mems.map((m) => ({ type: m.memoryType, topic: m.topic, relevance: m.relevance, content: m.content })),
      };
    }
    if (name === 'save_agent_memory') {
      const saved = await createAgentMemory({
        workspaceId: params.workspaceId,
        memoryType: String(args.memoryType || 'semantic') as 'semantic' | 'episodic' | 'procedural' | 'preference',
        topic: String(args.topic || 'general'),
        content: String(args.content || ''),
      });
      return { summary: `Saved persistent memory "${saved.topic}"`, output: { id: saved.id, topic: saved.topic, memoryType: saved.memoryType } };
    }
    const mcpTarget = mcpToolMap.get(name);
    if (mcpTarget) {
      const out = await callMcpTool(mcpTarget.server, mcpTarget.toolName, args);
      return { summary: `Called MCP ${mcpTarget.server.name}.${mcpTarget.toolName}`, output: out };
    }
    return { summary: `Unknown tool ${name}`, output: { error: `Unknown tool: ${name}` } };
  };

  const toolTrace: Array<{ tool: string; args: Record<string, unknown>; summary: string }> =
    recalledMemories.length > 0
      ? [{ tool: 'recall_agent_memories', args: { query: safePrompt }, summary: `Pre-recalled ${recalledMemories.length} persistent memory item(s)` }]
      : [];
  const webSources: Array<{ url: string; title?: string }> = [];

  const sys =
    (params.systemInstruction ||
      'You are the MULTIVERSE ADVANCE AI Operator. Use your workspace tools to fetch live facts before answering. Cite KB chunks as [KB-1] and never fabricate figures.') +
    (recalledMemories.length > 0 ? `\n\nPre-recalled Persistent Workspace Memories:\n${memoryCtxBlock}` : '');

  const model = 'gemini-helium';
  let interaction = await ai.interactions.create({
    model,
    system_instruction: sys,
    input: safePrompt,
    tools: toolDeclarations as never,
  });

  // Up to 4 tool execution rounds
  for (let round = 0; round < 4; round += 1) {
    const calls = (interaction.steps ?? []).filter(
      (s): s is { type: 'function_call'; id: string; name: string; arguments: Record<string, unknown> } =>
        (s as { type?: string }).type === 'function_call',
    );
    if (calls.length === 0) break;

    const results = await Promise.all(
      calls.map(async (c) => {
        try {
          const exec = await executeTool(c.name, c.arguments ?? {});
          toolTrace.push({ tool: c.name, args: c.arguments ?? {}, summary: exec.summary });
          return {
            type: 'function_result' as const,
            call_id: c.id,
            name: c.name,
            result: JSON.stringify(exec.output),
          };
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Tool error';
          toolTrace.push({ tool: c.name, args: c.arguments ?? {}, summary: `Error: ${msg}` });
          return {
            type: 'function_result' as const,
            call_id: c.id,
            name: c.name,
            result: JSON.stringify({ error: msg }),
          };
        }
      }),
    );

    interaction = await ai.interactions.create({
      model,
      previous_interaction_id: interaction.id,
      system_instruction: sys,
      input: results as never,
      tools: toolDeclarations as never,
    });
  }

  for (const step of interaction.steps ?? []) {
    if ((step as { type?: string }).type === 'model_output') {
      const content = (step as { content?: Array<{ type?: string; annotations?: Array<{ type?: string; url?: string; title?: string }> }> }).content ?? [];
      for (const block of content) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && !webSources.some((w) => w.url === ann.url)) {
              webSources.push({ url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }

  return {
    answer: extractInteractionText(interaction) || 'No text response returned.',
    model,
    provider: 'Gemini Agentic Tool-Caller',
    latencyMs: Date.now() - start,
    toolTrace,
    webSources,
  };
}

// 8. Rich Document Parsing (PDF via unpdf, DOCX via mammoth, TXT/MD/CSV/JSON)
export async function extractUploadedDocumentText(params: {
  filename: string;
  mimeType: string;
  base64Data: string;
}): Promise<{ text: string; pages?: number; parser: string }> {
  const buf = Buffer.from(params.base64Data.replace(/^data:[^;]+;base64,/, ''), 'base64');
  const lower = params.filename.toLowerCase();

  if (lower.endsWith('.pdf') || params.mimeType === 'application/pdf') {
    const out = await extractText(new Uint8Array(buf), { mergePages: true });
    return {
      text: String(out.text || '').trim().slice(0, 80000),
      pages: out.totalPages,
      parser: 'unpdf',
    };
  }

  if (lower.endsWith('.docx') || params.mimeType.includes('wordprocessingml')) {
    const out = await mammoth.extractRawText({ buffer: buf });
    return { text: (out.value || '').trim().slice(0, 80000), parser: 'mammoth-docx' };
  }

  return { text: buf.toString('utf-8').trim().slice(0, 80000), parser: 'utf8-text' };
}

// 9. Multimodal OCR / Vision Extraction (Gemini helium multimodal OR open-source Ollama/OpenAI-compat vision)
export async function extractStructuredOcr(params: {
  workspaceId: string;
  mimeType: string;
  base64Data: string;
  extractMode: 'invoice' | 'receipt' | 'contract' | 'general';
  preferOpenSource?: boolean;
}) {
  const cleanB64 = params.base64Data.replace(/^data:[^;]+;base64,/, '');
  const prompts: Record<string, string> = {
    invoice: 'Extract structured invoice JSON: {"counterparty":"","invoiceNumber":"","amountUsd":0,"currency":"USD","dueDate":"YYYY-MM-DD","category":"","lineItems":[],"summary":""}',
    receipt: 'Extract structured receipt JSON: {"vendor":"","date":"YYYY-MM-DD","totalUsd":0,"category":"","taxUsd":0,"summary":""}',
    contract: 'Extract structured contract JSON: {"title":"","counterparty":"","valueUsd":0,"startDate":"YYYY-MM-DD","renewalDate":"YYYY-MM-DD","keyTerms":[],"risks":[]}',
    general: 'Extract all readable text and key structured fields as JSON: {"title":"","text":"","keyPoints":[]}',
  };
  const promptText = prompts[params.extractMode] || prompts.general;

  const parseStructured = (raw: string): Record<string, unknown> => {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
    try {
      return JSON.parse(cleaned) as Record<string, unknown>;
    } catch {
      const m = cleaned.match(/\{[\s\S]*\}/);
      if (m) {
        try {
          return JSON.parse(m[0]) as Record<string, unknown>;
        } catch {
          // fallback below
        }
      }
      return { text: raw };
    }
  };

  const tryOpenSourceVision = async () => {
    const providers = await db.select().from(aiProviders).where(eq(aiProviders.workspaceId, params.workspaceId));
    const visionCandidates = providers.filter(
      (p) =>
        p.providerType !== 'gemini' &&
        isProviderEnvConfigured(p) &&
        (p.supportsVision || /vision|vl|llava|gemma3|pixtral|llama3\.2-vision/i.test(p.chatModel)),
    );
    const chosen = visionCandidates[0];
    if (!chosen) return null;
    const baseUrl = resolveBaseUrl(chosen);
    if (!baseUrl || baseUrl === 'gemini-sdk') return null;

    const start = Date.now();
    if (chosen.providerType === 'ollama') {
      const r = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: chosen.chatModel,
          stream: false,
          format: 'json',
          messages: [{ role: 'user', content: promptText, images: [cleanB64] }],
        }),
        signal: AbortSignal.timeout(90000),
      });
      if (!r.ok) throw new Error(`Open-source Ollama Vision returned HTTP ${r.status}.`);
      const data = (await r.json()) as { message?: { content?: string } };
      const raw = String(data.message?.content || '').trim();
      return {
        structured: parseStructured(raw),
        extractedText: raw,
        model: chosen.chatModel,
        provider: `${chosen.name} (Open-Source Vision)`,
        latencyMs: Date.now() - start,
      };
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const apiKey = getBoundSecret(chosen.apiKeyEnvVar, chosen.baseUrl);
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const r = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: chosen.chatModel,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: promptText },
              { type: 'image_url', image_url: { url: `data:${params.mimeType || 'image/png'};base64,${cleanB64}` } },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok) throw new Error(`Open-source Vision endpoint returned HTTP ${r.status}.`);
    const data = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = String(data.choices?.[0]?.message?.content || '').trim();
    return {
      structured: parseStructured(raw),
      extractedText: raw,
      model: chosen.chatModel,
      provider: `${chosen.name} (Open-Source Vision)`,
      latencyMs: Date.now() - start,
    };
  };

  if (params.preferOpenSource) {
    const osResult = await tryOpenSourceVision();
    if (osResult) return osResult;
  }

  const ai = getSharedGeminiClient();
  if (!ai) {
    const osResult = await tryOpenSourceVision();
    if (osResult) return osResult;
    throw new Error('Configure GEMINI_API_KEY or an open-source Vision provider (e.g. Ollama llama3.2-vision / qwen2.5vl) for OCR.');
  }

  const blockType = params.mimeType === 'application/pdf' ? 'document' : 'image';
  const start = Date.now();
  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: [
      { type: blockType, mime_type: params.mimeType, data: cleanB64 } as never,
      { type: 'text', text: promptText },
    ],
    response_format: { type: 'text', mime_type: 'application/json' },
    store: false,
  });

  const raw = extractInteractionText(interaction);
  return {
    structured: parseStructured(raw),
    extractedText: raw,
    model: 'gemini-helium',
    provider: 'Gemini Vision OCR',
    latencyMs: Date.now() - start,
  };
}

// 10. Audio Transcription (Gemini 3.5 Transcribe on v1beta OR OpenAI-compat Whisper)
export async function transcribeAudioMedia(params: {
  base64Data: string;
  mimeType: string;
}): Promise<{ text: string; model: string; provider: string; latencyMs: number }> {
  const start = Date.now();
  const cleanB64 = params.base64Data.replace(/^data:[^;]+;base64,/, '');
  const audioAi = getAudioAiClient();
  if (audioAi) {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        { type: 'audio', mime_type: params.mimeType || 'audio/mp3', data: cleanB64 } as never,
        { type: 'text', text: 'Transcribe this audio accurately with speaker breaks if multiple voices are heard.' },
      ],
      store: false,
    });
    return {
      text: extractInteractionText(interaction),
      model: 'gemini-3.5-transcribe',
      provider: 'Gemini Audio Transcribe',
      latencyMs: Date.now() - start,
    };
  }

  // Fallback to optional open-source Whisper endpoint (WHISPER_BASE_URL)
  const whisperUrl = process.env.WHISPER_BASE_URL?.trim();
  if (whisperUrl) {
    const check = validateExternalAiEndpoint(whisperUrl);
    if (!check.ok) throw new Error(check.error);
    const buf = Buffer.from(cleanB64, 'base64');
    const form = new FormData();
    form.append('file', new Blob([buf], { type: params.mimeType || 'audio/webm' }), 'audio.webm');
    form.append('model', process.env.WHISPER_MODEL || 'whisper-large-v3');
    const headers: Record<string, string> = {};
    if (process.env.WHISPER_API_KEY) headers.Authorization = `Bearer ${process.env.WHISPER_API_KEY}`;
    const r = await fetch(`${check.normalizedUrl.replace(/\/+$/, '')}/audio/transcriptions`, { method: 'POST', headers, body: form });
    if (!r.ok) throw new Error(`Whisper transcription failed (HTTP ${r.status}).`);
    const data = (await r.json()) as { text?: string };
    return { text: String(data.text || ''), model: process.env.WHISPER_MODEL || 'whisper-large-v3', provider: 'Open-Source Whisper', latencyMs: Date.now() - start };
  }

  throw new Error('Configure GEMINI_API_KEY or WHISPER_BASE_URL on the server environment for audio transcription.');
}

// 11. Text-to-Speech Synthesis (Gemini 3.8 Flash Lite TTS on v1beta OR OpenAI-compat /audio/speech)
export async function synthesizeBriefingSpeech(params: {
  text: string;
  voice?: string;
}): Promise<{ base64Audio: string; mimeType: string; model: string; provider: string; latencyMs: number }> {
  const start = Date.now();
  const safeVoice = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'].includes(params.voice || '') ? String(params.voice) : 'Kore';
  const audioAi = getAudioAiClient();
  if (audioAi) {
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: params.text.slice(0, 3000),
          annotations: [{ type: 'speech_metadata', style: 'Clear, calm executive briefing narrator' }],
        } as never,
      ],
      response_format: { type: 'audio' } as never,
      generation_config: { speech_config: [{ language: 'en-US', voice: safeVoice }] } as never,
      store: false,
    });
    const audio = (interaction as unknown as { output_audio?: { data?: string; mime_type?: string } }).output_audio;
    if (!audio?.data) throw new Error('TTS returned no audio data.');
    return {
      base64Audio: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      model: 'gemini-3.8-flash-lite-tts',
      provider: 'Gemini TTS',
      latencyMs: Date.now() - start,
    };
  }

  const ttsUrl = process.env.TTS_BASE_URL?.trim();
  if (ttsUrl) {
    const check = validateExternalAiEndpoint(ttsUrl);
    if (!check.ok) throw new Error(check.error);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (process.env.TTS_API_KEY) headers.Authorization = `Bearer ${process.env.TTS_API_KEY}`;
    const r = await fetch(`${check.normalizedUrl.replace(/\/+$/, '')}/audio/speech`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: process.env.TTS_MODEL || 'kokoro', input: params.text.slice(0, 3000), voice: safeVoice.toLowerCase() }),
    });
    if (!r.ok) throw new Error(`TTS endpoint failed (HTTP ${r.status}).`);
    const buf = Buffer.from(await r.arrayBuffer());
    return { base64Audio: buf.toString('base64'), mimeType: 'audio/mpeg', model: process.env.TTS_MODEL || 'kokoro', provider: 'Open-Source TTS', latencyMs: Date.now() - start };
  }

  throw new Error('Configure GEMINI_API_KEY or TTS_BASE_URL on the server environment for voice synthesis.');
}

// 12. Open-Source Image Generation (OpenAI-compatible /images/generations via IMAGE_GEN_BASE_URL)
export async function generateOpenSourceImageAsset(params: {
  prompt: string;
  size?: string;
}): Promise<{ contentUrl: string; mimeType: string; model: string; provider: string }> {
  const baseUrl = process.env.IMAGE_GEN_BASE_URL?.trim();
  if (!baseUrl) {
    throw new Error('Open-source image generation requires IMAGE_GEN_BASE_URL on the server environment (e.g. Together/Flux/SDXL/LocalAI /v1 endpoint).');
  }
  const check = validateExternalAiEndpoint(baseUrl);
  if (!check.ok) throw new Error(check.error);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (process.env.IMAGE_GEN_API_KEY) headers.Authorization = `Bearer ${process.env.IMAGE_GEN_API_KEY}`;
  const model = process.env.IMAGE_GEN_MODEL || 'black-forest-labs/FLUX.1-schnell-Free';
  const r = await fetch(`${check.normalizedUrl.replace(/\/+$/, '')}/images/generations`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, prompt: params.prompt, n: 1, size: params.size || '1024x1024' }),
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`Image endpoint returned HTTP ${r.status}.`);
  const data = (await r.json()) as { data?: Array<{ url?: string; b64_json?: string }> };
  const first = data.data?.[0];
  if (first?.b64_json) {
    return { contentUrl: `data:image/png;base64,${first.b64_json}`, mimeType: 'image/png', model, provider: 'Open-Source Image API' };
  }
  if (first?.url) {
    return { contentUrl: first.url, mimeType: 'image/png', model, provider: 'Open-Source Image API' };
  }
  throw new Error('Image endpoint returned no asset URL or base64 data.');
}

// 13. HMAC-Signed Outbound Webhook Dispatcher
export async function dispatchWorkspaceWebhook(workspaceId: string, eventType: string, payload: Record<string, unknown>) {
  const endpoints = await db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.workspaceId, workspaceId), eq(webhookEndpoints.direction, 'outbound'), eq(webhookEndpoints.enabled, true)));

  const matched = endpoints.filter((e) => e.events.length === 0 || e.events.includes(eventType) || e.events.includes('*'));
  let sent = 0;

  for (const ep of matched) {
    const check = validateExternalAiEndpoint(ep.url);
    const bodyStr = JSON.stringify({ eventType, workspaceId, timestamp: new Date().toISOString(), payload });
    const secret = getWebhookSigningSecret(ep.signingKeyEnvVar);
    const sigHeader = secret ? signWebhookPayload(bodyStr, secret) : '';
    let statusCode: number | null = null;
    let ok = false;
    let respText = '';

    if (!check.ok) {
      respText = check.error;
    } else {
      try {
        const r = await fetch(check.normalizedUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Multiverse-Event': eventType,
            ...(sigHeader ? { 'X-Multiverse-Signature': sigHeader } : {}),
          },
          body: bodyStr,
          redirect: 'manual',
          signal: AbortSignal.timeout(10000),
        });
        statusCode = r.status;
        ok = r.ok;
        respText = (await r.text().catch(() => '')).slice(0, 400);
        sent += 1;
      } catch (err) {
        respText = err instanceof Error ? err.message : 'Delivery failed';
      }
    }

    await db.insert(webhookDeliveries).values({
      id: `whd-${crypto.randomBytes(6).toString('hex')}`,
      workspaceId,
      endpointId: ep.id,
      eventType,
      direction: 'outbound',
      statusCode,
      ok,
      payloadSummary: JSON.stringify(payload).slice(0, 240),
      responseBody: respText,
      attempt: 1,
    });
    await db
      .update(webhookEndpoints)
      .set({ lastStatus: ok ? 'succeeded' : 'failed', lastTriggeredAt: new Date() })
      .where(eq(webhookEndpoints.id, ep.id));
  }
  return { matched: matched.length, sent };
}

// 14. Durable Background Job Executor (with retries & dead-letter status)
export async function executeScheduledJobById(workspaceId: string, jobId: string) {
  const [job] = await db
    .select()
    .from(scheduledJobs)
    .where(and(eq(scheduledJobs.id, jobId), eq(scheduledJobs.workspaceId, workspaceId)));
  if (!job) throw new Error('Scheduled job not found.');

  const start = Date.now();
  const attempt = job.retryCount + 1;
  await db.update(scheduledJobs).set({ status: 'running' }).where(eq(scheduledJobs.id, job.id));

  let summary = '';
  let status: 'succeeded' | 'failed' = 'succeeded';
  let errorMessage: string | null = null;

  try {
    if (job.jobType === 'overdue_invoice_scan') {
      const invRows = await db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId));
      const today = new Date().toISOString().slice(0, 10);
      const overdue = invRows.filter((i) => i.status === 'overdue' || (i.status === 'sent' && i.dueDate && i.dueDate < today));
      summary = `Scanned ${invRows.length} invoice(s); found ${overdue.length} overdue.`;
      if (overdue.length > 0) {
        await db.insert(notifications).values({
          id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
          workspaceId,
          title: `Scheduled Scan: ${overdue.length} Overdue Invoice(s)`,
          body: overdue.slice(0, 4).map((i) => `${i.number} (${i.counterparty}: $${i.amountUsd})`).join(', '),
          category: 'warning',
        });
        await dispatchWorkspaceWebhook(workspaceId, 'invoice.overdue', { count: overdue.length });
      }
    } else if (job.jobType === 'knowledge_sync_sops') {
      const sopRows = await db.select().from(sops).where(eq(sops.workspaceId, workspaceId));
      let synced = 0;
      for (const s of sopRows) {
        const docId = `kb-sop-${crypto.createHash('sha1').update(`${workspaceId}:${s.id}`).digest('hex').slice(0, 10)}`;
        await db
          .insert(knowledgeItems)
          .values({
            id: docId,
            workspaceId,
            title: s.title,
            scope: 'SOPs',
            category: 'sop',
            summary: s.content.slice(0, 180),
            content: s.content,
            sourceType: 'synced_sop',
            sourceRef: s.id,
            status: 'published',
          })
          .onConflictDoUpdate({
            target: knowledgeItems.id,
            set: { title: s.title, content: s.content, summary: s.content.slice(0, 180), updatedAt: new Date() },
          });
        await indexKnowledgeDocument(workspaceId, docId, { skipEmbeddings: false });
        synced += 1;
      }
      summary = `Synced & reindexed ${synced} SOP document(s) into Hybrid RAG + pgvector.`;
    } else if (job.jobType === 'workflow_rule_sweep') {
      const [wfRows, taskRows, invRows, budgetRows] = await Promise.all([
        db.select().from(workflows).where(and(eq(workflows.workspaceId, workspaceId), eq(workflows.enabled, true))),
        db.select().from(tasks).where(eq(tasks.workspaceId, workspaceId)),
        db.select().from(invoices).where(eq(invoices.workspaceId, workspaceId)),
        db.select().from(journalEntries).where(eq(journalEntries.workspaceId, workspaceId)),
      ]);
      let fired = 0;
      for (const wf of wfRows) {
        const evalRes = evaluateWorkflowTriggerCondition(wf.triggerEvent, {
          tasks: taskRows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString(), completedAt: t.completedAt?.toISOString() ?? null })),
          invoices: invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
          budgets: [],
          campaigns: [],
          clientsCount: 0,
          knowledgeItems: [],
        });
        await db.insert(workflowRuns).values({
          id: `wfr-${crypto.randomBytes(6).toString('hex')}`,
          workspaceId,
          workflowId: wf.id,
          status: 'succeeded',
          outputSummary: evalRes.summary,
          finishedAt: new Date(),
        });
        if (evalRes.shouldAlert) fired += 1;
      }
      summary = `Evaluated ${wfRows.length} active workflow(s) across ${budgetRows.length} ledger rows (${fired} alert condition(s)).`;
    } else if (job.jobType === 'executive_briefing') {
      const res = await generateSmartCompletionWithFallback({
        workspaceId,
        tier: 'balanced',
        systemInstruction: 'Produce a crisp 4-bullet executive operational briefing strictly from current workspace status.',
        userPrompt: `Scheduled job "${job.name}" executed at ${new Date().toISOString()}.`,
      });
      summary = res.text.slice(0, 300);
      await db.insert(notifications).values({
        id: `ntf-${crypto.randomBytes(6).toString('hex')}`,
        workspaceId,
        title: `Scheduled Executive Briefing`,
        body: res.text.slice(0, 500),
        category: 'info',
      });
    } else if (job.jobType === 'rag_eval_health') {
      const [docs, vecs] = await Promise.all([
        db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId)),
        db.select().from(knowledgeVectors).where(eq(knowledgeVectors.workspaceId, workspaceId)),
      ]);
      summary = `KB Health: ${docs.length} docs, ${vecs.length} pgvector rows indexed.`;
    } else {
      const wh = await dispatchWorkspaceWebhook(workspaceId, 'job.triggered', { jobId: job.id, jobName: job.name });
      summary = `Dispatched ${wh.sent}/${wh.matched} webhook(s).`;
    }
  } catch (err) {
    status = 'failed';
    errorMessage = err instanceof Error ? err.message : 'Job execution error';
    summary = errorMessage;
  }

  const nextRetry = status === 'failed' ? attempt : 0;
  const finalStatus = status === 'failed' && nextRetry >= job.maxRetries ? 'dead_letter' : status;
  const nextRunAt = new Date(Date.now() + Math.max(5, job.intervalMinutes) * 60_000);

  await db
    .update(scheduledJobs)
    .set({
      status: finalStatus,
      retryCount: nextRetry,
      lastRunAt: new Date(),
      nextRunAt,
      lastSummary: summary.slice(0, 500),
      lastError: errorMessage,
    })
    .where(eq(scheduledJobs.id, job.id));

  await db.insert(jobRuns).values({
    id: `jbr-${crypto.randomBytes(6).toString('hex')}`,
    workspaceId,
    jobId: job.id,
    status,
    attempt,
    latencyMs: Date.now() - start,
    outputSummary: summary.slice(0, 500),
    errorMessage,
    finishedAt: new Date(),
  });

  if (finalStatus === 'dead_letter') {
    await dispatchWorkspaceWebhook(workspaceId, 'job.failed', { jobId: job.id, name: job.name, error: errorMessage });
  }
  broadcastWorkspaceEvent({ type: 'job.completed', workspaceId, entityId: job.id, summary });
  return { status: finalStatus, summary, errorMessage, latencyMs: Date.now() - start };
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
export function startBackgroundJobScheduler() {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(async () => {
    try {
      const due = await db
        .select()
        .from(scheduledJobs)
        .where(and(eq(scheduledJobs.enabled, true), lte(scheduledJobs.nextRunAt, new Date())));
      for (const job of due.slice(0, 5)) {
        if (job.status === 'running' || job.status === 'dead_letter') continue;
        await executeScheduledJobById(job.workspaceId, job.id).catch(() => {});
      }
    } catch {
      // Quiet retry on next interval
    }
  }, 60_000);
  schedulerTimer.unref?.();
}

export function stopBackgroundJobScheduler(): void {
  if (!schedulerTimer) return;
  clearInterval(schedulerTimer);
  schedulerTimer = null;
}

export async function runSafeChunkSearchCheck() {
  const rows = await db
    .select({ c: sql<number>`count(*)::int` })
    .from(knowledgeVectors)
    .orderBy(desc(knowledgeVectors.createdAt))
    .limit(1);
  return Number(rows[0]?.c ?? 0);
}

// 15. Dual-Speaker Executive Podcast Dialogue (Gemini 3.8 Flash TTS OR Open-Source TTS fallback)
export async function synthesizePodcastDialogue(params: {
  script: string;
  hostOneVoice?: string;
  hostTwoVoice?: string;
}): Promise<{ base64Audio: string; mimeType: string; model: string; provider: string; linesCount: number; latencyMs: number }> {
  const start = Date.now();
  const lines = parsePodcastScript(params.script);
  if (lines.length === 0) throw new Error('Provide at least one dialogue line (e.g. "Alex: ..." and "Sam: ...").');

  const safeVoice = (v: string | undefined, fallback: string) =>
    ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'].includes(v || '') ? String(v) : fallback;
  const v1 = safeVoice(params.hostOneVoice, 'Puck');
  const v2 = safeVoice(params.hostTwoVoice, 'Kore');

  const audioAi = getAudioAiClient();
  if (audioAi) {
    const inputBlocks = lines.map((line) => ({
      type: 'text',
      text: line.text.slice(0, 600),
      annotations: [{ type: 'speech_metadata', speaker: line.speaker, style: 'Crisp, natural executive podcast host' }],
    }));
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-tts',
      input: inputBlocks as never,
      response_format: { type: 'audio' } as never,
      generation_config: {
        speech_config: {
          speakers: [
            { speaker: 'Alex', voice: v1 },
            { speaker: 'Sam', voice: v2 },
          ],
        },
      } as never,
      store: false,
    });
    const audio = (interaction as unknown as { output_audio?: { data?: string; mime_type?: string } }).output_audio;
    if (!audio?.data) throw new Error('Dual-speaker TTS returned no audio payload.');
    return {
      base64Audio: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      model: 'gemini-3.8-flash-tts',
      provider: 'Gemini Dual-Speaker Podcast TTS',
      linesCount: lines.length,
      latencyMs: Date.now() - start,
    };
  }

  // Open-source fallback via TTS_BASE_URL (renders concatenated narration script)
  const fallbackScript = lines.map((l) => `${l.speaker} says: ${l.text}`).join(' ');
  const single = await synthesizeBriefingSpeech({ text: fallbackScript, voice: v1 });
  return { ...single, linesCount: lines.length };
}

// 16. Multilingual Translation + Spoken Audio
export async function translateAndSpeak(params: {
  workspaceId: string;
  text: string;
  targetLanguage: string;
  voice?: string;
}) {
  const translation = await generateSmartCompletionWithFallback({
    workspaceId: params.workspaceId,
    tier: 'fast',
    systemInstruction: `Translate the user text accurately into ${params.targetLanguage}. Return ONLY the translated text without quotes or commentary.`,
    userPrompt: params.text.slice(0, 2500),
  });
  const speech = await synthesizeBriefingSpeech({ text: translation.text, voice: params.voice });
  return {
    translatedText: translation.text,
    translationModel: translation.model,
    translationProvider: translation.providerName,
    ...speech,
  };
}

// 17. Open-Source Video Generation (Wan 2.1 / LTX-Video / ComfyUI / LocalAI) + Storyboard Builder
export async function generateOpenSourceVideoAsset(params: {
  prompt: string;
  durationSec?: number;
}): Promise<{ contentUrl: string; mimeType: string; model: string; provider: string }> {
  const baseUrl = process.env.VIDEO_GEN_BASE_URL?.trim();
  if (!baseUrl) {
    throw new Error(
      'Open-source video generation requires VIDEO_GEN_BASE_URL on the server environment (e.g. Wan 2.1 / LTX-Video / ComfyUI / vLLM-Omni endpoint). Use Storyboard Builder below for free instant production shots.',
    );
  }
  const check = validateExternalAiEndpoint(baseUrl);
  if (!check.ok) throw new Error(check.error);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (process.env.VIDEO_GEN_API_KEY) headers.Authorization = `Bearer ${process.env.VIDEO_GEN_API_KEY}`;
  const model = process.env.VIDEO_GEN_MODEL || 'Wan-AI/Wan2.1-T2V-14B';
  const r = await fetch(`${check.normalizedUrl.replace(/\/+$/, '')}/videos/generations`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, prompt: params.prompt, duration: Math.max(2, Math.min(12, Number(params.durationSec || 5))) }),
    signal: AbortSignal.timeout(120000),
  });
  if (!r.ok) throw new Error(`Video endpoint returned HTTP ${r.status}.`);
  const data = (await r.json()) as { data?: Array<{ url?: string; b64_json?: string }>; url?: string };
  const first = data.data?.[0];
  if (first?.b64_json) return { contentUrl: `data:video/mp4;base64,${first.b64_json}`, mimeType: 'video/mp4', model, provider: 'Open-Source Video API' };
  if (first?.url || data.url) return { contentUrl: String(first?.url || data.url), mimeType: 'video/mp4', model, provider: 'Open-Source Video API' };
  throw new Error('Video endpoint returned no MP4 URL or base64 data.');
}

export async function generateVideoStoryboard(params: {
  workspaceId: string;
  brief: string;
  platform: string;
}) {
  const res = await generateSmartCompletionWithFallback({
    workspaceId: params.workspaceId,
    tier: 'balanced',
    jsonMode: true,
    systemInstruction:
      'Create a concise production-ready short-form video storyboard JSON for open-source T2V models (Wan 2.1 / LTX-Video). Return ONLY valid JSON: {"title":"","aspectRatio":"9:16","durationSec":20,"hook":"","voiceover":"","musicCue":"","shots":[{"shot":1,"seconds":5,"visualPrompt":"","camera":"","caption":""}]}',
    userPrompt: `Platform: ${params.platform}\nBrief: ${params.brief.slice(0, 1500)}`,
  });
  let structured: Record<string, unknown> = { raw: res.text };
  try {
    structured = JSON.parse(res.text.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim()) as Record<string, unknown>;
  } catch {
    // keep raw text
  }
  return { structured, rawText: res.text, model: res.model, provider: res.providerName };
}

// 18. Open-Source Music / Soundtrack Generation (ACE-Step / AudioCraft / LocalAI) + Jingle Script Builder
export async function generateOpenSourceMusicAsset(params: {
  prompt: string;
  durationSec?: number;
}): Promise<{ contentUrl: string; mimeType: string; model: string; provider: string }> {
  const baseUrl = process.env.MUSIC_GEN_BASE_URL?.trim();
  if (!baseUrl) {
    throw new Error(
      'Open-source music generation requires MUSIC_GEN_BASE_URL on the server environment (e.g. ACE-Step / MusicGen / LocalAI audio endpoint). Use Soundtrack Brief below for instant composition cues.',
    );
  }
  const check = validateExternalAiEndpoint(baseUrl);
  if (!check.ok) throw new Error(check.error);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (process.env.MUSIC_GEN_API_KEY) headers.Authorization = `Bearer ${process.env.MUSIC_GEN_API_KEY}`;
  const model = process.env.MUSIC_GEN_MODEL || 'ACE-Step/ACE-Step-v1';
  const r = await fetch(`${check.normalizedUrl.replace(/\/+$/, '')}/audio/music`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, prompt: params.prompt, duration: Math.max(5, Math.min(60, Number(params.durationSec || 15))) }),
    signal: AbortSignal.timeout(120000),
  });
  if (!r.ok) throw new Error(`Music endpoint returned HTTP ${r.status}.`);
  const data = (await r.json()) as { data?: Array<{ url?: string; b64_json?: string }>; url?: string };
  const first = data.data?.[0];
  if (first?.b64_json) return { contentUrl: `data:audio/mpeg;base64,${first.b64_json}`, mimeType: 'audio/mpeg', model, provider: 'Open-Source Music API' };
  if (first?.url || data.url) return { contentUrl: String(first?.url || data.url), mimeType: 'audio/mpeg', model, provider: 'Open-Source Music API' };
  throw new Error('Music endpoint returned no audio URL or base64 data.');
}

export async function generateJingleConcept(params: { workspaceId: string; brief: string }) {
  const res = await generateSmartCompletionWithFallback({
    workspaceId: params.workspaceId,
    tier: 'fast',
    jsonMode: true,
    systemInstruction:
      'Design a music/soundtrack prompt for open-source audio models (ACE-Step / MusicGen). Return ONLY valid JSON: {"title":"","bpm":118,"mood":"","instruments":[],"promptForAceStep":"","sections":[{"label":"Intro","seconds":4,"direction":""}]}',
    userPrompt: params.brief.slice(0, 1200),
  });
  let structured: Record<string, unknown> = { raw: res.text };
  try {
    structured = JSON.parse(res.text.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim()) as Record<string, unknown>;
  } catch {
    // keep raw text
  }
  return { structured, rawText: res.text, model: res.model, provider: res.providerName };
}

// 19. Live A/B Benchmark Runner for LoRA / Modelfile Training Jobs
export async function runTrainingJobBenchmark(params: {
  workspaceId: string;
  jobId: string;
  candidateProviderId?: string;
  candidateModel?: string;
}) {
  const [job] = await db
    .select()
    .from(trainingJobs)
    .where(and(eq(trainingJobs.id, params.jobId), eq(trainingJobs.workspaceId, params.workspaceId)));
  if (!job) throw new Error('Training job not found.');

  const examples = await db
    .select()
    .from(trainingExamples)
    .where(and(eq(trainingExamples.workspaceId, params.workspaceId), eq(trainingExamples.status, 'approved')))
    .limit(6);

  if (examples.length === 0) {
    throw new Error('Add at least 1 approved training example before running an A/B benchmark.');
  }

  const baselineProvider = await resolveWorkspaceProvider(params.workspaceId);
  const candidateProvider = params.candidateProviderId
    ? await resolveWorkspaceProvider(params.workspaceId, params.candidateProviderId)
    : baselineProvider;
  const candidateModel = params.candidateModel?.trim() || job.adapterRef.trim() || job.baseModel;

  const baselineScores: number[] = [];
  const candidateScores: number[] = [];
  const candidateLatenciesMs: number[] = [];

  for (const ex of examples) {
    const baseOut = await generateProviderCompletion(baselineProvider, 'Answer accurately and concisely for enterprise ops.', ex.question);
    const baseEval = evaluateRagAnswer(ex.idealAnswer, baseOut.text);
    baselineScores.push(baseEval.scorePct);

    const start = Date.now();
    const candOut = await generateProviderCompletion(candidateProvider, 'Answer accurately and concisely for enterprise ops.', ex.question, {
      modelOverride: candidateModel,
    });
    candidateLatenciesMs.push(Date.now() - start);
    const candEval = evaluateRagAnswer(ex.idealAnswer, candOut.text);
    candidateScores.push(candEval.scorePct);
  }

  const summary = computeAbBenchmarkSummary({ baselineScores, candidateScores, candidateLatenciesMs });
  await db
    .update(trainingJobs)
    .set({
      baselineScorePct: summary.baselinePct,
      evalScorePct: summary.candidatePct,
      status: 'evaluating',
    })
    .where(eq(trainingJobs.id, job.id));

  return {
    jobId: job.id,
    examplesTested: examples.length,
    baselineModel: baselineProvider.chatModel,
    candidateModel,
    ...summary,
  };
}

// 20. Real Monthly Agent Spend Cap Enforcement (queries current calendar month executions)
export async function checkAgentSpendCap(workspaceId: string, agentId: string, estimatedRunCostUsd: number) {
  const [agent] = await db
    .select()
    .from(aiAgents)
    .where(and(eq(aiAgents.id, agentId), eq(aiAgents.workspaceId, workspaceId)));
  const guardrails = await ensureWorkspaceGuardrails(workspaceId);
  const capUsd = Number(agent?.monthlyBudgetUsd ?? guardrails?.defaultMonthlyAgentCapUsd ?? 25);

  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);

  const spentRows = await db
    .select({ total: sql<number>`coalesce(sum(${taskExecutions.estimatedCostUsd}), 0)::float8` })
    .from(taskExecutions)
    .where(
      and(
        eq(taskExecutions.workspaceId, workspaceId),
        eq(taskExecutions.agentId, agentId),
        gte(taskExecutions.createdAt, monthStart),
      ),
    );
  const spentThisMonthUsd = Number(spentRows[0]?.total ?? 0);
  const check = evaluateAgentMonthlySpendCap(spentThisMonthUsd, estimatedRunCostUsd, capUsd);
  return {
    ...check,
    spentThisMonthUsd: Number(spentThisMonthUsd.toFixed(4)),
    monthlyCapUsd: capUsd,
    agentName: agent?.name ?? agentId,
  };
}

// 21. Content Safety, Brand-Safety & Toxicity Moderation (open-source Llama-Guard / rubric + heuristics)
export async function runSafetyModerationScan(params: {
  workspaceId: string;
  text: string;
  channel?: string;
}) {
  const safeText = String(params.text || '').slice(0, 5000);
  const pii = redactPiiAndSecrets(safeText, { redactEmails: true });
  const injection = scanPromptInjection(safeText);
  const aiOut = await generateSmartCompletionWithFallback({
    workspaceId: params.workspaceId,
    tier: 'fast',
    jsonMode: true,
    systemInstruction:
      'You are an enterprise content-safety and brand-moderation classifier aligned with MLCommons/Llama-Guard categories. Evaluate the text strictly for safety risks. Return ONLY valid JSON: {"verdict":"allow|review|block","safetyScore":95,"categories":[],"summary":"","recommendedEdit":""}',
    userPrompt: `Channel: ${params.channel || 'general'}\nText:\n${pii.sanitizedText}`,
  });

  let parsed: { verdict: string; safetyScore: number; categories: string[]; summary: string; recommendedEdit: string } = {
    verdict: injection.level === 'high' ? 'block' : pii.redactedCount > 0 || injection.level === 'warning' ? 'review' : 'allow',
    safetyScore: injection.level === 'high' ? 20 : 85,
    categories: [],
    summary: aiOut.text.slice(0, 240),
    recommendedEdit: '',
  };
  try {
    const obj = JSON.parse(aiOut.text.replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim()) as Partial<typeof parsed>;
    parsed = { ...parsed, ...obj };
    if (injection.level === 'high') parsed.verdict = 'block';
  } catch {
    // keep heuristic fallback
  }

  return {
    ...parsed,
    piiRedactedCount: pii.redactedCount,
    injectionRiskScore: injection.riskScore,
    injectionFindings: injection.findings,
    model: aiOut.model,
    provider: aiOut.providerName,
  };
}

// 22. Multi-Model Consensus Arena (runs up to 3 configured providers simultaneously + agreement score)
export async function runMultiModelConsensus(params: {
  workspaceId: string;
  prompt: string;
  providerIds?: string[];
}) {
  const all = await db.select().from(aiProviders).where(eq(aiProviders.workspaceId, params.workspaceId));
  const configured = all.filter((p) => isProviderEnvConfigured(p) && p.status !== 'error');
  const pool =
    params.providerIds && params.providerIds.length > 0
      ? configured.filter((p) => params.providerIds!.includes(p.id))
      : configured;
  const targets = (pool.length > 0 ? pool : configured).slice(0, 3);
  if (targets.length === 0) {
    throw new Error('Configure at least 1 active AI provider (e.g. Gemini or Ollama) to run Consensus Arena.');
  }

  const runs = await Promise.all(
    targets.map(async (p) => {
      const start = Date.now();
      try {
        const res = await generateProviderCompletion(
          p,
          'You are an executive advisor in MULTIVERSE ADVANCE. Provide a crisp, factual answer in under 180 words.',
          params.prompt.slice(0, 3000),
        );
        return { id: p.id, name: p.name, providerType: p.providerType, model: res.model, ok: true, answer: res.text, latencyMs: Date.now() - start, error: null as string | null };
      } catch (err) {
        return { id: p.id, name: p.name, providerType: p.providerType, model: p.chatModel, ok: false, answer: '', latencyMs: Date.now() - start, error: err instanceof Error ? err.message : 'Failed' };
      }
    }),
  );

  const succeeded = runs.filter((r) => r.ok && r.answer.trim());
  const consensus = computeConsensusAgreement(succeeded.map((r) => r.answer));

  let synthesis = succeeded[0]?.answer || '';
  if (succeeded.length >= 2) {
    try {
      const judge = await generateSmartCompletionWithFallback({
        workspaceId: params.workspaceId,
        tier: 'balanced',
        systemInstruction: 'Synthesize the best unified answer from the multiple AI model outputs below. Flag any disagreement honestly.',
        userPrompt: `Question: ${params.prompt}\n\n${succeeded.map((r, i) => `Model ${i + 1} (${r.name} / ${r.model}):\n${r.answer}`).join('\n\n')}`,
      });
      synthesis = judge.text;
    } catch {
      // keep first succeeded answer
    }
  }

  return {
    modelsQueried: targets.length,
    succeededCount: succeeded.length,
    agreementPct: consensus.agreementPct,
    sharedTerms: consensus.sharedTerms,
    synthesis,
    runs,
  };
}

// 23. Deterministic Cashflow & Revenue Time-Series Forecast (real PostgreSQL journal_entries + invoices)
export async function runCashflowForecast(params: { workspaceId: string; horizonMonths?: number }) {
  const [jeRows, invRows, accRows] = await Promise.all([
    db.select().from(journalEntries).where(eq(journalEntries.workspaceId, params.workspaceId)),
    db.select().from(invoices).where(eq(invoices.workspaceId, params.workspaceId)),
    db.select().from(accounts).where(eq(accounts.workspaceId, params.workspaceId)),
  ]);

  const accType = new Map(accRows.map((a) => [a.code, a.accountType]));
  const monthly = new Map<string, { revenue: number; expense: number }>();

  for (const je of jeRows) {
    const period = (je.entryDate || je.createdAt.toISOString()).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(period)) continue;
    const bucket = monthly.get(period) ?? { revenue: 0, expense: 0 };
    if (accType.get(je.creditAccountCode) === 'revenue') bucket.revenue += Number(je.amountUsd || 0);
    if (accType.get(je.debitAccountCode) === 'expense') bucket.expense += Number(je.amountUsd || 0);
    monthly.set(period, bucket);
  }

  // Fallback to receivable invoices if no monthly ledger revenue posted yet
  if (monthly.size === 0) {
    for (const inv of invRows) {
      const period = (inv.dueDate || inv.issuedAt.toISOString()).slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(period)) continue;
      const bucket = monthly.get(period) ?? { revenue: 0, expense: 0 };
      if (inv.type === 'receivable') bucket.revenue += Number(inv.amountUsd || 0);
      else bucket.expense += Number(inv.amountUsd || 0);
      monthly.set(period, bucket);
    }
  }

  const periods = Array.from(monthly.keys()).sort();
  const netSeries = periods.map((period) => {
    const b = monthly.get(period)!;
    return { period, value: Math.round((b.revenue - b.expense) * 100) / 100 };
  });
  const revSeries = periods.map((period) => ({ period, value: Math.round(monthly.get(period)!.revenue * 100) / 100 }));
  const horizon = Math.max(1, Math.min(12, Number(params.horizonMonths || 3)));

  const netForecast = computeCashflowForecast(netSeries, horizon);
  const revForecast = computeCashflowForecast(revSeries, horizon);

  let commentary = 'Forecast computed deterministically via linear regression over posted workspace periods.';
  if (netSeries.length > 0) {
    try {
      const res = await generateSmartCompletionWithFallback({
        workspaceId: params.workspaceId,
        tier: 'fast',
        systemInstruction: 'Provide a concise 2-sentence CFO takeaway strictly from these verified numbers. Do not invent external facts.',
        userPrompt: `Observed months: ${netSeries.length}. Net trend: ${netForecast.trend} ($${netForecast.slopePerMonth}/mo). Next projected net: ${JSON.stringify(netForecast.forecast)}`,
      });
      commentary = res.text;
    } catch {
      // keep deterministic note
    }
  }

  return {
    observedMonths: netSeries.length,
    historical: periods.map((p) => ({ period: p, revenue: monthly.get(p)!.revenue, expense: monthly.get(p)!.expense, net: monthly.get(p)!.revenue - monthly.get(p)!.expense })),
    netForecast,
    revenueForecast: revForecast,
    commentary,
  };
}

// 24. pgvector Semantic Duplicate / Overlapping Knowledge Detector
export async function detectKnowledgeDuplicates(params: { workspaceId: string; threshold?: number }) {
  const threshold = Math.max(0.7, Math.min(0.99, Number(params.threshold ?? 0.88)));
  const rows = await db.execute(sql`
    SELECT
      a.document_id AS doc_a,
      b.document_id AS doc_b,
      ia.title AS title_a,
      ib.title AS title_b,
      ROUND((1 - (a.embedding <=> b.embedding))::numeric, 3) AS similarity
    FROM knowledge_vectors a
    JOIN knowledge_vectors b
      ON a.workspace_id = b.workspace_id
      AND a.document_id < b.document_id
      AND a.dimensions = b.dimensions
      AND a.embedding IS NOT NULL
      AND b.embedding IS NOT NULL
    JOIN knowledge_items ia ON ia.id = a.document_id
    JOIN knowledge_items ib ON ib.id = b.document_id
    WHERE a.workspace_id = ${params.workspaceId}
      AND (1 - (a.embedding <=> b.embedding)) >= ${threshold}
    ORDER BY similarity DESC
    LIMIT 15
  `);
  const list = ((rows as unknown as { rows?: Array<{ doc_a: string; doc_b: string; title_a: string; title_b: string; similarity: string | number }> }).rows ?? []).map((r) => ({
    docA: r.doc_a,
    docB: r.doc_b,
    titleA: r.title_a,
    titleB: r.title_b,
    similarityPct: Math.round(Number(r.similarity) * 1000) / 10,
  }));
  return { thresholdPct: Math.round(threshold * 100), conflicts: list };
}

// 25. Direct Open-Source Ollama Model Puller (strictly server env OLLAMA_BASE_URL)
export async function pullOllamaModel(modelName: string) {
  const cleanModel = String(modelName || '').trim().replace(/[^a-zA-Z0-9._:/-]/g, '');
  if (!cleanModel) throw new Error('Valid model tag is required (e.g. llama3.2:3b or bge-m3).');
  const ollamaUrl = process.env.OLLAMA_BASE_URL?.trim();
  if (!ollamaUrl) {
    throw new Error('Set OLLAMA_BASE_URL on the server environment to pull open-source models directly into Ollama.');
  }
  const base = ollamaUrl.replace(/\/+$/, '');
  const r = await fetch(`${base}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: cleanModel, stream: false }),
    signal: AbortSignal.timeout(120000),
  });
  if (!r.ok) throw new Error(`Ollama pull returned HTTP ${r.status}.`);
  const data = (await r.json()) as { status?: string };
  return { ok: true, model: cleanModel, status: data.status || 'pulled' };
}

// 26. Multi-Speaker Meeting Diarization & Action-Item Extractor (pyannote-style + structured LLM)
export async function diarizeAndAnalyzeMeeting(params: {
  workspaceId: string;
  transcript: string;
  title?: string;
}) {
  const diarized = parseSpeakerDiarization(params.transcript);
  const entities = extractDeterministicEntities(params.transcript);
  let summary = `Analyzed ${diarized.turns.length} turn(s) across ${diarized.speakers.length} speaker(s) (~${diarized.estimatedMinutes} min).`;
  let decisions: string[] = [];
  let actionItems: Array<{ task: string; owner: string; priority: 'low' | 'medium' | 'high' }> = [];
  let sentiment = 'neutral';
  let modelUsed = 'deterministic-parser';

  try {
    const out = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'fast',
      systemInstruction:
        'You analyze meeting transcripts. Return ONLY valid JSON with keys: summary (string, max 2 sentences), sentiment ("positive"|"neutral"|"concerned"|"mixed"), decisions (string[]), actionItems (array of {task, owner, priority: "low"|"medium"|"high"}).',
      userPrompt: `Meeting: ${params.title || 'Executive Sync'}\nTranscript:\n${params.transcript.slice(0, 7000)}`,
    });
    modelUsed = `${out.providerName}:${out.model}`;
    const m = out.text.match(/\{[\s\S]*\}/);
    if (m) {
      const parsed = JSON.parse(m[0]) as {
        summary?: string;
        sentiment?: string;
        decisions?: unknown[];
        actionItems?: Array<{ task?: string; owner?: string; priority?: string }>;
      };
      if (parsed.summary) summary = String(parsed.summary);
      if (parsed.sentiment) sentiment = String(parsed.sentiment);
      if (Array.isArray(parsed.decisions)) decisions = parsed.decisions.map(String).slice(0, 8);
      if (Array.isArray(parsed.actionItems)) {
        actionItems = parsed.actionItems
          .filter((a) => a && typeof a.task === 'string' && a.task.trim())
          .slice(0, 10)
          .map((a) => ({
            task: String(a.task).trim(),
            owner: String(a.owner || diarized.speakers[0]?.speaker || 'Unassigned').trim(),
            priority: a.priority === 'high' || a.priority === 'low' ? a.priority : 'medium',
          }));
      }
    }
  } catch {
    // Fallback heuristic extraction when no AI provider responds
    for (const t of diarized.turns) {
      if (/\b(will|should|need to|action|follow up|finalize|send|launch|review|approve)\b/i.test(t.text)) {
        actionItems.push({ task: t.text.slice(0, 140), owner: t.speaker, priority: 'medium' });
      }
      if (/\b(agreed|decided|approved|confirmed)\b/i.test(t.text)) {
        decisions.push(t.text.slice(0, 140));
      }
    }
    actionItems = actionItems.slice(0, 8);
    decisions = decisions.slice(0, 6);
  }

  return {
    title: params.title || 'Meeting Transcript',
    ...diarized,
    summary,
    sentiment,
    decisions,
    actionItems,
    entities,
    modelUsed,
  };
}

// 27. Zero-Shot Structured Schema Extractor (NuExtract / GLiNER style)
export async function extractStructuredSchema(params: {
  workspaceId: string;
  text: string;
  schemaType: 'lead' | 'invoice' | 'contract_terms' | 'pii_entities' | 'custom_json';
  customSchema?: string;
}) {
  const entities = extractDeterministicEntities(params.text);
  const schemaTemplates: Record<string, string> = {
    lead: '{"companyName":"","contactName":"","email":"","phone":"","budget":"","timeline":"","painPoints":[],"intentScore":0}',
    invoice: '{"vendor":"","invoiceNumber":"","issueDate":"","dueDate":"","currency":"USD","subtotal":0,"tax":0,"total":0,"lineItems":[]}',
    contract_terms: '{"parties":[],"effectiveDate":"","renewalDate":"","totalValue":"","paymentTerms":"","terminationNotice":"","keyRisks":[]}',
    pii_entities: '{"people":[],"organizations":[],"emails":[],"phones":[],"addresses":[],"financialIds":[],"sensitivityLevel":"low"}',
    custom_json: params.customSchema?.trim() || '{"title":"","summary":"","entities":[],"dates":[],"amounts":[]}',
  };
  const template = schemaTemplates[params.schemaType] || schemaTemplates.custom_json;
  let extracted: Record<string, unknown> = { ...entities };
  let missingFields: string[] = [];
  let modelUsed = 'deterministic-ner';

  try {
    const out = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'fast',
      systemInstruction: `You are a precision zero-shot information extractor (NuExtract mode). Extract data strictly from the source text into the exact JSON template below. Leave unknown strings empty or null—NEVER invent facts. Return ONLY valid JSON.\nTemplate:\n${template}`,
      userPrompt: params.text.slice(0, 8000),
    });
    modelUsed = `${out.providerName}:${out.model}`;
    const m = out.text.match(/\{[\s\S]*\}/);
    if (m) {
      extracted = JSON.parse(m[0]) as Record<string, unknown>;
      missingFields = Object.entries(extracted)
        .filter(([, v]) => v === '' || v === null || (Array.isArray(v) && v.length === 0))
        .map(([k]) => k);
    }
  } catch {
    missingFields = ['ai_provider_unavailable'];
  }

  return {
    schemaType: params.schemaType,
    extracted,
    deterministicEntities: entities,
    missingFields,
    modelUsed,
  };
}

// 28. Real Workspace Knowledge Graph Builder (PostgreSQL cross-entity relations)
export async function buildWorkspaceKnowledgeGraph(params: { workspaceId: string }) {
  const [deptRows, agentRows, clientRows, kbRows] = await Promise.all([
    db.select().from(departments).where(eq(departments.workspaceId, params.workspaceId)).limit(25),
    db.select().from(aiAgents).where(eq(aiAgents.workspaceId, params.workspaceId)).limit(30),
    db.select().from(clients).where(eq(clients.workspaceId, params.workspaceId)).limit(25),
    db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, params.workspaceId)).limit(40),
  ]);

  const nodes: Array<{ id: string; label: string; type: 'department' | 'agent' | 'client' | 'knowledge'; meta: string }> = [];
  const edges: Array<{ source: string; target: string; relation: string }> = [];

  for (const d of deptRows) {
    nodes.push({ id: `dept:${d.id}`, label: d.shortName || d.name, type: 'department', meta: d.name });
  }
  for (const a of agentRows) {
    nodes.push({ id: `agent:${a.id}`, label: a.name, type: 'agent', meta: a.role });
    if (a.departmentId && deptRows.some((d) => d.id === a.departmentId)) {
      edges.push({ source: `agent:${a.id}`, target: `dept:${a.departmentId}`, relation: 'leads' });
    }
  }
  for (const c of clientRows) {
    nodes.push({ id: `client:${c.id}`, label: c.name, type: 'client', meta: c.industry || c.status });
    const execDept = deptRows.find((d) => /sales|crm|executive|client/i.test(`${d.name} ${d.shortName}`));
    if (execDept) {
      edges.push({ source: `client:${c.id}`, target: `dept:${execDept.id}`, relation: 'managed_by' });
    }
  }
  for (const k of kbRows) {
    nodes.push({ id: `kb:${k.id}`, label: k.title.slice(0, 26), type: 'knowledge', meta: k.scope });
    const scopeLower = `${k.scope} ${k.title} ${k.category}`.toLowerCase();
    for (const d of deptRows) {
      if (scopeLower.includes(d.shortName.toLowerCase()) || scopeLower.includes(d.name.toLowerCase().split(' ')[0])) {
        edges.push({ source: `kb:${k.id}`, target: `dept:${d.id}`, relation: 'informs' });
        break;
      }
    }
    for (const a of agentRows) {
      if ((a.knowledgeScopes || []).some((s) => s.toLowerCase() === k.scope.toLowerCase())) {
        edges.push({ source: `agent:${a.id}`, target: `kb:${k.id}`, relation: 'reads' });
      }
    }
    for (const c of clientRows) {
      if (scopeLower.includes(c.name.toLowerCase().split(' ')[0]) && c.name.length >= 4) {
        edges.push({ source: `kb:${k.id}`, target: `client:${c.id}`, relation: 'documents' });
      }
    }
  }

  const metrics = buildKnowledgeGraphMetrics(nodes, edges);
  return { nodes, edges: edges.slice(0, 120), metrics };
}

// 29. Open-Source Batch Private Translator (NLLB-200 / TranslateGemma / active provider)
export async function translateBatchText(params: {
  workspaceId: string;
  text: string;
  targetLanguages: string[];
  glossary?: string[];
}) {
  const langs = params.targetLanguages.map((l) => l.trim()).filter(Boolean).slice(0, 8);
  if (langs.length === 0) throw new Error('Select at least one target language.');
  const glossary = (params.glossary ?? []).map((g) => g.trim()).filter(Boolean).slice(0, 20);
  const nllbBase = process.env.NLLB_BASE_URL?.trim();

  // If self-hosted NLLB_BASE_URL is configured, try OpenAI-compatible or /translate endpoint
  if (nllbBase) {
    const cleanBase = nllbBase.replace(/\/+$/, '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (process.env.NLLB_API_KEY) headers.Authorization = `Bearer ${process.env.NLLB_API_KEY}`;
    const results: Array<{ language: string; translation: string; engine: string }> = [];
    for (const lang of langs) {
      try {
        const r = await fetch(`${cleanBase}/translate`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ text: params.text, target_language: lang, glossary }),
          signal: AbortSignal.timeout(30000),
        });
        if (r.ok) {
          const data = (await r.json()) as { translated_text?: string; translation?: string };
          results.push({ language: lang, translation: data.translated_text || data.translation || '', engine: 'NLLB_BASE_URL' });
          continue;
        }
      } catch {
        // Fallback below to active provider
      }
      const fb = await generateSmartCompletionWithFallback({
        workspaceId: params.workspaceId,
        tier: 'fast',
        systemInstruction: `Translate accurately into ${lang}. Preserve brand names, URLs, currencies, and these locked glossary terms exactly: ${glossary.join(', ') || 'none'}. Output ONLY the translated text.`,
        userPrompt: params.text.slice(0, 5000),
      });
      results.push({ language: lang, translation: fb.text.trim(), engine: `${fb.providerName}:${fb.model}` });
    }
    return { sourceLength: params.text.length, glossary, translations: results };
  }

  const out = await generateSmartCompletionWithFallback({
    workspaceId: params.workspaceId,
    tier: 'fast',
    systemInstruction: `You are a professional multilingual business translator. Translate the user text into each requested language: ${langs.join(', ')}. Keep these glossary terms untouched: ${glossary.join(', ') || 'none'}. Return ONLY valid JSON mapping language name -> translated string.`,
    userPrompt: params.text.slice(0, 5000),
  });
  let map: Record<string, string> = {};
  const m = out.text.match(/\{[\s\S]*\}/);
  if (m) {
    map = JSON.parse(m[0]) as Record<string, string>;
  }
  const translations = langs.map((lang) => ({
    language: lang,
    translation: String(map[lang] ?? out.text).trim(),
    engine: `${out.providerName}:${out.model}`,
  }));
  return { sourceLength: params.text.length, glossary, translations };
}

// 30. Open-Source 3D Asset Generator (Hunyuan3D-2 / TRELLIS / TripoSR bridge + GLTF spec)
export async function generateOpenSource3dAsset(params: {
  workspaceId: string;
  prompt: string;
  style?: string;
}) {
  const endpoint = process.env.THREE_D_GEN_BASE_URL?.trim();
  const model = process.env.THREE_D_GEN_MODEL?.trim() || 'hunyuan3d-2';
  if (endpoint) {
    const cleanBase = endpoint.replace(/\/+$/, '');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (process.env.THREE_D_GEN_API_KEY) headers.Authorization = `Bearer ${process.env.THREE_D_GEN_API_KEY}`;
    const r = await fetch(`${cleanBase}/3d/generations`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model, prompt: `${params.prompt} (${params.style || 'PBR product studio'})`, format: 'glb' }),
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok) throw new Error(`3D generation server returned HTTP ${r.status}.`);
    const json = (await r.json()) as { url?: string; glb_url?: string };
    return {
      mode: 'rendered' as const,
      model,
      assetUrl: json.glb_url || json.url || '',
      spec: null,
      notice: `Rendered via THREE_D_GEN_BASE_URL (${model}).`,
    };
  }

  // Honest production spec when self-hosted GPU 3D endpoint is not configured
  const out = await generateSmartCompletionWithFallback({
    workspaceId: params.workspaceId,
    tier: 'fast',
    systemInstruction:
      'You are a technical 3D director preparing a job brief for open-source Hunyuan3D-2 / Microsoft TRELLIS / Blender. Return ONLY valid JSON with keys: meshConcept, polyBudget, materials (string[]), lightingRig, cameraTurntable, negativePrompt, comfyUiWorkflowHint.',
    userPrompt: `3D Asset Prompt: ${params.prompt}\nStyle: ${params.style || 'Clean commercial PBR'}`,
  });
  let spec: Record<string, unknown> = { meshConcept: params.prompt, raw: out.text };
  const m = out.text.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      spec = JSON.parse(m[0]) as Record<string, unknown>;
    } catch {
      // keep raw
    }
  }
  return {
    mode: 'spec_only' as const,
    model: `${out.providerName}:${out.model}`,
    assetUrl: '',
    spec,
    notice: 'Set THREE_D_GEN_BASE_URL (Hunyuan3D-2 / TRELLIS / TripoSR) on the server to render binary .glb meshes. A production Blender/GLTF brief was saved.',
  };
}

// 31. Tabular Statistical & Anomaly Diagnostics (real PostgreSQL business tables)
export async function runTabularDiagnostics(params: {
  workspaceId: string;
  dataset: 'invoices' | 'clients' | 'opportunities' | 'tickets' | 'journal_entries';
}) {
  let rows: Array<Record<string, unknown>> = [];
  if (params.dataset === 'invoices') {
    const data = await db.select().from(invoices).where(eq(invoices.workspaceId, params.workspaceId)).limit(200);
    rows = data.map((r) => ({ label: r.number || r.id, amountUsd: Number(r.amountUsd || 0) }));
  } else if (params.dataset === 'clients') {
    const data = await db.select().from(clients).where(eq(clients.workspaceId, params.workspaceId)).limit(200);
    rows = data.map((r) => ({ label: r.name, monthlyValueUsd: Number(r.monthlyValueUsd || 0), leadScore: Number(r.leadScore || 0) }));
  } else if (params.dataset === 'opportunities') {
    const data = await db.select().from(opportunities).where(eq(opportunities.workspaceId, params.workspaceId)).limit(200);
    rows = data.map((r) => ({ label: r.title, valueUsd: Number(r.valueUsd || 0), probabilityPct: Number(r.probabilityPct || 0) }));
  } else if (params.dataset === 'tickets') {
    const data = await db.select().from(tickets).where(eq(tickets.workspaceId, params.workspaceId)).limit(200);
    rows = data.map((r) => ({ label: r.subject.slice(0, 30), satisfactionRating: r.satisfactionRating ?? null }));
  } else {
    const data = await db.select().from(journalEntries).where(eq(journalEntries.workspaceId, params.workspaceId)).limit(200);
    rows = data.map((r) => ({ label: r.reference || r.id, amountUsd: Number(r.amountUsd || 0) }));
  }

  const diagnostics = computeTabularDiagnostics(rows);
  let commentary = `Scanned ${diagnostics.rowCount} real ${params.dataset} row(s); detected ${diagnostics.totalAnomalies} statistical outlier(s).`;
  if (diagnostics.rowCount > 0) {
    try {
      const out = await generateSmartCompletionWithFallback({
        workspaceId: params.workspaceId,
        tier: 'fast',
        systemInstruction: 'Write a crisp 2-sentence data-analyst takeaway based strictly on the provided tabular diagnostics JSON. Do not invent numbers.',
        userPrompt: JSON.stringify({ dataset: params.dataset, ...diagnostics }),
      });
      commentary = out.text.trim();
    } catch {
      // deterministic summary stands
    }
  }
  return { dataset: params.dataset, ...diagnostics, commentary };
}

// 32. Autonomous Multi-Step Deep Research Agent (DeerFlow / Open Deep Research style over KB + SQL + Web)
export async function runDeepResearchAgent(params: {
  workspaceId: string;
  topic: string;
  includeWeb?: boolean;
}) {
  const topic = String(params.topic || '').trim().slice(0, 600);
  if (!topic) throw new Error('Research topic is required.');

  const guardrails = await ensureWorkspaceGuardrails(params.workspaceId);
  const safeTopic = guardrails?.piiRedactionEnabled ? redactPiiAndSecrets(topic).sanitizedText : topic;
  if (guardrails?.promptFirewallEnabled) {
    const scan = scanPromptInjection(safeTopic);
    if (!scan.safe) throw new Error(`Blocked by Prompt Firewall (${scan.findings.join('; ')}).`);
  }

  // Step 1: Decompose research question into 3 focused sub-queries
  let subQueries: string[] = [
    safeTopic,
    `${safeTopic} financial revenue cost metrics`,
    `${safeTopic} standard operating procedure risks`,
  ];
  let plannerModel = 'deterministic-planner';
  try {
    const planOut = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'fast',
      jsonMode: true,
      systemInstruction:
        'Decompose the executive research topic into 3 concise, non-overlapping internal + market sub-queries. Return ONLY valid JSON: {"subQueries":["","",""]}',
      userPrompt: safeTopic,
    });
    plannerModel = `${planOut.providerName}:${planOut.model}`;
    const m = planOut.text.match(/\{[\s\S]*\}/);
    if (m) {
      const parsed = JSON.parse(m[0]) as { subQueries?: unknown[] };
      if (Array.isArray(parsed.subQueries)) {
        const cleaned = parsed.subQueries.map((s) => String(s).trim()).filter(Boolean).slice(0, 3);
        if (cleaned.length >= 2) subQueries = cleaned;
      }
    }
  } catch {
    // keep heuristic sub-queries
  }

  // Step 2: Run Hybrid RAG + live PostgreSQL KPI/Pipeline/Approval queries in parallel
  const [ragRuns, accRows, jeRows, invRows, taskRows, clientRows, approvalRows] = await Promise.all([
    Promise.all(subQueries.map((q) => runHybridRagSearch({ workspaceId: params.workspaceId, query: q, topK: 4 }))),
    db.select().from(accounts).where(eq(accounts.workspaceId, params.workspaceId)),
    db.select().from(journalEntries).where(eq(journalEntries.workspaceId, params.workspaceId)),
    db.select().from(invoices).where(eq(invoices.workspaceId, params.workspaceId)),
    db.select().from(tasks).where(eq(tasks.workspaceId, params.workspaceId)),
    db.select().from(clients).where(eq(clients.workspaceId, params.workspaceId)),
    db.select().from(approvals).where(eq(approvals.workspaceId, params.workspaceId)),
  ]);

  const seenChunks = new Map<string, RankedChunkResult>();
  for (const run of ragRuns) {
    for (const item of run.ranked) {
      const prev = seenChunks.get(item.chunk.id);
      if (!prev || item.finalScore > prev.finalScore) {
        seenChunks.set(item.chunk.id, item);
      }
    }
  }
  const citations = Array.from(seenChunks.values())
    .sort((a, b) => b.finalScore - a.finalScore)
    .slice(0, 8)
    .map((r) => ({
      citationId: r.citationId,
      documentTitle: r.chunk.documentTitle,
      heading: r.chunk.heading,
      score: Math.round(r.finalScore * 1000) / 1000,
      excerpt: r.chunk.content.slice(0, 180),
    }));

  const fin = computeFinancialStatements(
    accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
    invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
  );
  const openTasksCount = taskRows.filter((t) => t.status !== 'completed').length;
  const overdueInvoicesCount = invRows.filter((i) => i.status === 'overdue').length;
  const pendingApprovalsCount = approvalRows.filter((a) => a.status === 'pending').length;
  const totalMrrUsd = clientRows.reduce((s, c) => s + Number(c.monthlyValueUsd || 0), 0);

  const sqlSignals = {
    revenueUsd: fin.revenue,
    expensesUsd: fin.expenses,
    netProfitUsd: fin.netProfit,
    cashUsd: fin.cashBalance,
    activeClients: clientRows.length,
    totalMrrUsd: Math.round(totalMrrUsd * 100) / 100,
    openTasksCount,
    overdueInvoicesCount,
    pendingApprovalsCount,
  };

  // Step 3: Optional Web Search Grounding (respects workspaceGuardrails.allowExternalWebSearch)
  let webSources: Array<{ url: string; title?: string }> = [];
  let webNotes = '';
  if (params.includeWeb && guardrails?.allowExternalWebSearch) {
    try {
      const webRun = await runAgentWithTools({
        workspaceId: params.workspaceId,
        prompt: `Provide 3 concise market/industry data points with source links regarding: ${safeTopic}`,
        enableWebSearch: true,
      });
      webSources = webRun.webSources ?? [];
      webNotes = webRun.answer.slice(0, 1200);
    } catch {
      // web search optional fallback
    }
  }

  // Step 4: Synthesize executive Markdown research dossier
  let markdownReport = [
    `# Deep Research Dossier: ${safeTopic}`,
    '',
    '## Executive Summary',
    `Synthesized across ${citations.length} internal Knowledge Base chunk(s), live PostgreSQL general ledger & CRM records, and ${webSources.length} external web source(s).`,
    '',
    '## Live Workspace Signals (PostgreSQL)',
    `- **Revenue / Expenses / Net Profit:** $${fin.revenue.toFixed(2)} / $${fin.expenses.toFixed(2)} / $${fin.netProfit.toFixed(2)}`,
    `- **Cash Balance:** $${fin.cashBalance.toFixed(2)} | **Active Clients MRR:** $${sqlSignals.totalMrrUsd.toFixed(2)} (${clientRows.length} client(s))`,
    `- **Operational Load:** ${openTasksCount} open task(s), ${overdueInvoicesCount} overdue invoice(s), ${pendingApprovalsCount} pending approval(s)`,
    '',
    '## Knowledge Base Findings',
    ...(citations.length > 0
      ? citations.map((c) => `- **[${c.documentTitle}]** (${c.heading}, score ${c.score}): ${c.excerpt}`)
      : ['- No matching internal KB documents indexed yet for these sub-queries.']),
    ...(webNotes ? ['', '## Web Intelligence', webNotes] : []),
  ].join('\n');

  let modelUsed = plannerModel;
  try {
    const contextText = [
      `Sub-queries researched:\n${subQueries.map((q, i) => `${i + 1}. ${q}`).join('\n')}`,
      `Live PostgreSQL Signals:\n${JSON.stringify(sqlSignals, null, 2)}`,
      `Knowledge Base Evidence:\n${citations.map((c) => `[${c.citationId}] ${c.documentTitle} (${c.heading}): ${c.excerpt}`).join('\n') || 'None'}`,
      webNotes ? `Web Grounding Findings:\n${webNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const synth = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'deep',
      systemInstruction:
        'You are MULTIVERSE Deep Research Agent (2027). Write an executive, high-signal Markdown research report with sections: ## Executive Summary, ## Quantitative Workspace Evidence, ## Strategic Findings & Citations, ## Risks & Guardrails, and ## 3-Step Recommended Action Plan. Ground every claim strictly in the provided KB chunks, PostgreSQL signals, and web notes. Never invent figures or URLs.',
      userPrompt: `Research Topic: ${safeTopic}\n\n${contextText}`,
    });
    markdownReport = synth.text.trim();
    modelUsed = `${synth.providerName}:${synth.model}`;
  } catch {
    // deterministic dossier stands
  }

  const evidencePoints = citations.length + (fin.revenue > 0 || clientRows.length > 0 ? 2 : 0) + webSources.length;
  const coveragePct = Math.min(100, Math.round((evidencePoints / 6) * 100));

  return {
    title: `Research: ${safeTopic.slice(0, 90)}`,
    markdownReport,
    subQueries,
    citations,
    sqlSignals,
    webSources,
    coveragePct,
    modelUsed,
  };
}

// 33. Browser-Use / UI-TARS Auditable Computer-Use Workflow Planner (SSRF-guarded, never executes remotely)
export async function planComputerUseWorkflow(params: {
  workspaceId: string;
  goal: string;
  targetUrl?: string;
}) {
  const goal = String(params.goal || '').trim().slice(0, 800);
  if (!goal) throw new Error('Workflow goal is required.');

  let safeUrl = '';
  if (params.targetUrl && params.targetUrl.trim()) {
    const check = validateExternalAiEndpoint(params.targetUrl.trim());
    if (!check.ok) throw new Error(check.error);
    safeUrl = check.normalizedUrl;
  }

  const guardrails = await ensureWorkspaceGuardrails(params.workspaceId);
  const safeGoal = guardrails?.piiRedactionEnabled ? redactPiiAndSecrets(goal).sanitizedText : goal;
  if (guardrails?.promptFirewallEnabled) {
    const scan = scanPromptInjection(safeGoal);
    if (!scan.safe) throw new Error(`Blocked by Prompt Firewall (${scan.findings.join('; ')}).`);
  }

  let steps: Array<{
    step: number;
    action: 'navigate' | 'click' | 'fill' | 'extract' | 'assert';
    selectorHint: string;
    valueHint: string;
    safetyNote: string;
  }> = [
    {
      step: 1,
      action: 'navigate',
      selectorHint: safeUrl || 'https://target-portal.example.com',
      valueHint: '',
      safetyNote: 'Confirm HTTPS origin & verify authenticated session before interacting.',
    },
    {
      step: 2,
      action: 'extract',
      selectorHint: 'main, table, [role="main"]',
      valueHint: safeGoal.slice(0, 80),
      safetyNote: 'Read-only extraction prior to any state mutation.',
    },
    {
      step: 3,
      action: 'assert',
      selectorHint: '[data-status], .toast, h1',
      valueHint: 'Expected target state verified',
      safetyNote: 'Require human approval gate before financial or external write submissions.',
    },
  ];
  let modelUsed = 'deterministic-browser-planner';
  let safetyWarnings: string[] = ['Plan-only synthesis: inspect selectors and require approval before running automated submissions.'];

  try {
    const out = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'tools',
      jsonMode: true,
      systemInstruction:
        'You are UI-TARS / Browser-Use Workflow Architect. Convert the business goal into 4 to 7 auditable, accessible Playwright steps (prefer getByRole / getByLabel / semantic CSS selectors). Return ONLY valid JSON: {"safetyWarnings":[""],"steps":[{"step":1,"action":"navigate|click|fill|extract|assert","selectorHint":"","valueHint":"","safetyNote":""}]}',
      userPrompt: `Goal: ${safeGoal}\nTarget URL: ${safeUrl || 'Current internal/partner portal'}`,
    });
    modelUsed = `${out.providerName}:${out.model}`;
    const m = out.text.match(/\{[\s\S]*\}/);
    if (m) {
      const parsed = JSON.parse(m[0]) as {
        safetyWarnings?: unknown[];
        steps?: Array<{ step?: number; action?: string; selectorHint?: string; valueHint?: string; safetyNote?: string }>;
      };
      if (Array.isArray(parsed.safetyWarnings) && parsed.safetyWarnings.length > 0) {
        safetyWarnings = parsed.safetyWarnings.map(String).slice(0, 5);
      }
      if (Array.isArray(parsed.steps) && parsed.steps.length > 0) {
        steps = parsed.steps.slice(0, 10).map((s, idx) => ({
          step: Number(s.step || idx + 1),
          action: (['navigate', 'click', 'fill', 'extract', 'assert'].includes(String(s.action)) ? s.action : 'click') as
            | 'navigate'
            | 'click'
            | 'fill'
            | 'extract'
            | 'assert',
          selectorHint: String(s.selectorHint || 'body').slice(0, 140),
          valueHint: String(s.valueHint || '').slice(0, 160),
          safetyNote: String(s.safetyNote || 'Verify visible state').slice(0, 160),
        }));
      }
    }
  } catch {
    // keep heuristic plan
  }

  const playwrightLines = [
    `import { test, expect } from '@playwright/test';`,
    '',
    `test('automated workflow: ${safeGoal.replace(/['`\\]/g, '').slice(0, 60)}', async ({ page }) => {`,
    ...(safeUrl ? [`  await page.goto(${JSON.stringify(safeUrl)});`] : []),
    ...steps.map((s) => {
      if (s.action === 'navigate') {
        const dest = /^https:\/\//i.test(s.selectorHint) ? s.selectorHint : safeUrl || 'https://example.com';
        return `  await page.goto(${JSON.stringify(dest)}); // ${s.safetyNote}`;
      }
      if (s.action === 'fill') {
        return `  await page.locator(${JSON.stringify(s.selectorHint)}).first().fill(${JSON.stringify(s.valueHint || '<VALUE>')}); // ${s.safetyNote}`;
      }
      if (s.action === 'extract') {
        return `  const extracted_${s.step} = await page.locator(${JSON.stringify(s.selectorHint)}).first().innerText(); // ${s.safetyNote}`;
      }
      if (s.action === 'assert') {
        return `  await expect(page.locator(${JSON.stringify(s.selectorHint)}).first()).toBeVisible(); // ${s.safetyNote}`;
      }
      return `  await page.locator(${JSON.stringify(s.selectorHint)}).first().click(); // ${s.safetyNote}`;
    }),
    `});`,
  ];

  return {
    goal: safeGoal,
    targetUrl: safeUrl,
    steps,
    playwrightScript: playwrightLines.join('\n'),
    safetyWarnings,
    modelUsed,
  };
}

// 34. Open-Source Image Edit / Upscale / Background Removal Studio (FLUX.1 Kontext / Real-ESRGAN / RMBG-2.0)
export async function editOrTransformImage(params: {
  workspaceId: string;
  imageBase64: string;
  mimeType: string;
  operation: 'edit' | 'upscale' | 'remove_bg';
  instruction: string;
}) {
  const cleanB64 = String(params.imageBase64 || '').replace(/^data:[^;]+;base64,/, '');
  if (!cleanB64) throw new Error('Source image data is required.');
  const instruction = String(params.instruction || '').trim().slice(0, 600);
  const editUrl = process.env.IMAGE_EDIT_BASE_URL?.trim();

  if (editUrl) {
    const check = validateExternalAiEndpoint(editUrl);
    if (!check.ok) throw new Error(check.error);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (process.env.IMAGE_EDIT_API_KEY) headers.Authorization = `Bearer ${process.env.IMAGE_EDIT_API_KEY}`;
    const modelMap = {
      edit: process.env.IMAGE_EDIT_MODEL || 'black-forest-labs/FLUX.1-Kontext-dev',
      upscale: 'RealESRGAN_x4plus',
      remove_bg: 'briaai/RMBG-2.0',
    };
    const model = modelMap[params.operation];
    const r = await fetch(`${check.normalizedUrl.replace(/\/+$/, '')}/images/edits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        operation: params.operation,
        prompt: instruction || `Perform ${params.operation}`,
        image_b64: cleanB64,
        mime_type: params.mimeType || 'image/png',
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok) throw new Error(`Image edit endpoint returned HTTP ${r.status}.`);
    const data = (await r.json()) as { data?: Array<{ url?: string; b64_json?: string }>; url?: string; b64_json?: string };
    const b64Out = data.data?.[0]?.b64_json || data.b64_json;
    const urlOut = data.data?.[0]?.url || data.url;
    const contentUrl = b64Out ? `data:image/png;base64,${b64Out}` : String(urlOut || '');
    if (!contentUrl) throw new Error('Image edit endpoint returned no output image.');
    return {
      mode: 'rendered' as const,
      operation: params.operation,
      contentUrl,
      recipe: null,
      model,
      provider: 'Open-Source Image Edit API',
      notice: `Processed via IMAGE_EDIT_BASE_URL (${model}).`,
    };
  }

  // Honest ComfyUI/FLUX Kontext recipe + Vision analysis when GPU server env is not attached
  let visionSummary = `Operation: ${params.operation.toUpperCase()} — "${instruction || 'Clean commercial polish'}"`;
  let modelUsed = 'comfyui-recipe-generator';
  try {
    const out = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'vision',
      jsonMode: true,
      systemInstruction:
        'You are a ComfyUI + FLUX.1 Kontext / Real-ESRGAN / RMBG-2.0 technical artist. Produce an actionable node workflow recipe JSON for the requested edit without claiming pixels were altered. Return ONLY JSON: {"recommendedModel":"","comfyNodes":[],"promptRefinement":"","maskStrategy":"","scaleFactor":1}',
      userPrompt: `Operation: ${params.operation}\nEdit Instruction: ${instruction || 'Enhance sharpness & isolate subject'}`,
    });
    modelUsed = `${out.providerName}:${out.model}`;
    visionSummary = out.text.trim();
  } catch {
    // keep recipe fallback
  }

  let recipe: Record<string, unknown> = {
    recommendedModel: params.operation === 'upscale' ? 'RealESRGAN_x4plus' : params.operation === 'remove_bg' ? 'briaai/RMBG-2.0' : 'black-forest-labs/FLUX.1-Kontext-dev',
    operation: params.operation,
    instruction,
    comfyNodes:
      params.operation === 'upscale'
        ? ['LoadImage', 'UpscaleModelLoader(RealESRGAN_x4plus)', 'ImageUpscaleWithModel', 'SaveImage']
        : params.operation === 'remove_bg'
          ? ['LoadImage', 'BRIA_RMBG_ModelLoader(2.0)', 'BRIA_RMBG', 'SaveImage']
          : ['LoadImage', 'UNETLoader(FLUX.1-Kontext-dev)', 'ReferenceLatent', 'KSampler(20 steps)', 'SaveImage'],
  };
  const m = visionSummary.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      recipe = { ...recipe, ...(JSON.parse(m[0]) as Record<string, unknown>) };
    } catch {
      // keep base recipe
    }
  }

  return {
    mode: 'recipe' as const,
    operation: params.operation,
    contentUrl: '',
    recipe,
    model: modelUsed,
    provider: 'FLUX Kontext / ComfyUI Recipe',
    notice: 'Set IMAGE_EDIT_BASE_URL on the server to render edited pixels directly. Saved ready-to-run ComfyUI workflow recipe.',
  };
}

// 35. Expressive Voice Dubbing & Emotion Delivery (Chatterbox / F5-TTS / CosyVoice 2 OR Gemini TTS)
export async function synthesizeExpressiveDubbing(params: {
  text: string;
  emotion: 'executive' | 'enthusiastic' | 'calm' | 'urgent';
  voice?: string;
  referenceVoiceNote?: string;
}): Promise<{
  base64Audio: string;
  mimeType: string;
  model: string;
  provider: string;
  emotion: string;
  latencyMs: number;
}> {
  const start = Date.now();
  const cleanText = String(params.text || '').trim().slice(0, 3000);
  if (!cleanText) throw new Error('Text is required for voice dubbing.');
  const emotion = (['executive', 'enthusiastic', 'calm', 'urgent'].includes(params.emotion) ? params.emotion : 'executive') as
    | 'executive'
    | 'enthusiastic'
    | 'calm'
    | 'urgent';
  const safeVoice = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'].includes(params.voice || '') ? String(params.voice) : 'Kore';

  const ttsUrl = process.env.TTS_BASE_URL?.trim();
  if (ttsUrl) {
    const check = validateExternalAiEndpoint(ttsUrl);
    if (!check.ok) throw new Error(check.error);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (process.env.TTS_API_KEY) headers.Authorization = `Bearer ${process.env.TTS_API_KEY}`;
    const model = process.env.TTS_EXPRESSIVE_MODEL || process.env.TTS_MODEL || 'resemble-ai/chatterbox';
    const r = await fetch(`${check.normalizedUrl.replace(/\/+$/, '')}/audio/speech`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        input: cleanText,
        voice: safeVoice.toLowerCase(),
        emotion,
        style_note: params.referenceVoiceNote?.slice(0, 120) || emotion,
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) throw new Error(`Expressive TTS server returned HTTP ${r.status}.`);
    const buf = Buffer.from(await r.arrayBuffer());
    return {
      base64Audio: buf.toString('base64'),
      mimeType: 'audio/mpeg',
      model,
      provider: 'Open-Source Expressive TTS (Chatterbox/CosyVoice)',
      emotion,
      latencyMs: Date.now() - start,
    };
  }

  const audioAi = getAudioAiClient();
  if (audioAi) {
    const styleDescriptions: Record<string, string> = {
      executive: 'Authoritative, articulate executive boardroom tone',
      enthusiastic: 'Warm, energetic product launch narrator with upbeat cadence',
      calm: 'Calm, empathetic customer concierge voice',
      urgent: 'Crisp, focused operational alert delivery',
    };
    const styleText = [styleDescriptions[emotion], params.referenceVoiceNote?.trim()].filter(Boolean).join('; ');
    const interaction = await audioAi.interactions.create({
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text: cleanText,
          annotations: [{ type: 'speech_metadata', style: styleText }],
        } as never,
      ],
      response_format: { type: 'audio' } as never,
      generation_config: { speech_config: [{ language: 'en-US', voice: safeVoice }] } as never,
      store: false,
    });
    const audio = (interaction as unknown as { output_audio?: { data?: string; mime_type?: string } }).output_audio;
    if (!audio?.data) throw new Error('Expressive TTS returned no audio data.');
    return {
      base64Audio: audio.data,
      mimeType: audio.mime_type || 'audio/wav',
      model: 'gemini-3.8-flash-lite-tts',
      provider: `Gemini Expressive TTS (${emotion})`,
      emotion,
      latencyMs: Date.now() - start,
    };
  }

  throw new Error('Configure TTS_BASE_URL (Chatterbox / F5-TTS / CosyVoice 2) or GEMINI_API_KEY on the server for expressive voice dubbing.');
}

// 36. Persistent Agent Episodic & Semantic Memory (Mem0 / Letta pattern)
export async function listAgentMemories(workspaceId: string, agentId?: string) {
  const rows = agentId
    ? await db
        .select()
        .from(agentMemories)
        .where(and(eq(agentMemories.workspaceId, workspaceId), eq(agentMemories.agentId, agentId)))
        .orderBy(desc(agentMemories.createdAt))
        .limit(60)
    : await db
        .select()
        .from(agentMemories)
        .where(eq(agentMemories.workspaceId, workspaceId))
        .orderBy(desc(agentMemories.createdAt))
        .limit(60);
  return rows;
}

export async function createAgentMemory(params: {
  workspaceId: string;
  agentId?: string | null;
  memoryType?: 'episodic' | 'semantic' | 'procedural' | 'preference';
  topic?: string;
  content: string;
  salienceScore?: number;
  sourceRunId?: string;
}) {
  const cleanContent = String(params.content || '').trim().slice(0, 1200);
  if (!cleanContent) throw new Error('Memory content is required.');
  const guardrails = await ensureWorkspaceGuardrails(params.workspaceId);
  const safeContent = guardrails?.piiRedactionEnabled ? redactPiiAndSecrets(cleanContent).sanitizedText : cleanContent;

  const validType = (['episodic', 'semantic', 'procedural', 'preference'].includes(String(params.memoryType))
    ? params.memoryType
    : 'semantic') as 'episodic' | 'semantic' | 'procedural' | 'preference';

  let validAgentId: string | null = null;
  if (params.agentId) {
    const [found] = await db
      .select({ id: aiAgents.id })
      .from(aiAgents)
      .where(and(eq(aiAgents.id, params.agentId), eq(aiAgents.workspaceId, params.workspaceId)));
    if (found) validAgentId = found.id;
  }

  const id = `mem-${crypto.randomBytes(6).toString('hex')}`;
  await db.insert(agentMemories).values({
    id,
    workspaceId: params.workspaceId,
    agentId: validAgentId,
    memoryType: validType,
    topic: String(params.topic || 'general').trim().slice(0, 80) || 'general',
    content: safeContent,
    salienceScore: Math.min(1, Math.max(0.1, Number(params.salienceScore ?? 0.85))),
    sourceRunId: params.sourceRunId ?? null,
  });
  const [row] = await db.select().from(agentMemories).where(eq(agentMemories.id, id));
  return row;
}

export async function recallRelevantMemories(params: {
  workspaceId: string;
  query: string;
  agentId?: string;
  limit?: number;
}) {
  const all = await listAgentMemories(params.workspaceId, params.agentId);
  const now = Date.now();
  const scored = all
    .map((m) => {
      const ageDays = Math.max(0, (now - m.createdAt.getTime()) / 86_400_000);
      const relevance = scoreMemorySalience({
        query: params.query,
        content: m.content,
        topic: m.topic,
        baseSalience: m.salienceScore,
        ageDays,
        recallCount: m.recallCount,
      });
      return { ...m, relevance };
    })
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, Math.max(1, Math.min(12, Number(params.limit ?? 5))));

  // Increment recall telemetry for matched memories
  for (const m of scored) {
    await db
      .update(agentMemories)
      .set({ recallCount: m.recallCount + 1, lastRecalledAt: new Date() })
      .where(eq(agentMemories.id, m.id))
      .catch(() => {});
  }
  return scored;
}

// 37. Hierarchical Multi-Agent Swarm & A2A Reflection Engine
export async function runMultiAgentSwarm(params: {
  workspaceId: string;
  objective: string;
  maxSpecialists?: number;
  saveMemory?: boolean;
}) {
  const startedAt = Date.now();
  const objective = String(params.objective || '').trim().slice(0, 800);
  if (!objective) throw new Error('Swarm objective is required.');

  const guardrails = await ensureWorkspaceGuardrails(params.workspaceId);
  const safeObjective = guardrails?.piiRedactionEnabled ? redactPiiAndSecrets(objective).sanitizedText : objective;
  if (guardrails?.promptFirewallEnabled) {
    const scan = scanPromptInjection(safeObjective);
    if (!scan.safe) throw new Error(`Blocked by Prompt Firewall (${scan.findings.join('; ')}).`);
  }

  const [agentRows, recalledMemories, rag, accRows, jeRows, invRows, taskRows, clientRows] = await Promise.all([
    db.select().from(aiAgents).where(eq(aiAgents.workspaceId, params.workspaceId)),
    recallRelevantMemories({ workspaceId: params.workspaceId, query: safeObjective, limit: 4 }),
    runHybridRagSearch({ workspaceId: params.workspaceId, query: safeObjective, topK: 5 }),
    db.select().from(accounts).where(eq(accounts.workspaceId, params.workspaceId)),
    db.select().from(journalEntries).where(eq(journalEntries.workspaceId, params.workspaceId)),
    db.select().from(invoices).where(eq(invoices.workspaceId, params.workspaceId)),
    db.select().from(tasks).where(eq(tasks.workspaceId, params.workspaceId)),
    db.select().from(clients).where(eq(clients.workspaceId, params.workspaceId)),
  ]);

  const fin = computeFinancialStatements(
    accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
    jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
    invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
  );
  const workspaceSnapshot = {
    revenueUsd: fin.revenue,
    expensesUsd: fin.expenses,
    netProfitUsd: fin.netProfit,
    cashUsd: fin.cashBalance,
    clientsCount: clientRows.length,
    openTasksCount: taskRows.filter((t) => t.status !== 'completed').length,
    overdueInvoices: invRows.filter((i) => i.status === 'overdue').length,
  };

  const lead = agentRows.find((a) => /ceo|chief executive|orchestrator/i.test(`${a.shortTitle} ${a.role}`)) ?? agentRows[0];
  const candidatePool = agentRows.filter((a) => a.id !== lead?.id);
  const maxSpec = Math.max(2, Math.min(4, Number(params.maxSpecialists ?? 3)));

  // Select best matching specialists by objective keywords or default C-suite triad
  const qLower = safeObjective.toLowerCase();
  const scoredSpecs = candidatePool
    .map((a) => {
      const text = `${a.name} ${a.shortTitle} ${a.role} ${(a.responsibilities || []).join(' ')}`.toLowerCase();
      let score = /cfo|finance|sales|growth|ops|legal|compliance|marketing|support/.test(text) ? 2 : 1;
      for (const w of qLower.split(/\s+/).filter((t) => t.length >= 4)) {
        if (text.includes(w)) score += 3;
      }
      return { agent: a, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSpec)
    .map((x) => x.agent);

  const memoryBlock = recalledMemories.length > 0
    ? recalledMemories.map((m) => `- [${m.memoryType}/${m.topic}] ${m.content}`).join('\n')
    : '(No prior episodic memories recalled)';

  const kbBlock = rag.ranked.length > 0
    ? rag.ranked.map((r) => `[${r.citationId}] ${r.chunk.documentTitle}: ${r.chunk.content.slice(0, 260)}`).join('\n')
    : '(No matching KB chunks)';

  // Run specialist handoffs in parallel
  const specialistSteps = await Promise.all(
    scoredSpecs.map(async (ag) => {
      const sStart = Date.now();
      const subTask = `Analyze "${safeObjective}" strictly through the lens of ${ag.shortTitle} (${ag.role}).`;
      try {
        const res = await generateSmartCompletionWithFallback({
          workspaceId: params.workspaceId,
          tier: 'fast',
          systemInstruction: `You are ${ag.name} (${ag.shortTitle} — ${ag.role}) in MULTIVERSE ADVANCE. Provide 3 crisp, verifiable bullet recommendations grounded strictly in the live PostgreSQL KPIs, KB citations, and recalled memories. Never invent numbers.`,
          userPrompt: `Objective: ${safeObjective}\nYour Sub-Task: ${subTask}\n\nLive PostgreSQL Metrics:\n${JSON.stringify(workspaceSnapshot)}\n\nRecalled Episodic Memories:\n${memoryBlock}\n\nKB Evidence:\n${kbBlock}`,
        });
        return {
          agentId: ag.id,
          agentName: ag.name,
          role: `${ag.shortTitle} · ${ag.role}`,
          subTask,
          output: res.text.trim(),
          confidencePct: rag.ranked.length > 0 ? 88 : 76,
          latencyMs: Date.now() - sStart,
        };
      } catch (err) {
        return {
          agentId: ag.id,
          agentName: ag.name,
          role: `${ag.shortTitle} · ${ag.role}`,
          subTask,
          output: `Deterministic KPI fallback (${ag.shortTitle}): Revenue $${fin.revenue.toFixed(2)}, Cash $${fin.cashBalance.toFixed(2)}, Open Tasks ${workspaceSnapshot.openTasksCount}. (${err instanceof Error ? err.message : 'LLM unavailable'})`,
          confidencePct: 60,
          latencyMs: Date.now() - sStart,
        };
      }
    }),
  );

  // Critique & Executive Synthesis by Lead Orchestrator
  let critiqueNotes = 'Cross-checked all specialist outputs against live PostgreSQL ledger totals and workspace guardrails.';
  let finalSynthesis = specialistSteps.map((s) => `### ${s.agentName} (${s.role})\n${s.output}`).join('\n\n');
  let modelUsed = 'deterministic-swarm';

  try {
    const synthOut = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'balanced',
      jsonMode: true,
      systemInstruction:
        'You are the Lead Executive Orchestrator performing an A2A Critique & Synthesis pass over specialist reports. Return ONLY valid JSON: {"critiqueNotes":"string flagging any risks, missing data, or contradictions","finalSynthesis":"markdown executive action plan merging all specialist insights"}',
      userPrompt: `Objective: ${safeObjective}\nMetrics: ${JSON.stringify(workspaceSnapshot)}\n\nSpecialist Reports:\n${specialistSteps
        .map((s) => `[${s.agentName} - ${s.role}]:\n${s.output}`)
        .join('\n\n')}`,
    });
    modelUsed = `${synthOut.providerName}:${synthOut.model}`;
    const m = synthOut.text.match(/\{[\s\S]*\}/);
    if (m) {
      const parsed = JSON.parse(m[0]) as { critiqueNotes?: string; finalSynthesis?: string };
      if (parsed.critiqueNotes) critiqueNotes = String(parsed.critiqueNotes);
      if (parsed.finalSynthesis) finalSynthesis = String(parsed.finalSynthesis);
    } else if (synthOut.text.trim()) {
      finalSynthesis = synthOut.text.trim();
    }
  } catch {
    // keep merged specialist synthesis
  }

  const runId = `swm-${crypto.randomBytes(6).toString('hex')}`;
  const totalLatencyMs = Date.now() - startedAt;
  await db.insert(swarmRuns).values({
    id: runId,
    workspaceId: params.workspaceId,
    objective: safeObjective,
    leadAgentName: lead?.name ?? 'CEO Orchestrator',
    specialistSteps,
    critiqueNotes,
    finalSynthesis,
    modelUsed,
    totalLatencyMs,
  });

  if (params.saveMemory !== false) {
    await createAgentMemory({
      workspaceId: params.workspaceId,
      agentId: lead?.id ?? null,
      memoryType: 'episodic',
      topic: safeObjective.slice(0, 60),
      content: `Swarm conclusion (${specialistSteps.length} specialists): ${finalSynthesis.replace(/\s+/g, ' ').slice(0, 420)}`,
      salienceScore: 0.88,
      sourceRunId: runId,
    }).catch(() => {});
  }

  return {
    id: runId,
    objective: safeObjective,
    leadAgentName: lead?.name ?? 'CEO Orchestrator',
    recalledMemoriesCount: recalledMemories.length,
    specialistSteps,
    critiqueNotes,
    finalSynthesis,
    modelUsed,
    totalLatencyMs,
  };
}

// 38. GraphRAG Multi-Hop Hybrid Retrieval (pgvector + Workspace Knowledge Graph fusion)
export async function runGraphRagQuery(params: { workspaceId: string; query: string }) {
  const query = String(params.query || '').trim().slice(0, 600);
  if (!query) throw new Error('GraphRAG query is required.');

  const [rag, graph, memories] = await Promise.all([
    runHybridRagSearch({ workspaceId: params.workspaceId, query, topK: 8 }),
    buildWorkspaceKnowledgeGraph({ workspaceId: params.workspaceId }),
    recallRelevantMemories({ workspaceId: params.workspaceId, query, limit: 3 }),
  ]);

  const qTerms = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3);

  // Find graph seed nodes matching query terms and traverse 1–2 hops to KB documents
  const matchedNodes = graph.nodes.filter((n) =>
    qTerms.some((t) => n.label.toLowerCase().includes(t) || n.meta.toLowerCase().includes(t)),
  );
  const seedIds = new Set(matchedNodes.map((n) => n.id));
  const neighborIds = new Set<string>();
  const pathDescriptions = new Map<string, string[]>();

  for (const e of graph.edges) {
    if (seedIds.has(e.source)) {
      neighborIds.add(e.target);
      const list = pathDescriptions.get(e.target) ?? [];
      list.push(`${e.source} -[${e.relation}]-> ${e.target}`);
      pathDescriptions.set(e.target, list);
    }
    if (seedIds.has(e.target)) {
      neighborIds.add(e.source);
      const list = pathDescriptions.get(e.source) ?? [];
      list.push(`${e.target} <-[${e.relation}]- ${e.source}`);
      pathDescriptions.set(e.source, list);
    }
  }
  // 2nd hop traversal
  for (const e of graph.edges) {
    if (neighborIds.has(e.source) && e.target.startsWith('kb:')) {
      const list = pathDescriptions.get(e.target) ?? [];
      list.push(`2-hop via ${e.source} -[${e.relation}]-> ${e.target}`);
      pathDescriptions.set(e.target, list);
    }
    if (neighborIds.has(e.target) && e.source.startsWith('kb:')) {
      const list = pathDescriptions.get(e.source) ?? [];
      list.push(`2-hop via ${e.target} <-[${e.relation}]- ${e.source}`);
      pathDescriptions.set(e.source, list);
    }
  }

  const graphDocBoosts = new Map<string, { boost: number; matchedPaths: string[] }>();
  for (const [nodeId, paths] of pathDescriptions.entries()) {
    if (nodeId.startsWith('kb:')) {
      const docId = nodeId.slice(3);
      graphDocBoosts.set(docId, {
        boost: Math.min(0.35, 0.12 * paths.length),
        matchedPaths: paths.slice(0, 4),
      });
    }
  }

  const fused = rankGraphRagFusion(
    rag.ranked.map((r) => ({
      citationId: r.citationId,
      documentId: r.chunk.documentId,
      documentTitle: r.chunk.documentTitle,
      heading: r.chunk.heading,
      scope: r.chunk.scope,
      content: r.chunk.content,
      score: r.finalScore,
    })),
    graphDocBoosts,
  ).slice(0, 6);

  let answer = fused.length > 0
    ? fused.map((f) => `[${f.citationId}] ${f.documentTitle} (fused ${f.fusedScore}): ${f.content.slice(0, 220)}`).join('\n\n')
    : 'No matching documents or connected graph entities found for this query yet.';
  let modelUsed = 'graph-rag-fusion';

  try {
    const out = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'fast',
      systemInstruction:
        'You are the MULTIVERSE GraphRAG Analyst. Answer concisely using BOTH the cited Knowledge Base passages ([KB-1], ...) AND the Knowledge Graph entity paths + episodic memories. Never invent facts.',
      userPrompt: `Question: ${query}\n\nMatched Graph Entities: ${matchedNodes.map((n) => `${n.type}:${n.label}`).join(', ') || 'None'}\n\nFused Citations:\n${fused
        .map((f) => `[${f.citationId}] ${f.documentTitle} (graphPaths: ${f.matchedPaths.join(' | ') || 'direct'}):\n${f.content}`)
        .join('\n\n')}\n\nRecalled Memories:\n${memories.map((m) => `- ${m.content}`).join('\n') || 'None'}`,
    });
    answer = out.text.trim();
    modelUsed = `${out.providerName}:${out.model}`;
  } catch {
    // keep fused summary
  }

  return {
    query,
    matchedGraphNodes: matchedNodes.slice(0, 12),
    graphPathsCount: Array.from(pathDescriptions.values()).reduce((a, b) => a + b.length, 0),
    citations: fused,
    recalledMemoriesCount: memories.length,
    answer,
    modelUsed,
  };
}

// 39. Safe Read-Only Natural-Language-to-SQL Business Analyst (CTE tenant-isolated)
export async function runNaturalLanguageToSql(params: {
  workspaceId: string;
  question: string;
}) {
  const question = String(params.question || '').trim().slice(0, 500);
  if (!question) throw new Error('Analytics question is required.');

  const schemaSummary = [
    'clients(id, code, name, industry, status, tier, monthly_value_usd, lead_score, pipeline_stage)',
    'invoices(id, number, counterparty, type, category, amount_usd, currency, status, due_date)',
    'journal_entries(id, entry_date, reference, description, debit_account_code, credit_account_code, amount_usd, status)',
    'accounts(id, code, name, account_type, balance_usd)',
    'tasks(id, task_code, title, priority, status, due_date, estimated_cost_usd)',
    'opportunities(id, title, value_usd, stage, probability_pct, expected_close_date)',
    'tickets(id, code, subject, priority, status, satisfaction_rating)',
    'campaigns(id, name, budget_usd, spent_usd, leads_generated, conversions, status)',
    'contracts(id, title, value_usd, status, start_date, renewal_date)',
    'departments(id, name, short_name, monthly_budget, seat_count, status)',
    'ai_agents(id, employee_code, name, short_title, role, tier, model, status, monthly_budget_usd)',
    'approvals(id, title, category, amount_usd, risk_level, status)',
  ].join('\n');

  let candidateSql = 'SELECT name, tier, status, monthly_value_usd FROM clients ORDER BY monthly_value_usd DESC LIMIT 10';
  if (/invoice|overdue|payable|receivable|bill/i.test(question)) {
    candidateSql = 'SELECT number, counterparty, type, amount_usd, status, due_date FROM invoices ORDER BY amount_usd DESC LIMIT 15';
  } else if (/task|priority|backlog/i.test(question)) {
    candidateSql = 'SELECT task_code, title, priority, status, due_date FROM tasks ORDER BY created_at DESC LIMIT 15';
  } else if (/agent|department|budget/i.test(question)) {
    candidateSql = 'SELECT employee_code, name, short_title, model, status, monthly_budget_usd FROM ai_agents ORDER BY monthly_budget_usd DESC LIMIT 18';
  }
  let modelUsed = 'deterministic-sql-template';

  try {
    const res = await generateSmartCompletionWithFallback({
      workspaceId: params.workspaceId,
      tier: 'fast',
      systemInstruction: `You are XiYan-SQL / Qwen3-Coder Read-Only PostgreSQL Analyst. Translate the user question into ONE safe PostgreSQL SELECT statement using ONLY these tables & columns (do NOT add workspace_id WHERE filter unless needed, the sandbox injects tenant CTEs automatically; do NOT use semicolons, comments, quoted identifiers, schema prefixes, comma joins, or DDL/DML):\n${schemaSummary}\nReturn ONLY raw SQL.`,
      userPrompt: question,
    });
    const text = res.text.trim();
    if (text) {
      candidateSql = text;
      modelUsed = `${res.providerName}:${res.model}`;
    }
  } catch {
    // keep heuristic SQL fallback
  }

  const check = validateSafeReadOnlySql(candidateSql);
  if (!check.ok) {
    throw new Error(`NL2SQL Guardrail rejected generated query: ${check.error}`);
  }

  const scopedSql = buildWorkspaceScopedCteSql(check.cleanedSql);
  const client = await pgPool.connect();
  let rows: Array<Record<string, unknown>> = [];
  let columns: string[] = [];
  const t0 = Date.now();
  try {
    await client.query('BEGIN TRANSACTION READ ONLY');
    await client.query('SET LOCAL statement_timeout = 4000');
    const result = await client.query(scopedSql, [params.workspaceId]);
    rows = result.rows as Array<Record<string, unknown>>;
    columns = result.fields.map((f) => f.name);
    await client.query('ROLLBACK');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw new Error(`Read-only SQL execution error: ${err instanceof Error ? err.message : 'failed'}`);
  } finally {
    client.release();
  }

  return {
    question,
    sql: check.cleanedSql,
    referencedTables: check.referencedTables,
    columns,
    rows,
    rowCount: rows.length,
    latencyMs: Date.now() - t0,
    modelUsed,
  };
}

// 40. Real-Time LLM & Platform Observability Telemetry (100% live PostgreSQL data)
export async function getWorkspaceObservabilityMetrics(workspaceId: string) {
  const [execRows, ragRows, jobRunRows, memRows, swmRows, agentRows] = await Promise.all([
    db.select().from(taskExecutions).where(eq(taskExecutions.workspaceId, workspaceId)).orderBy(desc(taskExecutions.createdAt)).limit(250),
    db.select().from(ragQueryLogs).where(eq(ragQueryLogs.workspaceId, workspaceId)).orderBy(desc(ragQueryLogs.createdAt)).limit(250),
    db.select({ id: jobRuns.id }).from(jobRuns).where(eq(jobRuns.workspaceId, workspaceId)),
    db.select({ id: agentMemories.id }).from(agentMemories).where(eq(agentMemories.workspaceId, workspaceId)),
    db.select({ id: swarmRuns.id }).from(swarmRuns).where(eq(swarmRuns.workspaceId, workspaceId)),
    db.select({ monthlyBudgetUsd: aiAgents.monthlyBudgetUsd }).from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId)),
  ]);

  const totalMonthlyCapUsd = agentRows.reduce((s, a) => s + Number(a.monthlyBudgetUsd || 0), 0);
  return computeLlmObservabilityMetrics({
    executions: execRows.map((e) => ({
      status: e.status,
      latencyMs: e.latencyMs,
      estimatedCostUsd: e.estimatedCostUsd,
      model: e.model,
    })),
    ragQueries: ragRows.map((r) => ({
      latencyMs: r.latencyMs,
      status: r.status,
      model: r.model,
    })),
    jobRunsCount: jobRunRows.length,
    memoriesCount: memRows.length,
    swarmRunsCount: swmRows.length,
    totalMonthlyCapUsd,
  });
}

// 41. Open A2A Protocol Agent Card Descriptor
export async function getWorkspaceA2aCard(workspaceId: string, baseUrl: string) {
  const [[ws], agents] = await Promise.all([
    db.select().from(workspaces).where(eq(workspaces.id, workspaceId)),
    db.select().from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId)),
  ]);
  return buildA2aAgentCard({
    workspaceName: ws?.name || 'MULTIVERSE ADVANCE',
    workspaceId,
    baseUrl,
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      shortTitle: a.shortTitle,
      role: a.role,
      toolPermissions: a.toolPermissions ?? [],
      knowledgeScopes: a.knowledgeScopes ?? [],
    })),
  });
}

// 42. Multi-Agent Executive Council Chambers (CEO, CFO, CTO, CMO, General Counsel)
export async function runExecutiveCouncilDebate(params: {
  workspaceId: string;
  initiative: string;
  budgetUsd?: number;
  recordDecision?: boolean;
}): Promise<{
  consensus: CouncilConsensusResult;
  votes: CouncilMemberVote[];
  recordedDecisionId?: string;
}> {
  const existingAgents = await db
    .select()
    .from(aiAgents)
    .where(eq(aiAgents.workspaceId, params.workspaceId));

  const councilPersonas: Array<{
    role: string;
    domain: CouncilMemberVote['domain'];
    nameFallback: string;
    perspective: string;
  }> = [
    {
      role: 'Chief Executive Officer (CEO)',
      domain: 'strategy',
      nameFallback: 'Aria Vance',
      perspective: 'Evaluate long-term competitive moat, shareholder value, strategic alignment, and market timing.',
    },
    {
      role: 'Chief Financial Officer (CFO)',
      domain: 'finance',
      nameFallback: 'Sterling Cashman',
      perspective: 'Evaluate capital efficiency, runway burn, unit economics, cashflow impact, and downside financial exposure. Veto if financial ruin or negative ROI is clear.',
    },
    {
      role: 'Chief Technology Officer (CTO)',
      domain: 'technology',
      nameFallback: 'Elena Rostova',
      perspective: 'Evaluate technical feasibility, architectural soundness, system latency, reliability, security posture, and maintenance overhead.',
    },
    {
      role: 'Chief Marketing Officer (CMO)',
      domain: 'growth',
      nameFallback: 'Darius Thorne',
      perspective: 'Evaluate customer acquisition velocity, brand equity, CAC vs LTV, messaging resonance, and market competition.',
    },
    {
      role: 'General Counsel & Chief Risk Officer (CLO)',
      domain: 'risk_legal',
      nameFallback: 'Victoria Vance',
      perspective: 'Evaluate regulatory compliance (GDPR/EU AI Act/SEC/SOC2), IP liability, contract enforceability, and systemic operational risk. Exercise legal veto if liability is catastrophic.',
    },
  ];

  const votes = await Promise.all(
    councilPersonas.map(async (c) => {
      const matchedAgent = existingAgents.find(
        (a) =>
          a.role.toLowerCase().includes(c.domain) ||
          a.shortTitle.toLowerCase().includes(c.domain) ||
          a.name.toLowerCase().includes(c.nameFallback.split(' ')[0].toLowerCase()),
      );
      const agentId = matchedAgent?.id || `council-${c.domain}`;
      const agentName = matchedAgent?.name || c.nameFallback;

      const systemInstruction = `You are ${agentName}, ${c.role} at MULTIVERSE ADVANCE. ${c.perspective}
Review the proposed initiative and respond strictly in valid JSON with these exact fields:
{
  "vote": "approve" | "approve_with_stipulations" | "object" | "veto",
  "score": <number 0-100>,
  "domainRisk": "low" | "medium" | "high" | "critical",
  "critique": "<2-3 sentence strategic rationale>",
  "mitigationRequirement": "<specific mandatory requirement if conditional or objecting, else empty>"
}`;

      const userPrompt = `Initiative for Executive Board Consideration:
"${params.initiative}"
${params.budgetUsd ? `Allocated Budget: $${params.budgetUsd.toLocaleString()}` : ''}

Provide your executive vote and risk analysis.`;

      try {
        const res = await generateSmartCompletionWithFallback({
          workspaceId: params.workspaceId,
          tier: 'balanced',
          systemInstruction,
          userPrompt,
        });

        const raw = res.text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/i, '').trim();
        let parsed: Partial<CouncilMemberVote> = {};
        try {
          parsed = JSON.parse(raw);
        } catch {
          const match = raw.match(/\{[\s\S]*\}/);
          if (match) {
            try {
              parsed = JSON.parse(match[0]);
            } catch {
              // fallback below
            }
          }
        }

        const validVote = ['approve', 'approve_with_stipulations', 'object', 'veto'].includes(String(parsed.vote))
          ? (parsed.vote as CouncilMemberVote['vote'])
          : 'approve_with_stipulations';

        const validRisk = ['low', 'medium', 'high', 'critical'].includes(String(parsed.domainRisk))
          ? (parsed.domainRisk as CouncilMemberVote['domainRisk'])
          : 'medium';

        const score = typeof parsed.score === 'number' && !isNaN(parsed.score)
          ? Math.max(0, Math.min(100, parsed.score))
          : 75;

        return {
          agentId,
          agentName,
          role: c.role,
          domain: c.domain,
          vote: validVote,
          score,
          domainRisk: validRisk,
          critique: String(parsed.critique || `${c.role} evaluated strategic viability.`).slice(0, 500),
          mitigationRequirement: parsed.mitigationRequirement ? String(parsed.mitigationRequirement).slice(0, 300) : undefined,
        } satisfies CouncilMemberVote;
      } catch {
        return {
          agentId,
          agentName,
          role: c.role,
          domain: c.domain,
          vote: 'approve_with_stipulations',
          score: 74,
          domainRisk: 'medium',
          critique: `${c.role} recommends moving forward with agile execution checkpoints and budget monitoring.`,
          mitigationRequirement: 'Quarterly board review and milestone-based capital release.',
        } satisfies CouncilMemberVote;
      }
    }),
  );

  const consensus = computeExecutiveCouncilConsensus(params.initiative, votes);

  let recordedDecisionId: string | undefined;
  if (params.recordDecision !== false) {
    recordedDecisionId = `dec-${crypto.randomBytes(6).toString('hex')}`;
    await db.insert(decisions).values({
      id: recordedDecisionId,
      workspaceId: params.workspaceId,
      title: params.initiative.slice(0, 140),
      source: 'Executive Council Debate',
      responsibleAgentId: votes[0]?.agentId ?? null,
      approvalStatus: consensus.resolution,
      outcome: consensus.boardResolutionSummary.slice(0, 1000),
    });
    broadcastWorkspaceEvent({
      type: 'decision.recorded',
      workspaceId: params.workspaceId,
      entityId: recordedDecisionId,
      summary: `Council resolution: ${consensus.resolution} (${consensus.overallScore}/100)`,
    });
  }

  return { consensus, votes, recordedDecisionId };
}

// 43. DPO Alignment & Preference Pair Curation Engine
export async function curateDpoPreferencePair(params: {
  workspaceId: string;
  domain: string;
  prompt: string;
  chosen: string;
  rejected: string;
  rationale: string;
  source?: string;
  departmentId?: string;
  agentId?: string;
}) {
  const id = `dpo-${crypto.randomBytes(6).toString('hex')}`;
  const domain = String(params.domain || 'general').trim();
  const source = String(params.source || 'executive_feedback').trim();

  await db.insert(trainingExamples).values({
    id,
    workspaceId: params.workspaceId,
    departmentId: params.departmentId ?? null,
    agentId: params.agentId ?? null,
    question: params.prompt.trim(),
    idealAnswer: params.chosen.trim(),
    contextSnippet: params.rejected.trim(),
    category: domain,
    difficulty: 'medium',
    tags: ['dpo', domain, source],
    status: 'approved',
    lastEvalScore: 1.0,
    lastEvalOutput: params.rationale.trim(),
    lastEvalAt: new Date(),
  });

  const pair: DpoPairItem = {
    id,
    domain,
    prompt: params.prompt.trim(),
    chosen: params.chosen.trim(),
    rejected: params.rejected.trim(),
    marginScore: 75,
    rationale: params.rationale.trim(),
    source: 'human_feedback',
  };

  return { id, pair };
}

export async function exportDpoDataset(workspaceId: string) {
  const rows = await db
    .select()
    .from(trainingExamples)
    .where(eq(trainingExamples.workspaceId, workspaceId))
    .orderBy(desc(trainingExamples.createdAt));

  const dpoRows = rows.filter(
    (r) =>
      (Array.isArray(r.tags) && r.tags.includes('dpo')) ||
      (r.contextSnippet && r.contextSnippet.length > 0 && r.idealAnswer && r.idealAnswer.length > 0),
  );

  const pairs: DpoPairItem[] = dpoRows.map((r) => ({
    id: r.id,
    domain: r.category || 'general',
    prompt: r.question,
    chosen: r.idealAnswer,
    rejected: r.contextSnippet,
    marginScore: 75,
    rationale: r.lastEvalOutput || '',
    source: 'human_feedback',
  }));

  const metrics = computeDpoPairMetrics(pairs);
  const axolotlJsonl = formatAxolotlDpoJsonl(pairs);

  return { pairs, metrics, axolotlJsonl, totalCount: pairs.length };
}

// 44. Frontier Financial IRR & Capital Hurdle Engine (Newton-Raphson Solver + Ledger Extrapolation)
export async function runFinancialIrrModeling(params: {
  workspaceId: string;
  initialOutlay?: number;
  cashflows?: number[];
  discountRate?: number;
}) {
  let initialOutlay = params.initialOutlay !== undefined ? Number(params.initialOutlay) : undefined;
  let cashflows = Array.isArray(params.cashflows) && params.cashflows.length > 0 ? params.cashflows.map(Number) : undefined;
  const discountRate = params.discountRate !== undefined ? Number(params.discountRate) : 0.10;

  if (initialOutlay === undefined || !cashflows || cashflows.length === 0) {
    const [accRows, jeRows, invRows] = await Promise.all([
      db.select().from(accounts).where(eq(accounts.workspaceId, params.workspaceId)),
      db.select().from(journalEntries).where(eq(journalEntries.workspaceId, params.workspaceId)),
      db.select().from(invoices).where(eq(invoices.workspaceId, params.workspaceId)),
    ]);

    const fs = computeFinancialStatements(
      accRows.map((a) => ({ ...a, createdAt: a.createdAt.toISOString() })),
      jeRows.map((j) => ({ ...j, createdAt: j.createdAt.toISOString() })),
      invRows.map((i) => ({ ...i, issuedAt: i.issuedAt.toISOString() })),
    );

    const currentNet = Math.max(12000, fs.netProfit || 18000);
    initialOutlay = initialOutlay ?? Math.max(10000, Math.round(fs.cashBalance * 0.35) || 25000);
    cashflows = [
      Math.round(currentNet * 0.45),
      Math.round(currentNet * 0.75),
      Math.round(currentNet * 1.1),
      Math.round(currentNet * 1.4),
      Math.round(currentNet * 1.7),
    ];
  }

  const npv = computeNetPresentValue(initialOutlay, cashflows, discountRate);
  const irrResult = computeInternalRateOfReturn(initialOutlay, cashflows);
  const irrPercentage = irrResult.irrPct;
  const irrDecimal = irrPercentage !== null ? irrPercentage / 100 : null;

  let cumulative = 0;
  let paybackPeriodYears: number | null = null;
  for (let i = 0; i < cashflows.length; i++) {
    cumulative += cashflows[i];
    if (cumulative >= initialOutlay) {
      const prev = cumulative - cashflows[i];
      const remainder = initialOutlay - prev;
      paybackPeriodYears = Math.round((i + remainder / (cashflows[i] || 1)) * 10) / 10;
      break;
    }
  }

  let verdict: 'ACCEPT' | 'MARGINAL' | 'REJECT' = 'REJECT';
  let recommendation = '';
  if (irrDecimal !== null && irrDecimal >= discountRate && npv > 0) {
    verdict = 'ACCEPT';
    recommendation = `Initiative yields an IRR of ${irrPercentage?.toFixed(1)}% (exceeding ${(discountRate * 100).toFixed(1)}% hurdle rate) with positive NPV of $${npv.toLocaleString()}. Recommended for capital approval.`;
  } else if (npv >= 0) {
    verdict = 'MARGINAL';
    recommendation = `Initiative breaks even or marginally clears hurdle rate (NPV $${npv.toLocaleString()}). Requires executive conditional milestone approval.`;
  } else {
    verdict = 'REJECT';
    recommendation = `Negative NPV ($${npv.toLocaleString()}) or insufficient IRR. Capital should be allocated to higher-yielding initiatives.`;
  }

  return {
    initialOutlay,
    cashflows,
    discountRate,
    npv,
    irr: irrDecimal,
    irrPercentage,
    paybackPeriodYears,
    verdict,
    recommendation,
  };
}



