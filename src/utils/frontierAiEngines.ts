// 2028 Frontier AI Engines: Multi-Agent Council Consensus, DPO Alignment, and Advanced Financial Modeling

export interface CouncilMemberVote {
  agentId: string;
  agentName: string;
  role: string;
  domain: 'strategy' | 'finance' | 'technology' | 'growth' | 'risk_legal';
  vote: 'approve' | 'approve_with_stipulations' | 'object' | 'veto';
  score: number; // 0 to 100
  domainRisk: 'low' | 'medium' | 'high' | 'critical';
  critique: string;
  mitigationRequirement?: string;
}

export interface CouncilConsensusResult {
  initiativeTitle: string;
  overallScore: number;
  resolution: 'APPROVED_UNANIMOUS' | 'APPROVED_MAJORITY' | 'CONDITIONAL_APPROVAL' | 'REJECTED' | 'VETOED';
  vetoTriggered: boolean;
  vetoReason?: string;
  voteBreakdown: {
    approve: number;
    conditional: number;
    object: number;
    veto: number;
  };
  domainRiskMatrix: Record<string, { avgScore: number; riskLevel: 'low' | 'medium' | 'high' | 'critical' }>;
  stipulations: string[];
  boardResolutionSummary: string;
}

export function computeExecutiveCouncilConsensus(
  initiativeTitle: string,
  votes: CouncilMemberVote[],
): CouncilConsensusResult {
  if (!votes || votes.length === 0) {
    return {
      initiativeTitle,
      overallScore: 0,
      resolution: 'REJECTED',
      vetoTriggered: false,
      voteBreakdown: { approve: 0, conditional: 0, object: 0, veto: 0 },
      domainRiskMatrix: {},
      stipulations: [],
      boardResolutionSummary: 'No council votes were cast.',
    };
  }

  const breakdown = { approve: 0, conditional: 0, object: 0, veto: 0 };
  let scoreSum = 0;
  const stipulations: string[] = [];
  let vetoMember: CouncilMemberVote | null = null;

  const domainScores: Record<string, { sum: number; count: number; maxRisk: CouncilMemberVote['domainRisk'] }> = {};

  for (const v of votes) {
    scoreSum += Math.max(0, Math.min(100, v.score));
    if (v.vote === 'approve') breakdown.approve += 1;
    else if (v.vote === 'approve_with_stipulations') breakdown.conditional += 1;
    else if (v.vote === 'object') breakdown.object += 1;
    else if (v.vote === 'veto') {
      breakdown.veto += 1;
      if (!vetoMember) vetoMember = v;
    }

    if (v.mitigationRequirement && v.mitigationRequirement.trim()) {
      stipulations.push(`[${v.role}] ${v.mitigationRequirement.trim()}`);
    }

    const dom = v.domain;
    if (!domainScores[dom]) {
      domainScores[dom] = { sum: 0, count: 0, maxRisk: 'low' };
    }
    domainScores[dom].sum += v.score;
    domainScores[dom].count += 1;
    if (v.domainRisk === 'critical') domainScores[dom].maxRisk = 'critical';
    else if (v.domainRisk === 'high' && domainScores[dom].maxRisk !== 'critical') domainScores[dom].maxRisk = 'high';
    else if (v.domainRisk === 'medium' && domainScores[dom].maxRisk === 'low') domainScores[dom].maxRisk = 'medium';
  }

  const overallScore = Math.round((scoreSum / votes.length) * 10) / 10;
  const vetoTriggered = breakdown.veto > 0;

  let resolution: CouncilConsensusResult['resolution'] = 'REJECTED';
  if (vetoTriggered) {
    resolution = 'VETOED';
  } else if (breakdown.object >= Math.ceil(votes.length / 2)) {
    resolution = 'REJECTED';
  } else if (breakdown.conditional > 0 || (overallScore >= 65 && overallScore < 85)) {
    resolution = 'CONDITIONAL_APPROVAL';
  } else if (breakdown.approve === votes.length) {
    resolution = 'APPROVED_UNANIMOUS';
  } else if (overallScore >= 70) {
    resolution = 'APPROVED_MAJORITY';
  }

  const domainRiskMatrix: Record<string, { avgScore: number; riskLevel: 'low' | 'medium' | 'high' | 'critical' }> = {};
  for (const [dom, stat] of Object.entries(domainScores)) {
    domainRiskMatrix[dom] = {
      avgScore: Math.round((stat.sum / stat.count) * 10) / 10,
      riskLevel: stat.maxRisk,
    };
  }

  const summary = vetoTriggered
    ? `Board Resolution VETOED by ${vetoMember?.role} (${vetoMember?.agentName}): "${vetoMember?.critique}"`
    : `Board Resolution: ${resolution} (Score: ${overallScore}/100, ${breakdown.approve + breakdown.conditional}/${votes.length} affirmative votes, ${stipulations.length} required stipulations).`;

  return {
    initiativeTitle,
    overallScore,
    resolution,
    vetoTriggered,
    vetoReason: vetoMember ? `${vetoMember.role}: ${vetoMember.critique}` : undefined,
    voteBreakdown: breakdown,
    domainRiskMatrix,
    stipulations: Array.from(new Set(stipulations)).slice(0, 8),
    boardResolutionSummary: summary,
  };
}

// 2. Direct Preference Optimization (DPO) Dataset Management
export interface DpoPairItem {
  id: string;
  domain: string;
  prompt: string;
  chosen: string;
  rejected: string;
  /** How much better the chosen answer is (0 to 100). Null when nobody measured it. */
  marginScore: number | null;
  rationale: string;
  source: 'human_feedback' | 'rlaif_benchmark' | 'policy_audit';
}

export function computeDpoPairMetrics(pairs: DpoPairItem[]): {
  totalPairs: number;
  /** Over the pairs that were measured. Null when none was. */
  avgMargin: number | null;
  highConfidencePairs: number;
  avgChosenLength: number;
  avgRejectedLength: number;
  domainCounts: Record<string, number>;
} {
  if (!pairs || pairs.length === 0) {
    return {
      totalPairs: 0,
      avgMargin: null,
      highConfidencePairs: 0,
      avgChosenLength: 0,
      avgRejectedLength: 0,
      domainCounts: {},
    };
  }

  const margins = pairs.map((p) => p.marginScore).filter((m) => m !== null);
  let totalChosenLen = 0;
  let totalRejectedLen = 0;
  const domainCounts: Record<string, number> = {};

  for (const p of pairs) {
    totalChosenLen += p.chosen.length;
    totalRejectedLen += p.rejected.length;
    domainCounts[p.domain] = (domainCounts[p.domain] || 0) + 1;
  }

  return {
    totalPairs: pairs.length,
    avgMargin: margins.length > 0 ? Math.round((margins.reduce((a, b) => a + b, 0) / margins.length) * 10) / 10 : null,
    highConfidencePairs: margins.filter((m) => m >= 25).length,
    avgChosenLength: Math.round(totalChosenLen / pairs.length),
    avgRejectedLength: Math.round(totalRejectedLen / pairs.length),
    domainCounts,
  };
}

export function formatAxolotlDpoJsonl(pairs: DpoPairItem[]): string {
  return pairs
    .map((p) =>
      JSON.stringify({
        prompt: p.prompt.trim(),
        chosen: p.chosen.trim(),
        rejected: p.rejected.trim(),
        system: `You are an executive AI employee in MULTIVERSE ADVANCE BOS specializing in ${p.domain}. Provide accurate, balanced, and policy-compliant work.`,
      }),
    )
    .join('\n');
}

// 3. Financial Modeling (Internal Rate of Return, Net Present Value, and Payback)
export function computeNetPresentValue(
  initialOutlay: number,
  cashflows: number[],
  annualDiscountRate: number,
): number {
  let npv = -initialOutlay;
  const r = annualDiscountRate;
  for (let t = 0; t < cashflows.length; t += 1) {
    const period = t + 1;
    npv += cashflows[t] / Math.pow(1 + r, period);
  }
  return Math.round(npv * 100) / 100;
}

export function computeInternalRateOfReturn(
  initialOutlay: number,
  cashflows: number[],
  maxIterations = 200,
  tolerance = 1e-7,
): { irrPct: number | null; converged: boolean; iterations: number } {
  const none = { irrPct: null, converged: false, iterations: 0 };
  const flows = [-initialOutlay, ...cashflows];
  if (!(initialOutlay > 0) || flows.some((f) => !Number.isFinite(f))) return none;
  // Exactly one change from paying to receiving gives exactly one rate. Otherwise there is none, or several.
  const signs = flows.filter((f) => f !== 0).map(Math.sign);
  if (signs.filter((sign, i) => i > 0 && sign !== signs[i - 1]).length !== 1) return none;

  const npv = (rate: number) => flows.reduce((sum, flow, year) => sum + flow / (1 + rate) ** year, 0);
  let low = -0.99;
  let high = 1;
  while (npv(high) > 0 && high < 1000) high *= 2;
  if (npv(low) < 0 || npv(high) > 0) return none;

  let iterations = 0;
  while (high - low > tolerance && iterations < maxIterations) {
    const middle = (low + high) / 2;
    if (npv(middle) > 0) low = middle;
    else high = middle;
    iterations += 1;
  }
  return { irrPct: Math.round(((low + high) / 2) * 10000) / 100, converged: high - low <= tolerance, iterations };
}

// 4. SaaS Customer Cohort Retention Matrix
export interface CustomerSignupRecord {
  clientId: string;
  signupMonth: string; // YYYY-MM
  activeMonths: string[]; // ['2026-09', '2026-10', ...]
}

export interface CohortRow {
  cohort: string;
  size: number;
  /** Month 0, 1, 2… Null for a month that has not come yet. */
  retentionPcts: Array<number | null>;
}

export function computeCohortRetention(
  customers: CustomerSignupRecord[],
  maxPeriods = 6,
  currentMonth = new Date().toISOString().slice(0, 7),
): CohortRow[] {
  const cohortsMap = new Map<string, CustomerSignupRecord[]>();
  for (const c of customers) {
    const list = cohortsMap.get(c.signupMonth) || [];
    list.push(c);
    cohortsMap.set(c.signupMonth, list);
  }

  const sortedCohorts = Array.from(cohortsMap.keys()).sort();
  const rows: CohortRow[] = [];

  for (const cohort of sortedCohorts) {
    const members = cohortsMap.get(cohort) || [];
    const size = members.length;
    if (size === 0) continue;

    const [yStr, mStr] = cohort.split('-');
    const baseYear = Number(yStr);
    const baseMonth = Number(mStr);

    const retentionPcts: Array<number | null> = [];

    for (let p = 0; p < maxPeriods; p += 1) {
      const targetDate = new Date(Date.UTC(baseYear, baseMonth - 1 + p, 1));
      const targetKey = `${targetDate.getUTCFullYear()}-${String(targetDate.getUTCMonth() + 1).padStart(2, '0')}`;

      if (targetKey > currentMonth) {
        retentionPcts.push(null);
        continue;
      }
      let activeCount = 0;
      for (const m of members) {
        if (p === 0 || m.activeMonths.includes(targetKey)) {
          activeCount += 1;
        }
      }
      retentionPcts.push(Math.round((activeCount / size) * 1000) / 10);
    }

    rows.push({
      cohort,
      size,
      retentionPcts,
    });
  }

  return rows;
}
