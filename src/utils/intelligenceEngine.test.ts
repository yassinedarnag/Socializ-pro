import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeWorkspaceIntelligence,
  buildExecutiveMarkdownReport,
  computeDepartmentScorecards,
  computeModelPerformance,
  computeRagAnalytics,
  computeSecurityPosture,
  evaluateWorkflowTriggerCondition,
  WORKFLOW_TRIGGERS,
} from './intelligenceEngine.ts';
import { csvEscape } from './bosMetrics.ts';

test('analyzeWorkspaceIntelligence detects unbalanced ledger, overdue invoices, and failed tasks', () => {
  const report = analyzeWorkspaceIntelligence({
    todayIso: '2026-12-28',
    accounts: [
      { id: '1', workspaceId: 'w', code: '1000', name: 'Cash', accountType: 'asset', createdAt: '' },
      { id: '2', workspaceId: 'w', code: '4000', name: 'Revenue', accountType: 'revenue', createdAt: '' },
      { id: '3', workspaceId: 'w', code: '5000', name: 'Expenses', accountType: 'expense', createdAt: '' },
    ],
    journalEntries: [
      { id: 'j1', workspaceId: 'w', entryDate: '2026-12-01', reference: 'JE-1', description: 'Expense', debitAccountCode: '5000', creditAccountCode: '1000', amountUsd: 2000, status: 'posted', createdByUid: null, createdAt: '' },
      { id: 'j2', workspaceId: 'w', entryDate: '2026-12-02', reference: 'JE-2', description: 'Sales', debitAccountCode: '1000', creditAccountCode: '4000', amountUsd: 1000, status: 'posted', createdByUid: null, createdAt: '' },
    ],
    invoices: [
      { id: 'i1', workspaceId: 'w', number: 'INV-1', clientId: null, counterparty: 'Acme', type: 'receivable', category: 'Services', amountUsd: 1500, currency: 'USD', status: 'sent', dueDate: '2026-12-10', issuedAt: '' },
    ],
    agents: [
      { id: 'a1', workspaceId: 'w', employeeCode: 'AI-1', name: 'Bot', shortTitle: 'Bot', role: 'Ops', tier: 'specialist', departmentId: null, managerId: null, model: 'gemini-helium', thinkingLevel: 'low', autonomyLevel: 'supervised', status: 'error', jobDescription: '', responsibilities: [], instructions: '', objectives: [], toolPermissions: [], knowledgeScopes: [], memoryNotes: [], avatarSeed: 'a', accentColor: '#fff', tasksCompleted: 0, tasksFailed: 1, avgLatencyMs: 0, totalCostUsd: 0, createdAt: '' } as any,
    ],
    tasks: [
      { id: 't1', workspaceId: 'w', taskCode: 'MV-1', title: 'Failed run', description: '', objective: '', departmentId: null, assigneeId: 'a1', managerId: null, clientId: null, projectId: null, priority: 'high', category: 'routine', status: 'failed', dueDate: '', dependencies: [], estimatedCostUsd: 0, requiresApproval: false, approvalId: null, output: null, error: 'Timeout', verificationHash: null, lockedBy: null, idempotencyKey: null, retryCount: 0, createdAt: '', completedAt: null },
    ],
    taskExecutions: [
      { id: 'e1', workspaceId: 'w', taskId: 't1', agentId: 'a1', model: 'gemini-helium', status: 'failed', outputSummary: '', fullOutput: '', errorMessage: 'Timeout', latencyMs: 500, estimatedCostUsd: 0, verificationHash: '', createdAt: '' },
    ],
    approvals: [],
    knowledgeItems: [],
  });

  assert.ok(report.overallHealthScore !== null && report.overallHealthScore < 80);
  assert.ok(report.insights.some((i) => i.id === 'fin-overdue-invoices'));
  assert.ok(report.insights.some((i) => i.id === 'ops-failed-tasks'));
  assert.ok(report.insights.some((i) => i.id === 'fin-negative-margin'));
  assert.ok(report.recommendedWorkflows.some((r) => r.triggerEvent === 'invoice.overdue'));
  assert.ok(report.recommendedWorkflows.some((r) => r.triggerEvent === 'task.failed'));
});

test('evaluateWorkflowTriggerCondition accurately evaluates real workspace state', () => {
  const res = evaluateWorkflowTriggerCondition('invoice.overdue', {
    todayIso: '2026-12-28',
    tasks: [],
    invoices: [
      { id: 'i1', workspaceId: 'w', number: 'INV-1', clientId: null, counterparty: 'A', type: 'receivable', category: '', amountUsd: 500, currency: 'USD', status: 'sent', dueDate: '2026-12-01', issuedAt: '' },
      { id: 'i2', workspaceId: 'w', number: 'INV-2', clientId: null, counterparty: 'B', type: 'receivable', category: '', amountUsd: 800, currency: 'USD', status: 'paid', dueDate: '2026-12-01', issuedAt: '' },
    ],
    campaigns: [],
    clientsCount: 2,
    budgets: [],
    knowledgeItems: [],
  });
  assert.equal(res.matchedCount, 1);
  assert.equal(res.status, 'warning');
  assert.equal(res.shouldAlert, true);
});

test('computeSecurityPosture scores hardened setup strongly and flags missing auth', () => {
  const strong = computeSecurityPosture({
    geminiConfigured: true,
    aiProviders: [{ name: 'Gemini', providerType: 'gemini', baseUrl: 'server:GEMINI_API_KEY', apiKeyEnvVar: 'GEMINI_API_KEY', status: 'configured' }],
    approvals: [],
    tasks: [{ status: 'completed', verificationHash: 'abc123' }],
    auditLogs: [{ id: 'aud-1' }],
    authEnforced: true,
    rateLimiterActive: true,
    securityHeadersActive: true,
  });
  assert.equal(strong.status, 'strong');
  assert.equal(strong.score, 100);

  const weak = computeSecurityPosture({
    geminiConfigured: false,
    aiProviders: [{ name: 'Bad', providerType: 'openai_compatible', baseUrl: 'https://x.com', apiKeyEnvVar: 'bad env!', status: 'error' }],
    approvals: [],
    tasks: [],
    auditLogs: [],
    authEnforced: false,
    rateLimiterActive: false,
    securityHeadersActive: false,
  });
  assert.equal(weak.status, 'attention');
  assert.ok(weak.score < 50);
});

test('csvEscape neutralizes formula injection strings without altering negative numbers', () => {
  assert.equal(csvEscape('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(csvEscape('@cmd'), "'@cmd");
  assert.equal(csvEscape(-42.5), '-42.5');
  assert.equal(csvEscape('hello, "world"'), '"hello, ""world"""');
});

test('computeDepartmentScorecards, computeModelPerformance, computeRagAnalytics, and markdown report', () => {
  const scorecards = computeDepartmentScorecards(
    [{ id: 'd1', name: 'Marketing', shortName: 'MKT', color: '#f97316' }],
    [{ id: 'a1', departmentId: 'd1' }],
    [
      { id: 't1', departmentId: 'd1', status: 'completed' },
      { id: 't2', departmentId: 'd1', status: 'failed' },
    ],
    [
      { agentId: 'a1', taskId: 't1', status: 'completed', latencyMs: 400, estimatedCostUsd: 0.012 },
      { agentId: 'a1', taskId: 't2', status: 'failed', latencyMs: 200, estimatedCostUsd: 0.002 },
    ],
  );
  assert.equal(scorecards[0].completionRatePct, 50);
  assert.equal(scorecards[0].avgLatencyMs, 400);
  assert.equal(scorecards[0].totalRunCostUsd, 0.014);

  const models = computeModelPerformance([
    { model: 'llama3.2', status: 'completed', latencyMs: 300, estimatedCostUsd: 0 },
    { model: 'gemini-helium', status: 'completed', latencyMs: 500, estimatedCostUsd: 0.01 },
    { model: 'gemini-helium', status: 'failed', latencyMs: 200, estimatedCostUsd: 0 },
  ]);
  assert.equal(models[0].model, 'gemini-helium');
  assert.equal(models[0].successRatePct, 50);

  const rag = computeRagAnalytics([
    { latencyMs: 120, topScore: 0.84, feedback: 'up', retrievalMode: 'hybrid' },
    { latencyMs: 80, topScore: 0.3, feedback: 'down', retrievalMode: 'bm25' },
  ]);
  assert.equal(rag.totalQueries, 2);
  assert.equal(rag.avgLatencyMs, 100);
  assert.equal(rag.positiveFeedback, 1);
  assert.equal(rag.negativeFeedback, 1);

  const md = buildExecutiveMarkdownReport({
    workspaceName: 'Multiverse HQ',
    revenue: 10000,
    expenses: 4000,
    netProfit: 6000,
    isBalanced: true,
    report: analyzeWorkspaceIntelligence({
      accounts: [], journalEntries: [], invoices: [], agents: [], tasks: [], taskExecutions: [], approvals: [],
    }),
    deptScorecards: scorecards,
    modelStats: models,
    ragStats: rag,
  });
  assert.ok(md.includes('Multiverse HQ — Executive Intelligence Report'));
  assert.ok(md.includes('Marketing'));
  assert.ok(md.includes('gemini-helium'));
});

test('a workspace without records has no health score', () => {
  const empty = { accounts: [], journalEntries: [], invoices: [], agents: [], tasks: [], taskExecutions: [], approvals: [], knowledgeItems: [] };
  const report = analyzeWorkspaceIntelligence(empty);
  assert.deepEqual([report.overallHealthScore, report.grade], [null, null]);
  const onlyPolicies = analyzeWorkspaceIntelligence({ ...empty, knowledgeItems: [{ id: 'kb', chunkCount: 3, embeddingStatus: 'indexed' }] as never });
  assert.equal(onlyPolicies.overallHealthScore, null, 'starter documents say nothing about the business');
  const text = buildExecutiveMarkdownReport({
    workspaceName: 'Shop', revenue: 0, expenses: 0, netProfit: 0, isBalanced: true, report,
    deptScorecards: [], modelStats: computeModelPerformance([]), ragStats: computeRagAnalytics([]),
  });
  assert.doesNotMatch(text, /null|NaN|undefined/);
});

test('a rule nobody can check fails, and every rule on offer can be checked', () => {
  const state = { tasks: [], invoices: [], campaigns: [], clientsCount: 0, budgets: [], knowledgeItems: [] };
  assert.equal(evaluateWorkflowTriggerCondition('moon.full', state).status, 'failed');
  for (const trigger of Object.keys(WORKFLOW_TRIGGERS)) assert.notEqual(evaluateWorkflowTriggerCondition(trigger, state).status, 'failed', trigger);
});
