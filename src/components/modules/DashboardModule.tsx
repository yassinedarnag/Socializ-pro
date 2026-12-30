import React, { useEffect, useMemo, useState } from 'react';
import {
  TrendingUp,
  Wallet,
  DollarSign,
  Users,
  Bot,
  CheckSquare,
  ArrowRight,
  ShieldAlert,
  Activity,
  Plus,
  Sparkles,
  FileText,
  Database,
  Brain,
  AlertTriangle,
  RefreshCw,
  Copy,
  Download,
} from 'lucide-react';
import {
  computeFinancialStatements,
  computeWorkforceTelemetry,
  formatCurrency,
} from '../../utils/bosMetrics.ts';
import { analyzeWorkspaceIntelligence } from '../../utils/intelligenceEngine.ts';
import { buildCumulativeDailySeries, buildDailyCountSeries } from '../../utils/timeSeriesHelpers.ts';
import { AgentAvatar, AccentDot } from '../MultiverseBranding.tsx';
import { Panel, StatusBadge, btnPrimaryCls, btnSecondaryCls, type ModuleProps } from './shared.tsx';

type PeriodKey = 'today' | '7d' | '30d' | '90d' | '12m' | 'custom';

function MiniSparkline({ points, stroke }: { points: number[]; stroke: string }) {
  if (points.length < 2) {
    return (
      <div className="h-7 mt-2 flex items-center text-[10px] font-mono text-slate-400 dark:text-slate-500">
        Insufficient history ({points.length} pt)
      </div>
    );
  }
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = Math.max(max - min, 1);
  const path = points
    .map((p, idx) => {
      const x = (idx / (points.length - 1)) * 100;
      const y = 26 - ((p - min) / range) * 20;
      return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox="0 0 100 30" className="w-full h-7 mt-2 overflow-visible" preserveAspectRatio="none">
      <path d={path} fill="none" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function DashboardModule({ data, onRefresh, apiCall, notify, onNavigate, onOpenApproval, onOpenKnowledgeRag, onOpenImport }: ModuleProps) {
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [customStart, setCustomStart] = useState('2026-12-01');
  const [customEnd, setCustomEnd] = useState('2026-12-31');
  const [briefing, setBriefing] = useState<{ text: string; provider: string; latencyMs: number } | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const [dbStatus, setDbStatus] = useState<{ ready: boolean; latencyMs?: number; pgVector?: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/ready')
      .then((r) => r.json().then((body) => ({ ok: r.ok, body })))
      .then(({ ok, body }) => {
        if (!active) return;
        setDbStatus({
          ready: ok && Boolean(body?.ready),
          latencyMs: typeof body?.latencyMs === 'number' ? body.latencyMs : undefined,
          pgVector: Boolean(body?.pgVectorEnabled),
        });
      })
      .catch(() => {
        if (active) setDbStatus({ ready: false });
      });
    return () => {
      active = false;
    };
  }, [data.activeWorkspaceId]);

  const intelligence = useMemo(
    () =>
      analyzeWorkspaceIntelligence({
        accounts: data.accounts,
        journalEntries: data.journalEntries,
        invoices: data.invoices,
        budgets: data.budgets,
        agents: data.agents,
        tasks: data.tasks,
        taskExecutions: data.taskExecutions,
        approvals: data.approvals,
        tickets: data.tickets,
        knowledgeItems: data.knowledgeItems,
        ragQueryLogs: data.ragQueryLogs,
        trainingExamples: data.trainingExamples,
        workflows: data.workflows,
      }),
    [
      data.accounts,
      data.journalEntries,
      data.invoices,
      data.budgets,
      data.agents,
      data.tasks,
      data.taskExecutions,
      data.approvals,
      data.tickets,
      data.knowledgeItems,
      data.ragQueryLogs,
      data.trainingExamples,
      data.workflows,
    ],
  );

  const generateBriefing = async () => {
    setBriefingLoading(true);
    try {
      const res = await apiCall('/api/intelligence/briefing', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
      });
      setBriefing({ text: res.briefing, provider: res.provider, latencyMs: res.latencyMs });
      notify('AI executive briefing generated from live records.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to generate AI briefing', 'error');
    } finally {
      setBriefingLoading(false);
    }
  };

  const filteredEntries = useMemo(() => {
    const now = Date.now();
    const dayMs = 86400000;
    return data.journalEntries.filter((e) => {
      const ts = new Date(e.entryDate).getTime();
      if (!Number.isFinite(ts)) return true;
      if (period === 'today') return e.entryDate === new Date().toISOString().slice(0, 10);
      if (period === '7d') return now - ts <= 7 * dayMs;
      if (period === '30d') return now - ts <= 30 * dayMs;
      if (period === '90d') return now - ts <= 90 * dayMs;
      if (period === '12m') return now - ts <= 365 * dayMs;
      if (period === 'custom') return e.entryDate >= customStart && e.entryDate <= customEnd;
      return true;
    });
  }, [data.journalEntries, period, customStart, customEnd]);

  const financials = useMemo(
    () => computeFinancialStatements(data.accounts, filteredEntries, data.invoices),
    [data.accounts, filteredEntries, data.invoices],
  );
  const telemetry = useMemo(
    () => computeWorkforceTelemetry(data.agents, data.taskExecutions),
    [data.agents, data.taskExecutions],
  );

  const completedTasks = data.tasks.filter((t) => t.status === 'completed').length;
  const activeClients = data.clients.filter((c) => c.status === 'active').length;
  const pendingApprovals = data.approvals.filter((a) => a.status === 'pending');

  // Build real cumulative ledger series by date
  const chartPoints = useMemo(() => {
    const sorted = [...filteredEntries].sort((a, b) => a.entryDate.localeCompare(b.entryDate));
    const revAccs = new Set(data.accounts.filter((a) => a.accountType === 'revenue').map((a) => a.code));
    const expAccs = new Set(data.accounts.filter((a) => a.accountType === 'expense').map((a) => a.code));
    let rev = 0;
    let exp = 0;
    const byDate = new Map<string, { date: string; rev: number; exp: number; net: number }>();
    for (const je of sorted) {
      if (revAccs.has(je.creditAccountCode)) rev += je.amountUsd;
      if (expAccs.has(je.debitAccountCode)) exp += je.amountUsd;
      byDate.set(je.entryDate, { date: je.entryDate, rev, exp, net: rev - exp });
    }
    return Array.from(byDate.values());
  }, [filteredEntries, data.accounts]);

  const kpis = [
    {
      label: 'Total Revenue',
      value: formatCurrency(financials.revenue),
      sub: `Source: Posted GL · ${period.toUpperCase()}`,
      border: 'border-orange-500/40',
      iconCls: 'bg-orange-500/15 text-orange-400',
      stroke: '#f97316',
      icon: TrendingUp,
      pts: chartPoints.map((c) => c.rev),
      target: 'finance' as const,
    },
    {
      label: 'Total Expenses',
      value: formatCurrency(financials.expenses),
      sub: `Source: Posted GL · ${period.toUpperCase()}`,
      border: 'border-purple-500/40',
      iconCls: 'bg-purple-500/15 text-purple-400',
      stroke: '#a855f7',
      icon: Wallet,
      pts: chartPoints.map((c) => c.exp),
      target: 'finance' as const,
    },
    {
      label: 'Net Profit',
      value: formatCurrency(financials.netProfit),
      sub: financials.isBalanced ? 'Trial Balance Balanced' : 'Check Ledger Balance',
      border: 'border-emerald-500/40',
      iconCls: 'bg-emerald-500/15 text-emerald-400',
      stroke: '#22c55e',
      icon: DollarSign,
      pts: chartPoints.map((c) => c.net),
      target: 'finance' as const,
    },
    {
      label: 'Active Clients',
      value: String(activeClients),
      sub: `${data.clients.length} total CRM records`,
      border: 'border-sky-500/40',
      iconCls: 'bg-sky-500/15 text-sky-400',
      stroke: '#38bdf8',
      icon: Users,
      pts: buildCumulativeDailySeries(
        data.clients.filter((c) => c.status === 'active').map((c) => (c as unknown as { createdAt?: string }).createdAt),
      ).map((p) => p.value),
      target: 'crm' as const,
    },
    {
      label: 'Active AI Agents',
      value: String(telemetry.active + telemetry.executing),
      sub: `${telemetry.total} configured · ${telemetry.failed} error`,
      border: 'border-cyan-500/40',
      iconCls: 'bg-cyan-500/15 text-cyan-400',
      stroke: '#06b6d4',
      icon: Bot,
      pts: buildDailyCountSeries(
        data.taskExecutions.map((e) => (e as unknown as { executedAt?: string; createdAt?: string }).executedAt || (e as unknown as { createdAt?: string }).createdAt),
      ).map((p) => p.value),
      target: 'workforce' as const,
    },
    {
      label: 'Tasks Completed',
      value: String(completedTasks),
      sub: telemetry.successRatePct !== null ? `${telemetry.successRatePct}% exec success` : 'No AI runs recorded yet',
      border: 'border-fuchsia-500/40',
      iconCls: 'bg-fuchsia-500/15 text-fuchsia-400',
      stroke: '#d946ef',
      icon: CheckSquare,
      pts: buildCumulativeDailySeries(
        data.tasks
          .filter((t) => t.status === 'completed')
          .map((t) => (t as unknown as { updatedAt?: string; createdAt?: string }).updatedAt || (t as unknown as { createdAt?: string }).createdAt),
      ).map((p) => p.value),
      target: 'tasks' as const,
    },
  ];

  const maxChartVal = Math.max(100, ...chartPoints.flatMap((c) => [c.rev, c.exp, Math.abs(c.net)]));
  const topClients = [...data.clients]
    .sort((a, b) => b.monthlyValueUsd - a.monthlyValueUsd)
    .slice(0, 5);
  const deptHighlights = data.departments.slice(0, 10);

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Executive Command Overview
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Live PostgreSQL metrics for {data.workspaces.find((w) => w.id === data.activeWorkspaceId)?.name} · No fabricated baselines
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => onNavigate('tasks')} className={btnSecondaryCls}>
            <Plus className="h-3.5 w-3.5" /> Create Task
          </button>
          <button type="button" onClick={() => onNavigate('crm')} className={btnSecondaryCls}>
            <Users className="h-3.5 w-3.5" /> Add Client
          </button>
          <button type="button" onClick={() => onNavigate('marketing')} className={btnSecondaryCls}>
            <TrendingUp className="h-3.5 w-3.5" /> Campaign
          </button>
          <button type="button" onClick={() => onNavigate('content')} className={btnSecondaryCls}>
            <FileText className="h-3.5 w-3.5" /> Content
          </button>
          <button type="button" onClick={() => onNavigate('workforce')} className={btnSecondaryCls}>
            <Bot className="h-3.5 w-3.5" /> AI Staff
          </button>
          <button type="button" onClick={() => onNavigate('analytics')} className={btnPrimaryCls}>
            <Sparkles className="h-3.5 w-3.5" /> Report
          </button>
        </div>
      </div>

      {/* 6 Signature KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {kpis.map((k) => {
          const Icon = k.icon;
          return (
            <button
              key={k.label}
              type="button"
              onClick={() => onNavigate(k.target)}
              className={`text-left rounded-2xl border ${k.border} bg-white dark:bg-[#0c1322] kpi-chamfer p-3.5 hover:brightness-110 transition-all cursor-pointer`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className={`p-2 rounded-xl ${k.iconCls}`}>
                  <Icon className="h-4 w-4" />
                </div>
                <ArrowRight className="h-3.5 w-3.5 text-slate-500" />
              </div>
              <div className="mt-2.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {k.label}
              </div>
              <div className="font-display text-xl font-bold tabular-nums text-slate-900 dark:text-white mt-0.5">
                {k.value}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {k.sub}
              </div>
              <MiniSparkline points={k.pts} stroke={k.stroke} />
            </button>
          );
        })}
      </div>

      {/* Live Intelligence & Anomaly Radar */}
      <Panel className="p-4 border border-sky-500/30">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-500/15 text-sky-400">
              <Brain className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Live Intelligence &amp; Risk Radar
                </h2>
                <span className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                  intelligence.overallHealthScore >= 85
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : intelligence.overallHealthScore >= 65
                      ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                      : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                }`}>
                  {intelligence.overallHealthScore}/100 · GRADE {intelligence.grade}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{intelligence.summary}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={generateBriefing} disabled={briefingLoading} className={btnPrimaryCls}>
              <RefreshCw className={`h-3.5 w-3.5 ${briefingLoading ? 'animate-spin' : ''}`} />
              {briefingLoading ? 'Synthesizing…' : 'AI Executive Briefing'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-4 grid grid-cols-3 gap-2">
            {[
              { label: 'Finance', val: intelligence.financialHealthScore, color: 'bg-emerald-500' },
              { label: 'Ops', val: intelligence.operationalHealthScore, color: 'bg-sky-500' },
              { label: 'AI / RAG', val: intelligence.aiReadinessScore, color: 'bg-orange-500' },
            ].map((s) => (
              <div key={s.label} className="rounded-xl bg-slate-50 dark:bg-[#070b15] border border-slate-200 dark:border-slate-800 p-2.5">
                <div className="text-[10px] text-slate-500 uppercase">{s.label}</div>
                <div className="font-mono text-lg font-bold text-slate-900 dark:text-white mt-0.5">{s.val}</div>
                <div className="h-1.5 w-full rounded-full bg-slate-800 mt-1.5 overflow-hidden">
                  <div className={`h-full rounded-full ${s.color}`} style={{ width: `${s.val}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="lg:col-span-8 flex flex-col gap-2">
            {intelligence.insights.length === 0 ? (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-300">
                Zero active anomalies detected across ledger, tasks, approvals, tickets, and Knowledge Base.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {intelligence.insights.slice(0, 4).map((ins) => (
                  <div key={ins.id} className="rounded-xl bg-slate-50 dark:bg-[#070b15] border border-slate-200 dark:border-slate-800 p-2.5 flex flex-col justify-between gap-2">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
                          <AlertTriangle className={`h-3.5 w-3.5 shrink-0 ${ins.severity === 'critical' ? 'text-rose-400' : ins.severity === 'high' ? 'text-orange-400' : 'text-amber-400'}`} />
                          <span className="truncate">{ins.title}</span>
                        </span>
                        <span className="font-mono text-[9px] uppercase text-slate-400 shrink-0">{ins.severity}</span>
                      </div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{ins.evidence}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800/60">
                      <button
                        type="button"
                        onClick={() => (ins.openKnowledgeRag ? onOpenKnowledgeRag?.() : onNavigate(ins.targetModule))}
                        className="text-[10px] font-semibold text-sky-400 hover:underline cursor-pointer"
                      >
                        Inspect →
                      </button>
                      {ins.suggestedTaskTitle && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiCall('/api/tasks', {
                                method: 'POST',
                                body: JSON.stringify({
                                  workspaceId: data.activeWorkspaceId,
                                  title: ins.suggestedTaskTitle,
                                  description: `${ins.evidence}\n\nRecommendation: ${ins.recommendation}`,
                                  priority: ins.severity === 'critical' ? 'critical' : 'high',
                                  category: ins.category === 'finance' ? 'finance' : 'routine',
                                }),
                              });
                              notify('Action task created from intelligence finding.', 'success');
                              await onRefresh();
                            } catch (err) {
                              notify(err instanceof Error ? err.message : 'Unable to create task', 'error');
                            }
                          }}
                          className="text-[10px] font-semibold text-orange-400 hover:underline cursor-pointer"
                        >
                          + Create Task
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {briefing && (
          <div className="mt-3 rounded-xl border border-orange-500/30 bg-[#070b15] p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <span className="font-mono text-[10px] uppercase text-orange-400 font-semibold">AI Executive Briefing</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] text-slate-500">{briefing.provider} · {briefing.latencyMs}ms</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(briefing.text);
                    notify('Executive briefing copied to clipboard.', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-200 cursor-pointer"
                >
                  <Copy className="h-3 w-3" /> Copy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([`# Executive Briefing\n\n_Provider: ${briefing.provider} (${briefing.latencyMs}ms)_\n\n${briefing.text}\n`], { type: 'text/markdown;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `executive-briefing-${new Date().toISOString().slice(0, 10)}.md`;
                    a.click();
                    URL.revokeObjectURL(url);
                    notify('Executive briefing exported as Markdown.', 'success');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-200 cursor-pointer"
                >
                  <Download className="h-3 w-3" /> .md
                </button>
              </div>
            </div>
            <div className="text-slate-200 whitespace-pre-wrap leading-relaxed">{briefing.text}</div>
          </div>
        )}
      </Panel>

      {/* Row 2: Business Performance (6) + AI Workforce Status (3) + Recent Activity (3) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Panel className="xl:col-span-6 p-4 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Business Performance Overview
              </h2>
              <p className="text-[11px] text-slate-500">Cumulative posted General Ledger cash flows</p>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {(['today', '7d', '30d', '90d', '12m', 'custom'] as PeriodKey[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriod(p)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold uppercase cursor-pointer ${
                    period === p
                      ? 'bg-orange-500 text-white'
                      : 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 hover:text-white'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {period === 'custom' && (
            <div className="flex items-center gap-2 mb-3">
              <input type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} className="rounded-lg border border-slate-700 bg-[#070b15] px-2 py-1 text-[11px]" />
              <span className="text-xs text-slate-500">to</span>
              <input type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} className="rounded-lg border border-slate-700 bg-[#070b15] px-2 py-1 text-[11px]" />
            </div>
          )}

          {chartPoints.length === 0 ? (
            <div className="flex-1 min-h-[190px] flex items-center justify-center rounded-xl border border-dashed border-slate-700/70 text-xs text-slate-500">
              No posted journal entries in the selected period.
            </div>
          ) : (
            <div className="flex-1 flex flex-col justify-end">
              <div className="flex items-center gap-4 text-[11px] mb-2">
                <span className="flex items-center gap-1.5 text-slate-400"><span className="h-2 w-2 rounded-sm bg-orange-500" /> Revenue</span>
                <span className="flex items-center gap-1.5 text-slate-400"><span className="h-2 w-2 rounded-sm bg-sky-500" /> Expenses</span>
                <span className="flex items-center gap-1.5 text-slate-400"><span className="h-2 w-2 rounded-sm bg-emerald-500" /> Net Profit</span>
              </div>
              <svg viewBox="0 0 560 180" className="w-full h-44">
                {[0, 45, 90, 135, 170].map((y) => (
                  <line key={y} x1="40" y1={y} x2="550" y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray="3 3" />
                ))}
                {(() => {
                  const toPath = (vals: number[]) =>
                    vals
                      .map((v, idx) => {
                        const x = vals.length === 1 ? 295 : 46 + (idx / (vals.length - 1)) * 498;
                        const y = 165 - Math.max(0, v / maxChartVal) * 145;
                        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                      })
                      .join(' ');
                  return (
                    <>
                      <path d={toPath(chartPoints.map((c) => c.rev))} fill="none" stroke="#f97316" strokeWidth="2.5" strokeLinecap="round" />
                      <path d={toPath(chartPoints.map((c) => c.exp))} fill="none" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" />
                      <path d={toPath(chartPoints.map((c) => Math.max(0, c.net)))} fill="none" stroke="#22c55e" strokeWidth="2.2" strokeLinecap="round" />
                      {chartPoints.map((c, idx) => {
                        const x = chartPoints.length === 1 ? 295 : 46 + (idx / (chartPoints.length - 1)) * 498;
                        return (
                          <text key={c.date} x={x} y={178} textAnchor="middle" className="fill-slate-500 text-[9px] font-mono">
                            {c.date.slice(5)}
                          </text>
                        );
                      })}
                    </>
                  );
                })()}
              </svg>
            </div>
          )}
          <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800/70 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-slate-400">Cash: <strong className="font-mono text-white">{formatCurrency(financials.cashBalance)}</strong></span>
              <span className="text-slate-400">Open AR: <strong className="font-mono text-sky-400">{formatCurrency(financials.receivablesOpen)}</strong></span>
              <span className="text-slate-400">Open AP: <strong className="font-mono text-purple-400">{formatCurrency(financials.payablesOpen)}</strong></span>
            </div>
            {financials.overdueInvoicesCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('finance')}
                className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-rose-500/15 text-rose-400 border border-rose-500/30 hover:bg-rose-500/25 cursor-pointer"
              >
                {financials.overdueInvoicesCount} Overdue Invoice{financials.overdueInvoicesCount > 1 ? 's' : ''} →
              </button>
            )}
          </div>
        </Panel>

        <Panel className="xl:col-span-3 p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              AI Workforce Status
            </h2>
            <button type="button" onClick={() => onNavigate('workforce')} className="text-[11px] text-orange-400 hover:underline cursor-pointer">
              Details →
            </button>
          </div>
          <div className="flex items-center gap-4 my-auto">
            <div className="relative h-28 w-28 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 100 100" className="h-28 w-28 -rotate-90">
                <circle cx="50" cy="50" r="40" fill="none" stroke="rgba(148,163,184,0.16)" strokeWidth="9" />
                <circle
                  cx="50"
                  cy="50"
                  r="40"
                  fill="none"
                  stroke="#22c55e"
                  strokeWidth="9"
                  strokeDasharray={`${telemetry.total > 0 ? ((telemetry.active + telemetry.executing) / telemetry.total) * 251 : 0} 251`}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute text-center">
                <div className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {telemetry.total}
                </div>
                <div className="text-[9px] text-slate-500 uppercase">Agents</div>
              </div>
            </div>
            <div className="space-y-1.5 text-xs flex-1">
              <div className="flex justify-between"><span className="text-emerald-400">● Active</span><span className="font-mono">{telemetry.active}</span></div>
              <div className="flex justify-between"><span className="text-sky-400">● Executing</span><span className="font-mono">{telemetry.executing}</span></div>
              <div className="flex justify-between"><span className="text-amber-400">● Awaiting Apr.</span><span className="font-mono">{telemetry.awaitingApproval}</span></div>
              <div className="flex justify-between"><span className="text-slate-400">● Idle/Paused</span><span className="font-mono">{telemetry.idle + telemetry.paused}</span></div>
              <div className="flex justify-between"><span className="text-rose-400">● Error</span><span className="font-mono">{telemetry.failed}</span></div>
            </div>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 text-[10px]">
            <div>
              <div className="text-slate-500">Avg Execution</div>
              <div className="font-mono font-semibold text-slate-900 dark:text-white">
                {telemetry.avgLatencyMs !== null ? `${telemetry.avgLatencyMs}ms` : 'N/A'}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Success Rate</div>
              <div className="font-mono font-semibold text-emerald-400">
                {telemetry.successRatePct !== null ? `${telemetry.successRatePct}%` : 'No runs'}
              </div>
            </div>
          </div>
        </Panel>

        <Panel className="xl:col-span-3 p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Recent Activity
            </h2>
            <Activity className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <div className="space-y-2.5 overflow-y-auto max-h-[210px] pr-1">
            {data.auditLogs.slice(0, 7).map((log) => (
              <button
                key={log.id}
                type="button"
                onClick={() => onNavigate('settings')}
                className="w-full text-left rounded-xl bg-slate-50 dark:bg-[#070b15] border border-slate-200 dark:border-slate-800/80 hover:border-orange-500/40 p-2.5 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {log.action.replace(/\./g, ' · ')}
                  </span>
                  <span className="text-[9px] font-mono text-slate-500 shrink-0">
                    {String(log.createdAt).slice(11, 16) || 'live'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-1">
                  {log.details}
                </p>
              </button>
            ))}
            {data.auditLogs.length === 0 && (
              <div className="text-xs text-slate-500 py-8 text-center">No events recorded yet.</div>
            )}
          </div>
        </Panel>
      </div>

      {/* Row 3: Department Performance (6) + Top Clients (3) + Pending Approvals (3) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Panel className="xl:col-span-6 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Departments Performance ({data.departments.length})
            </h2>
            <button type="button" onClick={() => onNavigate('departments')} className="text-[11px] text-orange-400 hover:underline cursor-pointer">
              View All 18 →
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {deptHighlights.map((d) => {
              const dTasks = data.tasks.filter((t) => t.departmentId === d.id);
              const done = dTasks.filter((t) => t.status === 'completed').length;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onNavigate('departments')}
                  className="text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070b15] p-2.5 hover:border-orange-500/40 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-1.5">
                    <AccentDot color={d.color} />
                    <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                      {d.shortName}
                    </span>
                  </div>
                  <div className="font-mono text-sm font-bold text-slate-900 dark:text-white mt-1.5 tabular-nums">
                    {done}/{dTasks.length}
                  </div>
                  <div className="text-[9px] text-slate-500 truncate">tasks done</div>
                </button>
              );
            })}
          </div>
        </Panel>

        <Panel className="xl:col-span-3 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Top Clients
            </h2>
            <button type="button" onClick={() => onNavigate('crm')} className="text-[11px] text-orange-400 hover:underline cursor-pointer">
              CRM →
            </button>
          </div>
          <div className="space-y-2">
            {topClients.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => onNavigate('crm')}
                className="w-full text-left flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-[#070b15] border border-slate-200 dark:border-slate-800/80 hover:border-orange-500/40 px-2.5 py-2 transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{c.name}</div>
                  <div className="text-[10px] text-slate-500 truncate">{c.industry}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono text-xs font-bold text-emerald-400 tabular-nums">
                    {formatCurrency(c.monthlyValueUsd)}
                  </div>
                  <div className="text-[9px] text-slate-500">monthly</div>
                </div>
              </button>
            ))}
            {topClients.length === 0 && (
              <div className="text-xs text-slate-500 py-6 text-center">No clients yet.</div>
            )}
          </div>
        </Panel>

        <Panel className="xl:col-span-3 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              Pending Approvals
            </h2>
            <span className="font-mono text-xs text-amber-400 font-bold">{pendingApprovals.length}</span>
          </div>
          <div className="space-y-2">
            {pendingApprovals.slice(0, 4).map((a) => (
              <div key={a.id} className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {a.title}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    {a.amountUsd ? formatCurrency(a.amountUsd) : a.category} · {a.riskLevel} risk
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenApproval?.(a.id)}
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-[11px] font-semibold cursor-pointer"
                >
                  Review
                </button>
              </div>
            ))}
            {pendingApprovals.length === 0 && (
              <div className="text-xs text-emerald-400 py-6 text-center">
                All approvals cleared.
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Row 4: AI Leadership Strip + System Health */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Panel className="xl:col-span-9 p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Executive & Director AI Workforce
            </h2>
            <button type="button" onClick={() => onNavigate('organization')} className="text-[11px] text-orange-400 hover:underline cursor-pointer">
              View Hierarchy →
            </button>
          </div>
          <div className="flex items-center gap-3 overflow-x-auto pb-1">
            {data.agents.slice(0, 10).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => onNavigate('workforce')}
                className="flex flex-col items-center min-w-[76px] p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <AgentAvatar seed={a.avatarSeed} name={a.name} size="md" />
                <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 mt-1.5 truncate max-w-[76px]">
                  {a.shortTitle}
                </div>
                <div className={`text-[9px] mt-0.5 ${a.status === 'error' ? 'text-rose-400' : a.status === 'paused' ? 'text-slate-400' : 'text-emerald-400'}`}>
                  ● {a.status}
                </div>
              </button>
            ))}
          </div>
        </Panel>

        <Panel className="xl:col-span-3 p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Database className="h-4 w-4 text-sky-400" />
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                System Health
              </h2>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">PostgreSQL</span>
                <span className="flex items-center gap-1.5">
                  {dbStatus?.latencyMs !== undefined && (
                    <span className="font-mono text-[10px] text-slate-400">{dbStatus.latencyMs}ms</span>
                  )}
                  <StatusBadge status={dbStatus === null ? 'pending' : dbStatus.ready ? 'active' : 'error'} />
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">AI Engine</span>
                <StatusBadge status={data.aiConfigured ? 'configured' : 'not_connected'} />
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">External Social APIs</span>
                <StatusBadge status={data.socialAccounts.some((s) => s.connectionStatus === 'connected') ? 'active' : 'not_connected'} />
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Default AI Provider</span>
                <span className="font-mono font-semibold text-orange-400 truncate max-w-[130px]">
                  {(data.aiProviders || []).find((p) => p.isDefault)?.providerType?.toUpperCase() || 'GEMINI'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">KB Docs / Chunks</span>
                <span className="font-mono font-bold text-sky-400">
                  {data.knowledgeItems.length} / {(data.knowledgeChunks || []).length}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Training Pairs</span>
                <span className="font-mono font-bold text-emerald-400">
                  {(data.trainingExamples || []).filter((e) => e.status === 'approved').length}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Failed AI Tasks</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {data.tasks.filter((t) => t.status === 'failed').length}
                </span>
              </div>
            </div>
          </div>
          <div className="mt-3 pt-2 border-t border-slate-800/70 flex flex-col gap-1.5">
            {onOpenKnowledgeRag && (
              <button type="button" onClick={onOpenKnowledgeRag} className="w-full text-center text-[11px] font-semibold text-sky-400 hover:underline cursor-pointer">
                Open KB &amp; RAG Hub →
              </button>
            )}
            <div className="flex justify-between items-center text-[11px]">
              {onOpenImport && (
                <button type="button" onClick={() => onOpenImport('clients')} className="font-semibold text-slate-400 hover:text-orange-400 cursor-pointer">
                  Import CSV/JSON
                </button>
              )}
              <button type="button" onClick={() => onNavigate('settings')} className="font-semibold text-orange-400 hover:underline cursor-pointer">
                Settings →
              </button>
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
