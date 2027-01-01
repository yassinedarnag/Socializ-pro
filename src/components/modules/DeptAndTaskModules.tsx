import React, { useState } from 'react';
import {
  Plus, Play, LayoutGrid, List, RotateCw, Trash2, Upload, Sparkles, Ban,
  ShieldCheck, Download, Copy, Image as ImageIcon, Volume2, Box
} from 'lucide-react';
import type { DepartmentRecord, TaskRecord } from '../../types/bos.ts';
import { formatCurrency } from '../../utils/bosMetrics.ts';
import { buildCsv } from '../../utils/importExport.ts';
import { AccentDot, AgentAvatar } from '../MultiverseBranding.tsx';
import {
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  type ModuleProps, NotSetUp } from './shared.tsx';
import { copyText } from '../../utils/copyText.ts';

export function DepartmentsModule({ data, onRefresh, apiCall, notify }: ModuleProps) {
  const [selected, setSelected] = useState<DepartmentRecord | null>(null);
  const [tab, setTab] = useState<'overview' | 'staff' | 'tasks' | 'projects' | 'sops'>('overview');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', shortName: '', mission: '', monthlyTarget: '', monthlyBudget: 2000, color: 'blue' });
  const [deptBrief, setDeptBrief] = useState<{ text: string; provider: string; latencyMs: number } | null>(null);
  const [loadingBrief, setLoadingBrief] = useState(false);
  const [deptSearch, setDeptSearch] = useState('');
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const activeSelected = selected ? data.departments.find((d) => d.id === selected.id) ?? selected : null;
  const filteredDepts = data.departments.filter(
    (d) => !deptSearch.trim() || `${d.name} ${d.shortName} ${d.mission}`.toLowerCase().includes(deptSearch.toLowerCase()),
  );

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiCall('/api/departments', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...form }),
    });
    setShowCreate(false);
    setForm({ name: '', shortName: '', mission: '', monthlyTarget: '', monthlyBudget: 2000, color: 'blue' });
    notify('Department created.', 'success');
    await onRefresh();
  };

  const handleUpdateBudget = async (dept: DepartmentRecord, budget: number) => {
    await apiCall(`/api/departments/${dept.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, monthlyBudget: budget }),
    });
    notify('Department budget updated.', 'success');
    await onRefresh();
  };

  return (
    <div>
      <PageHeader
        title={`04 · Departments (${data.departments.length})`}
        subtitle="All operational business departments with budgets, assigned AI staff, tasks, projects, and SOP documentation."
        actions={
          <button type="button" onClick={() => setShowCreate(true)} className={btnPrimaryCls}>
            <Plus className="h-3.5 w-3.5" /> Add Department
          </button>
        }
      />

      <div className="mb-4">
        <input value={deptSearch} onChange={(e) => setDeptSearch(e.target.value)} placeholder="Search departments by name or mission…" className={`${inputCls} max-w-xs`} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {filteredDepts.map((d) => {
          const director = data.agents.find((a) => a.id === d.directorAgentId);
          const deptAgents = data.agents.filter((a) => a.departmentId === d.id);
          const deptTasks = data.tasks.filter((t) => t.departmentId === d.id);
          const done = deptTasks.filter((t) => t.status === 'completed').length;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => { setSelected(d); setTab('overview'); setDeptBrief(null); }}
              className="text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 hover:border-orange-500/50 transition-all cursor-pointer flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <AccentDot color={d.color} />
                    <span className="font-display text-sm font-bold text-slate-900 dark:text-white truncate">{d.shortName}</span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500">#{String(d.sortOrder).padStart(2, '0')}</span>
                </div>
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mt-1 truncate">{d.name}</div>
                <p className="text-[11px] text-slate-500 mt-2 line-clamp-2">{d.mission}</p>
              </div>
              <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[10px]">
                <span className="text-slate-400 truncate">{director ? director.name : 'No director'} · {deptAgents.length} AI</span>
                <span className="font-mono font-bold text-emerald-400">{done}/{deptTasks.length}</span>
              </div>
            </button>
          );
        })}
      </div>

      {activeSelected && (
        <ModalShell title={activeSelected.name} onClose={() => setSelected(null)} maxWidth="max-w-2xl">
          <div className="flex flex-wrap gap-2 mb-4">
            {(['overview', 'staff', 'tasks', 'projects', 'sops'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                  tab === t ? 'bg-orange-500 text-white' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          {tab === 'overview' && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="text-[10px] text-slate-500 uppercase">Department Name</label>
                  <input
                    key={`name-${activeSelected.id}`}
                    defaultValue={activeSelected.name}
                    onBlur={async (e) => {
                      const val = e.target.value.trim();
                      if (val && val !== activeSelected.name) {
                        await apiCall(`/api/departments/${activeSelected.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ workspaceId: data.activeWorkspaceId, name: val }),
                        });
                        notify('Department name updated.', 'success');
                        await onRefresh();
                      }
                    }}
                    className={`${inputCls} mt-1`}
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500 uppercase">Accent Color</label>
                  <select
                    value={activeSelected.color}
                    onChange={async (e) => {
                      await apiCall(`/api/departments/${activeSelected.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, color: e.target.value }),
                      });
                      await onRefresh();
                    }}
                    className={`${inputCls} mt-1`}
                  >
                    {['blue', 'orange', 'emerald', 'purple', 'cyan', 'rose', 'amber'].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[10px] text-slate-500 uppercase">Mission Statement</label>
                <textarea
                  rows={2}
                  defaultValue={activeSelected.mission}
                  onBlur={async (e) => {
                    if (e.target.value !== activeSelected.mission) {
                      await apiCall(`/api/departments/${activeSelected.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, mission: e.target.value }),
                      });
                      notify('Department mission updated.', 'success');
                      await onRefresh();
                    }
                  }}
                  className={`${inputCls} mt-1`}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3">
                  <div className="text-slate-500 text-[10px]">Monthly Target</div>
                  <input
                    defaultValue={activeSelected.monthlyTarget || ''}
                    onBlur={async (e) => {
                      await apiCall(`/api/departments/${activeSelected.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, monthlyTarget: e.target.value }),
                      });
                      await onRefresh();
                    }}
                    className={`${inputCls} mt-1`}
                  />
                </div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3">
                  <div className="text-slate-500 text-[10px]">Monthly Budget ($)</div>
                  <input
                    type="number"
                    defaultValue={activeSelected.monthlyBudget}
                    onBlur={(e) => handleUpdateBudget(activeSelected, Number(e.target.value))}
                    className={`${inputCls} mt-1 font-mono`}
                  />
                </div>
                <div className="rounded-xl bg-[#070b15] border border-slate-800 p-3">
                  <div className="text-slate-500 text-[10px]">Director Agent</div>
                  <select
                    defaultValue={activeSelected.directorAgentId || ''}
                    onChange={async (e) => {
                      await apiCall(`/api/departments/${activeSelected.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, directorAgentId: e.target.value || null }),
                      });
                      notify('Department director updated.', 'success');
                      await onRefresh();
                    }}
                    className={`${inputCls} mt-1`}
                  >
                    <option value="">Unassigned</option>
                    {data.agents.map((a) => (
                      <option key={a.id} value={a.id}>{a.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="pt-2 flex flex-wrap justify-between gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await apiCall(`/api/departments/${activeSelected.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                    setSelected(null);
                    notify('Department deleted.', 'info');
                    await onRefresh();
                  }}
                  className="inline-flex items-center gap-1 text-xs text-rose-400 hover:underline cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete Department
                </button>
                <button
                  type="button"
                  disabled={loadingBrief}
                  onClick={async () => {
                    setLoadingBrief(true);
                    try {
                      const res = await apiCall(`/api/departments/${activeSelected.id}/ai-brief`, {
                        method: 'POST',
                        body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                      });
                      setDeptBrief({ text: res.brief, provider: res.provider, latencyMs: res.latencyMs });
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Brief failed', 'error');
                    } finally {
                      setLoadingBrief(false);
                    }
                  }}
                  className={btnPrimaryCls}
                >
                  <Sparkles className="h-3.5 w-3.5" /> {loadingBrief ? 'Analyzing…' : 'AI Department Brief'}
                </button>
              </div>
              {deptBrief && (
                <div className="rounded-xl border border-sky-500/30 bg-[#070b15] p-3">
                  <div className="flex justify-between text-[10px] font-mono mb-1">
                    <span className="text-sky-400 uppercase font-semibold">AI Readiness &amp; Action Brief</span>
                    <span className="text-slate-500">{deptBrief.provider} · {deptBrief.latencyMs}ms</span>
                  </div>
                  <div className="text-slate-200 whitespace-pre-wrap leading-relaxed">{deptBrief.text}</div>
                </div>
              )}
            </div>
          )}
          {tab === 'staff' && (
            <div className="space-y-2">
              {data.agents.filter((a) => a.departmentId === activeSelected.id).map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-xl bg-[#070b15] border border-slate-800 p-2.5">
                  <div className="flex items-center gap-2.5">
                    <AgentAvatar seed={a.avatarSeed} name={a.name} size="sm" />
                    <div><div className="text-xs font-bold text-white">{a.name}</div><div className="text-[10px] text-slate-400">{a.role}</div></div>
                  </div>
                  <StatusBadge status={a.status} />
                </div>
              ))}
            </div>
          )}
          {tab === 'tasks' && (
            <div className="space-y-2">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!quickTaskTitle.trim()) return;
                  await apiCall('/api/tasks', {
                    method: 'POST',
                    body: JSON.stringify({
                      workspaceId: data.activeWorkspaceId,
                      title: quickTaskTitle.trim(),
                      departmentId: activeSelected.id,
                      assigneeId: activeSelected.directorAgentId || undefined,
                      priority: 'medium',
                    }),
                  });
                  setQuickTaskTitle('');
                  notify('Task added to department.', 'success');
                  await onRefresh();
                }}
                className="flex gap-2 pb-1"
              >
                <input value={quickTaskTitle} onChange={(e) => setQuickTaskTitle(e.target.value)} className={inputCls} placeholder={`Add task directly to ${activeSelected.shortName}…`} />
                <button type="submit" className={btnPrimaryCls}><Plus className="h-3.5 w-3.5" /> Add</button>
              </form>
              {data.tasks.filter((t) => t.departmentId === activeSelected.id).map((t) => (
                <div key={t.id} className="flex items-center justify-between rounded-xl bg-[#070b15] border border-slate-800 p-2.5 text-xs">
                  <div><div className="font-semibold text-white">{t.taskCode} · {t.title}</div><div className="text-[10px] text-slate-500">{t.priority} priority</div></div>
                  <StatusBadge status={t.status} />
                </div>
              ))}
              {data.tasks.filter((t) => t.departmentId === activeSelected.id).length === 0 && <div className="text-xs text-slate-500 py-4">No tasks assigned yet.</div>}
            </div>
          )}
          {tab === 'projects' && (
            <div className="space-y-2">
              {data.projects.filter((p) => p.departmentId === activeSelected.id).map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs">
                  <div><div className="font-bold text-white">{p.name}</div><div className="text-[10px] text-slate-500">{formatCurrency(p.budgetUsd)} · {p.progressPct}%</div></div>
                  <StatusBadge status={p.status} />
                </div>
              ))}
              {data.projects.filter((p) => p.departmentId === activeSelected.id).length === 0 && <div className="text-xs text-slate-500 py-4">No projects assigned yet.</div>}
            </div>
          )}
          {tab === 'sops' && (
            <div className="space-y-2">
              {data.sops.filter((s) => s.departmentId === activeSelected.id).map((s) => (
                <div key={s.id} className="rounded-xl bg-[#070b15] border border-slate-800 p-3 text-xs">
                  <div className="font-bold text-white">{s.title} <span className="text-slate-500 font-mono">v{s.version}</span></div>
                  <div className="text-slate-400 mt-1 whitespace-pre-wrap">{s.content}</div>
                </div>
              ))}
            </div>
          )}
        </ModalShell>
      )}

      {showCreate && (
        <ModalShell title="Create Department" onClose={() => setShowCreate(false)}>
          <form onSubmit={handleCreateDept} className="space-y-3">
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="Department Full Name" />
            <input value={form.shortName} onChange={(e) => setForm({ ...form, shortName: e.target.value })} className={inputCls} placeholder="Short Name" />
            <textarea rows={2} value={form.mission} onChange={(e) => setForm({ ...form, mission: e.target.value })} className={inputCls} placeholder="Department mission & responsibilities" />
            <div className="grid grid-cols-2 gap-3">
              <input value={form.monthlyTarget} onChange={(e) => setForm({ ...form, monthlyTarget: e.target.value })} className={inputCls} placeholder="Monthly Target" />
              <input type="number" value={form.monthlyBudget} onChange={(e) => setForm({ ...form, monthlyBudget: Number(e.target.value) })} className={inputCls} placeholder="Budget USD" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Create Department</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}

const KANBAN_COLS = ['backlog', 'pending', 'assigned', 'in_progress', 'awaiting_approval', 'completed', 'failed'] as const;

export function TaskCenterModule({ data, onRefresh, apiCall, notify, onOpenApproval, onOpenImport }: ModuleProps) {
  const [view, setView] = useState<'kanban' | 'list'>('kanban');
  const [runningId, setRunningId] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] = useState<TaskRecord | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [goal, setGoal] = useState('');
  const [breaking, setBreaking] = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [mediaBusy, setMediaBusy] = useState<'image' | 'tts' | '3d' | null>(null);
  const [taskMediaResult, setTaskMediaResult] = useState<{
    type: 'image' | 'tts' | '3d';
    url?: string;
    audioBase64?: string;
    audioMime?: string;
    spec3d?: Record<string, unknown>;
    summary: string;
  } | null>(null);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [clientFilter, setClientFilter] = useState('all');
  const [form, setForm] = useState({
    title: '',
    description: '',
    objective: '',
    departmentId: data.departments[0]?.id || '',
    assigneeId: data.agents[0]?.id || '',
    clientId: '',
    priority: 'medium',
    category: 'routine',
    estimatedCostUsd: 0,
    dueDate: '',
  });

  const filteredTasks = data.tasks.filter((t) => {
    const matchText = !search.trim() || `${t.taskCode} ${t.title} ${t.description}`.toLowerCase().includes(search.toLowerCase());
    const matchDept = deptFilter === 'all' || t.departmentId === deptFilter;
    const matchPriority = priorityFilter === 'all' || t.priority === priorityFilter;
    const matchStatus = statusFilter === 'all' || t.status === statusFilter;
    const matchClient = clientFilter === 'all' || t.clientId === clientFilter;
    return matchText && matchDept && matchPriority && matchStatus && matchClient;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiCall('/api/tasks', {
      method: 'POST',
      body: JSON.stringify({ ...form, workspaceId: data.activeWorkspaceId }),
    });
    setShowCreate(false);
    setForm({ ...form, title: '', description: '', objective: '', estimatedCostUsd: 0 });
    notify('Task saved to PostgreSQL queue.', 'success');
    await onRefresh();
  };

  const handleBreakdown = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goal.trim()) return;
    setBreaking(true);
    try {
      const res = await apiCall('/api/tasks/breakdown', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, goal: goal.trim() }),
      });
      setGoal('');
      setShowBreakdown(false);
      notify(`Created ${res.subtasks.length} sequential dependent subtasks.`, 'success');
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Breakdown failed', 'error');
    } finally {
      setBreaking(false);
    }
  };

  const handleExecute = async (task: TaskRecord) => {
    setRunningId(task.id);
    try {
      const res = await apiCall(`/api/tasks/${task.id}/execute`, {
        method: 'POST',
        body: JSON.stringify({ workspaceId: data.activeWorkspaceId, agentId: task.assigneeId }),
      });
      notify(`Task ${task.taskCode} completed (${res.execution.latencyMs}ms).`, 'success');
      await onRefresh();
      if (selectedTask?.id === task.id) setSelectedTask(res.task);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Execution failed', 'error');
      await onRefresh();
    } finally {
      setRunningId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="05 · Task Center"
        subtitle="Kanban board, AI manager goal breakdown, dependency locking, batch execution, CSV import, and multi-provider AI runs."
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                const csv = buildCsv(
                  ['taskCode', 'title', 'priority', 'status', 'category', 'dueDate', 'estimatedCostUsd'],
                  filteredTasks.map((t) => [t.taskCode, t.title, t.priority, t.status, t.category, t.dueDate, t.estimatedCostUsd]),
                );
                const blob = new Blob([csv], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a'); a.href = url; a.download = 'multiverse-tasks.csv'; a.click();
                URL.revokeObjectURL(url);
              }}
              className={btnSecondaryCls}
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button type="button" onClick={() => onOpenImport?.('tasks')} className={btnSecondaryCls}>
              <Upload className="h-3.5 w-3.5" /> Import CSV
            </button>
            <button
              type="button"
              disabled={batchRunning}
              onClick={async () => {
                setBatchRunning(true);
                try {
                  const res = await apiCall('/api/tasks/run-ready', {
                    method: 'POST',
                    body: JSON.stringify({ workspaceId: data.activeWorkspaceId, limit: 3 }),
                  });
                  notify(`${res.executedCount} ready task(s): ${res.completedCount} completed, ${res.failedCount} failed, ${res.gatedCount} sent for approval, ${res.skippedCount} skipped.${res.failedCount || res.skippedCount ? ` ${res.results.find((r: { status: string }) => r.status === 'failed' || r.status === 'skipped')?.summary ?? ''}` : ''}`, res.failedCount ? 'error' : 'success');
                  await onRefresh();
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Batch execution failed', 'error');
                } finally {
                  setBatchRunning(false);
                }
              }}
              className={btnSecondaryCls}
            >
              <Play className="h-3.5 w-3.5 text-emerald-400" /> {batchRunning ? 'Running…' : 'Run Ready (3)'}
            </button>
            <button type="button" onClick={() => setShowBreakdown(true)} className={btnSecondaryCls}>
              <Sparkles className="h-3.5 w-3.5 text-orange-400" /> AI Breakdown
            </button>
            <div className="flex rounded-xl border border-slate-700/70 overflow-hidden">
              <button type="button" onClick={() => setView('kanban')} className={`px-2.5 py-1.5 text-xs flex items-center gap-1 cursor-pointer ${view === 'kanban' ? 'bg-orange-500 text-white' : 'bg-[#0c1322] text-slate-400'}`}>
                <LayoutGrid className="h-3.5 w-3.5" /> Board
              </button>
              <button type="button" onClick={() => setView('list')} className={`px-2.5 py-1.5 text-xs flex items-center gap-1 cursor-pointer ${view === 'list' ? 'bg-orange-500 text-white' : 'bg-[#0c1322] text-slate-400'}`}>
                <List className="h-3.5 w-3.5" /> List
              </button>
            </div>
            <button type="button" onClick={() => setShowCreate(true)} className={btnPrimaryCls}>
              <Plus className="h-3.5 w-3.5" /> New Task
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3 mb-4">
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Total</div><div className="font-mono text-lg font-bold text-white mt-0.5">{data.tasks.length}</div></Panel>
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Pending</div><div className="font-mono text-lg font-bold text-amber-400 mt-0.5">{data.tasks.filter((t) => t.status === 'pending' || t.status === 'assigned').length}</div></Panel>
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">In Progress</div><div className="font-mono text-lg font-bold text-sky-400 mt-0.5">{data.tasks.filter((t) => t.status === 'in_progress').length}</div></Panel>
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Completed</div><div className="font-mono text-lg font-bold text-emerald-400 mt-0.5">{data.tasks.filter((t) => t.status === 'completed').length}</div></Panel>
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Overdue</div><div className="font-mono text-lg font-bold text-orange-400 mt-0.5">{data.tasks.filter((t) => t.dueDate && t.dueDate < new Date().toISOString().slice(0, 10) && t.status !== 'completed' && t.status !== 'cancelled').length}</div></Panel>
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Failed</div><div className="font-mono text-lg font-bold text-rose-400 mt-0.5">{data.tasks.filter((t) => t.status === 'failed').length}</div></Panel>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search tasks by code, title, or description…" className={`${inputCls} max-w-xs`} />
        <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className={`${inputCls} max-w-[190px]`}>
          <option value="all">All Departments</option>
          {data.departments.map((d) => <option key={d.id} value={d.id}>{d.shortName}</option>)}
        </select>
        <select value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className={`${inputCls} max-w-[140px]`}>
          <option value="all">All Priorities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} max-w-[160px]`}>
          <option value="all">All Statuses</option>
          {KANBAN_COLS.map((c) => <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>)}
        </select>
        <select value={clientFilter} onChange={(e) => setClientFilter(e.target.value)} className={`${inputCls} max-w-[170px]`}>
          <option value="all">All Clients</option>
          {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>

      {view === 'kanban' ? (
        <div className="flex gap-3 overflow-x-auto pb-3">
          {KANBAN_COLS.map((col) => {
            const items = filteredTasks.filter((t) => t.status === col);
            return (
              <div key={col} className="w-[248px] shrink-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#090e1a] p-2.5">
                <div className="flex items-center justify-between px-1 mb-2.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{col.replace(/_/g, ' ')}</span>
                  <span className="font-mono text-[10px] px-1.5 rounded bg-slate-800 text-slate-300">{items.length}</span>
                </div>
                <div className="space-y-2">
                  {items.map((t) => {
                    const agent = data.agents.find((a) => a.id === t.assigneeId);
                    return (
                      <div key={t.id} onClick={() => setSelectedTask(t)} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-3 hover:border-orange-500/50 transition-colors cursor-pointer">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[10px] text-orange-400 font-semibold">{t.taskCode}</span>
                          <span className="text-[9px] uppercase text-slate-500">{t.priority}</span>
                        </div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-white mt-1 line-clamp-2">{t.title}</div>
                        <div className="mt-2.5 flex items-center justify-between">
                          <span className="text-[10px] text-slate-400 truncate max-w-[120px]">{agent ? agent.shortTitle : 'Unassigned'}</span>
                          {(t.status === 'pending' || t.status === 'assigned' || t.status === 'failed') && (
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); handleExecute(t); }}
                              disabled={runningId === t.id || !agent}
                              title={agent ? undefined : 'Open the task and choose an AI employee first'}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-orange-500 hover:bg-orange-400 text-white text-[10px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {runningId === t.id ? <RotateCw className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
                              {t.status === 'failed' ? 'Retry' : 'Run AI'}
                            </button>
                          )}
                          {t.status === 'awaiting_approval' && t.approvalId && (
                            <button type="button" onClick={(e) => { e.stopPropagation(); onOpenApproval?.(t.approvalId!); }} className="px-2 py-1 rounded-lg bg-amber-500/20 text-amber-300 text-[10px] font-semibold cursor-pointer">
                              Approve
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Panel className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
              <tr><th className="p-3">Code</th><th className="p-3">Title</th><th className="p-3">Agent</th><th className="p-3">Deps</th><th className="p-3">Status</th><th className="p-3 text-right">Action</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
              {filteredTasks.map((t) => {
                const agent = data.agents.find((a) => a.id === t.assigneeId);
                return (
                  <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                    <td className="p-3 font-mono text-orange-400">{t.taskCode}</td>
                    <td className="p-3 font-semibold text-slate-900 dark:text-white cursor-pointer" onClick={() => setSelectedTask(t)}>{t.title}</td>
                    <td className="p-3 text-slate-400">{agent?.name || 'Unassigned'}</td>
                    <td className="p-3 font-mono text-[10px] text-slate-500">{t.dependencies?.length || 0}</td>
                    <td className="p-3"><StatusBadge status={t.status} /></td>
                    <td className="p-3 text-right">
                      <button type="button" onClick={() => handleExecute(t)} disabled={runningId === t.id || t.status === 'awaiting_approval'} className={btnSecondaryCls}>
                        <Play className="h-3 w-3" /> {runningId === t.id ? 'Running…' : 'Execute'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}

      {selectedTask && (
        <ModalShell title={`${selectedTask.taskCode} — ${selectedTask.title}`} onClose={() => setSelectedTask(null)} maxWidth="max-w-2xl">
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={selectedTask.status} />
              <span className="font-mono text-[10px] text-slate-400">Category: {selectedTask.category}</span>
              <span className="font-mono text-[10px] text-slate-400">Due: {selectedTask.dueDate || 'TBD'}</span>
              {selectedTask.verificationHash && (
                <>
                  <span className="font-mono text-[10px] text-emerald-400">SHA256: {selectedTask.verificationHash}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const res = await apiCall(`/api/tasks/${selectedTask.id}/verify`, {
                          method: 'POST',
                          body: JSON.stringify({ workspaceId: data.activeWorkspaceId }),
                        });
                        notify(res.verified ? `Integrity verified (${res.storedHash}).` : 'Hash mismatch detected!', res.verified ? 'success' : 'error');
                      } catch (err) {
                        notify(err instanceof Error ? err.message : 'Verification failed', 'error');
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[10px] font-semibold cursor-pointer"
                  >
                    <ShieldCheck className="h-3 w-3" /> Verify Integrity
                  </button>
                </>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] text-slate-500 uppercase">Assignee</label>
                <select
                  value={selectedTask.assigneeId || ''}
                  onChange={async (e) => {
                    const nextId = e.target.value || null;
                    await apiCall(`/api/tasks/${selectedTask.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, assigneeId: nextId }) });
                    setSelectedTask({ ...selectedTask, assigneeId: nextId });
                    await onRefresh();
                  }}
                  className={`${inputCls} mt-0.5`}
                >
                  <option value="">Unassigned</option>
                  {data.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-500 uppercase">Priority</label>
                <select
                  value={selectedTask.priority}
                  onChange={async (e) => {
                    await apiCall(`/api/tasks/${selectedTask.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, priority: e.target.value }) });
                    setSelectedTask({ ...selectedTask, priority: e.target.value });
                    await onRefresh();
                  }}
                  className={`${inputCls} mt-0.5`}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-500 uppercase">Status</label>
                <select
                  value={selectedTask.status}
                  onChange={async (e) => {
                    await apiCall(`/api/tasks/${selectedTask.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: e.target.value }) });
                    setSelectedTask({ ...selectedTask, status: e.target.value });
                    await onRefresh();
                  }}
                  className={`${inputCls} mt-0.5`}
                >
                  {KANBAN_COLS.map((c) => <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>)}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] text-slate-500 uppercase">Linked Client</label>
                <select
                  value={selectedTask.clientId || ''}
                  onChange={async (e) => {
                    const nextId = e.target.value || null;
                    await apiCall(`/api/tasks/${selectedTask.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, clientId: nextId }) });
                    setSelectedTask({ ...selectedTask, clientId: nextId });
                    await onRefresh();
                  }}
                  className={`${inputCls} mt-0.5`}
                >
                  <option value="">Internal / No Client</option>
                  {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[10px] text-slate-500 uppercase">Add Prerequisite Dependency</label>
                <select
                  value=""
                  onChange={async (e) => {
                    const depId = e.target.value;
                    if (!depId || (selectedTask.dependencies || []).includes(depId)) return;
                    const nextDeps = [...(selectedTask.dependencies || []), depId];
                    try {
                      await apiCall(`/api/tasks/${selectedTask.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, dependencies: nextDeps }) });
                      setSelectedTask({ ...selectedTask, dependencies: nextDeps });
                      notify('Dependency added.', 'success');
                      await onRefresh();
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Dependency rejected', 'error');
                    }
                  }}
                  className={`${inputCls} mt-0.5`}
                >
                  <option value="">+ Select prerequisite task…</option>
                  {data.tasks.filter((t) => t.id !== selectedTask.id && !(selectedTask.dependencies || []).includes(t.id)).map((t) => (
                    <option key={t.id} value={t.id}>{t.taskCode} — {t.title}</option>
                  ))}
                </select>
              </div>
            </div>
            {(selectedTask.dependencies || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {(selectedTask.dependencies || []).map((depId) => {
                  const dt = data.tasks.find((t) => t.id === depId);
                  return (
                    <span key={depId} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300 font-mono">
                      {dt?.taskCode || depId}
                      <button
                        type="button"
                        onClick={async () => {
                          const nextDeps = (selectedTask.dependencies || []).filter((id) => id !== depId);
                          await apiCall(`/api/tasks/${selectedTask.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, dependencies: nextDeps }) });
                          setSelectedTask({ ...selectedTask, dependencies: nextDeps });
                          await onRefresh();
                        }}
                        className="text-slate-500 hover:text-rose-400 cursor-pointer"
                      >
                        ×
                      </button>
                    </span>
                  );
                })}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2">
                <label className="text-[10px] text-slate-500 uppercase">Title</label>
                <input
                  key={`tt-${selectedTask.id}`}
                  defaultValue={selectedTask.title}
                  onBlur={async (e) => {
                    const val = e.target.value.trim();
                    if (val && val !== selectedTask.title) {
                      await apiCall(`/api/tasks/${selectedTask.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: val }) });
                      setSelectedTask({ ...selectedTask, title: val });
                      await onRefresh();
                    }
                  }}
                  className={`${inputCls} mt-0.5`}
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-500 uppercase">Due Date</label>
                <input
                  type="date"
                  value={selectedTask.dueDate || ''}
                  onChange={async (e) => {
                    await apiCall(`/api/tasks/${selectedTask.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, dueDate: e.target.value }) });
                    setSelectedTask({ ...selectedTask, dueDate: e.target.value });
                    await onRefresh();
                  }}
                  className={`${inputCls} mt-0.5`}
                />
              </div>
            </div>
            <div>
              <label className="text-[10px] text-slate-500 uppercase">Description</label>
              <textarea
                key={`td-${selectedTask.id}`}
                rows={2}
                defaultValue={selectedTask.description || ''}
                onBlur={async (e) => {
                  if (e.target.value !== (selectedTask.description || '')) {
                    await apiCall(`/api/tasks/${selectedTask.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, description: e.target.value }) });
                    setSelectedTask({ ...selectedTask, description: e.target.value });
                    await onRefresh();
                  }
                }}
                className={`${inputCls} mt-0.5`}
                placeholder="Task instructions & details…"
              />
            </div>
            {selectedTask.error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-300">
                <strong>Error:</strong> {selectedTask.error}
              </div>
            )}
            {selectedTask.output && (
              <div className="rounded-xl border border-emerald-500/30 bg-[#070b15] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <div className="text-[10px] font-bold uppercase text-emerald-400">Verified AI Deliverable</div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        void copyText(selectedTask.output || '').then((ok) => (ok ? notify('Deliverable copied to clipboard.', 'success') : notify('Your browser does not allow copying. Select the text and copy it yourself.', 'error')));
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 text-[10px] text-slate-300 hover:text-sky-400 cursor-pointer"
                    >
                      <Copy className="h-3 w-3" /> Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([`# ${selectedTask.taskCode} — ${selectedTask.title}\n\n${selectedTask.output}`], { type: 'text/markdown' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a'); a.href = url; a.download = `${selectedTask.taskCode.toLowerCase()}.md`; a.click();
                        URL.revokeObjectURL(url);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 text-[10px] text-slate-300 hover:text-emerald-400 cursor-pointer"
                    >
                      <Download className="h-3 w-3" /> .md
                    </button>
                  </div>
                </div>
                <div className="text-slate-200 whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">{selectedTask.output}</div>
              </div>
            )}
            {data.taskExecutions.filter((ex) => ex.taskId === selectedTask.id).length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-semibold uppercase text-slate-500">Execution History</div>
                {data.taskExecutions.filter((ex) => ex.taskId === selectedTask.id).slice(0, 4).map((ex) => (
                  <div key={ex.id} className="rounded-lg bg-[#070b15] border border-slate-800 px-2.5 py-1.5 text-[10px] flex items-center justify-between gap-2">
                    <span className="font-mono text-slate-400">{ex.model} · {ex.latencyMs}ms · #{ex.verificationHash}</span>
                    <StatusBadge status={ex.status} />
                  </div>
                ))}
              </div>
            )}

            <div className="rounded-xl border border-slate-800 bg-[#070b15] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase text-purple-400 flex items-center gap-1.5">
                  <Sparkles className="h-3 w-3" /> Attached Multimodal Deliverables
                </span>
                <span className="text-[10px] text-slate-500 font-mono">Image · Audio TTS · 3D Spec</span>
              </div>
              {!data.serverTools.image && <NotSetUp ready={false} setting="IMAGE_GEN_BASE_URL (pictures)" />}
              {!data.serverTools.speech && <NotSetUp ready={false} setting="GEMINI_API_KEY or TTS_BASE_URL (speech)" />}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={Boolean(mediaBusy) || !data.serverTools.image}
                  onClick={async () => {
                    setMediaBusy('image');
                    try {
                      const res = await apiCall('/api/media/generate-image', {
                        method: 'POST',
                        body: JSON.stringify({
                          workspaceId: data.activeWorkspaceId,
                          prompt: `High-fidelity professional deliverable visual asset for: ${selectedTask.title}`,
                        }),
                      });
                      setTaskMediaResult({
                        type: 'image',
                        url: res.contentUrl,
                        summary: `Generated visual via ${res.provider} (${res.model})`,
                      });
                      notify('AI Image Deliverable generated & attached.', 'success');
                      await onRefresh();
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Image generation failed', 'error');
                    } finally {
                      setMediaBusy(null);
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <ImageIcon className="h-3 w-3 text-sky-400" />
                  {mediaBusy === 'image' ? 'Generating Image...' : '+ Visual Asset'}
                </button>

                <button
                  type="button"
                  disabled={Boolean(mediaBusy) || !data.serverTools.speech}
                  onClick={async () => {
                    setMediaBusy('tts');
                    try {
                      const res = await apiCall('/api/media/tts', {
                        method: 'POST',
                        body: JSON.stringify({
                          workspaceId: data.activeWorkspaceId,
                          text: `Task ${selectedTask.taskCode}: ${selectedTask.title}. Priority ${selectedTask.priority}. ${selectedTask.output?.slice(0, 400) || selectedTask.description || ''}`,
                        }),
                      });
                      setTaskMediaResult({
                        type: 'tts',
                        audioBase64: res.base64Audio,
                        audioMime: res.mimeType,
                        summary: `Spoken briefing narrated via ${res.provider} (${res.model})`,
                      });
                      notify('Spoken Audio Briefing synthesized.', 'success');
                      await onRefresh();
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'TTS synthesis failed', 'error');
                    } finally {
                      setMediaBusy(null);
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Volume2 className="h-3 w-3 text-emerald-400" />
                  {mediaBusy === 'tts' ? 'Synthesizing...' : '+ Spoken Audio'}
                </button>

                <button
                  type="button"
                  disabled={Boolean(mediaBusy)}
                  onClick={async () => {
                    setMediaBusy('3d');
                    try {
                      const res = await apiCall('/api/media/generate-3d', {
                        method: 'POST',
                        body: JSON.stringify({
                          workspaceId: data.activeWorkspaceId,
                          prompt: selectedTask.title,
                          category: 'prototype',
                        }),
                      });
                      setTaskMediaResult({
                        type: '3d',
                        spec3d: res.spec,
                        summary: `3D GLTF Spec: ${res.model} (${res.provider})`,
                      });
                      notify('3D Spatial Prototype specification generated.', 'success');
                      await onRefresh();
                    } catch (err) {
                      notify(err instanceof Error ? err.message : '3D spec generation failed', 'error');
                    } finally {
                      setMediaBusy(null);
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Box className="h-3 w-3 text-purple-400" />
                  {mediaBusy === '3d' ? 'Generating 3D Spec...' : '+ 3D Spec'}
                </button>
              </div>

              {taskMediaResult && (
                <div className="p-3 rounded-lg bg-slate-900 border border-purple-500/30 text-xs space-y-2">
                  <div className="font-semibold text-purple-300">{taskMediaResult.summary}</div>
                  {taskMediaResult.type === 'image' && taskMediaResult.url && (
                    <img src={taskMediaResult.url} alt="Task Deliverable" className="rounded-lg max-h-48 border border-slate-700 object-cover" />
                  )}
                  {taskMediaResult.type === 'tts' && taskMediaResult.audioBase64 && (
                    <audio
                      controls
                      autoPlay
                      src={`data:${taskMediaResult.audioMime || 'audio/wav'};base64,${taskMediaResult.audioBase64}`}
                      className="w-full h-8"
                    />
                  )}
                  {taskMediaResult.type === '3d' && taskMediaResult.spec3d && (
                    <pre className="p-2 rounded bg-slate-950 font-mono text-[10px] text-purple-300 overflow-x-auto max-h-32">
                      {JSON.stringify(taskMediaResult.spec3d, null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-between pt-3 border-t border-slate-800">
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={async () => {
                    await apiCall(`/api/tasks/${selectedTask.id}`, { method: 'PATCH', body: JSON.stringify({ workspaceId: data.activeWorkspaceId, status: 'cancelled' }) });
                    setSelectedTask(null);
                    notify('Task cancelled.', 'info');
                    await onRefresh();
                  }}
                  className="inline-flex items-center gap-1 text-amber-400 hover:underline cursor-pointer"
                >
                  <Ban className="h-3.5 w-3.5" /> Cancel Task
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await apiCall(`/api/tasks/${selectedTask.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                    setSelectedTask(null);
                    notify('Task deleted.', 'info');
                    await onRefresh();
                  }}
                  className="inline-flex items-center gap-1 text-rose-400 hover:underline cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
              <div className="flex gap-2">
                {selectedTask.status !== 'awaiting_approval' && (
                  <button type="button" onClick={() => handleExecute(selectedTask)} disabled={runningId === selectedTask.id} className={btnPrimaryCls}>
                    <Play className="h-3.5 w-3.5" /> {runningId === selectedTask.id ? 'Executing…' : 'Execute with AI'}
                  </button>
                )}
                <button type="button" onClick={() => setSelectedTask(null)} className={btnSecondaryCls}>Close</button>
              </div>
            </div>
          </div>
        </ModalShell>
      )}

      {showBreakdown && (
        <ModalShell title="AI Manager Goal Breakdown" onClose={() => setShowBreakdown(false)}>
          <form onSubmit={handleBreakdown} className="space-y-3">
            <p className="text-xs text-slate-400">
              Enter a complex business objective. Your active AI provider will decompose it into 3–5 sequential, dependency-linked subtasks assigned to matching AI roles.
            </p>
            <textarea required rows={3} value={goal} onChange={(e) => setGoal(e.target.value)} className={inputCls} placeholder="e.g. Launch a Q1 B2B content and SEO acquisition sprint for Digital Morocco Labs" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowBreakdown(false)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" disabled={breaking} className={btnPrimaryCls}>
                <Sparkles className="h-3.5 w-3.5" /> {breaking ? 'Decomposing…' : 'Generate Subtasks'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {showCreate && (
        <ModalShell title="Create Controlled Task" onClose={() => setShowCreate(false)}>
          <form onSubmit={handleCreate} className="space-y-3">
            <input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={inputCls} placeholder="Task deliverable title" />
            <input value={form.objective} onChange={(e) => setForm({ ...form, objective: e.target.value })} className={inputCls} placeholder="Measurable completion criteria" />
            <textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputCls} placeholder="Description" />
            <div className="grid grid-cols-2 gap-3">
              <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={inputCls}>
                {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <select value={form.assigneeId} onChange={(e) => setForm({ ...form, assigneeId: e.target.value })} className={inputCls}>
                {data.agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.shortTitle})</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} className={inputCls}>
                <option value="">Internal / No Client</option>
                {data.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={inputCls} />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
                <option value="routine">Routine</option>
                <option value="budget_spend">Budget Spend (Gated)</option>
                <option value="contract">Contract (Gated)</option>
                <option value="publishing">Publishing (Gated)</option>
              </select>
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={inputCls}>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
              <input type="number" min="0" value={form.estimatedCostUsd} onChange={(e) => setForm({ ...form, estimatedCostUsd: Number(e.target.value) })} className={inputCls} placeholder="$ Est." />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Create Task</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
