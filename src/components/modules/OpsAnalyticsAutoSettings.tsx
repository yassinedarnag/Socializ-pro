import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Play, Download, ShieldCheck, Database, Cpu, Upload, Trash2, BookOpen, Sparkles, CheckCircle2, XCircle, Edit3, RefreshCw } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import {
  buildCsv,
  computeFinancialStatements,
  computeWorkforceTelemetry,
  formatCurrency,
} from '../../utils/bosMetrics.ts';
import {
  analyzeWorkspaceIntelligence,
  buildExecutiveMarkdownReport,
  computeDepartmentScorecards,
  computeModelPerformance,
  computeRagAnalytics,
} from '../../utils/intelligenceEngine.ts';
import { DataImportPanel } from './DataImportModal.tsx';
import { EnterpriseLabsPanel } from './EnterpriseLabsPanel.tsx';
import {
  HonestNotice,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  type ModuleProps,
} from './shared.tsx';

export function OperationsModule({ data, onRefresh, apiCall, notify, onOpenImport }: ModuleProps) {
  const [projName, setProjName] = useState('');
  const [projBudget, setProjBudget] = useState(2500);
  const [sopTitle, setSopTitle] = useState('');
  const [sopBody, setSopBody] = useState('');
  const [sopSearch, setSopSearch] = useState('');
  const [supplier, setSupplier] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [procAmt, setProcAmt] = useState(500);
  const [draftingSop, setDraftingSop] = useState(false);
  const [syncingSops, setSyncingSops] = useState(false);
  const [editingSop, setEditingSop] = useState<{ id: string; title: string; category: string; version: string; content: string } | null>(null);
  const [editingProj, setEditingProj] = useState<{ id: string; name: string; budgetUsd: number } | null>(null);
  const filteredSops = data.sops.filter(
    (s) => !sopSearch.trim() || `${s.title} ${s.content} ${s.category}`.toLowerCase().includes(sopSearch.toLowerCase()),
  );

  return (
    <div>
      <PageHeader
        title="15 · Operations & SOPs"
        subtitle="Active projects, vendor procurements with approval controls, AI SOP drafting, and Knowledge Base RAG sync."
        actions={
          <>
            <button
              type="button"
              disabled={syncingSops}
              onClick={async () => {
                setSyncingSops(true);
                try {
                  const res = await apiCall('/api/knowledge/sync-sops', {
                    method: 'POST',
                    body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                  });
                  notify(`Synced ${res.syncedCount ?? res.synced ?? 0} SOP(s) into RAG Knowledge Base.`, 'success');
                  await onRefresh();
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'SOP sync failed', 'error');
                } finally {
                  setSyncingSops(false);
                }
              }}
              className={btnSecondaryCls}
            >
              <BookOpen className="h-3.5 w-3.5 text-sky-400" /> {syncingSops ? 'Syncing…' : 'Sync SOPs to RAG'}
            </button>
            <button
              type="button"
              onClick={() => {
                const csv = buildCsv(
                  ['name', 'status', 'progressPct', 'budgetUsd'],
                  data.projects.map((p) => [p.name, p.status, p.progressPct, p.budgetUsd]),
                );
                const blob = new Blob([csv], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = 'multiverse-projects.csv'; a.click();
                URL.revokeObjectURL(url);
              }}
              className={btnSecondaryCls}
            >
              <Download className="h-3.5 w-3.5" /> Export Projects
            </button>
            <button type="button" onClick={() => onOpenImport?.('sops')} className={btnSecondaryCls}>
              <Upload className="h-3.5 w-3.5" /> Import SOPs CSV
            </button>
          </>
        }
      />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-4 p-4 space-y-4">
          <form onSubmit={async (e) => { e.preventDefault(); await apiCall('/api/resources/projects', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, name: projName, status: 'active', progressPct: 0, budgetUsd: Number(projBudget) || 0 }) }); setProjName(''); notify('Project created.', 'success'); await onRefresh(); }} className="space-y-2.5">
            <h3 className="font-display text-sm font-bold text-white">New Project</h3>
            <input required value={projName} onChange={(e) => setProjName(e.target.value)} className={inputCls} placeholder="Project Name" />
            <input type="number" min="0" value={projBudget} onChange={(e) => setProjBudget(Number(e.target.value))} className={inputCls} placeholder="Budget USD" />
            <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Add Project</button>
          </form>
          <form onSubmit={async (e) => { e.preventDefault(); await apiCall('/api/resources/procurements', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, supplier, itemDescription: itemDesc, amountUsd: Number(procAmt), status: 'pending_approval' }) }); setSupplier(''); setItemDesc(''); notify('Procurement request queued.', 'info'); await onRefresh(); }} className="space-y-2.5 pt-3 border-t border-slate-800">
            <h3 className="font-display text-sm font-bold text-white">Procurement Request</h3>
            <input required value={supplier} onChange={(e) => setSupplier(e.target.value)} className={inputCls} placeholder="Supplier" />
            <input required value={itemDesc} onChange={(e) => setItemDesc(e.target.value)} className={inputCls} placeholder="Item / Service" />
            <input type="number" min="0" value={procAmt} onChange={(e) => setProcAmt(Number(e.target.value))} className={inputCls} />
            <button type="submit" className={`${btnSecondaryCls} w-full justify-center`}>Request Purchase</button>
          </form>
          <form onSubmit={async (e) => { e.preventDefault(); await apiCall('/api/resources/sops', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: sopTitle, content: sopBody, category: 'Procedure', version: '1.0' }) }); setSopTitle(''); setSopBody(''); notify('SOP saved.', 'success'); await onRefresh(); }} className="space-y-2.5 pt-3 border-t border-slate-800">
            <h3 className="font-display text-sm font-bold text-white">Add / AI-Draft SOP</h3>
            <input required value={sopTitle} onChange={(e) => setSopTitle(e.target.value)} className={inputCls} placeholder="SOP Title" />
            <textarea required rows={3} value={sopBody} onChange={(e) => setSopBody(e.target.value)} className={inputCls} placeholder="Procedure steps (or click AI Draft)…" />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={draftingSop || !sopTitle.trim()}
                onClick={async () => {
                  setDraftingSop(true);
                  try {
                    const res = await apiCall('/api/operations/generate-sop', {
                      method: 'POST',
                      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: sopTitle.trim(), saveImmediately: false }),
                    });
                    setSopBody(res.content);
                    notify(`SOP drafted via ${res.provider}. Review and save.`, 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'SOP draft failed', 'error');
                  } finally {
                    setDraftingSop(false);
                  }
                }}
                className={`${btnSecondaryCls} flex-1 justify-center`}
              >
                <Sparkles className="h-3.5 w-3.5 text-sky-400" /> {draftingSop ? 'Drafting…' : 'AI Draft'}
              </button>
              <button type="submit" className={`${btnPrimaryCls} flex-1 justify-center`}>Save SOP</button>
            </div>
          </form>
        </Panel>

        <div className="lg:col-span-8 space-y-4">
          <Panel className="p-4 space-y-2.5">
            <h3 className="font-display text-sm font-bold text-white">Projects ({data.projects.length})</h3>
            {data.projects.map((p) => (
              <div key={p.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><div className="font-bold text-white">{p.name}</div><div className="text-[10px] text-slate-500">Budget {formatCurrency(p.budgetUsd)} · {p.progressPct}%</div></div>
                  <div className="flex items-center gap-2">
                    <select
                      value={p.status}
                      onChange={async (e) => {
                        await apiCall(`/api/resources/projects/${p.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: e.target.value }) });
                        await onRefresh();
                      }}
                      className="rounded-lg bg-[#0c1322] border border-slate-700 px-2 py-1 text-[10px] text-slate-200"
                    >
                      <option value="active">active</option>
                      <option value="on_hold">on_hold</option>
                      <option value="completed">completed</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setEditingProj({ id: p.id, name: p.name, budgetUsd: p.budgetUsd })}
                      className="text-slate-400 hover:text-sky-400 cursor-pointer"
                      title="Edit project"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button type="button" onClick={async () => { await apiCall(`/api/resources/projects/${p.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
                <input type="range" min={0} max={100} value={p.progressPct} onChange={async (e) => { await apiCall(`/api/resources/projects/${p.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, progressPct: Number(e.target.value) }) }); await onRefresh(); }} className="w-full accent-orange-500 cursor-pointer" />
              </div>
            ))}
          </Panel>
          <Panel className="p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold text-white">Standard Operating Procedures ({filteredSops.length}/{data.sops.length})</h3>
              <input value={sopSearch} onChange={(e) => setSopSearch(e.target.value)} className={`${inputCls} max-w-xs`} placeholder="Search SOPs…" />
            </div>
            {filteredSops.map((s) => (
              <div key={s.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs flex justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-white">{s.title} <span className="font-mono text-[10px] text-slate-500">v{s.version} · {s.category}</span></div>
                  <p className="text-slate-400 mt-1 whitespace-pre-wrap">{s.content}</p>
                </div>
                <div className="flex items-start gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditingSop({ id: s.id, title: s.title, category: s.category, version: s.version, content: s.content })}
                    className="text-slate-400 hover:text-sky-400 cursor-pointer"
                    title="Edit SOP"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={async () => { await apiCall(`/api/resources/sops/${s.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </Panel>
          <Panel className="p-4 space-y-2">
            <h3 className="font-display text-sm font-bold text-white">Procurement Requests ({data.procurements.length})</h3>
            {data.procurements.map((pr) => (
              <div key={pr.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-xs">
                <div><div className="font-semibold text-white">{pr.supplier}</div><div className="text-[10px] text-slate-400">{pr.itemDescription}</div></div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-emerald-400">{formatCurrency(pr.amountUsd)}</span>
                  <StatusBadge status={pr.status} />
                  {pr.status === 'pending_approval' && (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiCall(`/api/procurements/${pr.id}/decide`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, decision: 'ordered' }) });
                          notify(`Approved procurement from ${pr.supplier}.`, 'success');
                          await onRefresh();
                        }}
                        className={btnSecondaryCls}
                        title="Approve & Order"
                      >
                        <CheckCircle2 className="h-3 w-3 text-emerald-400" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiCall(`/api/procurements/${pr.id}/decide`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, decision: 'rejected' }) });
                          notify(`Rejected procurement from ${pr.supplier}.`, 'info');
                          await onRefresh();
                        }}
                        className={btnSecondaryCls}
                        title="Reject"
                      >
                        <XCircle className="h-3 w-3 text-rose-400" /> Reject
                      </button>
                    </>
                  )}
                  {pr.status === 'ordered' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/procurements/${pr.id}/decide`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, decision: 'delivered' }) });
                        await onRefresh();
                      }}
                      className={btnSecondaryCls}
                    >
                      Mark Delivered
                    </button>
                  )}
                  <button type="button" onClick={async () => { await apiCall(`/api/resources/procurements/${pr.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </Panel>
        </div>
      </div>
      {editingSop && (
        <ModalShell title="Edit Standard Operating Procedure" onClose={() => setEditingSop(null)} maxWidth="max-w-xl">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/sops/${editingSop.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  workspaceId: data.activeWorkspaceId,
                  title: editingSop.title,
                  category: editingSop.category,
                  version: editingSop.version,
                  content: editingSop.content,
                }),
              });
              setEditingSop(null);
              notify('SOP updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingSop.title} onChange={(e) => setEditingSop({ ...editingSop, title: e.target.value })} className={inputCls} placeholder="SOP Title" />
            <div className="grid grid-cols-2 gap-2">
              <input value={editingSop.category} onChange={(e) => setEditingSop({ ...editingSop, category: e.target.value })} className={inputCls} placeholder="Category" />
              <input value={editingSop.version} onChange={(e) => setEditingSop({ ...editingSop, version: e.target.value })} className={inputCls} placeholder="Version" />
            </div>
            <textarea required rows={7} value={editingSop.content} onChange={(e) => setEditingSop({ ...editingSop, content: e.target.value })} className={`${inputCls} font-mono`} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingSop(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save SOP</button>
            </div>
          </form>
        </ModalShell>
      )}
      {editingProj && (
        <ModalShell title="Edit Project" onClose={() => setEditingProj(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/projects/${editingProj.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ workspaceId: data.activeWorkspaceId, name: editingProj.name, budgetUsd: Number(editingProj.budgetUsd) || 0 }),
              });
              setEditingProj(null);
              notify('Project updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingProj.name} onChange={(e) => setEditingProj({ ...editingProj, name: e.target.value })} className={inputCls} />
            <input type="number" min="0" value={editingProj.budgetUsd} onChange={(e) => setEditingProj({ ...editingProj, budgetUsd: Number(e.target.value) })} className={inputCls} placeholder="Budget USD" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingProj(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Project</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}

export function AnalyticsModule({ data }: ModuleProps) {
  const [reportEntity, setReportEntity] = useState<'tasks' | 'clients' | 'invoices' | 'agents' | 'journalEntries'>('tasks');
  const fs = useMemo(() => computeFinancialStatements(data.accounts, data.journalEntries, data.invoices), [data.accounts, data.journalEntries, data.invoices]);
  const telemetry = useMemo(() => computeWorkforceTelemetry(data.agents, data.taskExecutions), [data.agents, data.taskExecutions]);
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
    [data],
  );
  const deptScorecards = useMemo(
    () => computeDepartmentScorecards(data.departments, data.agents, data.tasks, data.taskExecutions),
    [data.departments, data.agents, data.tasks, data.taskExecutions],
  );
  const modelStats = useMemo(() => computeModelPerformance(data.taskExecutions), [data.taskExecutions]);
  const ragStats = useMemo(() => computeRagAnalytics(data.ragQueryLogs || []), [data.ragQueryLogs]);

  const reportRows = useMemo(() => {
    const src = data[reportEntity] as unknown as Array<Record<string, unknown>>;
    return src.slice(0, 50);
  }, [data, reportEntity]);

  const reportCols = useMemo(() => {
    if (reportRows.length === 0) return [];
    return Object.keys(reportRows[0]).filter((k) => !['workspaceId', 'instructions', 'output', 'description'].includes(k)).slice(0, 7);
  }, [reportRows]);

  const downloadBlob = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadExecutiveReport = () => {
    const wsName = data.workspaces.find((w) => w.id === data.activeWorkspaceId)?.name || 'MULTIVERSE ADVANCE';
    const md = buildExecutiveMarkdownReport({
      workspaceName: wsName,
      revenue: fs.revenue,
      expenses: fs.expenses,
      netProfit: fs.netProfit,
      isBalanced: fs.isBalanced,
      report: intelligence,
      deptScorecards,
      modelStats,
      ragStats,
    });
    downloadBlob(md, `multiverse-executive-report-${new Date().toISOString().slice(0, 10)}.md`, 'text/markdown');
  };

  return (
    <div>
      <PageHeader
        title="16 · Analytics & Intelligence Hub"
        subtitle="Department velocity, AI model performance, RAG retrieval quality, custom reports, and executive exports."
        actions={
          <>
            <button type="button" onClick={handleDownloadExecutiveReport} className={btnSecondaryCls}><Download className="h-3.5 w-3.5 text-sky-400" /> Executive Report (.md)</button>
            <button type="button" onClick={() => downloadBlob(buildCsv(reportCols, reportRows.map((r) => reportCols.map((c) => r[c]))), `multiverse-${reportEntity}.csv`, 'text/csv')} className={btnSecondaryCls}><Download className="h-3.5 w-3.5" /> Export {reportEntity} CSV</button>
            <button type="button" onClick={() => downloadBlob(JSON.stringify(reportRows, null, 2), `multiverse-${reportEntity}.json`, 'application/json')} className={btnPrimaryCls}><Download className="h-3.5 w-3.5" /> Export JSON</button>
          </>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Panel className="p-4"><div className="text-[10px] uppercase text-slate-500">Intelligence Score</div><div className="font-mono text-xl font-bold text-sky-400 mt-1">{intelligence.overallHealthScore}/100 ({intelligence.grade})</div></Panel>
        <Panel className="p-4"><div className="text-[10px] uppercase text-slate-500">Posted Revenue / Net</div><div className="font-mono text-xl font-bold text-emerald-400 mt-1">{formatCurrency(fs.revenue)} / {formatCurrency(fs.netProfit)}</div></Panel>
        <Panel className="p-4"><div className="text-[10px] uppercase text-slate-500">AI Execution Success</div><div className="font-mono text-xl font-bold text-white mt-1">{telemetry.successRatePct !== null ? `${telemetry.successRatePct}%` : 'No runs'}</div></Panel>
        <Panel className="p-4"><div className="text-[10px] uppercase text-slate-500">RAG Queries / Avg Score</div><div className="font-mono text-xl font-bold text-orange-400 mt-1">{ragStats.totalQueries} / {ragStats.avgTopScore ?? 'N/A'}</div></Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 mb-5">
        <Panel className="lg:col-span-7 overflow-x-auto">
          <div className="p-3.5 border-b border-slate-800 flex items-center justify-between gap-2 text-xs font-bold text-white">
            <span>Department Velocity &amp; Cost Efficiency</span>
            <button
              type="button"
              onClick={() => downloadBlob(
                buildCsv(
                  ['shortName', 'name', 'agentCount', 'completedTasks', 'totalTasks', 'completionRatePct', 'avgLatencyMs', 'totalRunCostUsd'],
                  deptScorecards.map((d) => [d.shortName, d.name, d.agentCount, d.completedTasks, d.totalTasks, d.completionRatePct ?? '', d.avgLatencyMs ?? '', d.totalRunCostUsd]),
                ),
                'multiverse-department-scorecards.csv',
                'text/csv',
              )}
              className={btnSecondaryCls}
            >
              <Download className="h-3 w-3" /> CSV
            </button>
          </div>
          <table className="w-full text-[11px]">
            <thead className="border-b border-slate-800 text-slate-500 text-left">
              <tr><th className="p-2.5">Department</th><th className="p-2.5">Agents</th><th className="p-2.5">Done / Total</th><th className="p-2.5">Rate</th><th className="p-2.5">Latency</th><th className="p-2.5 text-right">AI Spend</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {deptScorecards.map((d) => (
                <tr key={d.id}>
                  <td className="p-2.5 font-semibold text-white">{d.shortName} <span className="text-slate-500 font-normal hidden sm:inline">· {d.name}</span></td>
                  <td className="p-2.5 font-mono text-slate-300">{d.agentCount}</td>
                  <td className="p-2.5 font-mono text-emerald-400">{d.completedTasks}/{d.totalTasks}</td>
                  <td className="p-2.5 font-mono">
                    {d.completionRatePct !== null ? (
                      <div className="flex items-center gap-1.5">
                        <div className="w-12 h-1.5 rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${d.completionRatePct}%` }} /></div>
                        <span>{d.completionRatePct}%</span>
                      </div>
                    ) : '—'}
                  </td>
                  <td className="p-2.5 font-mono text-slate-400">{d.avgLatencyMs !== null ? `${d.avgLatencyMs}ms` : '—'}</td>
                  <td className="p-2.5 text-right font-mono text-orange-400">${d.totalRunCostUsd.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <div className="lg:col-span-5 space-y-4">
          <Panel className="p-4">
            <h3 className="font-display text-sm font-bold text-white mb-2">AI Model &amp; Provider Performance</h3>
            {modelStats.length === 0 ? (
              <div className="text-xs text-slate-500">No AI execution records yet.</div>
            ) : (
              <div className="space-y-2 text-xs">
                {modelStats.map((m) => (
                  <div key={m.model} className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-white truncate">{m.model}</div>
                      <div className="text-[10px] text-slate-400">{m.runs} run(s) · {m.avgLatencyMs}ms avg</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono font-bold text-emerald-400">{m.successRatePct}%</div>
                      <div className="font-mono text-[10px] text-orange-400">${m.totalCostUsd.toFixed(4)}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
          <Panel className="p-4 text-xs space-y-1.5">
            <h3 className="font-display text-sm font-bold text-white mb-2">RAG Retrieval Quality</h3>
            <div className="flex justify-between"><span className="text-slate-400">Total Queries</span><span className="font-mono text-white">{ragStats.totalQueries}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Avg Latency</span><span className="font-mono text-sky-400">{ragStats.avgLatencyMs !== null ? `${ragStats.avgLatencyMs}ms` : 'N/A'}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Avg Top Score</span><span className="font-mono text-emerald-400">{ragStats.avgTopScore ?? 'N/A'}</span></div>
            <div className="flex justify-between"><span className="text-slate-400">Feedback (+ / -)</span><span className="font-mono text-white">{ragStats.positiveFeedback} / {ragStats.negativeFeedback}</span></div>
          </Panel>
        </div>
      </div>

      <Panel className="p-4 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="font-display text-sm font-bold text-white">Custom Report Builder</h3>
          <select value={reportEntity} onChange={(e) => setReportEntity(e.target.value as any)} className={`${inputCls} max-w-[200px]`}>
            <option value="tasks">Tasks</option>
            <option value="clients">Clients & CRM</option>
            <option value="invoices">Invoices</option>
            <option value="agents">AI Workforce</option>
            <option value="journalEntries">General Ledger</option>
          </select>
        </div>
        <div className="overflow-x-auto max-h-64">
          <table className="w-full text-[11px]">
            <thead className="border-b border-slate-800 text-slate-400 text-left">
              <tr>{reportCols.map((c) => <th key={c} className="p-2 font-mono">{c}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {reportRows.map((row, idx) => (
                <tr key={idx}>{reportCols.map((c) => <td key={c} className="p-2 text-slate-300 truncate max-w-[180px]">{String(row[c] ?? '—')}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

export function AutomationModule({ data, onRefresh, apiCall, notify }: ModuleProps) {
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('task.failed');
  const [triggerFilter, setTriggerFilter] = useState('all');
  const [actionSummary, setActionSummary] = useState('');
  const [runningAll, setRunningAll] = useState(false);
  const [editingWf, setEditingWf] = useState<{ id: string; name: string; triggerEvent: string; actionSummary: string; approvalThresholdUsd: number } | null>(null);
  const visibleWorkflows = data.workflows.filter((w) => triggerFilter === 'all' || w.triggerEvent === triggerFilter);

  const templates = [
    { name: 'Failed AI Task Escalation', triggerEvent: 'task.failed', actionSummary: 'Scan failed AI tasks and alert owner for retry or reassignment.' },
    { name: 'Overdue Invoice Monitor', triggerEvent: 'invoice.overdue', actionSummary: 'Flag unpaid AR/AP invoices past due date and emit warning notification.' },
    { name: 'Budget Overrun Guard', triggerEvent: 'budget.exceeded', actionSummary: 'Detect budgets where spend exceeds allocated USD cap.' },
    { name: 'Unindexed KB Watcher', triggerEvent: 'kb.unindexed', actionSummary: 'Detect Knowledge Base docs missing chunks/vectors for RAG recall.' },
  ];

  return (
    <div>
      <PageHeader
        title="17 · Automation & Workflows"
        subtitle="Real PostgreSQL rule evaluation engine, batch execution, templates, run history, and alerts."
        actions={
          <button
            type="button"
            disabled={runningAll}
            onClick={async () => {
              setRunningAll(true);
              try {
                const res = await apiCall('/api/workflows/run-all', {
                  method: 'POST',
                  body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                });
                notify(`Executed ${res.executedCount} enabled rule(s) (${res.alertCount} alert(s)).`, res.alertCount > 0 ? 'info' : 'success');
                await onRefresh();
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Batch run failed', 'error');
              } finally {
                setRunningAll(false);
              }
            }}
            className={btnPrimaryCls}
          >
            <Play className="h-3.5 w-3.5" /> {runningAll ? 'Evaluating…' : 'Run All Enabled Rules'}
          </button>
        }
      />
      <HonestNotice
        title="Built-In Rule Engine Active"
        message="All enabled workflow rules evaluate live PostgreSQL records (tasks, invoices, budgets, campaigns, KB index status) and emit real notifications. External n8n webhooks remain optional for self-hosted deployments."
      />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel className="lg:col-span-4 p-4 space-y-4">
          <h3 className="font-display text-sm font-bold text-white">Create Rule</h3>
          <form onSubmit={async (e) => { e.preventDefault(); await apiCall('/api/resources/workflows', { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, name, triggerEvent: trigger, actionSummary, enabled: true, approvalThresholdUsd: 1000 }) }); setName(''); setActionSummary(''); notify('Automation rule created.', 'success'); await onRefresh(); }} className="space-y-3">
            <input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Workflow Name" />
            <select value={trigger} onChange={(e) => setTrigger(e.target.value)} className={inputCls}>
              <option value="task.failed">task.failed</option>
              <option value="invoice.overdue">invoice.overdue</option>
              <option value="budget.exceeded">budget.exceeded</option>
              <option value="kb.unindexed">kb.unindexed</option>
              <option value="campaign.created">campaign.created</option>
              <option value="client.onboarded">client.onboarded</option>
            </select>
            <textarea required rows={3} value={actionSummary} onChange={(e) => setActionSummary(e.target.value)} className={inputCls} placeholder="Action summary…" />
            <button type="submit" className={`${btnPrimaryCls} w-full justify-center`}><Plus className="h-3.5 w-3.5" /> Add Workflow</button>
          </form>
          <div className="pt-3 border-t border-slate-800 space-y-1.5">
            <div className="text-[10px] font-semibold uppercase text-slate-500">One-Click Rule Templates</div>
            {templates.map((tpl) => (
              <button
                key={tpl.triggerEvent}
                type="button"
                onClick={async () => {
                  await apiCall('/api/resources/workflows', {
                    method: 'POST',
                    body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...tpl, enabled: true, approvalThresholdUsd: 1000 }),
                  });
                  notify(`Added template: ${tpl.name}`, 'success');
                  await onRefresh();
                }}
                className="w-full text-left rounded-lg bg-[#070b15] border border-slate-800 hover:border-orange-500/50 px-2.5 py-2 text-[11px] text-slate-200 cursor-pointer"
              >
                <span className="font-semibold">{tpl.name}</span>
                <span className="font-mono text-[9px] text-orange-400 ml-1.5">{tpl.triggerEvent}</span>
              </button>
            ))}
          </div>
        </Panel>
        <div className="lg:col-span-8 space-y-4">
          <Panel className="p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <h3 className="font-display text-sm font-bold text-white">Rules ({visibleWorkflows.length}/{data.workflows.length})</h3>
              <select value={triggerFilter} onChange={(e) => setTriggerFilter(e.target.value)} className={`${inputCls} max-w-[180px]`}>
                <option value="all">All Triggers</option>
                {Array.from(new Set(data.workflows.map((w) => w.triggerEvent))).map((ev) => (
                  <option key={ev} value={ev}>{ev}</option>
                ))}
              </select>
            </div>
            {visibleWorkflows.map((w) => (
              <div key={w.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-white">{w.name} <span className="font-mono text-[10px] text-orange-400 ml-1">{w.triggerEvent}</span></div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{w.actionSummary}</div>
                  <div className="text-[10px] font-mono text-slate-500 mt-1">Runs: {w.executionsCount} · Last: {w.lastStatus} · Enabled: {w.enabled ? 'Yes' : 'No'}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={async () => { await apiCall(`/api/resources/workflows/${w.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, enabled: !w.enabled }) }); await onRefresh(); }} className={btnSecondaryCls}>
                    {w.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button type="button" onClick={async () => { await apiCall(`/api/workflows/${w.id}/run`, { method: 'POST', body: JSON.stringify({ workspaceId: data.activeWorkspaceId }) }); notify('Rule check completed.', 'success'); await onRefresh(); }} className={btnSecondaryCls}>
                    <Play className="h-3 w-3 text-emerald-400" /> Run
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingWf({ id: w.id, name: w.name, triggerEvent: w.triggerEvent, actionSummary: w.actionSummary, approvalThresholdUsd: w.approvalThresholdUsd || 1000 })}
                    className="text-slate-400 hover:text-sky-400 cursor-pointer"
                    title="Edit workflow rule"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={async () => { await apiCall(`/api/resources/workflows/${w.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' }); await onRefresh(); }} className="text-slate-500 hover:text-rose-400 cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </Panel>
          <Panel className="p-4">
            <h3 className="font-display text-sm font-bold text-white mb-2">Recent Workflow Runs ({data.workflowRuns.length})</h3>
            <div className="space-y-1.5 max-h-48 overflow-y-auto text-xs">
              {data.workflowRuns.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-lg bg-[#070b15] border border-slate-800 p-2">
                  <span className="text-slate-300 truncate">{r.outputSummary}</span>
                  <StatusBadge status={r.status} />
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>
      {editingWf && (
        <ModalShell title="Edit Automation Rule" onClose={() => setEditingWf(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/workflows/${editingWf.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  workspaceId: data.activeWorkspaceId,
                  name: editingWf.name,
                  triggerEvent: editingWf.triggerEvent,
                  actionSummary: editingWf.actionSummary,
                  approvalThresholdUsd: Number(editingWf.approvalThresholdUsd) || 1000,
                }),
              });
              setEditingWf(null);
              notify('Workflow rule updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingWf.name} onChange={(e) => setEditingWf({ ...editingWf, name: e.target.value })} className={inputCls} />
            <div className="grid grid-cols-2 gap-2">
              <select value={editingWf.triggerEvent} onChange={(e) => setEditingWf({ ...editingWf, triggerEvent: e.target.value })} className={inputCls}>
                <option value="task.failed">task.failed</option>
                <option value="invoice.overdue">invoice.overdue</option>
                <option value="budget.exceeded">budget.exceeded</option>
                <option value="kb.unindexed">kb.unindexed</option>
                <option value="campaign.created">campaign.created</option>
                <option value="client.onboarded">client.onboarded</option>
              </select>
              <input type="number" min="0" value={editingWf.approvalThresholdUsd} onChange={(e) => setEditingWf({ ...editingWf, approvalThresholdUsd: Number(e.target.value) })} className={inputCls} placeholder="Threshold $" />
            </div>
            <textarea required rows={3} value={editingWf.actionSummary} onChange={(e) => setEditingWf({ ...editingWf, actionSummary: e.target.value })} className={inputCls} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingWf(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Rule</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}

export function SettingsModule({ data, onRefresh, apiCall, notify, onOpenKnowledgeRag }: ModuleProps) {
  const [tab, setTab] = useState<'import' | 'enterprise' | 'integrations' | 'security' | 'workspaces' | 'system'>('enterprise');
  const [downloading, setDownloading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [posture, setPosture] = useState<{
    checkedAt: string;
    score: number;
    status: 'strong' | 'moderate' | 'attention';
    checks: Array<{ id: string; area: string; status: 'pass' | 'warn' | 'fail'; detail: string }>;
  } | null>(null);
  const activeWs = data.workspaces.find((w) => w.id === data.activeWorkspaceId);
  const [wsName, setWsName] = useState(activeWs?.name || '');
  const [wsCurrency, setWsCurrency] = useState(activeWs?.currency || 'USD');
  const [auditSearch, setAuditSearch] = useState('');
  const [adminHealth, setAdminHealth] = useState<{
    database: string;
    tableCount: number;
    aiConfigured: boolean;
    activeProviders?: number;
    totalProviders?: number;
    failedTaskCount: number;
    pendingApprovalCount: number;
    integrationsConfigured: number;
    integrationsTotal: number;
    checkedAt: string;
  } | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  useEffect(() => {
    setWsName(activeWs?.name || '');
    setWsCurrency(activeWs?.currency || 'USD');
  }, [activeWs?.id, activeWs?.name, activeWs?.currency]);

  const checkAdminHealth = async () => {
    setCheckingHealth(true);
    try {
      const res = await apiCall(`/api/admin/health?workspaceId=${data.activeWorkspaceId}`);
      setAdminHealth(res);
      notify(`Health check passed (${res.tableCount} PostgreSQL tables live).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Health check failed', 'error');
    } finally {
      setCheckingHealth(false);
    }
  };

  const filteredAuditLogs = useMemo(
    () =>
      data.auditLogs.filter(
        (l) => !auditSearch.trim() || `${l.actorName} ${l.action} ${l.details}`.toLowerCase().includes(auditSearch.toLowerCase()),
      ),
    [data.auditLogs, auditSearch],
  );

  const runSecurityScan = async () => {
    setScanning(true);
    try {
      const res = await apiCall('/api/security/audit-check', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
      });
      setPosture(res);
      notify(`Security posture check completed: ${res.score}/100.`, res.score >= 85 ? 'success' : 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Security check failed', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleBackupDownload = async () => {
    setDownloading(true);
    try {
      const json = await apiCall(`/api/export/workspace?workspaceId=${data.activeWorkspaceId}`);
      const blob = new Blob([JSON.stringify(json, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `multiverse-backup-${new Date().toISOString().slice(0, 10)}.json`; a.click();
      URL.revokeObjectURL(url);
      notify('Workspace JSON backup downloaded.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Export failed', 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="18 · Settings, Data Import & Admin"
        subtitle="Bulk CSV/JSON import, full workspace backup & restore, integrations status, audit logs, and workspace configuration."
        actions={
          <button type="button" onClick={handleBackupDownload} disabled={downloading} className={btnPrimaryCls}>
            <Download className="h-3.5 w-3.5" /> {downloading ? 'Exporting…' : 'Export JSON Backup'}
          </button>
        }
      />

      <div className="flex flex-wrap gap-2 mb-4">
        {(['enterprise', 'import', 'integrations', 'security', 'workspaces', 'system'] as const).map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${tab === t ? 'bg-orange-500 text-white' : 'bg-[#0c1322] border border-slate-700/60 text-slate-300'}`}>
            {t === 'import' ? 'Data Import & Restore' : t === 'enterprise' ? 'AI Platform, MCP, Voice & Enterprise' : t}
          </button>
        ))}
      </div>

      {tab === 'enterprise' && (
        <EnterpriseLabsPanel data={data} onRefresh={onRefresh} apiCall={apiCall} notify={notify} />
      )}

      {tab === 'import' && (
        <Panel className="p-5">
          <DataImportPanel data={data} apiCall={apiCall} onRefresh={onRefresh} notify={notify} />
        </Panel>
      )}

      {tab === 'integrations' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.integrations.map((intg) => (
            <Panel key={intg.id} className="p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-bold text-white">{intg.name}</div>
                <StatusBadge status={intg.status} />
              </div>
              <div className="text-[10px] font-mono uppercase text-slate-500 mt-0.5">{intg.category}</div>
              <p className="text-xs text-slate-400 mt-2">{intg.note}</p>
            </Panel>
          ))}
        </div>
      )}

      {tab === 'security' && (
        <div className="space-y-4">
          <Panel className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="font-display text-sm font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" /> Workspace Security Posture
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5">Live server check covering auth boundaries, headers, rate limits, secret isolation, execution hashing, and audit coverage.</p>
              </div>
              <button type="button" onClick={runSecurityScan} disabled={scanning} className={btnPrimaryCls}>
                <ShieldCheck className="h-3.5 w-3.5" /> {scanning ? 'Scanning…' : 'Run Security Scan'}
              </button>
            </div>
            {posture ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between rounded-xl bg-[#070b15] border border-slate-800 px-3 py-2 text-xs">
                  <span className="font-semibold text-white">Overall Posture Score</span>
                  <span className={`font-mono font-bold ${posture.score >= 85 ? 'text-emerald-400' : posture.score >= 65 ? 'text-amber-400' : 'text-rose-400'}`}>
                    {posture.score}/100 · {posture.status.toUpperCase()}
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {posture.checks.map((c) => (
                    <div key={c.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">{c.area}</span>
                        <span className={`font-mono text-[10px] font-bold uppercase ${c.status === 'pass' ? 'text-emerald-400' : c.status === 'warn' ? 'text-amber-400' : 'text-rose-400'}`}>
                          {c.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">{c.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500">Click “Run Security Scan” to verify live server protections and workspace integrity.</div>
            )}
          </Panel>
          <Panel className="overflow-x-auto">
          <div className="p-3.5 border-b border-slate-800 text-xs font-bold text-white flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" /> Audit Log ({filteredAuditLogs.length}/{data.auditLogs.length})
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} className={`${inputCls} max-w-[200px] py-1 text-[11px]`} placeholder="Filter actor or action…" />
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await authFetch(`/api/audit-logs/export?workspaceId=${data.activeWorkspaceId}`);
                    if (!res.ok) throw new Error('Export failed');
                    const blob = await res.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a'); a.href = url; a.download = 'multiverse-audit-logs.csv'; a.click();
                    URL.revokeObjectURL(url);
                    notify('Audit log CSV downloaded.', 'success');
                  } catch (err) {
                    notify(err instanceof Error ? err.message : 'Export failed', 'error');
                  }
                }}
                className={btnSecondaryCls}
              >
                <Download className="h-3.5 w-3.5" /> Export Audit CSV
              </button>
            </div>
          </div>
          <table className="w-full text-xs">
            <thead className="border-b border-slate-800 text-slate-500 text-left">
              <tr><th className="p-3">Time</th><th className="p-3">Actor</th><th className="p-3">Action</th><th className="p-3">Details</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredAuditLogs.slice(0, 60).map((log) => (
                <tr key={log.id}>
                  <td className="p-3 font-mono text-[10px] text-slate-400 whitespace-nowrap">{String(log.createdAt).slice(0, 19).replace('T', ' ')}</td>
                  <td className="p-3 text-slate-200">{log.actorName}</td>
                  <td className="p-3 font-mono text-orange-400">{log.action}</td>
                  <td className="p-3 text-slate-400">{log.details}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </Panel>
        </div>
      )}

      {tab === 'workspaces' && (
        <div className="space-y-4">
          <Panel className="p-4">
            <h3 className="font-display text-sm font-bold text-white mb-3">Update Active Workspace</h3>
            <form onSubmit={async (e) => { e.preventDefault(); await apiCall(`/api/workspaces/${data.activeWorkspaceId}`, { method: 'PATCH', body: JSON.stringify({ name: wsName, currency: wsCurrency }) }); notify('Workspace updated.', 'success'); await onRefresh(); }} className="flex flex-wrap gap-2">
              <input value={wsName} onChange={(e) => setWsName(e.target.value)} className={`${inputCls} max-w-xs`} placeholder="Workspace Name" />
              <input value={wsCurrency} onChange={(e) => setWsCurrency(e.target.value)} className={`${inputCls} max-w-[100px]`} placeholder="USD" />
              <button type="submit" className={btnPrimaryCls}>Save Changes</button>
            </form>
          </Panel>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.workspaces.map((ws) => (
              <Panel key={ws.id} className="p-4 flex flex-col justify-between gap-2">
                <div>
                  <div className="flex justify-between items-center"><div className="text-sm font-bold text-white">{ws.name}</div><StatusBadge status={ws.type === 'internal_company' ? 'active' : 'configured'} /></div>
                  <div className="text-xs text-slate-400 mt-1">{ws.industry} · {ws.plan}</div>
                  <div className="text-[10px] font-mono text-slate-500 mt-2">{ws.type} · {ws.timezone} · {ws.currency}</div>
                </div>
                {ws.type !== 'internal_company' && (
                  <div className="pt-2 border-t border-slate-800 flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiCall(`/api/workspaces/${ws.id}`, { method: 'DELETE' });
                          notify(`Deleted workspace "${ws.name}".`, 'info');
                          await onRefresh();
                        } catch (err) {
                          notify(err instanceof Error ? err.message : 'Delete failed', 'error');
                        }
                      }}
                      className="inline-flex items-center gap-1 text-[11px] text-rose-400 hover:underline cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" /> Delete SaaS Workspace
                    </button>
                  </div>
                )}
              </Panel>
            ))}
          </div>
        </div>
      )}

      {tab === 'system' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Panel className="p-4 text-xs space-y-2">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-white"><Cpu className="h-4 w-4 text-orange-400" /> Multi-Provider AI &amp; RAG Engine</div>
            <p className="text-slate-400">Supports Gemini (server-side), self-hosted Ollama (<code className="text-orange-400">OLLAMA_BASE_URL</code>), and public OpenAI-compatible open-source endpoints using server environment variable names only.</p>
            <div className="pt-2 flex items-center justify-between"><span className="text-slate-400">Gemini Server Key</span><StatusBadge status={data.aiConfigured ? 'configured' : 'not_connected'} /></div>
            <div className="flex items-center justify-between"><span className="text-slate-400">Registered Providers</span><span className="font-mono text-white">{(data.aiProviders || []).length}</span></div>
            {onOpenKnowledgeRag && (
              <button type="button" onClick={onOpenKnowledgeRag} className={`${btnSecondaryCls} mt-2`}>
                <BookOpen className="h-3.5 w-3.5 text-sky-400" /> Open KB &amp; RAG Hub
              </button>
            )}
          </Panel>
          <Panel className="p-4 text-xs space-y-2">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-white"><Database className="h-4 w-4 text-sky-400" /> PostgreSQL Persistence &amp; Shortcuts</div>
            <p className="text-slate-400">All 18 modules, Knowledge Base chunks, RAG logs, AI providers, and training datasets persist directly to Cloud SQL PostgreSQL with workspace-scoped authorization.</p>
            <div className="pt-2 space-y-1 font-mono text-[11px] text-slate-300">
              <div className="flex justify-between"><span>Global Search</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-orange-400">⌘K / Ctrl+K</kbd></div>
              <div className="flex justify-between"><span>AI Command</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-sky-400">⌘J / Ctrl+J</kbd></div>
              <div className="flex justify-between"><span>Close Overlay</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">Esc</kbd></div>
            </div>
          </Panel>
          <Panel className="p-4 text-xs space-y-2 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-white">
                <Database className="h-4 w-4 text-emerald-400" /> Live Database &amp; Server Diagnostics
              </div>
              <button type="button" onClick={checkAdminHealth} disabled={checkingHealth} className={btnSecondaryCls}>
                <RefreshCw className={`h-3.5 w-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
                {checkingHealth ? 'Checking…' : 'Run Live Health Check'}
              </button>
            </div>
            {adminHealth ? (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5"><div className="text-[10px] text-slate-500">Database</div><div className="font-mono font-bold text-emerald-400 uppercase">{adminHealth.database}</div></div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5"><div className="text-[10px] text-slate-500">SQL Tables</div><div className="font-mono font-bold text-white">{adminHealth.tableCount}</div></div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5"><div className="text-[10px] text-slate-500">Failed Tasks</div><div className="font-mono font-bold text-rose-400">{adminHealth.failedTaskCount}</div></div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5"><div className="text-[10px] text-slate-500">Pending Approvals</div><div className="font-mono font-bold text-amber-400">{adminHealth.pendingApprovalCount}</div></div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-2.5"><div className="text-[10px] text-slate-500">Integrations</div><div className="font-mono font-bold text-sky-400">{adminHealth.integrationsConfigured}/{adminHealth.integrationsTotal}</div></div>
              </div>
            ) : (
              <div className="text-[11px] text-slate-500">Click “Run Live Health Check” to query live PostgreSQL table count, failed task queue, approvals, and integration status.</div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
