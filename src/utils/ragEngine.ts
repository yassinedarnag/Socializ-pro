export interface ChunkDraft {
  chunkIndex: number;
  heading: string;
  content: string;
  tokenCount: number;
  contentHash: string;
}

export interface SearchableChunk {
  id: string;
  documentId: string;
  documentTitle: string;
  scope: string;
  category?: string;
  heading: string;
  content: string;
  tokenCount: number;
  embedding?: number[] | null;
  embeddingModel?: string;
}

export interface RankedChunkResult {
  chunk: SearchableChunk;
  citationId: string; // KB-1, KB-2, ...
  bm25Score: number;
  vectorScore: number | null;
  rrfScore: number;
  finalScore: number;
}

export type RetrievalMode = 'hybrid' | 'vector' | 'bm25';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
  'in', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'to', 'was', 'were',
  'will', 'with', 'this', 'these', 'those', 'their', 'our', 'your', 'you', 'we',
  'can', 'could', 'should', 'would', 'about', 'into', 'than', 'then', 'when',
  'what', 'which', 'who', 'whom', 'how', 'why', 'not', 'but', 'if', 'do', 'does',
  'did', 'have', 'had', 'been', 'also', 'more', 'most', 'some', 'such', 'no',
]);

export function estimateTokenCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(Math.max(words * 1.33, text.length / 4)));
}

export function computeContentHash(text: string): string {
  // Deterministic 64-bit FNV-1a hex digest (browser + Node safe, zero deps)
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((h1 >>> 0) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function normalizeToken(raw: string): string {
  let t = raw.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (t.length <= 2) return t;
  if (t.endsWith('ies') && t.length > 4) t = `${t.slice(0, -3)}y`;
  else if (t.endsWith('ing') && t.length > 5) t = t.slice(0, -3);
  else if (t.endsWith('ed') && t.length > 4) t = t.slice(0, -2);
  else if (t.endsWith('s') && !t.endsWith('ss') && t.length > 4) t = t.slice(0, -1);
  return t;
}

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s,.;:!?()[\]{}"'`/\\|]+/)
    .map(normalizeToken)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

/**
 * Semantic Markdown/Paragraph chunker preserving heading context and sliding overlap.
 */
export function chunkDocumentText(
  title: string,
  body: string,
  options: { chunkSize?: number; overlap?: number } = {},
): ChunkDraft[] {
  const chunkSize = Math.max(200, options.chunkSize ?? 900);
  const overlap = Math.min(Math.floor(chunkSize / 3), Math.max(0, options.overlap ?? 140));
  const cleanBody = body.replace(/\r\n/g, '\n').trim();
  if (!cleanBody) {
    return [];
  }

  const lines = cleanBody.split('\n');
  const sections: Array<{ heading: string; paragraphs: string[] }> = [];
  let currentHeading = title.trim() || 'Overview';
  let buffer: string[] = [];

  const flushBuffer = () => {
    const joined = buffer.join('\n').trim();
    if (!joined) return;
    const paras = joined.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    sections.push({ heading: currentHeading, paragraphs: paras });
    buffer = [];
  };

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      flushBuffer();
      currentHeading = headingMatch[1].trim();
    } else {
      buffer.push(line);
    }
  }
  flushBuffer();

  const drafts: ChunkDraft[] = [];
  let idx = 0;

  for (const sec of sections) {
    let acc = '';
    for (const para of sec.paragraphs) {
      // Split very large single paragraphs by sentence boundaries
      const parts = para.length > chunkSize
        ? para.split(/(?<=[.!?])\s+/).filter(Boolean)
        : [para];

      for (const part of parts) {
        if (!acc) {
          acc = part;
        } else if (acc.length + part.length + 2 <= chunkSize) {
          acc = `${acc}\n\n${part}`;
        } else {
          drafts.push({
            chunkIndex: idx,
            heading: sec.heading,
            content: acc.trim(),
            tokenCount: estimateTokenCount(acc),
            contentHash: computeContentHash(`${sec.heading}::${acc.trim()}`),
          });
          idx += 1;
          const tail = overlap > 0 && acc.length > overlap ? acc.slice(-overlap).trim() : '';
          acc = tail ? `${tail}\n\n${part}` : part;
        }
      }
    }

    if (acc.trim()) {
      drafts.push({
        chunkIndex: idx,
        heading: sec.heading,
        content: acc.trim(),
        tokenCount: estimateTokenCount(acc),
        contentHash: computeContentHash(`${sec.heading}::${acc.trim()}`),
      });
      idx += 1;
    }
  }

  return drafts;
}

export function cosineSimilarity(a: number[], b: number[]): number | null {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return null;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return null;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function scoreBm25Corpus(
  query: string,
  chunks: SearchableChunk[],
  k1 = 1.5,
  b = 0.75,
): number[] {
  const qTokens = tokenizeText(query);
  if (qTokens.length === 0 || chunks.length === 0) {
    return chunks.map(() => 0);
  }

  const docTokensList = chunks.map((c) => tokenizeText(`${c.documentTitle} ${c.heading} ${c.content}`));
  const docLengths = docTokensList.map((toks) => Math.max(1, toks.length));
  const avgDocLen = docLengths.reduce((s, l) => s + l, 0) / chunks.length;

  const docFreq = new Map<string, number>();
  for (const toks of docTokensList) {
    const uniq = new Set(toks);
    for (const term of uniq) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const N = chunks.length;
  return docTokensList.map((toks, i) => {
    const tfMap = new Map<string, number>();
    for (const t of toks) {
      tfMap.set(t, (tfMap.get(t) ?? 0) + 1);
    }
    let score = 0;
    for (const qt of qTokens) {
      const tf = tfMap.get(qt) ?? 0;
      if (tf === 0) continue;
      const df = docFreq.get(qt) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const denom = tf + k1 * (1 - b + (b * docLengths[i]) / avgDocLen);
      score += idf * ((tf * (k1 + 1)) / denom);
    }
    return Number(score.toFixed(6));
  });
}

/**
 * Reciprocal Rank Fusion combining Okapi BM25 lexical ranking with dense vector cosine similarity.
 */
export function rankHybridChunks(
  query: string,
  chunks: SearchableChunk[],
  options: {
    queryEmbedding?: number[] | null;
    mode?: RetrievalMode;
    topK?: number;
    allowedScopes?: string[];
    rrfK?: number;
  } = {},
): RankedChunkResult[] {
  const mode = options.mode ?? 'hybrid';
  const topK = Math.min(25, Math.max(1, options.topK ?? 6));
  const rrfK = options.rrfK ?? 60;
  const scopeFilter = options.allowedScopes && options.allowedScopes.length > 0
    ? new Set(options.allowedScopes.map((s) => s.toLowerCase()))
    : null;

  const eligible = scopeFilter
    ? chunks.filter((c) => scopeFilter.has(c.scope.toLowerCase()))
    : chunks;

  if (eligible.length === 0) return [];

  const bm25Scores = scoreBm25Corpus(query, eligible);
  const vectorScores = eligible.map((c) =>
    options.queryEmbedding && c.embedding
      ? cosineSimilarity(options.queryEmbedding, c.embedding)
      : null,
  );
  const hasAnyVector = vectorScores.some((v) => v !== null);

  const bm25RankOrder = eligible
    .map((_, idx) => idx)
    .sort((a, b) => bm25Scores[b] - bm25Scores[a]);
  const bm25Ranks = new Map<number, number>();
  bm25RankOrder.forEach((origIdx, rank) => bm25Ranks.set(origIdx, rank + 1));

  const vecRankOrder = hasAnyVector
    ? eligible
        .map((_, idx) => idx)
        .filter((idx) => vectorScores[idx] !== null)
        .sort((a, b) => (vectorScores[b] ?? -1) - (vectorScores[a] ?? -1))
    : [];
  const vecRanks = new Map<number, number>();
  vecRankOrder.forEach((origIdx, rank) => vecRanks.set(origIdx, rank + 1));

  const scored = eligible.map((chunk, idx) => {
    const bm25 = bm25Scores[idx];
    const vec = vectorScores[idx];
    const bRank = bm25Ranks.get(idx) ?? eligible.length + 1;
    const vRank = vecRanks.get(idx);

    let rrfScore = 0;
    let finalScore = 0;

    if (mode === 'bm25' || (mode === 'hybrid' && !hasAnyVector)) {
      rrfScore = bm25 > 0 ? 1 / (rrfK + bRank) : 0;
      finalScore = bm25;
    } else if (mode === 'vector') {
      rrfScore = vRank !== undefined ? 1 / (rrfK + vRank) : 0;
      finalScore = vec ?? 0;
    } else {
      // Hybrid RRF fusion
      const lexPart = bm25 > 0 ? 0.45 / (rrfK + bRank) : 0;
      const vecPart = vRank !== undefined ? 0.55 / (rrfK + vRank) : 0;
      rrfScore = lexPart + vecPart;
      finalScore = rrfScore * 100;
    }

    return {
      chunk,
      bm25Score: bm25,
      vectorScore: vec !== null ? Number(vec.toFixed(6)) : null,
      rrfScore: Number(rrfScore.toFixed(6)),
      finalScore: Number(finalScore.toFixed(4)),
    };
  });

  const filtered = scored
    .filter((item) => {
      if (mode === 'bm25') return item.bm25Score > 0;
      if (mode === 'vector') return item.vectorScore !== null;
      return item.bm25Score > 0 || (item.vectorScore !== null && item.vectorScore > 0.15);
    })
    .sort((a, b) => b.finalScore - a.finalScore);

  const selected = (filtered.length > 0 ? filtered : scored.sort((a, b) => b.finalScore - a.finalScore)).slice(0, topK);

  return selected.map((item, i) => ({
    ...item,
    citationId: `KB-${i + 1}`,
  }));
}

export function buildRagPromptContext(
  ranked: RankedChunkResult[],
  maxContextChars = 8000,
): { contextText: string; usedCitations: RankedChunkResult[] } {
  const parts: string[] = [];
  const usedCitations: RankedChunkResult[] = [];
  let usedChars = 0;

  for (const r of ranked) {
    const block = `[${r.citationId}] Title: ${r.chunk.documentTitle} | Section: ${r.chunk.heading} | Scope: ${r.chunk.scope}\n${r.chunk.content}`;
    if (usedChars + block.length > maxContextChars && usedCitations.length > 0) {
      break;
    }
    parts.push(block);
    usedCitations.push(r);
    usedChars += block.length + 2;
  }

  return {
    contextText: parts.join('\n\n---\n\n'),
    usedCitations,
  };
}

export interface EvalScoreResult {
  scorePct: number;
  conceptRecallPct: number;
  citationPresent: boolean;
  passed: boolean;
  matchedTerms: string[];
  missingTerms: string[];
}

export function evaluateRagAnswer(
  idealAnswer: string,
  actualAnswer: string,
): EvalScoreResult {
  const expectedTerms = Array.from(new Set(tokenizeText(idealAnswer))).slice(0, 20);
  const actualSet = new Set(tokenizeText(actualAnswer));
  const matchedTerms = expectedTerms.filter((t) => actualSet.has(t));
  const missingTerms = expectedTerms.filter((t) => !actualSet.has(t));
  const conceptRecallPct = expectedTerms.length > 0
    ? Math.round((matchedTerms.length / expectedTerms.length) * 100)
    : 0;
  const citationPresent = /\[KB-\d+\]/.test(actualAnswer);
  const scorePct = Math.min(100, Math.round(conceptRecallPct * 0.85 + (citationPresent ? 15 : 0)));
  return {
    scorePct,
    conceptRecallPct,
    citationPresent,
    passed: scorePct >= 60,
    matchedTerms,
    missingTerms,
  };
}

export function isPrivateOrUnsafeHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === 'metadata.google.internal' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  if (h.includes(':')) {
    // IPv6 literal: allow only global unicast (2000::/3), and not 6to4, which embeds IPv4.
    return !/^[23][0-9a-f]{3}:/.test(h) || h.startsWith('2002:');
  }
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }
  return false;
}

/**
 * Validates external AI provider endpoints against SSRF and invalid schemes.
 * Local/self-hosted Ollama endpoints must be configured via server environment OLLAMA_BASE_URL.
 */
export function validateExternalAiEndpoint(rawUrl: string): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) return { ok: false, error: 'Base URL is required.' };
  if (trimmed === 'env:OLLAMA_BASE_URL') {
    return { ok: true, normalizedUrl: 'env:OLLAMA_BASE_URL' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only http:// or https:// endpoints are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs must not embed credentials.' };
  }
  if (isPrivateOrUnsafeHost(parsed.hostname)) {
    return {
      ok: false,
      error: 'Private/loopback hosts are blocked on custom URLs. Set OLLAMA_BASE_URL on the server environment and choose "env:OLLAMA_BASE_URL".',
    };
  }
  const normalized = parsed.toString().replace(/\/+$/, '');
  return { ok: true, normalizedUrl: normalized };
}

export interface TrainingExportRow {
  question: string;
  idealAnswer: string;
  contextSnippet?: string;
  category?: string;
}

export function formatTrainingDatasetJsonl(
  rows: TrainingExportRow[],
  format: 'chatml' | 'alpaca' | 'openai',
  systemPrompt = 'You are an AI employee of MULTIVERSE ADVANCE. Answer accurately using authorized company knowledge and cite sources when provided.',
): string {
  return rows
    .map((r) => {
      const contextPrefix = r.contextSnippet?.trim() ? `Context:\n${r.contextSnippet.trim()}\n\n` : '';
      if (format === 'alpaca') {
        return JSON.stringify({
          instruction: r.question,
          input: r.contextSnippet?.trim() || '',
          output: r.idealAnswer,
        });
      }
      if (format === 'openai') {
        return JSON.stringify({
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `${contextPrefix}${r.question}` },
            { role: 'assistant', content: r.idealAnswer },
          ],
        });
      }
      // ShareGPT / ChatML format (Ollama, Unsloth, Axolotl friendly)
      return JSON.stringify({
        conversations: [
          { from: 'system', value: systemPrompt },
          { from: 'human', value: `${contextPrefix}${r.question}` },
          { from: 'gpt', value: r.idealAnswer },
        ],
        category: r.category || 'general',
      });
    })
    .join('\n');
}

export function buildOllamaModelfile(params: {
  baseModel: string;
  agentName: string;
  role: string;
  instructions: string;
  knowledgeRules: string[];
  temperature?: number;
  numCtx?: number;
}): string {
  const safeBase = params.baseModel.trim().replace(/[^a-zA-Z0-9._:/-]/g, '') || 'llama3.2';
  const temp = Number.isFinite(params.temperature) ? Math.min(1, Math.max(0, params.temperature!)) : 0.2;
  const ctx = Number.isFinite(params.numCtx) ? Math.min(131072, Math.max(2048, Math.round(params.numCtx!))) : 8192;
  const rulesBlock = params.knowledgeRules.length
    ? `\n\nAPPROVED COMPANY KNOWLEDGE & GOLDEN RULES:\n${params.knowledgeRules.map((r, i) => `${i + 1}. ${r.replace(/"""/g, "'''")}`).join('\n')}`
    : '';
  const systemText = `You are ${params.agentName}, ${params.role} at MULTIVERSE ADVANCE.\n${params.instructions.replace(/"""/g, "'''")}${rulesBlock}\n\nAlways cite retrieved knowledge snippets as [KB-n]. Never fabricate metrics or claim external API actions succeeded unless confirmed.`;

  return [
    `# Generated by MULTIVERSE ADVANCE BOS`,
    `# Run: ollama create ${params.agentName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'multiverse-agent'} -f Modelfile`,
    `FROM ${safeBase}`,
    `PARAMETER temperature ${temp}`,
    `PARAMETER num_ctx ${ctx}`,
    `SYSTEM """`,
    systemText,
    `"""`,
    '',
  ].join('\n');
}
