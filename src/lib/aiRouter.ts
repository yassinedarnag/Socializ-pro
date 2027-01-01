import { getBoundSecret } from '../config/env.ts';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { aiProviders, knowledgeChunks, knowledgeItems, knowledgeVectors } from '../db/schema.ts';
import {
  chunkDocumentText,
  rankHybridChunks,
  validateExternalAiEndpoint,
  type RankedChunkResult,
  type RetrievalMode,
  type SearchableChunk,
} from '../utils/ragEngine.ts';
import { estimateModelCost, estimateTokenCount, sharedAiModelManager } from '../services/aiModelManager.ts';

let cachedGemini: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) return null;
  if (!cachedGemini) {
    cachedGemini = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedGemini;
}

export interface ProviderConfig {
  id: string;
  name: string;
  providerType: string;
  baseUrl: string;
  chatModel: string;
  embeddingModel: string;
  apiKeyEnvVar: string;
  contextWindow: number;
}

export interface ChatCompletionResult {
  text: string;
  model: string;
  providerName: string;
  providerType: string;
  latencyMs: number;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  /** True when the provider reported the token counts; false when they were counted from the text. */
  tokensReported: boolean;
  /** Tokens times list price. Null when the price of the model is not known. */
  estimatedCostUsd: number | null;
}

export interface ProviderTestResult {
  ok: boolean;
  status: 'active' | 'not_connected' | 'error';
  latencyMs: number;
  discoveredModels: string[];
  message: string;
}

function resolveProviderBaseUrl(provider: ProviderConfig): { ok: true; url: string } | { ok: false; error: string } {
  if (provider.providerType === 'gemini') {
    return { ok: true, url: 'gemini-sdk' };
  }
  if (provider.baseUrl === 'env:OLLAMA_BASE_URL') {
    const envUrl = process.env.OLLAMA_BASE_URL?.trim();
    if (!envUrl) {
      return {
        ok: false,
        error: 'OLLAMA_BASE_URL is not configured on the server environment. Set it in your deployment environment or .env file.',
      };
    }
    return { ok: true, url: envUrl.replace(/\/+$/, '') };
  }
  const check = validateExternalAiEndpoint(provider.baseUrl);
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  return { ok: true, url: check.normalizedUrl };
}

function getProviderApiKey(provider: ProviderConfig): string {
  return getBoundSecret(provider.apiKeyEnvVar, provider.baseUrl);
}

export function isProviderEnvConfigured(provider: { providerType: string; baseUrl: string; apiKeyEnvVar: string }): boolean {
  if (provider.providerType === 'gemini') {
    return Boolean(process.env.GEMINI_API_KEY?.trim());
  }
  if (provider.baseUrl === 'env:OLLAMA_BASE_URL') {
    return Boolean(process.env.OLLAMA_BASE_URL?.trim());
  }
  if (provider.apiKeyEnvVar.trim()) {
    return Boolean(getBoundSecret(provider.apiKeyEnvVar, provider.baseUrl));
  }
  return true;
}

function extractGeminiText(interaction: unknown): string {
  if (!interaction || typeof interaction !== 'object') return '';
  const i = interaction as { output_text?: string; steps?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };
  if (typeof i.output_text === 'string' && i.output_text.trim()) {
    return i.output_text.trim();
  }
  const parts: string[] = [];
  for (const step of i.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text' && block.text) parts.push(block.text);
      }
    }
  }
  return parts.join('\n').trim();
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 20000): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { redirect: 'manual', ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** The models this key can really use, as Google lists them. Null when the list could not be read. */
async function listGeminiModels(ai: GoogleGenAI): Promise<string[] | null> {
  try {
    const names: string[] = [];
    for await (const model of await ai.models.list({ config: { pageSize: 200, httpOptions: { timeout: 10_000 } } })) {
      if (model.name) names.push(model.name.replace(/^models\//, ''));
      if (names.length >= 300) break;
    }
    return names.sort();
  } catch (err) {
    console.error('Could not list Gemini models', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function testProviderConnection(provider: ProviderConfig): Promise<ProviderTestResult> {
  const start = Date.now();
  if (provider.providerType === 'gemini') {
    const ai = getGeminiClient();
    if (!ai) {
      return {
        ok: false,
        status: 'not_connected',
        latencyMs: Date.now() - start,
        discoveredModels: [],
        message: 'GEMINI_API_KEY is not configured on the server environment.',
      };
    }
    try {
      const res = await ai.interactions.create(
        { model: 'gemini-3.5-flash-lite', input: 'Reply with OK', store: false },
        { timeout: 20_000, maxRetries: 0 },
      );
      if (!extractGeminiText(res)) throw new Error('Gemini answered with an empty text.');
      const latencyMs = Date.now() - start;
      sharedAiModelManager.recordSuccess(provider.id, provider.name, latencyMs);
      const models = await listGeminiModels(ai);
      return {
        ok: true,
        status: 'active',
        latencyMs,
        discoveredModels: models ?? [],
        message: models
          ? `Gemini answered in ${latencyMs}ms. This key can use ${models.length} model(s).`
          : `Gemini answered in ${latencyMs}ms. The list of models could not be read.`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini health check failed.';
      sharedAiModelManager.recordFailure(provider.id, provider.name, msg);
      return {
        ok: false,
        status: 'error',
        latencyMs: Date.now() - start,
        discoveredModels: [],
        message: msg,
      };
    }
  }

  const resolved = resolveProviderBaseUrl(provider);
  if (!resolved.ok) {
    return {
      ok: false,
      status: 'not_connected',
      latencyMs: Date.now() - start,
      discoveredModels: [],
      message: resolved.error,
    };
  }

  try {
    if (provider.providerType === 'ollama') {
      const r = await fetchWithTimeout(`${resolved.url}/api/tags`, { method: 'GET' }, 10000);
      if (!r.ok) {
        return {
          ok: false,
          status: 'error',
          latencyMs: Date.now() - start,
          discoveredModels: [],
          message: `Ollama returned HTTP ${r.status}. Ensure Ollama is running and reachable.`,
        };
      }
      const data = (await r.json()) as { models?: Array<{ name?: string }> };
      const models = (data.models ?? []).map((m) => m.name || '').filter(Boolean);
      const latencyMs = Date.now() - start;
      sharedAiModelManager.recordSuccess(provider.id, provider.name, latencyMs);
      return {
        ok: true,
        status: 'active',
        latencyMs,
        discoveredModels: models,
        message: `Connected to Ollama (${models.length} model(s) discovered).`,
      };
    }

    // OpenAI-compatible (vLLM, LM Studio, LocalAI, Groq, Together, OpenRouter, Custom)
    const apiKey = getProviderApiKey(provider);
    if (provider.apiKeyEnvVar && !apiKey) {
      return {
        ok: false,
        status: 'not_connected',
        latencyMs: Date.now() - start,
        discoveredModels: [],
        message: `${provider.apiKeyEnvVar} is not approved for this host. The server operator must add it to TENANT_SECRET_BINDINGS.`,
      };
    }
    const headers: Record<string, string> = {};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const base = resolved.url.endsWith('/v1') ? resolved.url : `${resolved.url}/v1`;
    const r = await fetchWithTimeout(`${base}/models`, { method: 'GET', headers }, 10000);
    if (!r.ok) {
      const msg = `Endpoint returned HTTP ${r.status}.`;
      sharedAiModelManager.recordFailure(provider.id, provider.name, msg);
      return {
        ok: false,
        status: 'error',
        latencyMs: Date.now() - start,
        discoveredModels: [],
        message: msg,
      };
    }
    const data = (await r.json()) as { data?: Array<{ id?: string }> };
    const models = (data.data ?? []).map((m) => m.id || '').filter(Boolean).slice(0, 60);
    const latencyMs = Date.now() - start;
    sharedAiModelManager.recordSuccess(provider.id, provider.name, latencyMs);
    return {
      ok: true,
      status: 'active',
      latencyMs,
      discoveredModels: models,
      message: `Connected to OpenAI-compatible server (${models.length} model(s)).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to reach AI endpoint.';
    sharedAiModelManager.recordFailure(provider.id, provider.name, msg);
    return {
      ok: false,
      status: 'error',
      latencyMs: Date.now() - start,
      discoveredModels: [],
      message: msg,
    };
  }
}

interface RawCompletion {
  text: string;
  model: string;
  /** Name in the price table, where it differs from the model name. */
  priceName?: string;
  inputTokens?: number;
  outputTokens?: number;
}

export async function generateProviderCompletion(
  provider: ProviderConfig,
  systemInstruction: string,
  userPrompt: string,
  options: { modelOverride?: string; jsonMode?: boolean } = {},
): Promise<ChatCompletionResult> {
  const start = Date.now();
  // Missing settings are not a failure of the provider, so they do not count against it.
  const request = prepareCompletion(provider, systemInstruction, userPrompt, options);
  let raw: RawCompletion;
  try {
    raw = await request();
    if (!raw.text) throw new Error(`${provider.name} returned an empty response.`);
  } catch (err) {
    sharedAiModelManager.recordFailure(provider.id, provider.name, err instanceof Error ? err.message : 'Completion failed');
    throw err;
  }
  const latencyMs = Date.now() - start;
  sharedAiModelManager.recordSuccess(provider.id, provider.name, latencyMs);

  const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
  const tokensReported = isCount(raw.inputTokens) && isCount(raw.outputTokens);
  const inTokens = isCount(raw.inputTokens) ? raw.inputTokens : estimateTokenCount(`${systemInstruction}\n${userPrompt}`);
  const outTokens = isCount(raw.outputTokens) ? raw.outputTokens : estimateTokenCount(raw.text);
  return {
    text: raw.text,
    model: raw.model,
    providerName: provider.name,
    providerType: provider.providerType,
    latencyMs,
    estimatedInputTokens: inTokens,
    estimatedOutputTokens: outTokens,
    tokensReported,
    estimatedCostUsd: estimateModelCost(raw.priceName ?? raw.model, inTokens, outTokens).estimatedTotalCostUsd,
  };
}

/** Checks the settings and returns the call to make. */
function prepareCompletion(
  provider: ProviderConfig,
  systemInstruction: string,
  userPrompt: string,
  options: { modelOverride?: string; jsonMode?: boolean },
): () => Promise<RawCompletion> {
  const model = options.modelOverride || provider.chatModel;

  if (provider.providerType === 'gemini') {
    const ai = getGeminiClient();
    if (!ai) throw new Error('GEMINI_API_KEY is not configured on the server environment.');
    if (!/^gem(ini|ma)-/.test(model)) throw new Error(`"${model}" is not a Gemini model. Choose another model or provider.`);
    return async () => {
      const interaction = await ai.interactions.create(
        {
          model,
          system_instruction: systemInstruction,
          input: userPrompt,
          store: false,
          ...(options.jsonMode ? { response_format: { type: 'text', mime_type: 'application/json' } } : {}),
        },
        { timeout: 90_000, maxRetries: 1 },
      );
      const usage = interaction.usage;
      return {
        text: extractGeminiText(interaction),
        model,
        inputTokens: usage?.total_input_tokens,
        // Thinking is charged as output.
        outputTokens: usage?.total_output_tokens === undefined ? undefined : usage.total_output_tokens + (usage.total_thought_tokens ?? 0),
      };
    };
  }

  const resolved = resolveProviderBaseUrl(provider);
  if (!resolved.ok) throw new Error(resolved.error);
  const messages = [
    { role: 'system', content: systemInstruction },
    { role: 'user', content: userPrompt },
  ];

  if (provider.providerType === 'ollama') {
    return async () => {
      const r = await fetchWithTimeout(
        `${resolved.url}/api/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            stream: false,
            ...(options.jsonMode ? { format: 'json' } : {}),
            options: { num_ctx: provider.contextWindow || 8192 },
            messages,
          }),
        },
        60000,
      );
      if (!r.ok) throw new Error(`Ollama chat failed (HTTP ${r.status}): ${(await r.text().catch(() => '')).slice(0, 220)}`);
      const data = (await r.json()) as { message?: { content?: string }; prompt_eval_count?: number; eval_count?: number };
      return {
        text: data.message?.content?.trim() || '',
        model,
        priceName: `ollama/${model}`,
        inputTokens: data.prompt_eval_count,
        outputTokens: data.eval_count,
      };
    };
  }

  // OpenAI-compatible chat completions
  const apiKey = getProviderApiKey(provider);
  if (provider.apiKeyEnvVar && !apiKey) {
    throw new Error(`${provider.apiKeyEnvVar} is not approved for this host (TENANT_SECRET_BINDINGS).`);
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const base = resolved.url.endsWith('/v1') ? resolved.url : `${resolved.url}/v1`;
  return async () => {
    const r = await fetchWithTimeout(
      `${base}/chat/completions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ model, ...(options.jsonMode ? { response_format: { type: 'json_object' } } : {}), messages }),
      },
      60000,
    );
    if (!r.ok) throw new Error(`Provider chat failed (HTTP ${r.status}): ${(await r.text().catch(() => '')).slice(0, 220)}`);
    const data = (await r.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    return {
      text: data.choices?.[0]?.message?.content?.trim() || '',
      model,
      inputTokens: data.usage?.prompt_tokens,
      outputTokens: data.usage?.completion_tokens,
    };
  };
}

export async function generateEmbeddingVector(
  provider: ProviderConfig,
  text: string,
): Promise<{ vector: number[]; model: string } | null> {
  const cleanText = text.trim().slice(0, 6000);
  if (!cleanText) return null;

  try {
    if (provider.providerType === 'gemini') {
      const ai = getGeminiClient();
      if (!ai) return null;
      const model = provider.embeddingModel || 'gemini-embedding-2';
      const result = await ai.models.embedContent({
        model,
        contents: [cleanText],
      });
      const values = result.embeddings?.[0]?.values;
      if (Array.isArray(values) && values.length > 0) {
        return { vector: values, model };
      }
      return null;
    }

    const resolved = resolveProviderBaseUrl(provider);
    if (!resolved.ok) return null;

    if (provider.providerType === 'ollama') {
      const model = provider.embeddingModel || 'nomic-embed-text';
      const r = await fetchWithTimeout(
        `${resolved.url}/api/embeddings`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, prompt: cleanText }),
        },
        15000,
      );
      if (!r.ok) return null;
      const data = (await r.json()) as { embedding?: number[] };
      if (Array.isArray(data.embedding) && data.embedding.length > 0) {
        return { vector: data.embedding, model };
      }
      return null;
    }

    // OpenAI-compatible embeddings
    const apiKey = getProviderApiKey(provider);
    if (provider.apiKeyEnvVar && !apiKey) return null;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const base = resolved.url.endsWith('/v1') ? resolved.url : `${resolved.url}/v1`;
    const model = provider.embeddingModel || 'text-embedding-3-small';
    const r = await fetchWithTimeout(
      `${base}/embeddings`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ model, input: cleanText }),
      },
      15000,
    );
    if (!r.ok) return null;
    const data = (await r.json()) as { data?: Array<{ embedding?: number[] }> };
    const values = data.data?.[0]?.embedding;
    if (Array.isArray(values) && values.length > 0) {
      return { vector: values, model };
    }
    return null;
  } catch (err) {
    // The search still works on words alone; the document shows as "indexed_lexical".
    console.error('Embedding failed', { provider: provider.name, message: err instanceof Error ? err.message : err });
    return null;
  }
}

export async function ensureDefaultAiProviders(workspaceId: string) {
  const existing = await db.select().from(aiProviders).where(eq(aiProviders.workspaceId, workspaceId));
  if (existing.length > 0) return existing;

  const short = (k: string) => `aip-${crypto.createHash('sha1').update(`${workspaceId}:${k}`).digest('hex').slice(0, 10)}`;
  await db
    .insert(aiProviders)
    .values([
      {
        id: short('gemini'),
        workspaceId,
        name: 'Gemini (Server-Side Default)',
        providerType: 'gemini',
        baseUrl: 'server:GEMINI_API_KEY',
        chatModel: 'gemini-helium',
        embeddingModel: 'gemini-embedding-2',
        apiKeyEnvVar: 'GEMINI_API_KEY',
        contextWindow: 128000,
        isDefault: true,
        status: process.env.GEMINI_API_KEY ? 'configured' : 'not_connected',
        notes: 'Managed server-side Gemini Interactions API & gemini-embedding-2 vector indexing.',
      },
      {
        id: short('ollama'),
        workspaceId,
        name: 'Ollama (Self-Hosted Open-Source)',
        providerType: 'ollama',
        baseUrl: 'env:OLLAMA_BASE_URL',
        chatModel: 'llama3.2',
        embeddingModel: 'nomic-embed-text',
        apiKeyEnvVar: '',
        contextWindow: 8192,
        isDefault: false,
        status: process.env.OLLAMA_BASE_URL ? 'configured' : 'not_connected',
        notes: 'Set OLLAMA_BASE_URL on the server environment to run Llama, Qwen, Mistral, DeepSeek, and nomic-embed-text locally.',
      },
    ])
    .onConflictDoNothing();

  return db.select().from(aiProviders).where(eq(aiProviders.workspaceId, workspaceId));
}

export async function resolveWorkspaceProvider(workspaceId: string, providerId?: string): Promise<ProviderConfig> {
  const list = await ensureDefaultAiProviders(workspaceId);
  const picked =
    (providerId ? list.find((p) => p.id === providerId) : null) ??
    list.find((p) => p.isDefault) ??
    list[0];
  return picked;
}

export async function indexKnowledgeDocument(
  workspaceId: string,
  documentId: string,
  options: { providerId?: string; skipEmbeddings?: boolean } = {},
): Promise<{ chunkCount: number; embeddingStatus: 'indexed_hybrid' | 'indexed_lexical'; embeddingModel: string }> {
  const [doc] = await db
    .select()
    .from(knowledgeItems)
    .where(and(eq(knowledgeItems.id, documentId), eq(knowledgeItems.workspaceId, workspaceId)));
  if (!doc) {
    throw new Error('Knowledge document not found.');
  }

  const fullText = (doc.content && doc.content.trim().length > 0 ? doc.content : doc.summary).trim();
  const drafts = chunkDocumentText(doc.title, fullText);
  const provider = await resolveWorkspaceProvider(workspaceId, options.providerId);

  let embeddedCount = 0;
  let usedModel = 'bm25-lexical';

  await db.delete(knowledgeChunks).where(and(eq(knowledgeChunks.documentId, documentId), eq(knowledgeChunks.workspaceId, workspaceId)));

  for (const d of drafts) {
    let vec: number[] | null = null;
    if (!options.skipEmbeddings && drafts.length <= 40) {
      const emb = await generateEmbeddingVector(provider, `${doc.title}\n${d.heading}\n${d.content}`);
      if (emb) {
        vec = emb.vector;
        usedModel = emb.model;
        embeddedCount += 1;
      }
    }
    const chunkId = `chk-${crypto.randomBytes(6).toString('hex')}`;
    await db.insert(knowledgeChunks).values({
      id: chunkId,
      workspaceId,
      documentId,
      chunkIndex: d.chunkIndex,
      heading: d.heading,
      content: d.content,
      scope: doc.scope,
      tokenCount: d.tokenCount,
      contentHash: d.contentHash,
      embeddingJson: vec,
      embeddingModel: vec ? usedModel : 'bm25-lexical',
    });
    if (vec && vec.length > 0) {
      const vecLiteral = `[${vec.map((n) => (Number.isFinite(n) ? Number(n.toFixed(6)) : 0)).join(',')}]`;
      await db
        .insert(knowledgeVectors)
        .values({
          id: `vec-${crypto.createHash('sha1').update(chunkId).digest('hex').slice(0, 12)}`,
          workspaceId,
          documentId,
          chunkId,
          scope: doc.scope,
          dimensions: vec.length,
          embeddingModel: usedModel,
          embedding: vec,
        })
        .onConflictDoUpdate({
          target: knowledgeVectors.chunkId,
          set: {
            scope: doc.scope,
            dimensions: vec.length,
            embeddingModel: usedModel,
            embedding: sql`${vecLiteral}::vector`,
          },
        })
        .catch(() => {});
    }
  }

  const embeddingStatus: 'indexed_hybrid' | 'indexed_lexical' =
    embeddedCount > 0 && embeddedCount === drafts.length ? 'indexed_hybrid' : 'indexed_lexical';

  await db
    .update(knowledgeItems)
    .set({
      chunkCount: drafts.length,
      embeddingStatus,
      embeddingModel: embeddingStatus === 'indexed_hybrid' ? usedModel : 'bm25-lexical',
      lastIndexedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(and(eq(knowledgeItems.id, documentId), eq(knowledgeItems.workspaceId, workspaceId)));

  return { chunkCount: drafts.length, embeddingStatus, embeddingModel: embeddingStatus === 'indexed_hybrid' ? usedModel : 'bm25-lexical' };
}

export async function ensureWorkspaceChunksIndexed(workspaceId: string) {
  const docs = await db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId));
  const chunks = await db.select().from(knowledgeChunks).where(eq(knowledgeChunks.workspaceId, workspaceId));
  const indexedDocIds = new Set(chunks.map((c) => c.documentId));

  for (const d of docs) {
    if (!indexedDocIds.has(d.id)) {
      await indexKnowledgeDocument(workspaceId, d.id, { skipEmbeddings: true });
    }
  }
}

export async function runHybridRagSearch(params: {
  workspaceId: string;
  query: string;
  mode?: RetrievalMode;
  topK?: number;
  allowedScopes?: string[];
  providerId?: string;
}): Promise<{ ranked: RankedChunkResult[]; usedDenseEmbedding: boolean; latencyMs: number; embeddingModel: string }> {
  const start = Date.now();
  await ensureWorkspaceChunksIndexed(params.workspaceId);

  const [docs, chunkRows] = await Promise.all([
    db.select().from(knowledgeItems).where(eq(knowledgeItems.workspaceId, params.workspaceId)),
    db.select().from(knowledgeChunks).where(eq(knowledgeChunks.workspaceId, params.workspaceId)),
  ]);

  const docMap = new Map(docs.map((d) => [d.id, d]));
  const searchable: SearchableChunk[] = chunkRows
    .filter((c) => docMap.get(c.documentId)?.status !== 'archived')
    .map((c) => {
      const parent = docMap.get(c.documentId);
      return {
        id: c.id,
        documentId: c.documentId,
        documentTitle: parent?.title || 'Untitled Document',
        scope: c.scope,
        category: parent?.category || 'policy',
        heading: c.heading,
        content: c.content,
        tokenCount: c.tokenCount,
        embedding: Array.isArray(c.embeddingJson) ? c.embeddingJson : null,
        embeddingModel: c.embeddingModel,
      };
    });

  const hasStoredVectors = searchable.some((s) => Array.isArray(s.embedding) && s.embedding.length > 0);
  let queryEmbedding: number[] | null = null;
  let embeddingModel = 'bm25-lexical';

  if (hasStoredVectors && (params.mode ?? 'hybrid') !== 'bm25') {
    const provider = await resolveWorkspaceProvider(params.workspaceId, params.providerId);
    const emb = await generateEmbeddingVector(provider, params.query);
    if (emb) {
      queryEmbedding = emb.vector;
      embeddingModel = emb.model;
    }
  }

  const ranked = rankHybridChunks(params.query, searchable, {
    queryEmbedding,
    mode: params.mode ?? 'hybrid',
    topK: params.topK ?? 6,
    allowedScopes: params.allowedScopes,
  });

  return {
    ranked,
    usedDenseEmbedding: Boolean(queryEmbedding),
    latencyMs: Date.now() - start,
    embeddingModel,
  };
}
