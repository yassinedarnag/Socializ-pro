import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedState } from '../data/seedData';
import {
  checkAutonomyPolicy,
  computeAgentMetrics,
  computeDepartmentEfficiency,
  computeFinancials,
  computeWorkforceBreakdown,
  formatCurrency,
  wouldCreateCycle,
} from './metrics';

test('formatCurrency formats positive and negative USD cleanly', () => {
  assert.equal(formatCurrency(24780), '$24,780');
  assert.equal(formatCurrency(-3250), '-$3,250');
  assert.equal(formatCurrency(0), '$0');
});

test('computeFinancials matches baseline seed KPIs and responds to ledger changes', () => {
  const state = createInitialSeedState();
  const fin = computeFinancials(state, 'ws-socializ-hq');
  assert.equal(fin.totalRevenue, 24780);
  assert.equal(fin.totalExpenses, 18420);
  assert.equal(fin.netProfit, 6360);
  assert.equal(fin.activeClientsCount, 47);
  assert.equal(fin.publishedPostsCount, 1248);
  assert.equal(fin.pendingApprovalsCount, 3);

  // Add a newly paid revenue invoice and verify Net Profit increases by exact amount
  state.invoices.push({
    id: 'inv-test-1',
    workspaceId: 'ws-socializ-hq',
    number: '#INV-TEST-1',
    clientId: 'cli-luxury',
    clientName: 'Luxury Hotels Group',
    amount: 2000,
    type: 'revenue',
    category: 'Expansion',
    status: 'paid',
    issuedAt: new Date().toISOString(),
  });
  const after = computeFinancials(state, 'ws-socializ-hq');
  assert.equal(after.totalRevenue, 26780);
  assert.equal(after.netProfit, 8360);
});

test('computeFinancials isolates multi-tenant SaaS workspaces', () => {
  const state = createInitialSeedState();
  const tenantFin = computeFinancials(state, 'ws-atlas-tenant');
  assert.equal(tenantFin.totalRevenue, 8400);
  assert.equal(tenantFin.totalExpenses, 4120);
  assert.equal(tenantFin.netProfit, 4280);
  assert.equal(tenantFin.pendingApprovalsCount, 0);
});

test('checkAutonomyPolicy blocks sensitive spend, contracts, and payments', () => {
  const state = createInitialSeedState();
  const mktDir = state.agents.find((a) => a.id === 'agt-dir-marketing')!;
  const contentDir = state.agents.find((a) => a.id === 'agt-dir-content')!;
  const cfo = state.agents.find((a) => a.id === 'agt-cfo')!;

  // Over threshold spend requires approval
  const spendCheck = checkAutonomyPolicy(
    { category: 'budget_spend', estimatedCostUsd: 3000, agent: mktDir },
    state.automations
  );
  assert.equal(spendCheck.requiresApproval, true);
  assert.equal(spendCheck.riskLevel, 'high');

  // Contract always requires approval
  const contractCheck = checkAutonomyPolicy(
    { category: 'contract', estimatedCostUsd: 100, agent: contentDir },
    state.automations
  );
  assert.equal(contractCheck.requiresApproval, true);

  // Agent configured as approval_required always gates
  const cfoCheck = checkAutonomyPolicy(
    { category: 'routine', estimatedCostUsd: 0.01, agent: cfo },
    state.automations
  );
  assert.equal(cfoCheck.requiresApproval, true);

  // Autonomous agent routine task passes immediately
  const routineCheck = checkAutonomyPolicy(
    { category: 'routine', estimatedCostUsd: 0.004, agent: contentDir },
    state.automations
  );
  assert.equal(routineCheck.requiresApproval, false);
  assert.equal(routineCheck.riskLevel, 'low');
});

test('wouldCreateCycle prevents circular reporting hierarchy', () => {
  const state = createInitialSeedState();
  assert.equal(wouldCreateCycle(state.agents, 'agt-ceo', 'agt-dir-marketing'), true);
  assert.equal(wouldCreateCycle(state.agents, 'agt-ceo', 'agt-ceo'), true);
  assert.equal(wouldCreateCycle(state.agents, 'agt-spec-copy', 'agt-dir-marketing'), false);
  assert.equal(wouldCreateCycle(state.agents, 'agt-dir-content', null), false);
});

test('computeAgentMetrics and department efficiency derive from actual executions', () => {
  const state = createInitialSeedState();
  const contentDir = state.agents.find((a) => a.id === 'agt-dir-content')!;
  const before = computeAgentMetrics(contentDir, state.tasks, state.executions);
  assert.equal(before.completedCount, 295); // 294 historical + 1 recorded exe-101
  assert.equal(before.failedCount, 3);
  assert.equal(before.avgLatencyMs, 1420);

  const deptEffBefore = computeDepartmentEfficiency('dept-social', state, 'ws-socializ-hq');
  assert.ok(deptEffBefore >= 90 && deptEffBefore <= 98, 'Social Media efficiency reflects aggregate real executions');

  const breakdown = computeWorkforceBreakdown(state, 'ws-socializ-hq');
  assert.equal(breakdown.totalAgents, 142);
  assert.ok(breakdown.activeCount > 100);
  assert.ok(breakdown.errorCount >= 1);
});
