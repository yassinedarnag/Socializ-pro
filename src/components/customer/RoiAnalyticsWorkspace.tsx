import React, { useMemo, useState } from 'react';
import {
  Calculator,
  Copy,
  Download,
  FileText,
  Link2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  buildCampaignTimeSeries,
  buildMonthlyRoiMarkdownReport,
  buildProfitCoachRecommendations,
  computeBreakEvenMetrics,
  type CampaignMetricLike,
  type ProfitCoachRecommendation,
  type RoiAggregateLike,
} from '../../utils/customerAnalyticsEngine.ts';
import { buildCsv } from '../../utils/importExport.ts';
import type { UtmBuildResult } from '../../utils/marketingGrowthKit.ts';

interface RoiAnalyticsWorkspaceProps {
  workspaceId: string;
  brandName: string;
  campaigns: CampaignMetricLike[];
  roi: RoiAggregateLike;
  apiCall: (url: string, init?: RequestInit) => Promise<any>;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onRefresh: () => Promise<void>;
  onCopy: (text: string) => Promise<void>;
}

const fmtMoney = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(
    Number.isFinite(n) ? n : 0,
  );

export function RoiAnalyticsWorkspace({
  workspaceId,
  brandName,
  campaigns,
  roi,
  apiCall,
  notify,
  onRefresh,
  onCopy,
}: RoiAnalyticsWorkspaceProps) {
  const [busy, setBusy] = useState(false);

  // Campaign logger form
  const [cmpPlatform, setCmpPlatform] = useState('Instagram');
  const [cmpName, setCmpName] = useState('');
  const [cmpPeriod, setCmpPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [cmpSpend, setCmpSpend] = useState('');
  const [cmpImpressions, setCmpImpressions] = useState('');
  const [cmpClicks, setCmpClicks] = useState('');
  const [cmpLeads, setCmpLeads] = useState('');
  const [cmpConversions, setCmpConversions] = useState('');
  const [cmpRevenue, setCmpRevenue] = useState('');

  // Break-even ROAS calculator
  const [aov, setAov] = useState(180);
  const [marginPct, setMarginPct] = useState(55);
  const [closeRatePct, setCloseRatePct] = useState(20);
  const [targetProfit, setTargetProfit] = useState(5000);

  // AI Profit Coach state
  const [coachQuestion, setCoachQuestion] = useState('');
  const [coachSummary, setCoachSummary] = useState('');
  const [coachSource, setCoachSource] = useState<'ai' | 'blueprint' | null>(null);
  const [coachRecs, setCoachRecs] = useState<ProfitCoachRecommendation[] | null>(null);

  // UTM builder
  const [utmBaseUrl, setUtmBaseUrl] = useState('');
  const [utmCampaign, setUtmCampaign] = useState('');
  const [utmContent, setUtmContent] = useState('');
  const [utmLinks, setUtmLinks] = useState<UtmBuildResult[]>([]);

  const series = useMemo(() => buildCampaignTimeSeries(campaigns), [campaigns]);
  const breakEven = useMemo(
    () =>
      computeBreakEvenMetrics({
        avgOrderValueUsd: aov,
        grossMarginPct: marginPct,
        targetMonthlyProfitUsd: targetProfit,
        closeRatePct,
      }),
    [aov, marginPct, targetProfit, closeRatePct],
  );
  const deterministicRecs = useMemo(
    () => buildProfitCoachRecommendations(campaigns, roi),
    [campaigns, roi],
  );
  const activeRecs = coachRecs ?? deterministicRecs;

  const handleLogCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmpName.trim()) return;
    setBusy(true);
    try {
      await apiCall('/api/customer/roi', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          platform: cmpPlatform,
          campaignName: cmpName.trim(),
          periodYm: cmpPeriod,
          adSpendUsd: Number(cmpSpend || 0),
          impressions: Number(cmpImpressions || 0),
          clicks: Number(cmpClicks || 0),
          leads: Number(cmpLeads || 0),
          conversions: Number(cmpConversions || 0),
          revenueUsd: Number(cmpRevenue || 0),
        }),
      });
      setCmpName('');
      setCmpSpend('');
      setCmpImpressions('');
      setCmpClicks('');
      setCmpLeads('');
      setCmpConversions('');
      setCmpRevenue('');
      setCoachRecs(null);
      notify('Campaign ROI recorded.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not log campaign.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCampaign = async (id: string) => {
    setBusy(true);
    try {
      await apiCall(`/api/customer/roi/${id}?workspaceId=${encodeURIComponent(workspaceId)}`, {
        method: 'DELETE',
      });
      setCoachRecs(null);
      notify('Campaign entry removed.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not remove campaign entry.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRunProfitCoach = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/roi/ai-coach', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          question: coachQuestion.trim() || undefined,
        }),
      });
      setCoachSummary(String(res.summary || ''));
      setCoachRecs(Array.isArray(res.recommendations) ? res.recommendations : deterministicRecs);
      setCoachSource(res.source === 'ai' ? 'ai' : 'blueprint');
      notify(
        res.source === 'ai'
          ? 'Profit Coach analyzed your real campaign data via live AI.'
          : 'Profit Coach generated deterministic recommendations (0 AI credits charged).',
        'success',
      );
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Profit Coach failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleBuildUtm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!utmBaseUrl.trim() || !utmCampaign.trim()) return;
    setBusy(true);
    try {
      const res = await apiCall('/api/customer/utm-link', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId,
          baseUrl: utmBaseUrl.trim(),
          campaignName: utmCampaign.trim(),
          contentLabel: utmContent.trim() || undefined,
        }),
      });
      setUtmLinks(res.links ?? []);
      notify('Generated 6 tracking links ready to share.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not build tracking links.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildCsv(
      ['periodYm', 'platform', 'campaignName', 'adSpendUsd', 'impressions', 'clicks', 'leads', 'conversions', 'revenueUsd', 'netProfitUsd'],
      campaigns.map((c) => [
        c.periodYm,
        c.platform,
        c.campaignName,
        c.adSpendUsd,
        c.impressions,
        c.clicks,
        c.leads,
        c.conversions,
        c.revenueUsd,
        c.revenueUsd - c.adSpendUsd,
      ]),
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(brandName || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-roi.csv`;
    a.click();
    URL.revokeObjectURL(url);
    notify('ROI CSV exported.', 'success');
  };

  const handleExportMarkdown = () => {
    const md = buildMonthlyRoiMarkdownReport({
      businessName: brandName || 'Your Brand',
      generatedAtIso: new Date().toISOString(),
      roi,
      campaigns,
      recommendations: activeRecs,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(brandName || 'brand').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-roi-report.md`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Executive ROI report (.md) downloaded.', 'success');
  };

  const cardCls = 'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-5';
  const inputCls =
    'w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-500';
  const primaryBtnCls =
    'inline-flex items-center justify-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap cursor-pointer';
  const secondaryBtnCls =
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap cursor-pointer disabled:opacity-50';

  const maxPeriodVal = Math.max(1, ...series.points.map((p) => Math.max(p.spendUsd, p.revenueUsd)));

  return (
    <div className="space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Campaigns &amp; ROI Profit Center</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Track real ad spend vs attributed revenue. Automated Ads API sync activates once platform tokens are configured.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleExportCsv} className={secondaryBtnCls}>
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button type="button" onClick={handleExportMarkdown} className={secondaryBtnCls}>
            <FileText className="h-3.5 w-3.5" />
            Download Report (.md)
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={cardCls}>
          <div className="text-xs text-slate-500">Total ad spend</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{fmtMoney(roi.totalSpendUsd)}</div>
        </div>
        <div className={cardCls}>
          <div className="text-xs text-slate-500">Attributed revenue</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{fmtMoney(roi.totalRevenueUsd)}</div>
        </div>
        <div className={cardCls}>
          <div className="text-xs text-slate-500">Net profit / ROAS</div>
          <div className={`mt-1 font-mono text-2xl font-bold tabular-nums ${roi.netProfitUsd < 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
            {fmtMoney(roi.netProfitUsd)}
          </div>
          <div className="text-xs text-slate-500">{roi.roas !== null ? `${roi.roas}x ROAS` : 'No spend logged yet'}</div>
        </div>
        <div className={cardCls}>
          <div className="text-xs text-slate-500">Cost per lead / sale</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{roi.cplUsd !== null ? `$${roi.cplUsd}` : '—'}</div>
          <div className="text-xs text-slate-500">{roi.cpaUsd !== null ? `$${roi.cpaUsd} CPA` : `${roi.totalConversions} conversions`}</div>
        </div>
      </div>

      {/* Trends + Break-Even ROAS Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className={`${cardCls} lg:col-span-7 space-y-4`}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold">Monthly Spend vs Revenue Trend</h2>
            <span className="text-xs text-slate-500 font-mono tabular-nums">{series.points.length} period(s)</span>
          </div>
          {series.points.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No period data yet. Log a campaign below or convert a won lead in Leads Inbox.
            </div>
          ) : (
            <div className="space-y-3">
              {!series.hasTrendHistory && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  Single period recorded so far — add entries in another month (YYYY-MM) to compare trend direction.
                </p>
              )}
              <div className="flex items-end gap-4 h-44 pt-4 px-2 border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
                {series.points.map((pt) => {
                  const spendH = Math.max(4, Math.round((pt.spendUsd / maxPeriodVal) * 100));
                  const revH = Math.max(4, Math.round((pt.revenueUsd / maxPeriodVal) * 100));
                  return (
                    <div key={pt.periodYm} className="flex flex-col items-center gap-1.5 min-w-[76px]">
                      <div className="flex items-end gap-1.5 h-32">
                        <div
                          title={`Spend: ${fmtMoney(pt.spendUsd)}`}
                          className="w-6 rounded-t-md bg-slate-400 dark:bg-slate-600 transition-all"
                          style={{ height: `${pt.spendUsd > 0 ? spendH : 2}%` }}
                        />
                        <div
                          title={`Revenue: ${fmtMoney(pt.revenueUsd)}`}
                          className={`w-6 rounded-t-md transition-all ${pt.netProfitUsd >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`}
                          style={{ height: `${pt.revenueUsd > 0 ? revH : 2}%` }}
                        />
                      </div>
                      <span className="font-mono text-[11px] text-slate-500">{pt.periodYm}</span>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-slate-400 dark:bg-slate-600" /> Ad Spend
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Revenue (profitable)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Revenue (below spend)
                </span>
              </div>
            </div>
          )}
        </div>

        <div className={`${cardCls} lg:col-span-5 space-y-4`}>
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-orange-500" />
            <h2 className="font-display text-base font-semibold">Break-Even ROAS Calculator</h2>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-slate-500 mb-1">Avg order value ($)</label>
              <input type="number" min={1} value={aov} onChange={(e) => setAov(Number(e.target.value) || 0)} className={inputCls} />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Gross margin (%)</label>
              <input type="number" min={1} max={100} value={marginPct} onChange={(e) => setMarginPct(Number(e.target.value) || 1)} className={inputCls} />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Lead close rate (%)</label>
              <input type="number" min={0.5} max={100} step="0.5" value={closeRatePct} onChange={(e) => setCloseRatePct(Number(e.target.value) || 1)} className={inputCls} />
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Monthly profit goal ($)</label>
              <input type="number" min={0} value={targetProfit} onChange={(e) => setTargetProfit(Number(e.target.value) || 0)} className={inputCls} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-2.5">
              <div className="text-slate-500">Break-even ROAS</div>
              <div className="font-mono text-base font-bold tabular-nums text-orange-500">
                {breakEven.breakEvenRoas !== null ? `${breakEven.breakEvenRoas}x` : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-2.5">
              <div className="text-slate-500">Max CPA / CPL</div>
              <div className="font-mono text-base font-bold tabular-nums">
                ${breakEven.maxAllowableCpaUsd} / ${breakEven.maxAllowableCplUsd}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 p-2.5 col-span-2 flex justify-between items-center">
              <span className="text-slate-500">Volume needed for {fmtMoney(targetProfit)} profit</span>
              <span className="font-mono font-bold tabular-nums">
                {breakEven.salesNeededForTarget ?? '—'} sales · {breakEven.leadsNeededForTarget ?? '—'} leads
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* AI Profit Coach */}
      <div className={`${cardCls} space-y-4`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-orange-500" />
            <h2 className="font-display text-base font-semibold">AI Profit Coach</h2>
            {coachSource && (
              <span className="text-[11px] font-mono text-slate-500">
                ({coachSource === 'ai' ? 'live AI' : 'rule engine · 0 credits'})
              </span>
            )}
          </div>
        </div>
        <form onSubmit={handleRunProfitCoach} className="flex flex-col sm:flex-row gap-2.5">
          <input
            value={coachQuestion}
            onChange={(e) => setCoachQuestion(e.target.value)}
            placeholder="Ask about your real campaigns (e.g. Which channel should I pause or scale?)"
            className={inputCls}
          />
          <button type="submit" disabled={busy} className={primaryBtnCls}>
            <Sparkles className="h-3.5 w-3.5" />
            {busy ? 'Analyzing…' : 'Analyze My Profit'}
          </button>
        </form>
        {coachSummary && (
          <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap rounded-lg bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
            {coachSummary}
          </p>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {activeRecs.map((rec) => (
            <div
              key={rec.id}
              className={`rounded-lg border p-3.5 text-xs space-y-1 ${
                rec.severity === 'warning'
                  ? 'border-amber-500/40 bg-amber-500/5'
                  : rec.severity === 'positive'
                    ? 'border-emerald-500/40 bg-emerald-500/5'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-white">{rec.title}</span>
                {rec.metric && <span className="font-mono tabular-nums text-slate-500">{rec.metric}</span>}
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{rec.detail}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Log Campaign Form */}
      <form onSubmit={handleLogCampaign} className={`${cardCls} space-y-4`}>
        <h2 className="font-display text-base font-semibold">Log campaign results</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Month</label>
            <input type="month" value={cmpPeriod} onChange={(e) => setCmpPeriod(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Channel</label>
            <select value={cmpPlatform} onChange={(e) => setCmpPlatform(e.target.value)} className={inputCls}>
              <option>Instagram</option>
              <option>TikTok</option>
              <option>LinkedIn</option>
              <option>Facebook</option>
              <option>YouTube</option>
              <option>Google Ads</option>
              <option>Direct</option>
            </select>
          </div>
          <div className="col-span-2 sm:col-span-2">
            <label className="block text-xs text-slate-500 mb-1">Campaign name</label>
            <input value={cmpName} onChange={(e) => setCmpName(e.target.value)} required placeholder="Winter Launch" className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Ad spend ($)</label>
            <input type="number" min={0} step="0.01" value={cmpSpend} onChange={(e) => setCmpSpend(e.target.value)} placeholder="300" className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Revenue ($)</label>
            <input type="number" min={0} step="0.01" value={cmpRevenue} onChange={(e) => setCmpRevenue(e.target.value)} placeholder="1200" className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Impressions</label>
            <input type="number" min={0} value={cmpImpressions} onChange={(e) => setCmpImpressions(e.target.value)} placeholder="15000" className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Clicks</label>
            <input type="number" min={0} value={cmpClicks} onChange={(e) => setCmpClicks(e.target.value)} placeholder="520" className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Leads</label>
            <input type="number" min={0} value={cmpLeads} onChange={(e) => setCmpLeads(e.target.value)} placeholder="24" className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Sales</label>
            <input type="number" min={0} value={cmpConversions} onChange={(e) => setCmpConversions(e.target.value)} placeholder="6" className={inputCls} />
          </div>
        </div>
        <button type="submit" disabled={busy} className={primaryBtnCls}>
          <Plus className="h-4 w-4" />
          Save Campaign Metrics
        </button>
      </form>

      {/* Channel Profit Comparison */}
      {roi.byPlatform.length > 0 && (
        <div className={`${cardCls} space-y-3`}>
          <h2 className="font-display text-base font-semibold">Profit by channel</h2>
          <div className="space-y-3">
            {roi.byPlatform.map((bp) => {
              const maxVal = Math.max(1, ...roi.byPlatform.map((x) => Math.max(x.revenueUsd, x.spendUsd)));
              return (
                <div key={bp.platform} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">{bp.platform}</span>
                    <span className="font-mono tabular-nums text-slate-500">
                      Spend {fmtMoney(bp.spendUsd)} · Rev {fmtMoney(bp.revenueUsd)} · ROAS {bp.roas !== null ? `${bp.roas}x` : '—'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full bg-slate-400 dark:bg-slate-500" style={{ width: `${(bp.spendUsd / maxVal) * 100}%` }} />
                    </div>
                    <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div className={`h-full ${bp.netProfitUsd >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} style={{ width: `${(bp.revenueUsd / maxVal) * 100}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Campaigns Table */}
      <div className={`${cardCls} overflow-x-auto p-0`}>
        {campaigns.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No campaigns logged yet.
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <tr>
                <th className="py-3 px-4 font-medium">Month</th>
                <th className="py-3 px-4 font-medium">Campaign</th>
                <th className="py-3 px-4 font-medium">Channel</th>
                <th className="py-3 px-4 font-medium text-right">Spend</th>
                <th className="py-3 px-4 font-medium text-right">Leads</th>
                <th className="py-3 px-4 font-medium text-right">Revenue</th>
                <th className="py-3 px-4 font-medium text-right">Profit</th>
                <th className="py-3 px-4 font-medium text-right">Remove</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {campaigns.map((c) => {
                const profit = c.revenueUsd - c.adSpendUsd;
                return (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500">{c.periodYm}</td>
                    <td className="py-3 px-4 font-medium">{c.campaignName}</td>
                    <td className="py-3 px-4">{c.platform}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{fmtMoney(c.adSpendUsd)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{c.leads}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{fmtMoney(c.revenueUsd)}</td>
                    <td className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${profit < 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {fmtMoney(profit)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        aria-label={`Delete ${c.campaignName}`}
                        onClick={() => void handleDeleteCampaign(c.id)}
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* UTM Tracking Link Builder */}
      <form onSubmit={handleBuildUtm} className={`${cardCls} space-y-4`}>
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-orange-500" />
          <h2 className="font-display text-base font-semibold">UTM tracking link builder</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Landing page URL</label>
            <input required value={utmBaseUrl} onChange={(e) => setUtmBaseUrl(e.target.value)} placeholder="https://yourbrand.com/offer" className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Campaign name</label>
            <input required value={utmCampaign} onChange={(e) => setUtmCampaign(e.target.value)} placeholder="winter-launch" className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Variant label (optional)</label>
            <input value={utmContent} onChange={(e) => setUtmContent(e.target.value)} placeholder="hook-a" className={inputCls} />
          </div>
        </div>
        <button type="submit" disabled={busy} className={secondaryBtnCls}>
          <Link2 className="h-4 w-4" />
          Generate 6 Channel Links
        </button>
        {utmLinks.length > 0 && (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border-t border-slate-200 dark:border-slate-800 pt-2">
            {utmLinks.map((lk) => (
              <div key={lk.source} className="py-2 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-medium">{lk.channel}</div>
                  <div className="font-mono text-slate-500 truncate">{lk.url}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void onCopy(lk.url)}
                  className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400 hover:underline shrink-0 cursor-pointer"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </button>
              </div>
            ))}
          </div>
        )}
      </form>
    </div>
  );
}
