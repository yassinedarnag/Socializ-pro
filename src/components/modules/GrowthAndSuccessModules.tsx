import React, { useState } from 'react';
import { Plus, ShieldAlert, CheckCircle2, Upload, Trash2, Sparkles, Edit3, BookOpen, Receipt, FileSignature, Star } from 'lucide-react';
import { formatCurrency } from '../../utils/bosMetrics.ts';
import {
  HonestNotice,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  isoDay,
  type ModuleProps,
} from './shared.tsx';

export function MarketingModule({ data, onRefresh, apiCall, notify, onOpenImport }: ModuleProps) {
  const [name, setName] = useState('');
  const [objective, setObjective] = useState('');
  const [audience, setAudience] = useState('');
  const [channels, setChannels] = useState('LinkedIn, Email');
  const [budgetUsd, setBudgetUsd] = useState(1500);
  const [suggestingBrief, setSuggestingBrief] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [analyzingSeoId, setAnalyzingSeoId] = useState<string | null>(null);
  const [campSearch, setCampSearch] = useState('');
  const [campStatus, setCampStatus] = useState('all');
  const [seoStatusFilter, setSeoStatusFilter] = useState('all');
  const [editingCamp, setEditingCamp] = useState<{ id: string; name: string; objective: string; audience: string; channels: string; budgetUsd: number } | null>(null);
  const [editingSeo, setEditingSeo] = useState<{ id: string; keyword: string; priority: string; recommendation: string } | null>(null);
  const filteredCampaigns = data.campaigns.filter((c) => {
    const matchText = !campSearch.trim() || `${c.name} ${c.channels} ${c.objective || ''} ${c.audience || ''}`.toLowerCase().includes(campSearch.toLowerCase());
    const matchStatus = campStatus === 'all' || c.status === campStatus;
    return matchText && matchStatus;
  });
  const filteredSeo = data.seoItems.filter((s) => seoStatusFilter === 'all' || s.status === seoStatusFilter);

  const handleCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await apiCall('/api/campaigns', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, name, objective, audience, channels, budgetUsd: Number(budgetUsd) }),
    });
    setName('');
    notify(res.status === 'pending_approval' ? 'Campaign saved & gated for human approval (>= $1,000).' : 'Campaign created and approved.', res.status === 'pending_approval' ? 'info' : 'success');
    await onRefresh();
  };

  const handleSeo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyword.trim()) return;
    await apiCall('/api/resources/seo-items', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, keyword: keyword.trim(), recommendation: 'Review content coverage and draft landing page.', priority: 'medium', status: 'open' }),
    });
    setKeyword('');
    notify('SEO backlog item added.', 'success');
    await onRefresh();
  };

  return (
    <div>
      <PageHeader
        title="10 · Marketing & Growth"
        subtitle="Campaign management with spend approval gating (>= $1,000), SEO center, and CSV/JSON import."
        actions={
          <>
            <button type="button" onClick={() => onOpenImport?.('campaigns')} className={btnSecondaryCls}><Upload className="h-3.5 w-3.5" /> Import Campaigns</button>
            <button type="button" onClick={() => onOpenImport?.('seo_items')} className={btnSecondaryCls}><Upload className="h-3.5 w-3.5" /> Import SEO</button>
          </>
        }
      />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-4 p-4 space-y-4">
          <form onSubmit={handleCampaign} className="space-y-3">
            <h3 className="font-display text-sm font-bold text-white flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-amber-400" /> New Campaign (Spend Gated)
            </h3>
            <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Campaign Name" />
            <input value={objective} onChange={(e) => setObjective(e.target.value)} className={inputCls} placeholder="Objective (optional or AI-drafted)" />
            <input value={audience} onChange={(e) => setAudience(e.target.value)} className={inputCls} placeholder="Target Audience" />
            <input value={channels} onChange={(e) => setChannels(e.target.value)} className={inputCls} placeholder="Channels" />
            <input type="number" min="0" value={budgetUsd} onChange={(e) => setBudgetUsd(Number(e.target.value))} className={inputCls} placeholder="Budget USD" />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={suggestingBrief || !name.trim()}
                onClick={async () => {
                  setSuggestingBrief(true);
                  try {
                    const res = await apiCall('/api/campaigns/suggest-brief', {
                      method: 'POST',
                      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, name, budgetUsd }),
                    });
                    setObjective(res.brief.objective);
                    setAudience(res.brief.audience);
                    setChannels(res.brief.channels);
                    notify(`AI strategy drafted via ${res.provider}.`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Strategy failed', 'error');
                  } finally {
                    setSuggestingBrief(false);
                  }
                }}
                className={`${btnSecondaryCls} flex-1 justify-center`}
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-400" /> {suggestingBrief ? 'Drafting…' : 'AI Brief'}
              </button>
              <button type="submit" className={`${btnPrimaryCls} flex-1 justify-center`}><Plus className="h-3.5 w-3.5" /> Create</button>
            </div>
          </form>

          <form onSubmit={handleSeo} className="space-y-2 pt-3 border-t border-slate-800">
            <h4 className="text-xs font-bold text-slate-200">Add SEO Keyword Audit</h4>
            <input value={keyword} onChange={(e) => setKeyword(e.target.value)} className={inputCls} placeholder="Target keyword…" />
            <button type="submit" className={`${btnSecondaryCls} w-full justify-center`}>Add SEO Item</button>
          </form>
        </Panel>

        <div className="lg:col-span-8 space-y-4">
          <Panel className="overflow-x-auto">
            <div className="p-3 border-b border-slate-800 flex flex-wrap gap-2">
              <input value={campSearch} onChange={(e) => setCampSearch(e.target.value)} className={`${inputCls} max-w-xs`} placeholder="Search campaigns…" />
              <select value={campStatus} onChange={(e) => setCampStatus(e.target.value)} className={`${inputCls} max-w-[160px]`}>
                <option value="all">All Statuses</option>
                <option value="draft">Draft</option>
                <option value="pending_approval">Pending Approval</option>
                <option value="approved">Approved</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="completed">Completed</option>
              </select>
            </div>
            <table className="w-full text-xs">
              <thead className="border-b border-slate-800 text-slate-500 text-left">
                <tr><th className="p-3">Campaign</th><th className="p-3">Channels</th><th className="p-3">Budget</th><th className="p-3">Status</th><th className="p-3"></th></tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredCampaigns.map((c) => (
                  <tr key={c.id}>
                    <td className="p-3">
                      <div className="font-bold text-white">{c.name}</div>
                      {(c.objective || c.audience) && (
                        <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-xs">{c.objective}{c.audience ? ` · ${c.audience}` : ''}</div>
                      )}
                    </td>
                    <td className="p-3 text-slate-400">{c.channels}</td>
                    <td className="p-3 font-mono text-emerald-400">{formatCurrency(c.budgetUsd)}</td>
                    <td className="p-3">
                      <select
                        value={c.status}
                        onChange={async (e) => {
                          await apiCall(`/api/resources/campaigns/${c.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: e.target.value }),
                          });
                          await onRefresh();
                        }}
                        className="rounded-lg bg-[#070b15] border border-slate-700 px-2 py-1 text-[10px] text-slate-200"
                      >
                        <option value="draft">draft</option>
                        <option value="pending_approval">pending_approval</option>
                        <option value="approved">approved</option>
                        <option value="active">active</option>
                        <option value="paused">paused</option>
                        <option value="completed">completed</option>
                      </select>
                    </td>
                    <td className="p-3 text-right whitespace-nowrap space-x-2">
                      <button aria-label="Edit campaign"
                        type="button"
                        onClick={() => setEditingCamp({ id: c.id, name: c.name, objective: c.objective || '', audience: c.audience || '', channels: c.channels || '', budgetUsd: c.budgetUsd })}
                        className="text-slate-400 hover:text-sky-400 cursor-pointer"
                        title="Edit campaign"
                      >
                        <Edit3 className="h-3.5 w-3.5 inline" />
                      </button>
                      <button aria-label="Delete"
                        type="button"
                        onClick={async () => {
                          await apiCall(`/api/resources/campaigns/${c.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                          notify('Campaign deleted.', 'info');
                          await onRefresh();
                        }}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Panel>
          <Panel className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="font-display text-sm font-bold text-white">SEO Backlog ({filteredSeo.length}/{data.seoItems.length})</h3>
              <select value={seoStatusFilter} onChange={(e) => setSeoStatusFilter(e.target.value)} className={`${inputCls} max-w-[140px]`}>
                <option value="all">All Statuses</option>
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="resolved">Resolved</option>
              </select>
            </div>
            <div className="space-y-2">
              {filteredSeo.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white">{s.keyword} <span className="font-mono text-[9px] uppercase text-slate-500 ml-1">{s.priority}</span></div>
                    <div className="text-[10px] text-slate-400">{s.auditIssue || s.recommendation}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={analyzingSeoId === s.id}
                      onClick={async () => {
                        setAnalyzingSeoId(s.id);
                        try {
                          const res = await apiCall(`/api/seo/${s.id}/analyze`, {
                            method: 'POST',
                            body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                          });
                          notify(`SEO audit updated via ${res.provider}.`, 'success');
                          await onRefresh();
                        } catch (err) {
                          notify(err instanceof Error ? err.message : 'SEO analyze failed', 'error');
                        } finally {
                          setAnalyzingSeoId(null);
                        }
                      }}
                      className={btnSecondaryCls}
                    >
                      <Sparkles className="h-3 w-3 text-sky-400" /> {analyzingSeoId === s.id ? 'Analyzing…' : 'AI Audit'}
                    </button>
                    <select
                      value={s.status}
                      onChange={async (e) => {
                        await apiCall(`/api/resources/seo-items/${s.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: e.target.value }),
                        });
                        await onRefresh();
                      }}
                      className="rounded-lg bg-[#0c1322] border border-slate-700 px-2 py-1 text-[10px] text-slate-200"
                    >
                      <option value="open">open</option>
                      <option value="in_progress">in_progress</option>
                      <option value="resolved">resolved</option>
                    </select>
                    <button aria-label="Edit SEO item"
                      type="button"
                      onClick={() => setEditingSeo({ id: s.id, keyword: s.keyword, priority: s.priority || 'medium', recommendation: s.recommendation || '' })}
                      className="text-slate-400 hover:text-sky-400 cursor-pointer"
                      title="Edit SEO item"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button aria-label="Delete"
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/resources/seo-items/${s.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                        await onRefresh();
                      }}
                      className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>
      {editingCamp && (
        <ModalShell title="Edit Campaign" onClose={() => setEditingCamp(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/campaigns/${editingCamp.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...editingCamp }),
              });
              setEditingCamp(null);
              notify('Campaign updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingCamp.name} onChange={(e) => setEditingCamp({ ...editingCamp, name: e.target.value })} className={inputCls} placeholder="Campaign Name" />
            <input value={editingCamp.objective} onChange={(e) => setEditingCamp({ ...editingCamp, objective: e.target.value })} className={inputCls} placeholder="Objective" />
            <input value={editingCamp.audience} onChange={(e) => setEditingCamp({ ...editingCamp, audience: e.target.value })} className={inputCls} placeholder="Audience" />
            <div className="grid grid-cols-2 gap-2">
              <input value={editingCamp.channels} onChange={(e) => setEditingCamp({ ...editingCamp, channels: e.target.value })} className={inputCls} placeholder="Channels" />
              <input type="number" min="0" value={editingCamp.budgetUsd} onChange={(e) => setEditingCamp({ ...editingCamp, budgetUsd: Number(e.target.value) })} className={inputCls} placeholder="Budget USD" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingCamp(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Campaign</button>
            </div>
          </form>
        </ModalShell>
      )}
      {editingSeo && (
        <ModalShell title="Edit SEO Backlog Item" onClose={() => setEditingSeo(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/seo-items/${editingSeo.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ workspaceId: data.activeWorkspaceId, keyword: editingSeo.keyword, priority: editingSeo.priority, recommendation: editingSeo.recommendation }),
              });
              setEditingSeo(null);
              notify('SEO item updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingSeo.keyword} onChange={(e) => setEditingSeo({ ...editingSeo, keyword: e.target.value })} className={inputCls} />
            <select value={editingSeo.priority} onChange={(e) => setEditingSeo({ ...editingSeo, priority: e.target.value })} className={inputCls}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
            <textarea rows={3} value={editingSeo.recommendation} onChange={(e) => setEditingSeo({ ...editingSeo, recommendation: e.target.value })} className={inputCls} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingSeo(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save SEO Item</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}

export function SalesModule({ data, onRefresh, apiCall, notify, onOpenImport }: ModuleProps) {
  const [tab, setTab] = useState<'pipeline' | 'proposals' | 'contracts'>('pipeline');
  const [title, setTitle] = useState('');
  const [oppClientId, setOppClientId] = useState('');
  const [valueUsd, setValueUsd] = useState(12000);
  const [probabilityPct, setProbabilityPct] = useState(50);
  const [stageFilter, setStageFilter] = useState('all');
  const [propTitle, setPropTitle] = useState('');
  const [propClientId, setPropClientId] = useState('');
  const [propAmt, setPropAmt] = useState(8000);
  const [conTitle, setConTitle] = useState('');
  const [conClientId, setConClientId] = useState('');
  const [conVal, setConVal] = useState(15000);
  const [analyzingOppId, setAnalyzingOppId] = useState<string | null>(null);
  const [dealStrategy, setDealStrategy] = useState<{ title: string; text: string; provider: string } | null>(null);
  const [editingOpp, setEditingOpp] = useState<{ id: string; title: string; clientId: string; valueUsd: number; probabilityPct: number } | null>(null);

  const visibleOpps = data.opportunities.filter((o) => stageFilter === 'all' || o.stage === stageFilter);
  const weightedForecast = data.opportunities.reduce((sum, o) => sum + o.valueUsd * (o.probabilityPct / 100), 0);

  return (
    <div>
      <PageHeader
        title="11 · Sales & Proposals"
        subtitle="Opportunity pipeline, proposals, contracts awaiting human approval, CSV import, and weighted forecast."
        actions={
          <button type="button" onClick={() => onOpenImport?.('opportunities')} className={btnSecondaryCls}>
            <Upload className="h-3.5 w-3.5" /> Import Deals CSV
          </button>
        }
      />
      <HonestNotice
        tone="sky"
        title="Forecast Notice"
        message={`Weighted pipeline estimate (${formatCurrency(weightedForecast)}) is calculated strictly from open opportunity amounts × assigned probability. It is NOT realized revenue.`}
      />

      <div className="flex gap-2 mb-4">
        {(['pipeline', 'proposals', 'contracts'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${tab === t ? 'bg-orange-500 text-white' : 'bg-[#0c1322] border border-slate-700/60 text-slate-300'}`}>
            {t}
          </button>
        ))}
      </div>

      {tab === 'pipeline' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">Add Opportunity</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/resources/opportunities', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title, clientId: oppClientId || null, valueUsd: Number(valueUsd), probabilityPct: Number(probabilityPct), stage: 'proposal' }) });
                setTitle('');
                notify('Opportunity added.', 'success');
                await onRefresh();
              }}
              className="space-y-3"
            >
              <input required value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} placeholder="Deal title" />
              <select value={oppClientId} onChange={(e) => setOppClientId(e.target.value)} className={inputCls}>
                <option value="">Link Client (optional)</option>
                {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input type="number" min="0" value={valueUsd} onChange={(e) => setValueUsd(Number(e.target.value))} className={inputCls} placeholder="Deal Value USD" />
              <input type="number" min="0" max="100" value={probabilityPct} onChange={(e) => setProbabilityPct(Number(e.target.value))} className={inputCls} placeholder="Probability %" />
              <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Save Deal</button>
            </form>
          </Panel>
          <Panel className="lg:col-span-8 overflow-x-auto">
            <div className="p-3 border-b border-slate-800 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white">Pipeline ({visibleOpps.length}/{data.opportunities.length})</span>
              <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className={`${inputCls} max-w-[160px]`}>
                <option value="all">All Stages</option>
                <option value="lead">Lead</option>
                <option value="qualified">Qualified</option>
                <option value="proposal">Proposal</option>
                <option value="negotiation">Negotiation</option>
                <option value="closed_won">Closed Won</option>
                <option value="closed_lost">Closed Lost</option>
              </select>
            </div>
            <table className="w-full text-xs">
              <thead className="border-b border-slate-800 text-slate-500 text-left">
                <tr><th className="p-3">Opportunity</th><th className="p-3">Stage</th><th className="p-3">Value</th><th className="p-3">Prob.</th><th className="p-3"></th></tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {visibleOpps.map((o) => {
                  const client = data.clients.find((c) => c.id === o.clientId);
                  return (
                  <tr key={o.id}>
                    <td className="p-3"><div className="font-bold text-white">{o.title}</div>{client && <div className="text-[10px] text-sky-400">{client.name}</div>}</td>
                    <td className="p-3">
                      <select
                        value={o.stage}
                        onChange={async (e) => {
                          await apiCall(`/api/resources/opportunities/${o.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ workspaceId: data.activeWorkspaceId, stage: e.target.value }),
                          });
                          await onRefresh();
                        }}
                        className="rounded-lg bg-[#070b15] border border-slate-700 px-2 py-1 text-[10px] text-slate-200"
                      >
                        <option value="lead">lead</option>
                        <option value="qualified">qualified</option>
                        <option value="proposal">proposal</option>
                        <option value="negotiation">negotiation</option>
                        <option value="closed_won">closed_won</option>
                        <option value="closed_lost">closed_lost</option>
                      </select>
                    </td>
                    <td className="p-3 font-mono text-emerald-400">{formatCurrency(o.valueUsd)}</td>
                    <td className="p-3 font-mono text-slate-300">{o.probabilityPct}%</td>
                    <td className="p-3 text-right flex justify-end gap-1.5">
                      <button
                        type="button"
                        disabled={analyzingOppId === o.id}
                        onClick={async () => {
                          setAnalyzingOppId(o.id);
                          try {
                            const res = await apiCall(`/api/opportunities/${o.id}/analyze`, {
                              method: 'POST',
                              body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                            });
                            setDealStrategy({ title: o.title, text: res.strategy, provider: res.provider });
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Strategy failed', 'error');
                          } finally {
                            setAnalyzingOppId(null);
                          }
                        }}
                        className={btnSecondaryCls}
                      >
                        <Sparkles className="h-3 w-3 text-sky-400" /> {analyzingOppId === o.id ? '…' : 'AI Strategy'}
                      </button>
                      <button aria-label="Edit opportunity"
                        type="button"
                        onClick={() => setEditingOpp({ id: o.id, title: o.title, clientId: o.clientId || '', valueUsd: o.valueUsd, probabilityPct: o.probabilityPct })}
                        className="text-slate-400 hover:text-sky-400 cursor-pointer"
                        title="Edit opportunity"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button aria-label="Delete" type="button" onClick={async () => { await apiCall(`/api/resources/opportunities/${o.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
            {dealStrategy && (
              <div className="p-3 border-t border-sky-500/30 bg-[#070b15] text-xs">
                <div className="flex justify-between gap-2 mb-1">
                  <span className="font-semibold text-sky-400">AI Win-Strategy: {dealStrategy.title}</span>
                  <span className="font-mono text-[10px] text-slate-500">{dealStrategy.provider}</span>
                </div>
                <div className="text-slate-200 whitespace-pre-wrap leading-relaxed">{dealStrategy.text}</div>
              </div>
            )}
          </Panel>
        </div>
      )}

      {tab === 'proposals' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">Create Proposal</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/resources/proposals', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: propTitle, clientId: propClientId || null, amountUsd: Number(propAmt), status: 'draft', validUntil: isoDay(30) }) });
                setPropTitle('');
                notify('Proposal saved.', 'success');
                await onRefresh();
              }}
              className="space-y-3"
            >
              <input required value={propTitle} onChange={(e) => setPropTitle(e.target.value)} className={inputCls} placeholder="Proposal title" />
              <select value={propClientId} onChange={(e) => setPropClientId(e.target.value)} className={inputCls}>
                <option value="">Link Client (optional)</option>
                {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input type="number" min="0" value={propAmt} onChange={(e) => setPropAmt(Number(e.target.value))} className={inputCls} />
              <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Add Proposal</button>
            </form>
          </Panel>
          <Panel className="lg:col-span-8 p-4 space-y-2.5">
            {data.proposals.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs">
                <div><div className="font-bold text-white">{p.title}</div><div className="text-[10px] text-slate-500">Valid until {p.validUntil || 'TBD'} · {formatCurrency(p.amountUsd)}</div></div>
                <div className="flex items-center gap-2">
                  <select
                    value={p.status}
                    onChange={async (e) => {
                      await apiCall(`/api/resources/proposals/${p.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: e.target.value }) });
                      await onRefresh();
                    }}
                    className="rounded-lg bg-[#0c1322] border border-slate-700 px-2 py-1 text-[10px] text-slate-200"
                  >
                    <option value="draft">draft</option>
                    <option value="sent">sent</option>
                    <option value="accepted">accepted</option>
                    <option value="declined">declined</option>
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiCall('/api/resources/contracts', {
                        method: 'POST',
                        body: JSON.stringify({
                          workspaceId: data.activeWorkspaceId,
                          title: `${p.title} Agreement`,
                          clientId: p.clientId || null,
                          valueUsd: p.amountUsd,
                          status: 'awaiting_approval',
                          startDate: new Date().toISOString().slice(0, 10),
                          renewalDate: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
                        }),
                      });
                      notify('Draft contract created from proposal (awaiting approval).', 'success');
                      await onRefresh();
                    }}
                    className={btnSecondaryCls}
                    title="Convert to Contract"
                  >
                    <FileSignature className="h-3 w-3 text-sky-400" /> Contract
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const client = data.clients.find((c) => c.id === p.clientId);
                      await apiCall('/api/resources/invoices', {
                        method: 'POST',
                        body: JSON.stringify({
                          workspaceId: data.activeWorkspaceId,
                          clientId: p.clientId || null,
                          counterparty: client?.name || p.title,
                          type: 'receivable',
                          category: 'Proposal',
                          amountUsd: p.amountUsd,
                          status: 'sent',
                          dueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
                        }),
                      });
                      notify('Receivable invoice generated from proposal.', 'success');
                      await onRefresh();
                    }}
                    className={btnSecondaryCls}
                    title="Generate Receivable Invoice"
                  >
                    <Receipt className="h-3 w-3 text-emerald-400" /> Invoice
                  </button>
                  <button aria-label="Delete" type="button" onClick={async () => { await apiCall(`/api/resources/proposals/${p.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </Panel>
        </div>
      )}

      {tab === 'contracts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel className="lg:col-span-4 p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">Draft Contract (Approval Gated)</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiCall('/api/resources/contracts', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: conTitle, clientId: conClientId || null, valueUsd: Number(conVal), status: 'awaiting_approval', startDate: isoDay(0), renewalDate: isoDay(365) }) });
                setConTitle('');
                notify('Contract saved as awaiting_approval.', 'info');
                await onRefresh();
              }}
              className="space-y-3"
            >
              <input required value={conTitle} onChange={(e) => setConTitle(e.target.value)} className={inputCls} placeholder="Contract title" />
              <select value={conClientId} onChange={(e) => setConClientId(e.target.value)} className={inputCls}>
                <option value="">Link Client (optional)</option>
                {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input type="number" min="0" value={conVal} onChange={(e) => setConVal(Number(e.target.value))} className={inputCls} />
              <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Save Contract</button>
            </form>
          </Panel>
          <Panel className="lg:col-span-8 p-4 space-y-2">
            {data.contracts.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs">
                <div><div className="font-bold text-white">{c.title}</div><div className="text-[10px] text-slate-500">Renewal: {c.renewalDate || 'TBD'} · {formatCurrency(c.valueUsd)}</div></div>
                <div className="flex items-center gap-2">
                  <select
                    value={c.status}
                    onChange={async (e) => {
                      await apiCall(`/api/resources/contracts/${c.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: e.target.value }) });
                      await onRefresh();
                    }}
                    className="rounded-lg bg-[#0c1322] border border-slate-700 px-2 py-1 text-[10px] text-slate-200"
                  >
                    <option value="awaiting_approval">awaiting_approval</option>
                    <option value="active">active</option>
                    <option value="expired">expired</option>
                    <option value="rejected">rejected</option>
                  </select>
                  {c.status === 'awaiting_approval' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/resources/contracts/${c.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: 'active' }) });
                        notify(`Contract "${c.title}" approved & activated.`, 'success');
                        await onRefresh();
                      }}
                      className={btnSecondaryCls}
                    >
                      <CheckCircle2 className="h-3 w-3 text-emerald-400" /> Approve
                    </button>
                  )}
                  <button aria-label="Delete" type="button" onClick={async () => { await apiCall(`/api/resources/contracts/${c.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </Panel>
        </div>
      )}
      {editingOpp && (
        <ModalShell title="Edit Opportunity" onClose={() => setEditingOpp(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/opportunities/${editingOpp.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  workspaceId: data.activeWorkspaceId,
                  title: editingOpp.title,
                  clientId: editingOpp.clientId || null,
                  valueUsd: Number(editingOpp.valueUsd),
                  probabilityPct: Number(editingOpp.probabilityPct),
                }),
              });
              setEditingOpp(null);
              notify('Opportunity updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingOpp.title} onChange={(e) => setEditingOpp({ ...editingOpp, title: e.target.value })} className={inputCls} />
            <select value={editingOpp.clientId} onChange={(e) => setEditingOpp({ ...editingOpp, clientId: e.target.value })} className={inputCls}>
              <option value="">No linked client</option>
              {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" min="0" value={editingOpp.valueUsd} onChange={(e) => setEditingOpp({ ...editingOpp, valueUsd: Number(e.target.value) })} className={inputCls} placeholder="Value USD" />
              <input type="number" min="0" max="100" value={editingOpp.probabilityPct} onChange={(e) => setEditingOpp({ ...editingOpp, probabilityPct: Number(e.target.value) })} className={inputCls} placeholder="Probability %" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingOpp(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Deal</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}

export function SupportModule({ data, onRefresh, apiCall, notify, onOpenImport, onOpenKnowledgeRag }: ModuleProps) {
  const [subject, setSubject] = useState('');
  const [ticketClientId, setTicketClientId] = useState('');
  const [desc, setDesc] = useState('');
  const [priority, setPriority] = useState('medium');
  const [ticketSearch, setTicketSearch] = useState('');
  const [ticketFilter, setTicketFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [ticketPriorityFilter, setTicketPriorityFilter] = useState('all');
  const [kbTitle, setKbTitle] = useState('');
  const [kbSummary, setKbSummary] = useState('');
  const [kbSearch, setKbSearch] = useState('');
  const [triagingId, setTriagingId] = useState<string | null>(null);
  const [editingTicket, setEditingTicket] = useState<{ id: string; subject: string; description: string; priority: string } | null>(null);
  const [editingKb, setEditingKb] = useState<{ id: string; title: string; scope: string; summary: string } | null>(null);
  const filteredTickets = data.tickets.filter((t) => {
    const matchStatus = ticketFilter === 'all' || t.status === ticketFilter;
    const matchPriority = ticketPriorityFilter === 'all' || t.priority === ticketPriorityFilter;
    const matchText = !ticketSearch.trim() || `${t.code} ${t.subject} ${t.description}`.toLowerCase().includes(ticketSearch.toLowerCase());
    return matchStatus && matchPriority && matchText;
  });
  const filteredKb = data.knowledgeItems.filter(
    (k) => !kbSearch.trim() || `${k.title} ${k.summary} ${k.scope}`.toLowerCase().includes(kbSearch.toLowerCase()),
  );

  const handleTriage = async (id: string) => {
    setTriagingId(id);
    try {
      await apiCall(`/api/tickets/${id}/triage`, { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId }) });
      notify('AI drafted support response for review.', 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'AI triage failed', 'error');
    } finally {
      setTriagingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="12 · Customer Success"
        subtitle="Support ticket desk, AI triage & reply drafts, knowledge base CRUD, and CSV import."
        actions={
          <>
            {onOpenKnowledgeRag && (
              <button type="button" onClick={onOpenKnowledgeRag} className={btnSecondaryCls}>
                <BookOpen className="h-3.5 w-3.5 text-sky-400" /> Full RAG Hub
              </button>
            )}
            <button type="button" onClick={() => onOpenImport?.('knowledge_items')} className={btnSecondaryCls}>
              <Upload className="h-3.5 w-3.5" /> Import KB CSV
            </button>
          </>
        }
      />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-4 p-4 space-y-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall('/api/resources/tickets', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, clientId: ticketClientId || null, subject, description: desc, priority, status: 'open' }) });
              setSubject(''); setDesc('');
              notify('Support ticket logged.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <h3 className="font-display text-sm font-bold text-white">Open Support Ticket</h3>
            <input required value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls} placeholder="Ticket Subject" />
            <select value={ticketClientId} onChange={(e) => setTicketClientId(e.target.value)} className={inputCls}>
              <option value="">Link Client (optional)</option>
              {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className={inputCls}>
              <option value="low">Low Priority</option>
              <option value="medium">Medium Priority</option>
              <option value="high">High Priority</option>
              <option value="urgent">Urgent Priority</option>
            </select>
            <textarea rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} className={inputCls} placeholder="Details & urgency" />
            <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Create Ticket</button>
          </form>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall('/api/resources/knowledge-items', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: kbTitle, summary: kbSummary, scope: 'Support Knowledge Base' }) });
              setKbTitle(''); setKbSummary('');
              notify('Knowledge article added.', 'success');
              await onRefresh();
            }}
            className="space-y-2.5 pt-4 border-t border-slate-800"
          >
            <h4 className="text-xs font-bold text-slate-200">Add Knowledge Article</h4>
            <input required value={kbTitle} onChange={(e) => setKbTitle(e.target.value)} className={inputCls} placeholder="Article title" />
            <textarea required rows={2} value={kbSummary} onChange={(e) => setKbSummary(e.target.value)} className={inputCls} placeholder="Policy or answer summary…" />
            <button type="submit" className={`${btnSecondaryCls} w-full justify-center`}>Save Article</button>
          </form>
        </Panel>

        <div className="lg:col-span-8 space-y-4">
          <Panel className="p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white">Tickets ({filteredTickets.length}/{data.tickets.length})</h3>
              <div className="flex flex-wrap gap-2">
                <input value={ticketSearch} onChange={(e) => setTicketSearch(e.target.value)} className={`${inputCls} max-w-[170px]`} placeholder="Search tickets…" />
                <select value={ticketPriorityFilter} onChange={(e) => setTicketPriorityFilter(e.target.value)} className={`${inputCls} max-w-[130px]`}>
                  <option value="all">All Priorities</option>
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
                <select value={ticketFilter} onChange={(e) => setTicketFilter(e.target.value as any)} className={`${inputCls} max-w-[130px]`}>
                  <option value="all">All Statuses</option>
                  <option value="open">Open</option>
                  <option value="resolved">Resolved</option>
                </select>
              </div>
            </div>
            {filteredTickets.map((t) => (
              <div key={t.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-white"><span className="font-mono text-orange-400 mr-1.5">{t.code}</span>{t.subject} <span className="ml-1.5 font-mono text-[9px] uppercase text-slate-400">{t.priority}</span></div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge status={t.status} />
                    <button type="button" disabled={triagingId === t.id} onClick={() => handleTriage(t.id)} className={btnSecondaryCls}>
                      <Sparkles className="h-3 w-3 text-orange-400" /> {triagingId === t.id ? 'Drafting…' : 'AI Draft Reply'}
                    </button>
                    {t.status !== 'resolved' ? (
                      <button type="button" onClick={async () => { await apiCall(`/api/resources/tickets/${t.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: 'resolved' }) }); notify('Ticket resolved.', 'success'); await onRefresh(); }} className={btnSecondaryCls}>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Resolve
                      </button>
                    ) : (
                      <button type="button" onClick={async () => { await apiCall(`/api/resources/tickets/${t.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: 'open' }) }); notify('Ticket reopened.', 'info'); await onRefresh(); }} className={btnSecondaryCls}>
                        Reopen
                      </button>
                    )}
                    <button aria-label="Edit ticket"
                      type="button"
                      onClick={() => setEditingTicket({ id: t.id, subject: t.subject, description: t.description || '', priority: t.priority })}
                      className="text-slate-400 hover:text-sky-400 cursor-pointer"
                      title="Edit ticket"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button aria-label="Delete" type="button" onClick={async () => { await apiCall(`/api/resources/tickets/${t.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
                <div className="text-[11px] text-slate-400">{t.description}</div>
                <div className="flex items-center gap-1 pt-0.5">
                  <span className="text-[10px] text-slate-500 mr-1">CSAT:</span>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/resources/tickets/${t.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ workspaceId: data.activeWorkspaceId, satisfactionRating: n }),
                        });
                        notify(`Recorded CSAT rating ${n}/5.`, 'success');
                        await onRefresh();
                      }}
                      className="cursor-pointer"
                      title={`Rate ${n}/5`}
                    >
                      <Star className={`h-3 w-3 ${(t.satisfactionRating || 0) >= n ? 'text-amber-400 fill-amber-400' : 'text-slate-600'}`} />
                    </button>
                  ))}
                  {t.satisfactionRating ? <span className="font-mono text-[10px] text-amber-400 ml-1">{t.satisfactionRating}/5</span> : null}
                </div>
                {t.resolutionNote && (
                  <div className="rounded-lg bg-[#0c1322] border border-sky-500/20 p-2.5 text-[11px] text-sky-200 whitespace-pre-wrap">
                    <strong className="text-sky-400 block mb-0.5">AI Reply Draft (Human Review Required):</strong>
                    {t.resolutionNote}
                  </div>
                )}
              </div>
            ))}
          </Panel>
          <Panel className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h3 className="font-display text-sm font-bold text-white">Knowledge Base ({filteredKb.length}/{data.knowledgeItems.length})</h3>
              <input value={kbSearch} onChange={(e) => setKbSearch(e.target.value)} className={`${inputCls} max-w-xs`} placeholder="Search articles…" />
            </div>
            <div className="space-y-2">
              {filteredKb.map((k) => (
                <div key={k.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs flex justify-between gap-2">
                  <div>
                    <div className="font-bold text-white">{k.title} <span className="text-[10px] text-sky-400 ml-1">{k.scope}</span></div>
                    <p className="text-slate-400 mt-1">{k.summary}</p>
                  </div>
                  <div className="flex items-start gap-2 shrink-0">
                    <button aria-label="Edit article"
                      type="button"
                      onClick={() => setEditingKb({ id: k.id, title: k.title, scope: k.scope, summary: k.summary })}
                      className="text-slate-400 hover:text-sky-400 cursor-pointer"
                      title="Edit article"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button aria-label="Delete" type="button" onClick={async () => { await apiCall(`/api/resources/knowledge-items/${k.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 shrink-0 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>
      {editingTicket && (
        <ModalShell title="Edit Support Ticket" onClose={() => setEditingTicket(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/tickets/${editingTicket.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ workspaceId: data.activeWorkspaceId, subject: editingTicket.subject, description: editingTicket.description, priority: editingTicket.priority }),
              });
              setEditingTicket(null);
              notify('Ticket updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingTicket.subject} onChange={(e) => setEditingTicket({ ...editingTicket, subject: e.target.value })} className={inputCls} />
            <select value={editingTicket.priority} onChange={(e) => setEditingTicket({ ...editingTicket, priority: e.target.value })} className={inputCls}>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
            <textarea rows={4} value={editingTicket.description} onChange={(e) => setEditingTicket({ ...editingTicket, description: e.target.value })} className={inputCls} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingTicket(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Ticket</button>
            </div>
          </form>
        </ModalShell>
      )}
      {editingKb && (
        <ModalShell title="Edit Knowledge Article" onClose={() => setEditingKb(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/knowledge-items/${editingKb.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: editingKb.title, scope: editingKb.scope, summary: editingKb.summary }),
              });
              setEditingKb(null);
              notify('Knowledge article updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingKb.title} onChange={(e) => setEditingKb({ ...editingKb, title: e.target.value })} className={inputCls} />
            <input required value={editingKb.scope} onChange={(e) => setEditingKb({ ...editingKb, scope: e.target.value })} className={inputCls} />
            <textarea required rows={4} value={editingKb.summary} onChange={(e) => setEditingKb({ ...editingKb, summary: e.target.value })} className={inputCls} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingKb(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Article</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
