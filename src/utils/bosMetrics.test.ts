import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCsv,
  computeFinancialStatements,
  computePercentChange,
  computeWorkforceTelemetry,
  evaluateAutonomyGate,
  getIncompleteDependencies,
  hasTaskDependencyCycle,
  validateJournalEntryInput,
} from './bosMetrics.ts';

test('double-entry financial statements remain balanced and compute P&L accurately', () => {
  const accounts = [
    { id: '1', workspaceId: 'w', code: '1000', name: 'Cash', accountType: 'asset', createdAt: '' },
    { id: '2', workspaceId: 'w', code: '3000', name: 'Owner Equity', accountType: 'equity', createdAt: '' },
    { id: '3', workspaceId: 'w', code: '4000', name: 'Client Revenue', accountType: 'revenue', createdAt: '' },
    { id: '4', workspaceId: 'w', code: '5000', name: 'Cloud & AI Expense', accountType: 'expense', createdAt: '' },
  ];
  const entries = [
    {
      id: 'j1',
      workspaceId: 'w',
      entryDate: '2026-12-01',
      reference: 'CAP-1',
      description: 'Initial deposit',
      debitAccountCode: '1000',
      creditAccountCode: '3000',
      amountUsd: 10000,
      status: 'posted',
      createdByUid: null,
      createdAt: '',
    },
    {
      id: 'j2',
      workspaceId: 'w',
      entryDate: '2026-12-05',
      reference: 'INV-1',
      description: 'Paid retainer',
      debitAccountCode: '1000',
      creditAccountCode: '4000',
      amountUsd: 4500,
      status: 'posted',
      createdByUid: null,
      createdAt: '',
    },
    {
      id: 'j3',
      workspaceId: 'w',
      entryDate: '2026-12-08',
      reference: 'EXP-1',
      description: 'Infrastructure',
      debitAccountCode: '5000',
      creditAccountCode: '1000',
      amountUsd: 1200,
      status: 'posted',
      createdByUid: null,
      createdAt: '',
    },
  ];
  const invoices = [
    {
      id: 'i1',
      workspaceId: 'w',
      number: 'INV-99',
      clientId: null,
      counterparty: 'Acme',
      type: 'receivable',
      category: 'Retainer',
      amountUsd: 2000,
      currency: 'USD',
      status: 'sent',
      dueDate: '2026-12-01',
      issuedAt: '',
    },
  ];

  const fs = computeFinancialStatements(accounts, entries, invoices, '2026-12-28');
  assert.equal(fs.isBalanced, true);
  assert.equal(fs.totalDebits, 15700);
  assert.equal(fs.totalCredits, 15700);
  assert.equal(fs.revenue, 4500);
  assert.equal(fs.expenses, 1200);
  assert.equal(fs.netProfit, 3300);
  assert.equal(fs.cashBalance, 13300);
  assert.equal(fs.receivablesOpen, 2000);
  assert.equal(fs.overdueInvoicesCount, 1);
});

test('validateJournalEntryInput rejects invalid accounts, identical accounts, and non-positive amounts', () => {
  const accounts = [{ code: '1000' }, { code: '4000' }];
  assert.equal(validateJournalEntryInput(accounts, '9999', '4000', 100).ok, false);
  assert.equal(validateJournalEntryInput(accounts, '1000', '1000', 100).ok, false);
  assert.equal(validateJournalEntryInput(accounts, '1000', '4000', 0).ok, false);
  assert.equal(validateJournalEntryInput(accounts, '1000', '4000', 250).ok, true);
});

test('evaluateAutonomyGate blocks sensitive actions and high-cost runs', () => {
  assert.equal(
    evaluateAutonomyGate(
      { autonomyLevel: 'autonomous' },
      { category: 'budget_spend', estimatedCostUsd: 10, requiresApproval: false },
    ).requiresApproval,
    true,
  );
  assert.equal(
    evaluateAutonomyGate(
      { autonomyLevel: 'autonomous' },
      { category: 'routine', estimatedCostUsd: 1500, requiresApproval: false },
      1000,
    ).requiresApproval,
    true,
  );
  assert.equal(
    evaluateAutonomyGate(
      { autonomyLevel: 'approval_required' },
      { category: 'routine', estimatedCostUsd: 5, requiresApproval: false },
    ).requiresApproval,
    true,
  );
  assert.equal(
    evaluateAutonomyGate(
      { autonomyLevel: 'autonomous' },
      { category: 'routine', estimatedCostUsd: 25, requiresApproval: false },
    ).requiresApproval,
    false,
  );
});

test('dependency readiness and cycle detection behave accurately', () => {
  const tasks = [
    { id: 't1', title: 'Research', status: 'completed', dependencies: [] },
    { id: 't2', title: 'Draft', status: 'pending', dependencies: ['t1'] },
    { id: 't3', title: 'Publish', status: 'pending', dependencies: ['t2'] },
  ];
  assert.equal(getIncompleteDependencies(tasks[1], tasks).length, 0);
  assert.equal(getIncompleteDependencies(tasks[2], tasks).length, 1);
  assert.equal(hasTaskDependencyCycle('t1', ['t3'], tasks), true);
  assert.equal(hasTaskDependencyCycle('t3', ['t1'], tasks), false);
});

test('computePercentChange returns null when no prior baseline exists', () => {
  assert.equal(computePercentChange(100, null), null);
  assert.equal(computePercentChange(100, 0), null);
  assert.equal(computePercentChange(125, 100), 25);
});

test('workforce telemetry returns honest null rates when zero executions exist', () => {
  const empty = computeWorkforceTelemetry([{ status: 'active' }, { status: 'idle' }], []);
  assert.equal(empty.total, 2);
  assert.equal(empty.successRatePct, null);
  assert.equal(empty.avgLatencyMs, null);

  const real = computeWorkforceTelemetry(
    [{ status: 'active' }, { status: 'executing' }, { status: 'error' }],
    [
      { status: 'completed', latencyMs: 400, estimatedCostUsd: 0.004 },
      { status: 'failed', latencyMs: 800, estimatedCostUsd: 0.002 },
    ],
  );
  assert.equal(real.successRatePct, 50);
  assert.equal(real.avgLatencyMs, 400);
  assert.equal(real.totalRunCostUsd, 0.006);
});

test('buildCsv escapes quotes, commas, and newlines safely', () => {
  const csv = buildCsv(['Name', 'Note'], [['Acme, Inc.', 'Said "hello"\nworld']]);
  assert.equal(csv, 'Name,Note\n"Acme, Inc.","Said ""hello""\nworld"');
});

test('computeBudgetUtilization, isInvoiceOverdue, and buildReversingJournalEntry behave accurately', async () => {
  const mod = await import('./bosMetrics.ts');
  const util = mod.computeBudgetUtilization([
    { id: 'b1', departmentId: 'd1', period: '2026-Q4', allocatedUsd: 1000, spentUsd: 500 },
    { id: 'b2', departmentId: 'd2', period: '2026-Q4', allocatedUsd: 1000, spentUsd: 850 },
    { id: 'b3', departmentId: 'd3', period: '2026-Q4', allocatedUsd: 1000, spentUsd: 1200 },
    { id: 'b4', departmentId: 'd4', period: '2026-Q4', allocatedUsd: 0, spentUsd: 0 },
  ]);
  assert.equal(util[0].status, 'healthy');
  assert.equal(util[0].utilizationPct, 50);
  assert.equal(util[1].status, 'warning');
  assert.equal(util[2].status, 'exceeded');
  assert.equal(util[2].remainingUsd, -200);
  assert.equal(util[3].status, 'unallocated');
  assert.equal(util[3].utilizationPct, null);

  assert.equal(mod.isInvoiceOverdue({ status: 'paid', dueDate: '2020-01-01' }, '2026-12-28'), false);
  assert.equal(mod.isInvoiceOverdue({ status: 'sent', dueDate: '2026-12-01' }, '2026-12-28'), true);
  assert.equal(mod.isInvoiceOverdue({ status: 'sent', dueDate: '2027-01-15' }, '2026-12-28'), false);

  const rev = mod.buildReversingJournalEntry(
    {
      reference: 'JE-101',
      description: 'Cloud bill',
      debitAccountCode: '5000',
      creditAccountCode: '1000',
      amountUsd: 350.5,
    },
    '2026-12-28',
  );
  assert.equal(rev.reference, 'REV-JE-101');
  assert.equal(rev.debitAccountCode, '1000');
  assert.equal(rev.creditAccountCode, '5000');
  assert.equal(rev.amountUsd, 350.5);
});

test('a reversed entry and its reversal cancel out, and an unknown account unbalances the ledger', async () => {
  const { buildReversingJournalEntry } = await import('./bosMetrics.ts');
  const accounts = [['1000', 'asset'], ['4000', 'revenue']].map(([code, accountType]) => ({ id: code, workspaceId: 'w', code, name: code, accountType, createdAt: '' }));
  const sale = { id: 'j1', workspaceId: 'w', entryDate: '2026-12-01', reference: 'S-1', description: 'Sale', debitAccountCode: '1000', creditAccountCode: '4000', amountUsd: 500, status: 'posted', createdByUid: null, createdAt: '' };
  assert.equal(computeFinancialStatements(accounts, [sale]).revenue, 500);
  const back = { ...sale, ...buildReversingJournalEntry(sale), id: 'j2' };
  const after = computeFinancialStatements(accounts, [{ ...sale, status: 'reversed' }, back]);
  assert.deepEqual([after.revenue, after.cashBalance, after.isBalanced], [0, 0, true]);
  assert.equal(computeFinancialStatements(accounts, [{ ...sale, creditAccountCode: '9999' }]).isBalanced, false);
});
