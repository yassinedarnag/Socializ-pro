import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOllamaModelfile,
  buildRagPromptContext,
  chunkDocumentText,
  cosineSimilarity,
  evaluateRagAnswer,
  formatTrainingDatasetJsonl,
  rankHybridChunks,
  scoreBm25Corpus,
  validateExternalAiEndpoint,
  type SearchableChunk,
} from './ragEngine.ts';

test('chunkDocumentText splits markdown sections and preserves heading context', () => {
  const md = [
    '# Approval Policy',
    'All spending above 1000 USD requires explicit human sign-off from the owner.',
    '',
    '## Finance Rules',
    'Every journal entry must balance debit and credit accounts with positive amounts. '.repeat(20),
  ].join('\n');

  const chunks = chunkDocumentText('Governance Guide', md, { chunkSize: 320, overlap: 60 });
  assert.ok(chunks.length >= 3);
  assert.equal(chunks[0].heading, 'Approval Policy');
  assert.ok(chunks.some((c) => c.heading === 'Finance Rules'));
  assert.ok(chunks.every((c) => c.tokenCount > 0 && c.contentHash.length === 16));
});

test('cosineSimilarity handles matching, orthogonal, and mismatched vectors', () => {
  assert.ok(Math.abs((cosineSimilarity([1, 0], [1, 0]) ?? 0) - 1) < 1e-6);
  assert.ok(Math.abs(cosineSimilarity([1, 0], [0, 1]) ?? 1) < 1e-6);
  assert.equal(cosineSimilarity([1, 2], [1, 2, 3]), null);
});

test('scoreBm25Corpus and rankHybridChunks prioritize relevant scope-authorized chunks', () => {
  const corpus: SearchableChunk[] = [
    {
      id: 'c1',
      documentId: 'd1',
      documentTitle: 'Refund Policy',
      scope: 'Support',
      heading: '30-Day Refunds',
      content: 'Enterprise clients qualify for a full refund within 30 days of invoice issue.',
      tokenCount: 15,
      embedding: [0.95, 0.1, 0.05],
    },
    {
      id: 'c2',
      documentId: 'd2',
      documentTitle: 'Brand Colors',
      scope: 'Brand',
      heading: 'Palette',
      content: 'Primary orange #f97316 with dark navy cockpit backgrounds.',
      tokenCount: 10,
      embedding: [0.05, 0.98, 0.02],
    },
    {
      id: 'c3',
      documentId: 'd3',
      documentTitle: 'Restricted Secret',
      scope: 'Executive',
      heading: 'M&A Refund Terms',
      content: 'Special acquisition refund escrow rules.',
      tokenCount: 8,
      embedding: [0.9, 0.1, 0.1],
    },
  ];

  const bm25 = scoreBm25Corpus('invoice refund', corpus);
  assert.ok(bm25[0] > bm25[1]);

  const hybrid = rankHybridChunks('invoice refund policy', corpus, {
    queryEmbedding: [0.94, 0.08, 0.04],
    mode: 'hybrid',
    allowedScopes: ['Support', 'Brand'],
    topK: 3,
  });
  assert.equal(hybrid[0].chunk.id, 'c1');
  assert.equal(hybrid[0].citationId, 'KB-1');
  assert.ok(hybrid.every((r) => r.chunk.scope !== 'Executive'));

  const ctx = buildRagPromptContext(hybrid);
  assert.ok(ctx.contextText.includes('[KB-1]'));
});

test('evaluateRagAnswer calculates real concept recall and citation bonus', () => {
  const good = evaluateRagAnswer(
    'Spending above 1000 USD requires owner approval before posting.',
    'Per [KB-1], spending over 1000 USD requires explicit owner approval before posting.',
  );
  assert.equal(good.citationPresent, true);
  assert.ok(good.scorePct >= 75);
  assert.equal(good.passed, true);

  const poor = evaluateRagAnswer(
    'Double-entry journal requires balanced debit and credit codes.',
    'The weather today is sunny.',
  );
  assert.equal(poor.citationPresent, false);
  assert.equal(poor.passed, false);
});

test('validateExternalAiEndpoint allows HTTPS public and env:OLLAMA_BASE_URL while blocking SSRF', () => {
  assert.equal(validateExternalAiEndpoint('env:OLLAMA_BASE_URL').ok, true);
  assert.equal(validateExternalAiEndpoint('https://openrouter.ai/api/v1').ok, true);
  assert.equal(validateExternalAiEndpoint('http://127.0.0.1:11434').ok, false);
  assert.equal(validateExternalAiEndpoint('http://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateExternalAiEndpoint('http://192.168.1.50:11434').ok, false);
  assert.equal(validateExternalAiEndpoint('ftp://example.com').ok, false);
  assert.equal(validateExternalAiEndpoint('https://user:pass@example.com').ok, false);
});

test('formatTrainingDatasetJsonl and buildOllamaModelfile produce valid outputs', () => {
  const jsonl = formatTrainingDatasetJsonl(
    [{ question: 'What is our refund window?', idealAnswer: '30 days [KB-1].' }],
    'openai',
  );
  const parsed = JSON.parse(jsonl);
  assert.equal(parsed.messages.length, 3);
  assert.equal(parsed.messages[2].role, 'assistant');

  const mf = buildOllamaModelfile({
    baseModel: 'llama3.2',
    agentName: 'Aria Strategist',
    role: 'Knowledge Director',
    instructions: 'Answer clearly and concisely.',
    knowledgeRules: ['Never invent financial figures.'],
  });
  assert.ok(mf.includes('FROM llama3.2'));
  assert.ok(mf.includes('Never invent financial figures.'));
});
