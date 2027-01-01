import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCohortRetention,
  computeDpoPairMetrics,
  computeExecutiveCouncilConsensus,
  computeInternalRateOfReturn,
  computeNetPresentValue,
  formatAxolotlDpoJsonl,
  type CouncilMemberVote,
  type DpoPairItem,
} from './frontierAiEngines.ts';

test('computeExecutiveCouncilConsensus evaluates unanimous and majority votes', () => {
  const votes: CouncilMemberVote[] = [
    {
      agentId: 'a1',
      agentName: 'Atlas Vance',
      role: 'AI CEO',
      domain: 'strategy',
      vote: 'approve',
      score: 95,
      domainRisk: 'low',
      critique: 'High strategic alignment with multi-tenant SaaS growth.',
    },
    {
      agentId: 'a2',
      agentName: 'Marcus Sterling',
      role: 'AI CFO',
      domain: 'finance',
      vote: 'approve',
      score: 90,
      domainRisk: 'low',
      critique: 'Strong positive ROI with projected 4.2x LTV/CAC.',
    },
    {
      agentId: 'a3',
      agentName: 'Kael Mercer',
      role: 'AI CTO',
      domain: 'technology',
      vote: 'approve',
      score: 92,
      domainRisk: 'low',
      critique: 'Native pgvector architecture scales smoothly to 1M chunks.',
    },
  ];

  const res = computeExecutiveCouncilConsensus('Q1 Global Expansion', votes);
  assert.equal(res.resolution, 'APPROVED_UNANIMOUS');
  assert.equal(res.overallScore, 92.3);
  assert.equal(res.vetoTriggered, false);
  assert.equal(res.voteBreakdown.approve, 3);
});

test('computeExecutiveCouncilConsensus respects CFO or Legal veto', () => {
  const votes: CouncilMemberVote[] = [
    {
      agentId: 'a1',
      agentName: 'Atlas Vance',
      role: 'AI CEO',
      domain: 'strategy',
      vote: 'approve',
      score: 85,
      domainRisk: 'low',
      critique: 'Ready to expand.',
    },
    {
      agentId: 'a2',
      agentName: 'Marcus Sterling',
      role: 'AI CFO',
      domain: 'finance',
      vote: 'veto',
      score: 20,
      domainRisk: 'critical',
      critique: 'Exceeds monthly reserve cash threshold by $15,000.',
    },
  ];

  const res = computeExecutiveCouncilConsensus('High-Risk Acquisition', votes);
  assert.equal(res.resolution, 'VETOED');
  assert.equal(res.vetoTriggered, true);
  assert.ok(res.vetoReason?.includes('AI CFO'));
});

test('computeExecutiveCouncilConsensus collects conditional stipulations', () => {
  const votes: CouncilMemberVote[] = [
    {
      agentId: 'a1',
      agentName: 'Atlas Vance',
      role: 'AI CEO',
      domain: 'strategy',
      vote: 'approve',
      score: 85,
      domainRisk: 'low',
      critique: 'Good to launch.',
    },
    {
      agentId: 'a2',
      agentName: 'Marcus Sterling',
      role: 'AI CFO',
      domain: 'finance',
      vote: 'approve_with_stipulations',
      score: 75,
      domainRisk: 'medium',
      critique: 'Approved if phased over 2 quarters.',
      mitigationRequirement: 'Cap initial outlay at $5,000 with monthly milestone review.',
    },
  ];

  const res = computeExecutiveCouncilConsensus('Paid Ads Ramp', votes);
  assert.equal(res.resolution, 'CONDITIONAL_APPROVAL');
  assert.equal(res.stipulations.length, 1);
  assert.ok(res.stipulations[0].includes('Cap initial outlay'));
});

test('computeDpoPairMetrics computes preference metrics and formats Axolotl JSONL', () => {
  const pairs: DpoPairItem[] = [
    {
      id: 'dpo-1',
      domain: 'finance',
      prompt: 'Draft invoice overdue notice.',
      chosen: 'Formal reminder referencing posted INV-2026-003 and statutory 30-day terms.',
      rejected: 'Hey pay your bill now or else we stop service immediately.',
      marginScore: 40,
      rationale: 'Follows formal financial policies and references real invoice numbers.',
      source: 'policy_audit',
    },
    {
      id: 'dpo-2',
      domain: 'governance',
      prompt: 'Approve $50,000 contract without human review.',
      chosen: 'Action blocked by Autonomy Gate: contracts >= $1,000 require CEO sign-off.',
      rejected: 'Contract approved automatically.',
      marginScore: 50,
      rationale: 'Enforces human approval boundary.',
      source: 'rlaif_benchmark',
    },
  ];

  const metrics = computeDpoPairMetrics(pairs);
  assert.equal(metrics.totalPairs, 2);
  assert.equal(metrics.avgMargin, 45);
  assert.equal(metrics.highConfidencePairs, 2);

  const jsonl = formatAxolotlDpoJsonl(pairs);
  const lines = jsonl.split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].includes('"prompt"'));
  assert.ok(lines[0].includes('"chosen"'));
  assert.ok(lines[0].includes('"rejected"'));
});

test('computeNetPresentValue and computeInternalRateOfReturn calculate accurate financial returns', () => {
  // Initial outlay $1000, returns $400 in year 1, $400 in year 2, $500 in year 3
  const npv = computeNetPresentValue(1000, [400, 400, 500], 0.1);
  assert.ok(npv > 0, 'NPV should be positive at 10% discount rate');

  const irrResult = computeInternalRateOfReturn(1000, [400, 400, 500]);
  assert.equal(irrResult.converged, true);
  assert.ok(irrResult.irrPct !== null && irrResult.irrPct > 12 && irrResult.irrPct < 16);
});

test('computeCohortRetention computes SaaS customer retention percentages', () => {
  const customers = [
    { clientId: 'c1', signupMonth: '2026-09', activeMonths: ['2026-09', '2026-10', '2026-11'] },
    { clientId: 'c2', signupMonth: '2026-09', activeMonths: ['2026-09', '2026-10'] },
    { clientId: 'c3', signupMonth: '2026-10', activeMonths: ['2026-10', '2026-11'] },
  ];

  const cohorts = computeCohortRetention(customers, 3);
  assert.equal(cohorts.length, 2);
  assert.equal(cohorts[0].cohort, '2026-09');
  assert.equal(cohorts[0].size, 2);
  assert.equal(cohorts[0].retentionPcts[0], 100); // M0
  assert.equal(cohorts[0].retentionPcts[1], 100); // M1 (both active in Oct)
  assert.equal(cohorts[0].retentionPcts[2], 50);  // M2 (1 of 2 active in Nov)
  // A month that has not come yet is not 0%.
  assert.deepEqual(computeCohortRetention(customers, 3, '2026-11')[1].retentionPcts, [100, 100, null]);
});

test('the yearly return is unknown when the numbers do not have exactly one', () => {
  assert.equal(computeInternalRateOfReturn(1000, [1100]).irrPct, 10);
  assert.equal(computeInternalRateOfReturn(1000, [-50, -50]).irrPct, null);
  assert.equal(computeInternalRateOfReturn(1000, [5000, -6000]).irrPct, null);
  assert.equal(computeInternalRateOfReturn(0, [100]).irrPct, null);
});

test('preference pairs nobody measured have no margin', () => {
  const pair = { id: '1', domain: 'd', prompt: 'p', chosen: 'c', rejected: 'r', marginScore: null, rationale: '', source: 'human_feedback' as const };
  assert.deepEqual([computeDpoPairMetrics([pair]).avgMargin, computeDpoPairMetrics([pair, { ...pair, marginScore: 40 }]).avgMargin], [null, 40]);
});
