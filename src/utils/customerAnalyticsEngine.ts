export interface CampaignMetricLike {
  id: string;
  platform: string;
  campaignName: string;
  periodYm: string;
  adSpendUsd: number;
  impressions: number;
  clicks: number;
  leads: number;
  conversions: number;
  revenueUsd: number;
}

export interface PeriodTimeSeriesPoint {
  periodYm: string;
  spendUsd: number;
  revenueUsd: number;
  netProfitUsd: number;
  leads: number;
  conversions: number;
  roas: number | null;
}

export interface BreakEvenInput {
  avgOrderValueUsd: number;
  grossMarginPct: number;
  targetMonthlyProfitUsd: number;
  closeRatePct: number;
}

export interface BreakEvenMetrics {
  grossProfitPerSaleUsd: number;
  breakEvenRoas: number | null;
  maxAllowableCpaUsd: number;
  maxAllowableCplUsd: number;
  salesNeededForTarget: number | null;
  leadsNeededForTarget: number | null;
}

export interface ProfitCoachRecommendation {
  id: string;
  severity: 'positive' | 'warning' | 'action' | 'info';
  title: string;
  detail: string;
  metric?: string;
}

export interface RoiAggregateLike {
  totalSpendUsd: number;
  totalRevenueUsd: number;
  netProfitUsd: number;
  totalLeads: number;
  totalConversions: number;
  roas: number | null;
  roiPct: number | null;
  cplUsd: number | null;
  cpaUsd: number | null;
  byPlatform: Array<{
    platform: string;
    spendUsd: number;
    revenueUsd: number;
    netProfitUsd: number;
    leads: number;
    roas: number | null;
  }>;
}

const round2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;

export function buildCampaignTimeSeries(campaigns: CampaignMetricLike[]): {
  points: PeriodTimeSeriesPoint[];
  hasTrendHistory: boolean;
} {
  const bucket = new Map<
    string,
    { spendUsd: number; revenueUsd: number; leads: number; conversions: number }
  >();

  for (const row of campaigns) {
    const key = /^\d{4}-\d{2}$/.test(String(row.periodYm || '').trim())
      ? String(row.periodYm).trim()
      : 'unknown';
    const prev = bucket.get(key) ?? { spendUsd: 0, revenueUsd: 0, leads: 0, conversions: 0 };
    prev.spendUsd += Number(row.adSpendUsd || 0);
    prev.revenueUsd += Number(row.revenueUsd || 0);
    prev.leads += Number(row.leads || 0);
    prev.conversions += Number(row.conversions || 0);
    bucket.set(key, prev);
  }

  const points: PeriodTimeSeriesPoint[] = [...bucket.entries()]
    .filter(([k]) => k !== 'unknown')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([periodYm, v]) => {
      const spendUsd = round2(v.spendUsd);
      const revenueUsd = round2(v.revenueUsd);
      return {
        periodYm,
        spendUsd,
        revenueUsd,
        netProfitUsd: round2(revenueUsd - spendUsd),
        leads: Math.round(v.leads),
        conversions: Math.round(v.conversions),
        roas: spendUsd > 0 ? round2(revenueUsd / spendUsd) : null,
      };
    });

  return {
    points,
    hasTrendHistory: points.length >= 2,
  };
}

export function computeBreakEvenMetrics(input: BreakEvenInput): BreakEvenMetrics {
  const aov = Math.max(0, Number.isFinite(input.avgOrderValueUsd) ? input.avgOrderValueUsd : 0);
  const marginPct = Math.min(100, Math.max(1, Number.isFinite(input.grossMarginPct) ? input.grossMarginPct : 1));
  const targetProfit = Math.max(0, Number.isFinite(input.targetMonthlyProfitUsd) ? input.targetMonthlyProfitUsd : 0);
  const closeRatePct = Math.min(100, Math.max(0.5, Number.isFinite(input.closeRatePct) ? input.closeRatePct : 10));

  const marginRatio = marginPct / 100;
  const closeRatio = closeRatePct / 100;
  const grossProfitPerSaleUsd = round2(aov * marginRatio);
  const breakEvenRoas = aov > 0 ? round2(1 / marginRatio) : null;
  const maxAllowableCpaUsd = grossProfitPerSaleUsd;
  const maxAllowableCplUsd = round2(grossProfitPerSaleUsd * closeRatio);
  const salesNeededForTarget =
    grossProfitPerSaleUsd > 0 && targetProfit > 0 ? Math.ceil(targetProfit / grossProfitPerSaleUsd) : null;
  const leadsNeededForTarget =
    salesNeededForTarget !== null ? Math.ceil(salesNeededForTarget / closeRatio) : null;

  return {
    grossProfitPerSaleUsd,
    breakEvenRoas,
    maxAllowableCpaUsd,
    maxAllowableCplUsd,
    salesNeededForTarget,
    leadsNeededForTarget,
  };
}

export function buildProfitCoachRecommendations(
  campaigns: CampaignMetricLike[],
  roi: RoiAggregateLike,
): ProfitCoachRecommendation[] {
  const recs: ProfitCoachRecommendation[] = [];

  if (campaigns.length === 0) {
    recs.push({
      id: 'no-data',
      severity: 'info',
      title: 'Log your first campaign or close a won lead',
      detail: 'Once spend or revenue rows are recorded, the Profit Coach compares channel ROAS, CPL, and margin leaks strictly from your real data.',
    });
    return recs;
  }

  const losers = roi.byPlatform.filter((p) => p.spendUsd > 0 && p.netProfitUsd < 0);
  if (losers.length > 0) {
    const worst = [...losers].sort((a, b) => a.netProfitUsd - b.netProfitUsd)[0];
    recs.push({
      id: `cut-${worst.platform}`,
      severity: 'warning',
      title: `Audit negative return on ${worst.platform}`,
      detail: `${worst.platform} spent $${round2(worst.spendUsd).toLocaleString()} and generated $${round2(worst.revenueUsd).toLocaleString()} (net $${round2(worst.netProfitUsd).toLocaleString()}). Test a sharper offer hook or pause underperforming ad sets.`,
      metric: worst.roas !== null ? `${worst.roas}x ROAS` : 'Negative net',
    });
  }

  const winners = roi.byPlatform.filter((p) => p.netProfitUsd > 0 && (p.roas === null || p.roas >= 2));
  if (winners.length > 0) {
    const best = [...winners].sort((a, b) => b.netProfitUsd - a.netProfitUsd)[0];
    recs.push({
      id: `scale-${best.platform}`,
      severity: 'positive',
      title: `Double down on ${best.platform}`,
      detail: `${best.platform} delivered $${round2(best.netProfitUsd).toLocaleString()} net profit after ad spend. Repurpose top-performing organic angles here before expanding to new channels.`,
      metric: best.roas !== null ? `${best.roas}x ROAS` : `$${round2(best.revenueUsd).toLocaleString()} org.`,
    });
  }

  const zeroLeadSpend = campaigns.filter((c) => c.adSpendUsd >= 50 && c.leads === 0 && c.revenueUsd === 0);
  if (zeroLeadSpend.length > 0) {
    recs.push({
      id: 'zero-lead-spend',
      severity: 'action',
      title: `${zeroLeadSpend.length} paid campaign(s) recorded zero leads`,
      detail: `Review landing page conversion and UTM tracking on "${zeroLeadSpend[0].campaignName}" before increasing daily budget.`,
    });
  }

  if (roi.totalLeads > 0 && roi.totalConversions === 0) {
    recs.push({
      id: 'lead-followup',
      severity: 'action',
      title: 'Convert existing leads before buying more traffic',
      detail: `You have ${roi.totalLeads} tracked lead(s) and 0 logged conversions. Use the Leads Inbox AI follow-up drafter to close open conversations first.`,
    });
  }

  if (recs.length === 0) {
    recs.push({
      id: 'steady',
      severity: 'info',
      title: 'Keep logging monthly periods for trend clarity',
      detail: 'Add campaign entries across multiple months to unlock period-over-period ROAS trends and margin tracking.',
    });
  }

  return recs.slice(0, 4);
}

export function buildMonthlyRoiMarkdownReport(input: {
  businessName: string;
  generatedAtIso: string;
  roi: RoiAggregateLike;
  campaigns: CampaignMetricLike[];
  recommendations: ProfitCoachRecommendation[];
}): string {
  const lines: string[] = [
    `# Marketing ROI Report — ${input.businessName}`,
    `Generated: ${input.generatedAtIso.slice(0, 10)}`,
    '',
    '## Executive Summary',
    `- Total Ad Spend: $${round2(input.roi.totalSpendUsd).toLocaleString()}`,
    `- Attributed Revenue: $${round2(input.roi.totalRevenueUsd).toLocaleString()}`,
    `- Net Profit After Ads: $${round2(input.roi.netProfitUsd).toLocaleString()}`,
    `- Blended ROAS: ${input.roi.roas !== null ? `${input.roi.roas}x` : 'N/A (no spend logged)'}`,
    `- Cost Per Lead (CPL): ${input.roi.cplUsd !== null ? `$${input.roi.cplUsd}` : 'N/A'}`,
    `- Cost Per Acquisition (CPA): ${input.roi.cpaUsd !== null ? `$${input.roi.cpaUsd}` : 'N/A'}`,
    `- Total Leads / Conversions: ${input.roi.totalLeads} / ${input.roi.totalConversions}`,
    '',
    '## Channel Breakdown',
    '| Channel | Spend ($) | Revenue ($) | Net Profit ($) | Leads | ROAS |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
  ];

  if (input.roi.byPlatform.length === 0) {
    lines.push('| _No campaigns logged_ | 0 | 0 | 0 | 0 | — |');
  } else {
    for (const bp of input.roi.byPlatform) {
      lines.push(
        `| ${bp.platform} | ${round2(bp.spendUsd)} | ${round2(bp.revenueUsd)} | ${round2(bp.netProfitUsd)} | ${bp.leads} | ${bp.roas !== null ? `${bp.roas}x` : '—'} |`,
      );
    }
  }

  lines.push('', '## Actionable Profit Recommendations');
  for (const r of input.recommendations) {
    lines.push(`- **${r.title}**: ${r.detail}`);
  }

  lines.push('', '## Logged Campaigns');
  for (const c of input.campaigns) {
    const profit = round2(c.revenueUsd - c.adSpendUsd);
    lines.push(`- [${c.periodYm}] ${c.platform} — ${c.campaignName}: Spend $${round2(c.adSpendUsd)}, Revenue $${round2(c.revenueUsd)}, Profit $${profit}, Leads ${c.leads}, Sales ${c.conversions}`);
  }

  lines.push('', '_Note: Values reflect only user-entered and Won-lead attributed rows stored in PostgreSQL._');
  return lines.join('\n');
}
