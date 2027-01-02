import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MULTIVERSE_MODEL_CATALOG,
  buildKnowledgeGraphMetrics,
  computeAbBenchmarkSummary,
  computeCashflowForecast,
  computeConsensusAgreement,
  computeTabularDiagnostics,
  estimateOpenSourceHardware,
  evaluateSafeArithmetic,
  extractDeterministicEntities,
  generateSovereignComposeStack,
  parsePodcastScript,
  parseSpeakerDiarization,
} from './aiModelsCatalog.ts';

test('MULTIVERSE_MODEL_CATALOG includes open-source models across all key modalities', () => {
  const openModels = MULTIVERSE_MODEL_CATALOG.filter((m) => m.openSource);
  assert.ok(openModels.length >= 30);
  const ids = MULTIVERSE_MODEL_CATALOG.map((m) => m.id);
  assert.equal(new Set(ids).size, ids.length, 'no model is listed twice');
  // Only kinds of models that this app has a real way to call.
  for (const mod of ['chat', 'reasoning', 'coding', 'vision', 'embedding', 'rerank', 'stt', 'tts', 'image', 'video', 'music', 'safety', 'vision_edit', 'translation', 'nl2sql']) {
    assert.ok(MULTIVERSE_MODEL_CATALOG.some((m) => m.modality === mod), mod);
  }
  for (const gone of ['diarization', 'forecast', 'tabular', 'edge_webgpu', 'deep_research', 'swarm_a2a', 'memory', 'world_sim']) {
    assert.ok(!MULTIVERSE_MODEL_CATALOG.some((m) => m.modality === gone), gone);
  }
});

test('parsePodcastScript extracts alternating Alex and Sam dialogue lines cleanly', () => {
  const script = `
    Alex: Welcome to the Multiverse daily briefing.
    Revenue rose cleanly in posted ledger entries.
    Sam: Right, and zero pending approvals are overdue.
    Host 1: Let's prioritize the top three tasks today.
  `;
  const lines = parsePodcastScript(script);
  assert.equal(lines.length, 3);
  assert.equal(lines[0].speaker, 'Alex');
  assert.ok(lines[0].text.includes('Revenue rose'));
  assert.equal(lines[1].speaker, 'Sam');
  assert.equal(lines[2].speaker, 'Alex');
});

test('computeAbBenchmarkSummary returns accurate delta and promote/rollback verdict', () => {
  const promote = computeAbBenchmarkSummary({
    baselineScores: [70, 75, 65],
    candidateScores: [85, 80, 90],
    candidateLatenciesMs: [400, 500, 300],
  });
  assert.equal(promote.deltaPct, 15);
  assert.equal(promote.recommendation, 'promote');
  assert.equal(promote.avgCandidateLatencyMs, 400);

  const rollback = computeAbBenchmarkSummary({
    baselineScores: [88, 92],
    candidateScores: [72, 78],
    candidateLatenciesMs: [600, 650],
  });
  assert.equal(rollback.recommendation, 'rollback');

  const hold = computeAbBenchmarkSummary({
    baselineScores: [80, 82],
    candidateScores: [81, 82],
    candidateLatenciesMs: [200, 220],
  });
  assert.equal(hold.recommendation, 'hold');
});

test('evaluateSafeArithmetic computes deterministic financial expressions and blocks code', () => {
  const ok1 = evaluateSafeArithmetic('(12500 - 4500) / 12500 * 100');
  assert.equal(ok1.ok, true);
  if (ok1.ok) assert.equal(ok1.value, 64);

  const ok2 = evaluateSafeArithmetic('$2,000 * 15%');
  assert.equal(ok2.ok, true);
  if (ok2.ok) assert.equal(ok2.value, 300);

  const divZero = evaluateSafeArithmetic('10 / 0');
  assert.equal(divZero.ok, false);

  const blocked = evaluateSafeArithmetic('process.exit(1)');
  assert.equal(blocked.ok, false);
});

test('computeCashflowForecast projects growing linear trend with confidence bands', () => {
  const out = computeCashflowForecast(
    [
      { period: '2026-09', value: 1000 },
      { period: '2026-10', value: 1500 },
      { period: '2026-11', value: 2000 },
      { period: '2026-12', value: 2500 },
    ],
    3,
  );
  assert.equal(out.trend, 'growing');
  assert.equal(out.slopePerMonth, 500);
  assert.equal(out.forecast.length, 3);
  assert.equal(out.forecast[0].period, '2027-01');
  assert.equal(out.forecast[0].projected, 3000);
  assert.equal(out.forecast[2].period, '2027-03');
  assert.equal(out.forecast[2].projected, 4000);
});

test('computeConsensusAgreement measures token overlap across model outputs', () => {
  const high = computeConsensusAgreement([
    'Revenue increased strongly after enterprise onboarding automation.',
    'Enterprise onboarding automation drove strong revenue growth.',
  ]);
  assert.ok(high.agreementPct >= 30);
  assert.ok(high.sharedTerms.includes('revenue'));
  assert.ok(high.sharedTerms.includes('enterprise'));

  const low = computeConsensusAgreement([
    'Apple banana orange mango.',
    'Quantum physics galaxy nebula.',
  ]);
  assert.equal(low.agreementPct, 0);
  assert.equal(low.sharedTerms.length, 0);
});

test('parseSpeakerDiarization segments speaker turns and computes speaking share', () => {
  const out = parseSpeakerDiarization(`
    [00:05] Yassine: Let us approve the Q1 roadmap and finalize client onboarding.
    Nadia: Agreed. I will launch the social media calendar this week.
    Yassine: Great, let us check back Friday.
  `);
  assert.equal(out.turns.length, 3);
  assert.equal(out.speakers[0].speaker, 'Yassine');
  assert.equal(out.speakers[0].turns, 2);
  assert.ok(out.speakers[0].sharePct > out.speakers[1].sharePct);
  assert.ok(out.totalWords >= 20);
});

test('extractDeterministicEntities extracts emails, urls, amounts, dates, and percentages', () => {
  const ent = extractDeterministicEntities(
    'Contact ops@multiverse.io or visit https://example.com/plan before 2027-01-15. Invoice $4,500.50 includes 15% discount.',
  );
  assert.deepEqual(ent.emails, ['ops@multiverse.io']);
  assert.deepEqual(ent.urls, ['https://example.com/plan']);
  assert.deepEqual(ent.amounts, ['$4,500.50']);
  assert.deepEqual(ent.dates, ['2027-01-15']);
  assert.deepEqual(ent.percentages, ['15%']);
});

test('computeTabularDiagnostics computes stats, missingness, and z-score anomalies', () => {
  const out = computeTabularDiagnostics([
    { label: 'INV-1', amount: 100 },
    { label: 'INV-2', amount: 105 },
    { label: 'INV-3', amount: 98 },
    { label: 'INV-4', amount: 102 },
    { label: 'INV-5', amount: 101 },
    { label: 'INV-6', amount: 99 },
    { label: 'INV-7', amount: 103 },
    { label: 'INV-8', amount: 900 },
    { label: 'INV-9', amount: null },
  ]);
  assert.equal(out.rowCount, 9);
  assert.equal(out.columns.length, 1);
  assert.equal(out.columns[0].missingCount, 1);
  assert.ok(out.columns[0].outliers.some((o) => o.rowLabel === 'INV-8'));
});

test('buildKnowledgeGraphMetrics identifies top hubs and orphan nodes', () => {
  const m = buildKnowledgeGraphMetrics(
    [
      { id: 'd1', label: 'Marketing', type: 'department' },
      { id: 'a1', label: 'CMO', type: 'agent' },
      { id: 'k1', label: 'Brand Kit', type: 'knowledge' },
      { id: 'k2', label: 'Orphan Note', type: 'knowledge' },
    ],
    [
      { source: 'a1', target: 'd1' },
      { source: 'k1', target: 'd1' },
    ],
  );
  assert.equal(m.nodeCount, 4);
  assert.equal(m.edgeCount, 2);
  assert.equal(m.hubs[0].id, 'd1');
  assert.equal(m.hubs[0].degree, 2);
  assert.deepEqual(m.orphanIds, ['k2']);
});

test('estimateOpenSourceHardware and generateSovereignComposeStack return accurate sizing & valid YAML', () => {
  const small = estimateOpenSourceHardware({ paramsBillion: 3.8, quantization: 'q4_k_m', contextLength: 8192 });
  assert.ok(small.totalVramGb < 7.5);
  assert.ok(small.recommendedTier.includes('WebGPU'));

  const large = estimateOpenSourceHardware({ paramsBillion: 70, quantization: 'fp8', contextLength: 65536 });
  assert.ok(large.totalVramGb > 70);

  const stack = generateSovereignComposeStack('enterprise_80gb');
  assert.ok(stack.services.includes('vllm-openai'));
  assert.ok(stack.yaml.includes('ollama/ollama:latest'));
  assert.ok(stack.envSnippet.includes('OLLAMA_BASE_URL='));
});


test('every picture, video and sound model in the list may really be used in a business', () => {
  const free = /^(Apache-2\.0|MIT|BSD-3(-Clause)?)$/;
  for (const m of MULTIVERSE_MODEL_CATALOG.filter((x) => x.openSource && ['image', 'vision_edit', 'video', 'music', 'tts', 'stt', 'audio_fx', '3d'].includes(x.modality))) assert.match(m.license, free, `${m.id}: ${m.license}`);
});
