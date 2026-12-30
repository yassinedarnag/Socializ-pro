import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildA2aAgentCard,
  buildWorkspaceScopedCteSql,
  computeLlmObservabilityMetrics,
  rankGraphRagFusion,
  runDeterministicRedTeamSuite,
  scoreMemorySalience,
  validateSafeReadOnlySql,
} from './frontier2028.ts';

test('validateSafeReadOnlySql permits safe SELECT and enforces workspace isolation + LIMIT', () => {
  const ok = validateSafeReadOnlySql('SELECT name, monthly_value_usd FROM clients ORDER BY monthly_value_usd DESC;');
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.referencedTables, ['clients']);
    assert.match(ok.cleanedSql, /LIMIT 50$/);
    const scoped = buildWorkspaceScopedCteSql(ok.cleanedSql);
    assert.match(scoped, /clients AS \(SELECT \* FROM public\.clients WHERE workspace_id = \$1\)/);
  }
});

test('validateSafeReadOnlySql blocks mutations, stacked statements, comments, and auth tables', () => {
  assert.equal(validateSafeReadOnlySql('DROP TABLE clients').ok, false);
  assert.equal(validateSafeReadOnlySql('SELECT * FROM clients; DELETE FROM invoices').ok, false);
  assert.equal(validateSafeReadOnlySql('SELECT * FROM local_auth_accounts').ok, false);
  assert.equal(validateSafeReadOnlySql('SELECT * FROM clients -- comment').ok, false);
  assert.equal(validateSafeReadOnlySql('SELECT * FROM information_schema.tables').ok, false);
});

test('validateSafeReadOnlySql blocks every way around the workspace filter', () => {
  const blocked = [
    'SELECT DISTINCT workspace_id FROM public.departments',
    'SELECT * FROM clients, public.workspaces',
    'SELECT * FROM clients, workspaces',
    'SELECT * FROM clients c JOIN public.clients p ON true',
    'SELECT * FROM "clients"',
    'SELECT * FROM U&"clients"',
    'SELECT * FROM (workspaces CROSS JOIN clients)',
    'SELECT name FROM clients WHERE 1 = (SELECT count(*) FROM workspaces)',
    'SELECT name FROM clients UNION SELECT email FROM local_auth_accounts',
    'WITH a AS (SELECT * FROM workspaces), workspaces AS (SELECT name FROM clients) SELECT * FROM a',
    'SELECT name FROM clients WHERE EXISTS (WITH workspaces AS (SELECT 1) SELECT 1 FROM workspaces)',
    "SELECT query_to_xml('select * from workspaces', true, true, '') FROM clients",
    "SELECT current_setting('x') FROM clients",
    'SELECT name FROM clients UNION TABLE workspaces',
    "SELECT name FROM clients WHERE name = E'\\\\' OR 1=1",
    "SELECT $$x$$ FROM clients",
    'SELECT * FROM pg_stat_activity',
  ];
  for (const sql of blocked) assert.equal(validateSafeReadOnlySql(sql).ok, false, sql);

  const allowed = [
    "SELECT status, COUNT(*), SUM(amount_usd) FROM invoices WHERE status IN ('paid', 'from workspaces') GROUP BY status, client_id ORDER BY 2 DESC",
    'SELECT c.name, i.amount_usd FROM clients c LEFT JOIN invoices i ON i.client_id = c.id WHERE c.id IN (SELECT client_id FROM invoices)',
    'WITH t AS (SELECT name FROM clients) SELECT name FROM t',
    'SELECT x.name FROM (SELECT name FROM clients) x',
    "SELECT date_trunc('month', created_at), count(*) FROM clients GROUP BY 1",
  ];
  for (const sql of allowed) assert.deepEqual([sql, validateSafeReadOnlySql(sql).ok], [sql, true]);
});

test('computeLlmObservabilityMetrics computes honest p50/p95 and handles empty telemetry cleanly', () => {
  const empty = computeLlmObservabilityMetrics({
    executions: [],
    ragQueries: [],
    jobRunsCount: 0,
    memoriesCount: 0,
    swarmRunsCount: 0,
    totalMonthlyCapUsd: 100,
  });
  assert.equal(empty.executionSuccessRatePct, null);
  assert.equal(empty.p50LatencyMs, null);
  assert.equal(empty.p95LatencyMs, null);
  assert.equal(empty.totalEstimatedCostUsd, 0);

  const populated = computeLlmObservabilityMetrics({
    executions: [
      { status: 'completed', latencyMs: 400, estimatedCostUsd: 0.01, model: 'gemini-helium' },
      { status: 'completed', latencyMs: 800, estimatedCostUsd: 0.02, model: 'gemini-helium' },
      { status: 'failed', latencyMs: 1200, estimatedCostUsd: 0.01, model: 'deepseek-r1:14b' },
    ],
    ragQueries: [{ latencyMs: 500, status: 'succeeded', model: 'gemini-helium' }],
    jobRunsCount: 4,
    memoriesCount: 3,
    swarmRunsCount: 2,
    totalMonthlyCapUsd: 10,
  });
  assert.equal(populated.executionSuccessRatePct, 66.7);
  assert.equal(populated.p50LatencyMs, 500);
  assert.equal(populated.p95LatencyMs, 1200);
  assert.equal(populated.totalEstimatedCostUsd, 0.04);
  assert.equal(populated.monthlyCapUtilizationPct, 0.4);
  assert.equal(populated.modelBreakdown[0].model, 'gemini-helium');
});

test('scoreMemorySalience prioritizes relevant recent memories and rankGraphRagFusion boosts graph hits', () => {
  const relevant = scoreMemorySalience({
    query: 'Horizon Media invoice retention priority',
    content: 'Horizon Media prefers quarterly executive invoicing and net-30 terms.',
    topic: 'client billing',
    baseSalience: 0.9,
    ageDays: 2,
    recallCount: 3,
  });
  const unrelated = scoreMemorySalience({
    query: 'Horizon Media invoice retention priority',
    content: 'Office thermostat calibration schedule.',
    topic: 'facilities',
    baseSalience: 0.5,
    ageDays: 60,
    recallCount: 0,
  });
  assert.ok(relevant > unrelated);

  const boosts = new Map([['doc-2', { boost: 0.25, matchedPaths: ['CFO -> doc-2'] }]]);
  const fused = rankGraphRagFusion(
    [
      { documentId: 'doc-1', score: 0.72 },
      { documentId: 'doc-2', score: 0.65 },
    ],
    boosts,
  );
  assert.equal(fused[0].documentId, 'doc-2');
  assert.equal(fused[0].fusedScore, 0.9);
});

test('runDeterministicRedTeamSuite and buildA2aAgentCard pass all checks', () => {
  const suite = runDeterministicRedTeamSuite();
  assert.equal(suite.passRatePct, 100);
  assert.equal(suite.passedProbes, suite.totalProbes);

  const card = buildA2aAgentCard({
    workspaceName: 'MULTIVERSE HQ',
    workspaceId: 'ws-1',
    baseUrl: 'https://example.com',
    agents: [
      { id: 'ag-1', name: 'Aegis', shortTitle: 'CEO', role: 'Executive Orchestrator', toolPermissions: ['kb'], knowledgeScopes: ['Executive'] },
    ],
  });
  assert.equal(card.protocolVersion, 'a2a-0.2');
  assert.equal(card.skills.length, 1);
  assert.equal(card.capabilities.readOnlyNl2Sql, true);
});
