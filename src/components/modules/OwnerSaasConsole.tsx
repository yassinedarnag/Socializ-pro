import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CreditCard,
  Scale,
  Activity,
  RefreshCw,
  Plus,
  RotateCcw,
  Calculator,
  Server,
  Eye,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import { LegalPagesPanel } from './LegalPagesPanel.tsx';
import { LaunchCheck } from './LaunchCheck.tsx';
import { INCOME_LABEL, type IncomeKind } from '../../utils/ownerIncome.ts';
import type { ModuleProps } from './shared.tsx';
import { computePlanMarginGuidance } from '../../utils/marketingGrowthKit.ts';

export type ConsoleTab = 'tenants' | 'plans' | 'legal' | 'system';

const fmtMoney = (n: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(
    Number.isFinite(n) ? n : 0,
  );

export function OwnerSaasConsole({
  data,
  apiCall,
  notify,
  onOpenCustomerPreview,
  initialTab = 'tenants',
}: ModuleProps & { onOpenCustomerPreview?: (workspaceId: string) => void; initialTab?: ConsoleTab }) {
  const [tab, setTab] = useState<ConsoleTab>(initialTab);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [saasOverview, setSaasOverview] = useState<any>(null);
  const [configStatus, setConfigStatus] = useState<any>(null);
  const [dbHealth, setDbHealth] = useState<any>(null);
  const [breakers, setBreakers] = useState<any[]>([]);
  const [cohorts, setCohorts] = useState<any>(null);
  const [digest, setDigest] = useState<any>(null);
  const [rbac, setRbac] = useState<any>(null);
  const [probeResult, setProbeResult] = useState<any>(null);

  // New tenant form
  const [newTenantName, setNewTenantName] = useState('');
  const [newTenantIndustry, setNewTenantIndustry] = useState('E-Commerce & Retail');
  const [newTenantPlan, setNewTenantPlan] = useState('growth');

  // Cost estimator state
  const [estModel, setEstModel] = useState('gemini-helium');
  const [estPrompt, setEstPrompt] = useState('Write a 7-day Instagram and LinkedIn conversion campaign for a boutique hotel.');
  const [estResult, setEstResult] = useState<any>(null);

  // Plan editor state
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [planDraft, setPlanDraft] = useState<{
    monthlyPriceUsd: number;
    annualPriceUsd: number;
    maxPostsPerMonth: number;
    maxAiCreditsPerMonth: number;
    maxSocialAccounts: number;
    maxTeamSeats: number;
    maxEmailsPerMonth: number;
    maxClients: number;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const wsId = data.activeWorkspaceId;
      const [ov, cfg, dbh, cb, coh, dig, rb] = await Promise.all([
        apiCall('/api/owner/saas-overview').catch(() => null),
        apiCall('/api/system/config-status').catch(() => null),
        apiCall('/api/system/database-health').catch(() => null),
        apiCall('/api/ai/circuit-breakers').catch(() => null),
        apiCall(`/api/analytics/cohorts?workspaceId=${encodeURIComponent(wsId)}`).catch(() => null),
        apiCall(`/api/analytics/executive-digest?workspaceId=${encodeURIComponent(wsId)}`).catch(() => null),
        apiCall(`/api/rbac/permissions?workspaceId=${encodeURIComponent(wsId)}`).catch(() => null),
      ]);
      setSaasOverview(ov);
      setConfigStatus(cfg);
      setDbHealth(dbh);
      setBreakers(cb?.breakers ?? []);
      setCohorts(coh);
      setDigest(dig);
      setRbac(rb);
    } finally {
      setLoading(false);
    }
  }, [apiCall, data.activeWorkspaceId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTenantName.trim()) return;
    setBusy(true);
    try {
      await apiCall('/api/owner/tenants', {
        method: 'POST',
        body: JSON.stringify({
          name: newTenantName.trim(),
          industry: newTenantIndustry.trim(),
          planSlug: newTenantPlan,
          status: 'active',
        }),
      });
      setNewTenantName('');
      notify('Customer workspace created.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create tenant.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateSubscription = async (workspaceId: string, patch: Record<string, unknown>) => {
    try {
      await apiCall(`/api/owner/tenants/${workspaceId}/subscription`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      notify('Subscription updated.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update subscription.', 'error');
    }
  };

  const handleEndPlan = async (t: { workspaceId: string; name: string }) => {
    if (!window.confirm(`End the paid plan of ${t.name} now? Stripe stops charging at once. There is no automatic refund, and they can no longer create or publish.`)) return;
    setBusy(true);
    try {
      await apiCall(`/api/owner/tenants/${t.workspaceId}/end-plan`, { method: 'POST', body: '{}' });
      notify('The plan has ended. Stripe stops charging.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'The plan could not be ended.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePlan = async (planId: string) => {
    if (!planDraft) return;
    setBusy(true);
    try {
      await apiCall(`/api/owner/plans/${planId}`, {
        method: 'PATCH',
        body: JSON.stringify(planDraft),
      });
      setEditingPlanId(null);
      setPlanDraft(null);
      notify('Pricing plan saved to PostgreSQL.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save plan.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleResetBreaker = async (providerId: string) => {
    try {
      await apiCall(`/api/ai/circuit-breakers/${encodeURIComponent(providerId)}/reset`, {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
      });
      notify('Circuit breaker reset.', 'success');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to reset breaker.', 'error');
    }
  };

  const handleProbeEndpoints = async () => {
    setBusy(true);
    try {
      const res = await apiCall('/api/integrations/probe-endpoints', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
      });
      setProbeResult(res);
      notify(`Probed ${res.summary.total} endpoints (${res.summary.reachable} reachable).`, 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Probe failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleEstimateCost = async () => {
    try {
      const res = await apiCall('/api/ai/estimate-cost', {
        method: 'POST',
        body: JSON.stringify({ model: estModel, promptText: estPrompt }),
      });
      setEstResult(res);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Cost estimate failed.', 'error');
    }
  };

  const cardCls =
    'rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-5';
  const inputCls =
    'w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-orange-500';
  const primaryBtnCls =
    'inline-flex items-center justify-center gap-2 rounded-lg bg-orange-500 hover:bg-orange-400 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer';
  const secondaryBtnCls =
    'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer';

  const summary = saasOverview?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Plans & System
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Plans, prices, legal pages and the health of the server.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onOpenCustomerPreview && (
            <button type="button" onClick={() => onOpenCustomerPreview(data.activeWorkspaceId)} className={secondaryBtnCls}>
              <Eye className="h-3.5 w-3.5" />
              Preview Customer Studio
            </button>
          )}
          <button type="button" onClick={() => void loadAll()} className={primaryBtnCls}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Segmented Tabs */}
      <div className="inline-flex max-w-full flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
        {(
          [
            { id: 'tenants', label: 'Customer plans', icon: Building2 },
            { id: 'plans', label: 'Pricing Plans', icon: CreditCard },
            { id: 'legal', label: 'Legal pages', icon: Scale },
            { id: 'system', label: 'System & AI Health', icon: Activity },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'legal' && <LegalPagesPanel apiCall={apiCall} notify={notify} />}

      {/* TAB 1: Tenants & Margins */}
      {tab === 'tenants' && (
        <div className="space-y-5">
          {summary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Income per month', value: fmtMoney(summary.totalMrrUsd), note: summary.outsideStripeUsd > 0 ? `${fmtMoney(summary.outsideStripeUsd)} of it you bill yourself, outside Stripe` : 'Confirmed by Stripe' },
                { label: 'Left after AI cost', value: fmtMoney(summary.totalGrossMarginUsd), note: `AI cost this month: ${fmtMoney(summary.totalAiCostUsd)}` },
                { label: 'Failed payments', value: String(summary.failedPayments), note: summary.failedPayments ? `${fmtMoney(summary.atRiskUsd)} a month is not counted as income` : 'None' },
                { label: 'Customers', value: String(summary.totalTenants), note: `${summary.payingTenants} paying · ${summary.trialingTenants} on trial · ${summary.endedTrials} trial ended · ${summary.freeAccess} free` },
              ].map((c) => (
                <div key={c.label} className={cardCls}>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{c.label}</div>
                  <div className="mt-1 font-mono text-2xl font-bold tabular-nums">{c.value}</div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{c.note}</div>
                </div>
              ))}
            </div>
          )}
          {summary?.testPlans > 0 && <p className="text-sm text-amber-700 dark:text-amber-300">{summary.testPlans === 1 ? '1 plan was' : `${summary.testPlans} plans were`} bought in Stripe’s test mode. Nobody pays for {summary.testPlans === 1 ? 'it' : 'them'}, so it is not counted as income.</p>}

          <form onSubmit={handleCreateTenant} className={`${cardCls} grid grid-cols-1 sm:grid-cols-4 gap-3 items-end`}>
            <div>
              <label className="block text-xs text-slate-500 mb-1">New customer brand</label>
              <input value={newTenantName} onChange={(e) => setNewTenantName(e.target.value)} required placeholder="Nova Coffee Co." className={inputCls} />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Industry</label>
              <input value={newTenantIndustry} onChange={(e) => setNewTenantIndustry(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">Starting plan</label>
              <select value={newTenantPlan} onChange={(e) => setNewTenantPlan(e.target.value)} className={inputCls}>
                {(saasOverview?.plans ?? []).map((p: any) => (
                  <option key={p.id} value={p.slug}>{p.name} (${p.monthlyPriceUsd}/mo)</option>
                ))}
              </select>
            </div>
            <button type="submit" disabled={busy} className={primaryBtnCls}>
              <Plus className="h-3.5 w-3.5" />
              Create Tenant
            </button>
          </form>

          <div className={`${cardCls} p-0 overflow-x-auto`}>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Workspace</th>
                  <th className="py-3 px-4 font-medium">Plan</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Posts</th>
                  <th className="py-3 px-4 font-medium text-right">Income / month</th>
                  <th className="py-3 px-4 font-medium text-right">AI Cost</th>
                  <th className="py-3 px-4 font-medium text-right">Left over</th>
                  <th className="py-3 px-4 font-medium text-right">Look inside</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {(saasOverview?.tenants ?? []).map((t: any) => (
                  <tr key={t.workspaceId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-medium">{t.name}</div>
                      {t.clientWorkspaces > 0 && <div className="text-xs text-slate-500">Agency with {t.clientWorkspaces} {t.clientWorkspaces === 1 ? 'client' : 'clients'}</div>}
                      <div className="text-xs text-slate-500">{t.industry} · {t.type === 'internal_company' ? 'HQ' : 'Customer'}</div>
                    </td>
                    <td className="py-3 px-4">
                      {t.subscription.managedByStripe ? (<span className="text-xs">{t.subscription.planName}</span>) : (<select
                        value={t.subscription.planId}
                        onChange={(e) => void handleUpdateSubscription(t.workspaceId, { planId: e.target.value })}
                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                      >
                        {(saasOverview?.plans ?? []).map((p: any) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (${p.monthlyPriceUsd}/mo)
                          </option>
                        ))}
                      </select>)}
                    </td>
                    <td className="py-3 px-4">
                      {t.subscription.managedByStripe ? (
                        <div className="space-y-1 text-xs">
                          <div>{INCOME_LABEL[t.subscription.income.kind as IncomeKind]}{t.subscription.cancelsOn ? `, ends ${new Date(t.subscription.cancelsOn).toLocaleDateString()}` : ''}</div>
                          <button type="button" disabled={busy} onClick={() => void handleEndPlan(t)} className="min-h-8 cursor-pointer font-semibold text-rose-700 underline underline-offset-2 disabled:opacity-50 dark:text-rose-300">End the plan</button>
                        </div>
                      ) : (<select
                        value={t.subscription.status}
                        onChange={(e) => void handleUpdateSubscription(t.workspaceId, { status: e.target.value })}
                        className="rounded-md border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-xs capitalize"
                      >
                        <option value="trialing">trialing</option>
                        <option value="active">active</option>
                        <option value="past_due">past_due</option>
                        <option value="cancelled">cancelled</option>
                      </select>)}
                      {!t.subscription.managedByStripe && t.type !== 'internal_company' && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{INCOME_LABEL[t.subscription.income.kind as IncomeKind]}</div>}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums">
                      {t.usage.postsCreated}/{t.usage.postsLimit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {fmtMoney(t.economics?.effectiveMrrUsd ?? 0)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {fmtMoney(t.usage.aiCostUsd ?? 0)}
                    </td>
                    <td className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${(t.economics?.grossMarginUsd ?? 0) < 0 ? 'text-rose-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {fmtMoney(t.economics?.grossMarginUsd ?? 0)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {onOpenCustomerPreview && (
                        <button
                          type="button"
                          onClick={() => onOpenCustomerPreview(t.workspaceId)}
                          className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                        >
                          Open
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Pricing Plans */}
      {tab === 'plans' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(saasOverview?.plans ?? []).map((p: any) => {
            const isEditing = editingPlanId === p.id && planDraft !== null;
            const activeValues = isEditing ? planDraft : p;
            const guidance = computePlanMarginGuidance({
              monthlyPriceUsd: Number(activeValues.monthlyPriceUsd || 0),
              maxAiCreditsPerMonth: Number(activeValues.maxAiCreditsPerMonth || 0),
            });
            return (
              <div key={p.id} className={cardCls}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-slate-500">{p.audienceLabel}</div>
                    <h2 className="mt-1 font-display text-xl font-bold">{p.name}</h2>
                  </div>
                  {!isEditing ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPlanId(p.id);
                        setPlanDraft({
                          monthlyPriceUsd: Number(p.monthlyPriceUsd),
                          annualPriceUsd: Number(p.annualPriceUsd),
                          maxPostsPerMonth: Number(p.maxPostsPerMonth),
                          maxAiCreditsPerMonth: Number(p.maxAiCreditsPerMonth),
                          maxSocialAccounts: Number(p.maxSocialAccounts),
                          maxTeamSeats: Number(p.maxTeamSeats),
                          maxEmailsPerMonth: Number(p.maxEmailsPerMonth),
                          maxClients: Number(p.maxClients),
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 hover:border-orange-500 cursor-pointer"
                    >
                      <Pencil className="h-3 w-3" />
                      Edit
                    </button>
                  ) : (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSavePlan(p.id)}
                        className="inline-flex items-center gap-1 rounded-md bg-orange-500 px-2 py-1 text-xs font-medium text-white cursor-pointer"
                      >
                        <Check className="h-3 w-3" />
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPlanId(null);
                          setPlanDraft(null);
                        }}
                        className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 p-1 text-slate-500 cursor-pointer"
                        aria-label="Cancel plan edit"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {!isEditing ? (
                  <>
                    <div className="mt-2 font-mono text-3xl font-bold tabular-nums">
                      ${p.monthlyPriceUsd}
                      <span className="text-sm font-normal text-slate-500">/mo</span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">Annual: ${p.annualPriceUsd}/yr</div>
                    <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Posts / month</span>
                        <span className="font-mono tabular-nums font-semibold">{p.maxPostsPerMonth}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">AI credits / month</span>
                        <span className="font-mono tabular-nums font-semibold">{Number(p.maxAiCreditsPerMonth).toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Social accounts</span>
                        <span className="font-mono tabular-nums font-semibold">{p.maxSocialAccounts}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Team seats</span>
                        <span className="font-mono tabular-nums font-semibold">{p.maxTeamSeats}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Agency clients</span>
                        <span className="font-mono tabular-nums font-semibold">{p.maxClients}</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="mt-4 space-y-2.5 text-xs">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-slate-500 mb-1">Monthly ($)</label>
                        <input
                          type="number"
                          min={0}
                          value={planDraft.monthlyPriceUsd}
                          onChange={(e) => setPlanDraft({ ...planDraft, monthlyPriceUsd: Number(e.target.value) })}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-1">Annual ($)</label>
                        <input
                          type="number"
                          min={0}
                          value={planDraft.annualPriceUsd}
                          onChange={(e) => setPlanDraft({ ...planDraft, annualPriceUsd: Number(e.target.value) })}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-1">Posts / mo</label>
                        <input
                          type="number"
                          min={1}
                          value={planDraft.maxPostsPerMonth}
                          onChange={(e) => setPlanDraft({ ...planDraft, maxPostsPerMonth: Number(e.target.value) })}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-1">AI credits / mo</label>
                        <input
                          type="number"
                          min={10}
                          value={planDraft.maxAiCreditsPerMonth}
                          onChange={(e) => setPlanDraft({ ...planDraft, maxAiCreditsPerMonth: Number(e.target.value) })}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-1">Marketing emails / mo</label>
                        <input
                          type="number"
                          min={0}
                          value={planDraft.maxEmailsPerMonth}
                          onChange={(e) => setPlanDraft({ ...planDraft, maxEmailsPerMonth: Number(e.target.value) })}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-1">Social accounts</label>
                        <input
                          type="number"
                          min={1}
                          value={planDraft.maxSocialAccounts}
                          onChange={(e) => setPlanDraft({ ...planDraft, maxSocialAccounts: Number(e.target.value) })}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-1">Team seats</label>
                        <input
                          type="number"
                          min={1}
                          value={planDraft.maxTeamSeats}
                          onChange={(e) => setPlanDraft({ ...planDraft, maxTeamSeats: Number(e.target.value) })}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="block text-slate-500 mb-1">Agency clients</label>
                        <input
                          type="number"
                          min={0}
                          value={planDraft.maxClients}
                          onChange={(e) => setPlanDraft({ ...planDraft, maxClients: Number(e.target.value) })}
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs flex justify-between">
                  <span className="text-slate-500" title="An estimate: the plan price minus $0.008 for every AI credit of the plan. Your real AI costs are on the customer list.">Estimate: margin if every AI credit is used</span>
                  <span className={`font-mono tabular-nums font-semibold ${guidance.healthy ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'}`}>
                    {fmtMoney(guidance.worstCaseMarginUsd)} ({guidance.worstCaseMarginPct}%)
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 3: Live System, Database, Circuit Breakers, Cohorts & RBAC Diagnostics */}
      {tab === 'system' && (
        <div className="space-y-5">
          <LaunchCheck apiCall={apiCall} />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className={cardCls}>
              <div className="text-xs text-slate-500">PostgreSQL & pgvector</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums">
                {dbHealth?.ok ? `${dbHealth.tableCount} tables` : 'Unavailable'}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                pgvector {dbHealth?.pgVectorEnabled ? `v${dbHealth.pgVectorVersion}` : 'off'} · {dbHealth?.latencyMs ?? '—'}ms
              </div>
            </div>
            <div className={cardCls}>
              <div className="text-xs text-slate-500">Configured modalities</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums">
                {configStatus?.summary?.configuredCount ?? 0}/{configStatus?.summary?.totalCapabilities ?? 0}
              </div>
              <div className="mt-1 text-xs text-slate-500">
                {configStatus?.summary?.openSourceConfiguredCount ?? 0} open-source endpoints set
              </div>
            </div>
            <div className={cardCls}>
              <div className="text-xs text-slate-500">Active workspace role</div>
              <div className="mt-1 font-display text-xl font-bold capitalize">{rbac?.role ?? '—'}</div>
              <div className="mt-1 text-xs text-slate-500">{rbac?.permissions?.length ?? 0} permissions granted</div>
            </div>
            <div className={cardCls}>
              <div className="text-xs text-slate-500">Cohort clients analyzed</div>
              <div className="mt-1 font-mono text-xl font-bold tabular-nums">{cohorts?.totalClientsAnalyzed ?? 0}</div>
              <div className="mt-1 text-xs text-slate-500">
                {cohorts?.summary?.activeClientsCount ?? 0} active · {cohorts?.summary?.atRiskClientsCount ?? 0} at risk
              </div>
            </div>
          </div>

          {digest && (
            <div className={cardCls}>
              <h2 className="font-display text-base font-semibold mb-3">Executive workspace digest</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Ledger revenue</div>
                  <div className="font-mono font-semibold tabular-nums">{fmtMoney(digest.financials.revenueUsd)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Net profit</div>
                  <div className="font-mono font-semibold tabular-nums">{fmtMoney(digest.financials.netProfitUsd)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Open tasks / approvals</div>
                  <div className="font-mono font-semibold tabular-nums">
                    {digest.operations.openTasks} / {digest.operations.pendingApprovals}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">AI agents / executions</div>
                  <div className="font-mono font-semibold tabular-nums">
                    {digest.aiWorkforce.totalAgents} / {digest.aiWorkforce.totalExecutions}
                  </div>
                </div>
              </div>
              {digest.risks?.length > 0 && (
                <ul className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs text-amber-600 dark:text-amber-400">
                  {digest.risks.map((r: string) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className={cardCls}>
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-base font-semibold">Open-source endpoint probe</h2>
                <button type="button" disabled={busy} onClick={() => void handleProbeEndpoints()} className={secondaryBtnCls}>
                  <Server className="h-3.5 w-3.5" />
                  Run Probe
                </button>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {(probeResult?.endpoints ?? configStatus?.modalities ?? []).slice(0, 9).map((m: any) => (
                  <div key={m.key} className="py-2 flex items-center justify-between gap-2">
                    <span className="truncate">{m.label}</span>
                    <span className="font-mono whitespace-nowrap text-slate-500">
                      {m.reachable ? `ok (${m.latencyMs}ms)` : m.configured ? 'configured' : 'not set'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-5">
              <div className={cardCls}>
                <h2 className="font-display text-base font-semibold mb-3">AI cost estimator</h2>
                <div className="space-y-2.5">
                  <select value={estModel} onChange={(e) => setEstModel(e.target.value)} className={inputCls}>
                    <option value="gemini-helium">gemini-helium</option>
                    <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                    <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                    <option value="ollama/llama3.2">ollama/llama3.2 (local $0)</option>
                  </select>
                  <textarea rows={2} value={estPrompt} onChange={(e) => setEstPrompt(e.target.value)} className={inputCls} />
                  <button type="button" onClick={() => void handleEstimateCost()} className={secondaryBtnCls}>
                    <Calculator className="h-3.5 w-3.5" />
                    Estimate Token Cost
                  </button>
                  {estResult && (
                    <div className="pt-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {estResult.estimatedInputTokens} in / {estResult.estimatedOutputTokens} out tokens · {estResult.estimatedTotalCostUsd === null ? 'price not known' : `about $${estResult.estimatedTotalCostUsd} at list price`}
                      {estResult.isOpenSourceLocal ? ' (local open-source)' : ''}
                    </div>
                  )}
                </div>
              </div>

              <div className={cardCls}>
                <h2 className="font-display text-base font-semibold mb-2">Provider circuit breakers</h2>
                {breakers.length === 0 ? (
                  <p className="text-xs text-slate-500">No provider failures or requests recorded in this process yet.</p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {breakers.map((b) => (
                      <div key={b.providerId} className="py-2 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium">{b.providerName}</div>
                          <div className="text-slate-500 font-mono">
                            {b.state} · {b.totalRequests} reqs · {b.avgLatencyMs}ms avg
                          </div>
                        </div>
                        <button type="button" onClick={() => void handleResetBreaker(b.providerId)} className={secondaryBtnCls}>
                          <RotateCcw className="h-3 w-3" />
                          Reset
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
