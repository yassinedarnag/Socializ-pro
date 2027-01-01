import React, { useMemo, useState } from 'react';
import {
  Plus, Pause, Play, Shield, Cpu, CheckCircle2, Trash2, Upload, Copy, RotateCw,
  FileCode2, Download, X, ChevronDown, ChevronRight, Edit3, Landmark, Scale,
  AlertTriangle, Users, Sparkles, Check, Flame, Gavel
} from 'lucide-react';
import { LABS_ENABLED } from '../../config/features.ts';
import { authFetch } from '../../lib/firebase.ts';
import type { AiAgentRecord } from '../../types/bos.ts';
import { buildCsv } from '../../utils/importExport.ts';
import { AgentAvatar, AccentDot } from '../MultiverseBranding.tsx';
import {
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  type ModuleProps,
} from './shared.tsx';

export function OrganizationModule({ data, onRefresh, apiCall, notify }: ModuleProps) {
  const [tab, setTab] = useState<'hierarchy' | 'departments' | 'positions' | 'objectives' | 'decisions'>('hierarchy');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [showObjModal, setShowObjModal] = useState(false);
  const [showDecModal, setShowDecModal] = useState(false);
  const [showPosModal, setShowPosModal] = useState(false);
  const [objTitle, setObjTitle] = useState('');
  const [objDept, setObjDept] = useState(data.departments[0]?.id || '');
  const [decTitle, setDecTitle] = useState('');
  const [decOutcome, setDecOutcome] = useState('');
  const [posTitle, setPosTitle] = useState('');
  const [posDept, setPosDept] = useState(data.departments[0]?.id || '');
  const [posTier, setPosTier] = useState('specialist');
  const [editingPos, setEditingPos] = useState<{ id: string; title: string; tier: string } | null>(null);
  const [editingObj, setEditingObj] = useState<{ id: string; title: string; targetDate: string; outcome: string } | null>(null);
  const [editingDec, setEditingDec] = useState<{ id: string; title: string; approvalStatus: string; outcome: string } | null>(null);

  const topAgents = data.agents.filter((a) => !a.managerId);
  const vacantPositions = data.positions.filter((p) => !p.assignedAgentId).length;
  const toggleCollapse = (id: string) =>
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const renderTree = (agent: AiAgentRecord, depth: number) => {
    const reports = data.agents.filter((a) => a.managerId === agent.id);
    const dept = data.departments.find((d) => d.id === agent.departmentId);
    const isCollapsed = collapsedIds.has(agent.id);
    return (
      <div key={agent.id} className={depth > 0 ? 'ml-6 pl-4 border-l border-slate-700/60 mt-2.5' : 'mt-2.5'}>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#070b15] p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {reports.length > 0 ? (
              <button
                type="button"
                onClick={() => toggleCollapse(agent.id)}
                className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                aria-label={isCollapsed ? `Expand ${agent.name}` : `Collapse ${agent.name}`}
              >
                {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            ) : (
              <span className="w-5" />
            )}
            <AgentAvatar seed={agent.avatarSeed} name={agent.name} size="sm" />
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                {agent.name}
                <span className="font-mono text-[10px] text-slate-500">{agent.employeeCode}</span>
                {reports.length > 0 && (
                  <span className="font-mono text-[9px] text-slate-500">({reports.length})</span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {agent.role} {dept ? `· ${dept.shortName}` : ''}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800/80 text-slate-300">
              {agent.tier}
            </span>
            <StatusBadge status={agent.status} />
          </div>
        </div>
        {reports.length > 0 && !isCollapsed && <div>{reports.map((r) => renderTree(r, depth + 1))}</div>}
      </div>
    );
  };

  const handleAddObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!objTitle.trim()) return;
    await apiCall('/api/resources/objectives', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: objTitle.trim(), departmentId: objDept || null, progressPct: 0, targetDate: '2027-03-31' }),
    });
    setObjTitle('');
    setShowObjModal(false);
    notify('Objective added to PostgreSQL.', 'success');
    await onRefresh();
  };

  const handleAddDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decTitle.trim()) return;
    await apiCall('/api/resources/decisions', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: decTitle.trim(), source: 'Owner Review', approvalStatus: 'approved', outcome: decOutcome }),
    });
    setDecTitle('');
    setDecOutcome('');
    setShowDecModal(false);
    notify('Decision recorded in register.', 'success');
    await onRefresh();
  };

  const handleAddPosition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!posTitle.trim()) return;
    await apiCall('/api/resources/positions', {
      method: 'POST',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: posTitle.trim(), departmentId: posDept, tier: posTier, description: `Defined ${posTier} role.` }),
    });
    setPosTitle('');
    setShowPosModal(false);
    notify('Organization position added.', 'success');
    await onRefresh();
  };

  return (
    <div>
      <PageHeader
        title="02 · Organization Structure"
        subtitle="Hierarchical AI reporting lines, positions directory, strategic objectives, and decision register."
        actions={
          <>
            <button type="button" onClick={() => setShowPosModal(true)} className={btnSecondaryCls}>
              <Plus className="h-3.5 w-3.5" /> Add Position
            </button>
            <button type="button" onClick={() => setShowDecModal(true)} className={btnSecondaryCls}>
              <Plus className="h-3.5 w-3.5" /> Record Decision
            </button>
            <button type="button" onClick={() => setShowObjModal(true)} className={btnPrimaryCls}>
              <Plus className="h-3.5 w-3.5" /> Add Objective
            </button>
          </>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Departments</div><div className="font-mono text-lg font-bold text-white mt-0.5">{data.departments.length}</div></Panel>
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Positions</div><div className="font-mono text-lg font-bold text-sky-400 mt-0.5">{data.positions.length}</div></Panel>
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Vacant Roles</div><div className="font-mono text-lg font-bold text-amber-400 mt-0.5">{vacantPositions}</div></Panel>
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Objectives</div><div className="font-mono text-lg font-bold text-emerald-400 mt-0.5">{data.objectives.length}</div></Panel>
        <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Decisions</div><div className="font-mono text-lg font-bold text-orange-400 mt-0.5">{data.decisions.length}</div></Panel>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {(['hierarchy', 'departments', 'positions', 'objectives', 'decisions'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${
              tab === t ? 'bg-orange-500 text-white' : 'bg-slate-200 dark:bg-[#0c1322] text-slate-600 dark:text-slate-300 border border-slate-700/40'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === 'hierarchy' && (
        <Panel className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-2">
            <span>Human Owner → Executive Layer → Department Directors → Specialists ({data.agents.length} AI Employees)</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setCollapsedIds(new Set())} className="text-[11px] text-sky-400 hover:underline cursor-pointer">Expand All</button>
              <button type="button" onClick={() => setCollapsedIds(new Set(data.agents.map((a) => a.id)))} className="text-[11px] text-slate-400 hover:underline cursor-pointer">Collapse All</button>
            </div>
          </div>
          {topAgents.map((a) => renderTree(a, 0))}
        </Panel>
      )}

      {tab === 'departments' && (
        <Panel className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-800 text-slate-500 text-left">
              <tr><th className="p-3">Department</th><th className="p-3">Director</th><th className="p-3">AI Agents</th><th className="p-3">Active Tasks</th><th className="p-3">Completed</th><th className="p-3">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {data.departments.map((d) => {
                const director = data.agents.find((a) => a.id === d.directorAgentId);
                const agCount = data.agents.filter((a) => a.departmentId === d.id).length;
                const dTasks = data.tasks.filter((t) => t.departmentId === d.id);
                const active = dTasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled').length;
                const done = dTasks.filter((t) => t.status === 'completed').length;
                return (
                  <tr key={d.id}>
                    <td className="p-3 font-bold text-white flex items-center gap-2"><AccentDot color={d.color} />{d.name}</td>
                    <td className="p-3 text-slate-300">{director ? director.name : 'Unassigned'}</td>
                    <td className="p-3 font-mono text-sky-400">{agCount}</td>
                    <td className="p-3 font-mono text-amber-400">{active}</td>
                    <td className="p-3 font-mono text-emerald-400">{done}</td>
                    <td className="p-3"><StatusBadge status={d.status} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}

      {tab === 'positions' && (
        <Panel className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-800 text-slate-500 text-left">
              <tr><th className="p-3">Position Title</th><th className="p-3">Department</th><th className="p-3">Tier</th><th className="p-3">Assigned Agent</th><th className="p-3"></th></tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {data.positions.map((pos) => {
                const dept = data.departments.find((d) => d.id === pos.departmentId);
                return (
                  <tr key={pos.id}>
                    <td className="p-3 font-bold text-white">{pos.title}</td>
                    <td className="p-3 text-slate-400">{dept?.name || '—'}</td>
                    <td className="p-3 font-mono text-[10px] uppercase text-sky-400">{pos.tier}</td>
                    <td className="p-3 text-slate-300">
                      <select
                        value={pos.assignedAgentId || ''}
                        onChange={async (e) => {
                          await apiCall(`/api/resources/positions/${pos.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ workspaceId: data.activeWorkspaceId, assignedAgentId: e.target.value || null }),
                          });
                          notify('Position assignment updated.', 'success');
                          await onRefresh();
                        }}
                        className="rounded-lg bg-[#070b15] border border-slate-700/70 px-2 py-1 text-[11px] text-slate-200 max-w-[180px]"
                      >
                        <option value="">Vacant</option>
                        {data.agents.map((a) => (
                          <option key={a.id} value={a.id}>{a.name} ({a.employeeCode})</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-3 text-right whitespace-nowrap space-x-2">
                      <button aria-label="Edit position"
                        type="button"
                        onClick={() => setEditingPos({ id: pos.id, title: pos.title, tier: pos.tier })}
                        className="text-slate-400 hover:text-sky-400 cursor-pointer"
                        title="Edit position"
                      >
                        <Edit3 className="h-3.5 w-3.5 inline" />
                      </button>
                      <button aria-label="Delete"
                        type="button"
                        onClick={async () => {
                          await apiCall(`/api/resources/positions/${pos.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                          notify('Position deleted.', 'info');
                          await onRefresh();
                        }}
                        className="text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Panel>
      )}

      {tab === 'objectives' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.objectives.map((obj) => {
            const dept = data.departments.find((d) => d.id === obj.departmentId);
            return (
              <Panel key={obj.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">{obj.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {dept?.name || 'Company-wide'} · Target {obj.targetDate || 'TBD'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-orange-400">{obj.progressPct}%</span>
                    <button aria-label="Edit objective"
                      type="button"
                      onClick={() => setEditingObj({ id: obj.id, title: obj.title, targetDate: obj.targetDate || '', outcome: obj.outcome || '' })}
                      className="text-slate-400 hover:text-sky-400 cursor-pointer"
                      title="Edit objective"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button aria-label="Delete"
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/resources/objectives/${obj.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                        notify('Objective removed.', 'info');
                        await onRefresh();
                      }}
                      className="text-slate-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={obj.progressPct}
                  onChange={async (e) => {
                    await apiCall(`/api/resources/objectives/${obj.id}`, {
                      method: 'PATCH',
                      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, progressPct: Number(e.target.value) }),
                    });
                    await onRefresh();
                  }}
                  className="w-full mt-3 accent-orange-500 cursor-pointer"
                />
                <div className="text-[11px] text-slate-400 mt-1">{obj.outcome || 'Active tracking'}</div>
              </Panel>
            );
          })}
        </div>
      )}

      {tab === 'decisions' && (
        <Panel className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 text-left">
              <tr><th className="p-3">Decision</th><th className="p-3">Source</th><th className="p-3">Status</th><th className="p-3">Outcome</th><th className="p-3"></th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800/70">
              {data.decisions.map((d) => (
                <tr key={d.id}>
                  <td className="p-3 font-semibold text-slate-900 dark:text-white">{d.title}</td>
                  <td className="p-3 text-slate-400">{d.source}</td>
                  <td className="p-3"><StatusBadge status={d.approvalStatus} /></td>
                  <td className="p-3 text-slate-400">{d.outcome}</td>
                  <td className="p-3 text-right whitespace-nowrap space-x-2">
                    <button aria-label="Edit decision"
                      type="button"
                      onClick={() => setEditingDec({ id: d.id, title: d.title, approvalStatus: d.approvalStatus, outcome: d.outcome || '' })}
                      className="text-slate-400 hover:text-sky-400 cursor-pointer"
                      title="Edit decision"
                    >
                      <Edit3 className="h-3.5 w-3.5 inline" />
                    </button>
                    <button aria-label="Delete"
                      type="button"
                      onClick={async () => {
                        await apiCall(`/api/resources/decisions/${d.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                        notify('Decision deleted.', 'info');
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
      )}

      {showObjModal && (
        <ModalShell title="Create Strategic Objective" onClose={() => setShowObjModal(false)}>
          <form onSubmit={handleAddObjective} className="space-y-3">
            <input value={objTitle} onChange={(e) => setObjTitle(e.target.value)} className={inputCls} placeholder="e.g. Launch 3 SaaS customer workspaces" required />
            <select value={objDept} onChange={(e) => setObjDept(e.target.value)} className={inputCls}>
              {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowObjModal(false)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Objective</button>
            </div>
          </form>
        </ModalShell>
      )}

      {showDecModal && (
        <ModalShell title="Record Governance Decision" onClose={() => setShowDecModal(false)}>
          <form onSubmit={handleAddDecision} className="space-y-3">
            <input value={decTitle} onChange={(e) => setDecTitle(e.target.value)} className={inputCls} placeholder="Decision headline" required />
            <textarea rows={3} value={decOutcome} onChange={(e) => setDecOutcome(e.target.value)} className={inputCls} placeholder="Rationale and outcome" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowDecModal(false)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Record Decision</button>
            </div>
          </form>
        </ModalShell>
      )}

      {showPosModal && (
        <ModalShell title="Add Organization Position" onClose={() => setShowPosModal(false)}>
          <form onSubmit={handleAddPosition} className="space-y-3">
            <input value={posTitle} onChange={(e) => setPosTitle(e.target.value)} className={inputCls} placeholder="e.g. Paid Media Analyst" required />
            <select value={posDept} onChange={(e) => setPosDept(e.target.value)} className={inputCls}>
              {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select value={posTier} onChange={(e) => setPosTier(e.target.value)} className={inputCls}>
              <option value="executive">Executive</option>
              <option value="director">Director</option>
              <option value="manager">Manager</option>
              <option value="specialist">Specialist</option>
              <option value="operational">Operational</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowPosModal(false)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Create Position</button>
            </div>
          </form>
        </ModalShell>
      )}
      {editingPos && (
        <ModalShell title="Edit Organization Position" onClose={() => setEditingPos(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/positions/${editingPos.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: editingPos.title, tier: editingPos.tier }),
              });
              setEditingPos(null);
              notify('Position updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingPos.title} onChange={(e) => setEditingPos({ ...editingPos, title: e.target.value })} className={inputCls} />
            <select value={editingPos.tier} onChange={(e) => setEditingPos({ ...editingPos, tier: e.target.value })} className={inputCls}>
              <option value="executive">Executive</option>
              <option value="director">Director</option>
              <option value="manager">Manager</option>
              <option value="specialist">Specialist</option>
              <option value="operational">Operational</option>
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingPos(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Position</button>
            </div>
          </form>
        </ModalShell>
      )}

      {editingObj && (
        <ModalShell title="Edit Strategic Objective" onClose={() => setEditingObj(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/objectives/${editingObj.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: editingObj.title, targetDate: editingObj.targetDate, outcome: editingObj.outcome }),
              });
              setEditingObj(null);
              notify('Objective updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingObj.title} onChange={(e) => setEditingObj({ ...editingObj, title: e.target.value })} className={inputCls} placeholder="Objective title" />
            <input type="date" value={editingObj.targetDate} onChange={(e) => setEditingObj({ ...editingObj, targetDate: e.target.value })} className={inputCls} />
            <textarea rows={3} value={editingObj.outcome} onChange={(e) => setEditingObj({ ...editingObj, outcome: e.target.value })} className={inputCls} placeholder="Outcome / status notes" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingObj(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Objective</button>
            </div>
          </form>
        </ModalShell>
      )}

      {editingDec && (
        <ModalShell title="Edit Governance Decision" onClose={() => setEditingDec(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiCall(`/api/resources/decisions/${editingDec.id}`, {
                method: 'PATCH',
                body: JSON.stringify({ workspaceId: data.activeWorkspaceId, title: editingDec.title, approvalStatus: editingDec.approvalStatus, outcome: editingDec.outcome }),
              });
              setEditingDec(null);
              notify('Decision updated.', 'success');
              await onRefresh();
            }}
            className="space-y-3"
          >
            <input required value={editingDec.title} onChange={(e) => setEditingDec({ ...editingDec, title: e.target.value })} className={inputCls} />
            <select value={editingDec.approvalStatus} onChange={(e) => setEditingDec({ ...editingDec, approvalStatus: e.target.value })} className={inputCls}>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
            <textarea rows={3} value={editingDec.outcome} onChange={(e) => setEditingDec({ ...editingDec, outcome: e.target.value })} className={inputCls} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditingDec(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Save Decision</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}

export function WorkforceModule({ data, onRefresh, apiCall, notify, onOpenImport }: ModuleProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deptFilter, setDeptFilter] = useState('all');
  const [modelFilter, setModelFilter] = useState('all');
  const [selected, setSelected] = useState<AiAgentRecord | null>(null);
  const [newMemory, setNewMemory] = useState('');
  const [newTool, setNewTool] = useState('');
  const [newScope, setNewScope] = useState('');
  const [workforceTab, setWorkforceTab] = useState<'roster' | 'council'>('roster');
  const [initiative, setInitiative] = useState('');
  const [councilBudget, setCouncilBudget] = useState<number | ''>(25000);
  const [recordDecision, setRecordDecision] = useState(true);
  const [debating, setDebating] = useState(false);
  const [councilResult, setCouncilResult] = useState<{
    consensus: {
      initiativeTitle: string;
      overallScore: number;
      resolution: string;
      vetoTriggered: boolean;
      vetoReason?: string;
      voteBreakdown: { approve: number; conditional: number; object: number; veto: number };
      domainRiskMatrix: Record<string, { avgScore: number; riskLevel: string }>;
      stipulations: string[];
      boardResolutionSummary: string;
    };
    votes: Array<{
      agentId: string;
      agentName: string;
      role: string;
      domain: string;
      vote: string;
      score: number;
      domainRisk: string;
      critique: string;
      mitigationRequirement?: string;
    }>;
    recordedDecisionId?: string;
  } | null>(null);

  const handleDebate = async (customInitiative?: string) => {
    const init = (customInitiative || initiative).trim();
    if (!init) {
      notify('Please specify an initiative for executive debate.', 'error');
      return;
    }
    setDebating(true);
    try {
      const res = await apiCall('/api/agents/council-debate', {
        method: 'POST',
        body: JSON.stringify({
          workspaceId: data.activeWorkspaceId,
          initiative: init,
          budgetUsd: councilBudget ? Number(councilBudget) : undefined,
          recordDecision,
        }),
      });
      setCouncilResult(res);
      notify(`Council reached consensus: ${res.consensus.resolution} (${res.consensus.overallScore}/100)`, 'success');
      if (res.recordedDecisionId) {
        await onRefresh();
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Council debate failed.', 'error');
    } finally {
      setDebating(false);
    }
  };

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    name: '',
    role: '',
    departmentId: data.departments[0]?.id || '',
    tier: 'specialist',
    model: 'gemini-helium',
    autonomyLevel: 'supervised',
    instructions: '',
  });

  const availableModels = useMemo(() => {
    const set = new Set<string>(['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-4-hydrogen']);
    for (const p of data.aiProviders || []) {
      if (p.chatModel) set.add(p.chatModel);
    }
    return Array.from(set);
  }, [data.aiProviders]);

  const exportRosterCsv = () => {
    const csv = buildCsv(
      ['employeeCode', 'name', 'role', 'department', 'tier', 'model', 'autonomyLevel', 'status'],
      data.agents.map((a) => [
        a.employeeCode,
        a.name,
        a.role,
        data.departments.find((d) => d.id === a.departmentId)?.shortName || '',
        a.tier,
        a.model,
        a.autonomyLevel,
        a.status,
      ]),
    );
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const el = document.createElement('a');
    el.href = url; el.download = 'multiverse-ai-workforce.csv'; el.click();
    URL.revokeObjectURL(url);
  };

  const filtered = data.agents.filter((a) => {
    const matchText = `${a.name} ${a.role} ${a.employeeCode}`.toLowerCase().includes(search.toLowerCase());
    const matchStatus = statusFilter === 'all' || a.status === statusFilter;
    const matchDept = deptFilter === 'all' || a.departmentId === deptFilter;
    const matchModel = modelFilter === 'all' || a.model === modelFilter;
    return matchText && matchStatus && matchDept && matchModel;
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiCall('/api/agents', {
      method: 'POST',
      body: JSON.stringify({ ...form, workspaceId: data.activeWorkspaceId }),
    });
    setShowCreate(false);
    setForm({ ...form, name: '', role: '', instructions: '' });
    notify('AI employee deployed to workforce.', 'success');
    await onRefresh();
  };

  const updateAgent = async (agentId: string, patch: Record<string, unknown>) => {
    await apiCall(`/api/agents/${agentId}`, {
      method: 'PATCH',
      body: JSON.stringify({ workspaceId: data.activeWorkspaceId, ...patch }),
    });
    notify('AI employee updated.', 'success');
    await onRefresh();
    if (selected && selected.id === agentId) {
      setSelected({ ...selected, ...patch } as AiAgentRecord);
    }
  };

  const cloneAgent = async (a: AiAgentRecord) => {
    await apiCall('/api/agents', {
      method: 'POST',
      body: JSON.stringify({
        workspaceId: data.activeWorkspaceId,
        name: `${a.name} (Copy)`,
        role: a.role,
        departmentId: a.departmentId,
        tier: a.tier,
        model: a.model,
        autonomyLevel: a.autonomyLevel,
        instructions: a.instructions,
        toolPermissions: a.toolPermissions,
        knowledgeScopes: a.knowledgeScopes,
        accentColor: a.accentColor,
      }),
    });
    notify(`Cloned ${a.name}.`, 'success');
    await onRefresh();
  };

  return (
    <div>
      <PageHeader
        title="03 · AI Workforce Center"
        subtitle="Manage shared-model AI employees with separate identities, instruction sets, memory notes, permissions, and verified run history."
        actions={
          <>
            <button type="button" onClick={exportRosterCsv} className={btnSecondaryCls}>
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button type="button" onClick={() => onOpenImport?.('agents')} className={btnSecondaryCls}>
              <Upload className="h-3.5 w-3.5" /> Import CSV/JSON
            </button>
            <button type="button" onClick={() => setShowCreate(true)} className={btnPrimaryCls}>
              <Plus className="h-3.5 w-3.5" /> Create AI Employee
            </button>
          </>
        }
      />

      <div className="flex flex-wrap gap-2 mb-4">
        <button
          type="button"
          onClick={() => setWorkforceTab('roster')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-all ${
            workforceTab === 'roster'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-900/30 font-bold'
              : 'bg-slate-200 dark:bg-[#0c1322] text-slate-600 dark:text-slate-300 border border-slate-700/40 hover:bg-slate-800'
          }`}
        >
          <Users className="h-3.5 w-3.5" /> AI Workforce Roster ({data.agents.length})
        </button>
        {LABS_ENABLED && (
        <button
          type="button"
          onClick={() => setWorkforceTab('council')}
          className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition-all ${
            workforceTab === 'council'
              ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md shadow-purple-900/40 font-bold'
              : 'bg-slate-200 dark:bg-[#0c1322] text-slate-600 dark:text-slate-300 border border-slate-700/40 hover:bg-slate-800'
          }`}
        >
          <Landmark className="h-3.5 w-3.5" /> Executive Council Chambers (C-Suite Board)
        </button>
        )}
      </div>

      {workforceTab === 'roster' && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
            <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Total AI</div><div className="font-mono text-lg font-bold text-white mt-0.5">{data.agents.length}</div></Panel>
            <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Active</div><div className="font-mono text-lg font-bold text-emerald-400 mt-0.5">{data.agents.filter((a) => a.status === 'active').length}</div></Panel>
            <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Executing</div><div className="font-mono text-lg font-bold text-sky-400 mt-0.5">{data.agents.filter((a) => a.status === 'executing').length}</div></Panel>
            <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Paused</div><div className="font-mono text-lg font-bold text-slate-400 mt-0.5">{data.agents.filter((a) => a.status === 'paused').length}</div></Panel>
            <Panel className="p-3"><div className="text-[10px] uppercase text-slate-500">Error</div><div className="font-mono text-lg font-bold text-rose-400 mt-0.5">{data.agents.filter((a) => a.status === 'error').length}</div></Panel>
          </div>

          <div className="flex flex-wrap gap-2 mb-4">
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search agents by name, code, or role…" className={`${inputCls} max-w-xs`} />
            <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className={`${inputCls} max-w-[180px]`}>
              <option value="all">All Departments</option>
              {data.departments.map((d) => <option key={d.id} value={d.id}>{d.shortName}</option>)}
            </select>
            <select value={modelFilter} onChange={(e) => setModelFilter(e.target.value)} className={`${inputCls} max-w-[180px]`}>
              <option value="all">All Models</option>
              {Array.from(new Set([...availableModels, ...data.agents.map((a) => a.model)])).map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={`${inputCls} max-w-[150px]`}>
              <option value="all">All Statuses</option>
              <option value="active">Active</option>
              <option value="executing">Executing</option>
              <option value="paused">Paused</option>
              <option value="error">Error</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filtered.map((a) => {
              const dept = data.departments.find((d) => d.id === a.departmentId);
              const runs = data.taskExecutions.filter((e) => e.agentId === a.id);
              return (
                <Panel key={a.id} className="p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <AgentAvatar seed={a.avatarSeed} name={a.name} />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{a.name}</div>
                          <div className="text-[11px] text-slate-500 truncate">{a.employeeCode} · {a.role}</div>
                        </div>
                      </div>
                      <StatusBadge status={a.status} />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5 text-[10px]">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center gap-1">
                        <AccentDot color={dept?.color || 'blue'} /> {dept?.shortName || 'Unassigned'}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center gap-1 font-mono">
                        <Cpu className="h-3 w-3" /> {a.model}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center gap-1">
                        <Shield className="h-3 w-3" /> {a.autonomyLevel}
                      </span>
                    </div>
                    <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                      {a.jobDescription || a.instructions}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-slate-200 dark:border-slate-800/80">
                    <span className="text-[10px] font-mono text-slate-500">{runs.length} verified runs</span>
                    <div className="flex items-center gap-1.5">
                      {a.status === 'error' && (
                        <button aria-label="Restart / clear error"
                          type="button"
                          onClick={() => updateAgent(a.id, { status: 'active' })}
                          className="p-1.5 rounded-lg border border-amber-500/40 text-amber-400 hover:bg-amber-500/10 cursor-pointer"
                          title="Restart / clear error"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button aria-label="Clone AI employee" type="button" onClick={() => cloneAgent(a)} className="p-1.5 rounded-lg border border-slate-700/60 text-slate-400 hover:text-sky-400 cursor-pointer" title="Clone AI employee">
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateAgent(a.id, { status: a.status === 'paused' ? 'active' : 'paused' })}
                        className="p-1.5 rounded-lg border border-slate-700/60 text-slate-400 hover:text-orange-400 cursor-pointer"
                        title={a.status === 'paused' ? 'Activate' : 'Pause'}
                      >
                        {a.status === 'paused' ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                      </button>
                      <button type="button" onClick={() => setSelected(a)} className={btnSecondaryCls}>
                        Configure
                      </button>
                    </div>
                  </div>
                </Panel>
              );
            })}
          </div>
        </>
      )}

      {workforceTab === 'council' && (
        <div className="space-y-4">
          <Panel className="p-5 border-purple-500/30 bg-gradient-to-br from-slate-900/90 via-purple-950/20 to-slate-900/90">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-purple-500/20 text-purple-400">
                    <Landmark className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      Executive Council Chambers
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">
                        C-Suite Multi-Agent Quorum
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Autonomous C-Suite Board debates high-stakes strategic initiatives, capital budgets, and policy changes with deterministic quorum voting, risk matrices, and legal/financial veto powers.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 mt-4 pt-4 border-t border-slate-800">
              <div className="p-2.5 rounded-xl border border-slate-800 bg-slate-950/60">
                <div className="text-[10px] font-bold text-indigo-400 uppercase">CEO · Strategy</div>
                <div className="text-xs font-semibold text-white mt-0.5">Aria Vance</div>
                <div className="text-[10px] text-slate-500 mt-1">Long-term moat & shareholder value</div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-800 bg-slate-950/60">
                <div className="text-[10px] font-bold text-emerald-400 uppercase">CFO · Finance (Veto)</div>
                <div className="text-xs font-semibold text-white mt-0.5">Sterling Cashman</div>
                <div className="text-[10px] text-slate-500 mt-1">Runway, IRR & downside solvency</div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-800 bg-slate-950/60">
                <div className="text-[10px] font-bold text-sky-400 uppercase">CTO · Technology</div>
                <div className="text-xs font-semibold text-white mt-0.5">Elena Rostova</div>
                <div className="text-[10px] text-slate-500 mt-1">Feasibility, security & reliability</div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-800 bg-slate-950/60">
                <div className="text-[10px] font-bold text-pink-400 uppercase">CMO · Growth</div>
                <div className="text-xs font-semibold text-white mt-0.5">Darius Thorne</div>
                <div className="text-[10px] text-slate-500 mt-1">CAC/LTV, traction & brand resonance</div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-800 bg-slate-950/60">
                <div className="text-[10px] font-bold text-amber-400 uppercase">CLO · Legal (Veto)</div>
                <div className="text-xs font-semibold text-white mt-0.5">Victoria Vance</div>
                <div className="text-[10px] text-slate-500 mt-1">GDPR/AI Act & regulatory liability</div>
              </div>
            </div>

            <div className="mt-5 space-y-3">
              <label className="text-xs font-semibold text-slate-300 block">
                Strategic Initiative or Crisis Resolution Brief
              </label>
              <textarea
                rows={3}
                value={initiative} placeholder="Example: Evaluate allocating $25,000 capital outlay to acquire an open-source AI workflow automation engine."
                onChange={(e) => setInitiative(e.target.value)}
                className={`${inputCls} w-full resize-none`}
              />

              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className="text-slate-500 self-center">Preset initiatives:</span>
                {[
                  'Acquire AI competitor for $25k',
                  'Expand enterprise sales to EU (GDPR & AI Act)',
                  '3x paid ad budget on Meta/LinkedIn',
                  'Self-host vLLM inference clusters to eliminate external API costs',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setInitiative(preset);
                      if (preset.includes('$25k')) setCouncilBudget(25000);
                      else if (preset.includes('3x')) setCouncilBudget(15000);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-purple-900/40 border border-slate-700/60 text-slate-300 hover:text-white transition-colors cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-slate-400">Budget Outlay:</span>
                    <input
                      type="number"
                      value={councilBudget}
                      onChange={(e) => setCouncilBudget(e.target.value === '' ? '' : Number(e.target.value))}
                      placeholder="$ USD"
                      className={`${inputCls} w-28 text-xs font-mono`}
                    />
                  </div>
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={recordDecision}
                      onChange={(e) => setRecordDecision(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-900 text-purple-600 focus:ring-0"
                    />
                    Persist Board Resolution in Decisions Register
                  </label>
                </div>

                <button
                  type="button"
                  disabled={debating}
                  onClick={() => handleDebate()}
                  className={`${btnPrimaryCls} !bg-gradient-to-r !from-purple-600 !to-indigo-600 hover:!from-purple-500 hover:!to-indigo-500 text-white font-bold px-5 py-2 shadow-lg shadow-purple-900/30 flex items-center gap-2 cursor-pointer disabled:opacity-50`}
                >
                  {debating ? (
                    <>
                      <RotateCw className="h-4 w-4 animate-spin" /> Convening Executive Council...
                    </>
                  ) : (
                    <>
                      <Gavel className="h-4 w-4" /> Convene Executive Council Debate
                    </>
                  )}
                </button>
              </div>
            </div>
          </Panel>

          {councilResult && (
            <div className="space-y-4 animate-in fade-in duration-300">
              <Panel className="p-5 border-slate-700 bg-slate-950/80">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
                  <div className="flex items-center gap-3">
                    <span
                      className={`px-3 py-1.5 rounded-xl font-mono text-xs font-black tracking-wide uppercase ${
                        councilResult.consensus.resolution === 'APPROVED_UNANIMOUS'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : councilResult.consensus.resolution === 'APPROVED_MAJORITY'
                          ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                          : councilResult.consensus.resolution === 'CONDITIONAL_APPROVAL'
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          : councilResult.consensus.resolution === 'VETOED'
                          ? 'bg-red-500/30 text-red-300 border border-red-500/50 animate-pulse'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}
                    >
                      {councilResult.consensus.resolution.replace('_', ' ')}
                    </span>
                    <div>
                      <div className="text-xs font-semibold text-slate-400">Initiative Title</div>
                      <div className="text-sm font-bold text-white truncate max-w-md">
                        {councilResult.consensus.initiativeTitle}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <div className="text-[10px] uppercase text-slate-500">Council Consensus Score</div>
                      <div className="text-lg font-black font-mono text-white flex items-center justify-end gap-1">
                        <Sparkles className="h-4 w-4 text-purple-400" />
                        {councilResult.consensus.overallScore}
                        <span className="text-xs text-slate-500">/100</span>
                      </div>
                    </div>
                    {councilResult.recordedDecisionId && (
                      <span className="text-[11px] font-mono px-2.5 py-1 rounded-lg bg-indigo-500/10 text-indigo-300 border border-indigo-500/30 flex items-center gap-1">
                        <Check className="h-3 w-3 text-emerald-400" /> Persisted ({councilResult.recordedDecisionId})
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 my-4">
                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-center">
                    <div className="text-[10px] uppercase text-slate-500">Unconditional Approvals</div>
                    <div className="text-base font-bold font-mono text-emerald-400 mt-0.5">
                      {councilResult.consensus.voteBreakdown.approve}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-center">
                    <div className="text-[10px] uppercase text-slate-500">Conditional / Stipulations</div>
                    <div className="text-base font-bold font-mono text-amber-400 mt-0.5">
                      {councilResult.consensus.voteBreakdown.conditional}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-center">
                    <div className="text-[10px] uppercase text-slate-500">Objections</div>
                    <div className="text-base font-bold font-mono text-rose-400 mt-0.5">
                      {councilResult.consensus.voteBreakdown.object}
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-slate-900 border border-slate-800 text-center">
                    <div className="text-[10px] uppercase text-slate-500">Executive Vetoes</div>
                    <div className="text-base font-bold font-mono text-red-400 mt-0.5">
                      {councilResult.consensus.voteBreakdown.veto}
                    </div>
                  </div>
                </div>

                {councilResult.consensus.vetoTriggered && (
                  <div className="p-3.5 mb-4 rounded-xl bg-red-950/40 border border-red-500/40 text-red-200 text-xs flex items-start gap-2.5">
                    <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold">EXECUTIVE VETO TRIGGERED:</span> This initiative has been vetoed by an authorized officer. Capital allocation and deployment are blocked pending renegotiation.
                      {councilResult.consensus.vetoReason && (
                        <div className="mt-1 font-mono text-[11px] text-red-300">{councilResult.consensus.vetoReason}</div>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-4">
                  <div className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">
                    Executive Risk Matrix by Corporate Domain
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {Object.entries(councilResult.consensus.domainRiskMatrix).map(([domain, stat]) => (
                      <div key={domain} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs">
                        <div className="text-[10px] font-bold text-slate-400 capitalize">{domain.replace('_', ' ')}</div>
                        <div className="flex items-center justify-between mt-1.5">
                          <span className="font-mono font-bold text-white">{stat.avgScore}/100</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                              stat.riskLevel === 'low'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : stat.riskLevel === 'medium'
                                ? 'bg-amber-500/20 text-amber-400'
                                : stat.riskLevel === 'high'
                                ? 'bg-orange-500/20 text-orange-400'
                                : 'bg-red-500/20 text-red-400'
                            }`}
                          >
                            {stat.riskLevel}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </Panel>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {councilResult.votes.map((v) => (
                  <Panel key={v.agentId} className="p-4 flex flex-col justify-between border-slate-800">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-white">{v.agentName}</div>
                          <div className="text-[11px] text-slate-400">{v.role}</div>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                            v.vote === 'approve'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : v.vote === 'approve_with_stipulations'
                              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              : v.vote === 'veto'
                              ? 'bg-red-500/30 text-red-300 border border-red-500/40'
                              : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          }`}
                        >
                          {v.vote.replace('_', ' ')}
                        </span>
                      </div>

                      <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400 py-1 border-y border-slate-800/80">
                        <span>Individual Score: <strong className="text-white font-mono">{v.score}</strong>/100</span>
                        <span>Domain Risk: <strong className="capitalize text-slate-300">{v.domainRisk}</strong></span>
                      </div>

                      <p className="mt-2.5 text-xs text-slate-300 leading-relaxed italic">
                        "{v.critique}"
                      </p>
                    </div>

                    {v.mitigationRequirement && (
                      <div className="mt-3 p-2.5 rounded-lg bg-amber-950/30 border border-amber-500/30 text-amber-200 text-[11px]">
                        <span className="font-bold flex items-center gap-1 text-amber-400">
                          <AlertTriangle className="h-3 w-3" /> Mandatory Stipulation:
                        </span>
                        <div className="mt-0.5">{v.mitigationRequirement}</div>
                      </div>
                    )}
                  </Panel>
                ))}
              </div>

              <Panel className="p-5 border-slate-700 bg-slate-900/50">
                <div className="flex items-center gap-2 mb-2 text-xs font-bold text-purple-400 uppercase tracking-wider">
                  <Landmark className="h-4 w-4" /> Official Board Resolution Document
                </div>
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 space-y-2 font-mono leading-relaxed">
                  <div className="font-bold text-white text-sm">RESOLUTION OF THE EXECUTIVE COUNCIL</div>
                  <div className="text-[11px] text-slate-400">Date: {new Date().toLocaleDateString()} · Quorum: 5/5 C-Suite Members Voting</div>
                  <div className="pt-2 text-slate-300 font-sans">
                    {councilResult.consensus.boardResolutionSummary}
                  </div>
                  {councilResult.consensus.stipulations.length > 0 && (
                    <div className="pt-2 font-sans">
                      <div className="text-xs font-bold text-amber-400">Mandatory Binding Stipulations:</div>
                      <ul className="list-disc pl-5 mt-1 space-y-0.5 text-amber-200 text-xs">
                        {councilResult.consensus.stipulations.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </Panel>
            </div>
          )}
        </div>
      )}

      {selected && (
        <ModalShell title={`${selected.name} (${selected.employeeCode})`} onClose={() => setSelected(null)} maxWidth="max-w-2xl">
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-slate-400">Name</label>
                <input defaultValue={selected.name} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== selected.name && updateAgent(selected.id, { name: e.target.value.trim() })} className={`${inputCls} mt-1`} />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Role Title</label>
                <input defaultValue={selected.role} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== selected.role && updateAgent(selected.id, { role: e.target.value.trim() })} className={`${inputCls} mt-1`} />
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Department</label>
                <select value={selected.departmentId || ''} onChange={(e) => updateAgent(selected.id, { departmentId: e.target.value || null })} className={`${inputCls} mt-1`}>
                  <option value="">Unassigned</option>
                  {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Reporting Manager</label>
                <select value={selected.managerId || ''} onChange={(e) => updateAgent(selected.id, { managerId: e.target.value || null })} className={`${inputCls} mt-1`}>
                  <option value="">Top-Level (Owner)</option>
                  {data.agents.filter((a) => a.id !== selected.id).map((a) => <option key={a.id} value={a.id}>{a.name} ({a.employeeCode})</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Shared Model (Gemini / Ollama / Open-Source)</label>
                <select value={selected.model} onChange={(e) => updateAgent(selected.id, { model: e.target.value })} className={`${inputCls} mt-1`}>
                  {availableModels.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                  {!availableModels.includes(selected.model) && (
                    <option value={selected.model}>{selected.model}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Autonomy Policy</label>
                <select value={selected.autonomyLevel} onChange={(e) => updateAgent(selected.id, { autonomyLevel: e.target.value })} className={`${inputCls} mt-1`}>
                  <option value="autonomous">Autonomous</option>
                  <option value="supervised">Supervised</option>
                  <option value="approval_required">Approval Required</option>
                </select>
              </div>
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Job Description</label>
              <textarea rows={2} defaultValue={selected.jobDescription || ''} onBlur={(e) => e.target.value !== (selected.jobDescription || '') && updateAgent(selected.id, { jobDescription: e.target.value })} className={`${inputCls} mt-1`} placeholder="Scope and primary deliverables…" />
            </div>
            <div>
              <label className="text-[11px] text-slate-400">System Instructions</label>
              <textarea rows={3} defaultValue={selected.instructions} onBlur={(e) => e.target.value !== selected.instructions && updateAgent(selected.id, { instructions: e.target.value })} className={`${inputCls} mt-1`} />
            </div>
            <div>
              <div className="text-[11px] font-semibold text-slate-400 mb-1">Authorized Memory Notes</div>
              <div className="space-y-1 mb-2 max-h-24 overflow-y-auto">
                {(selected.memoryNotes || []).map((note, idx) => (
                  <div key={idx} className="flex items-center justify-between gap-2 rounded-lg bg-[#070b15] border border-slate-800 px-2.5 py-1.5 text-[11px] text-slate-300">
                    <span className="truncate">{note}</span>
                    <button aria-label="Delete memory note"
                      type="button"
                      onClick={async () => {
                        const updatedNotes = (selected.memoryNotes || []).filter((_, i) => i !== idx);
                        await updateAgent(selected.id, { memoryNotes: updatedNotes });
                      }}
                      className="text-slate-500 hover:text-rose-400 shrink-0 cursor-pointer"
                      title="Delete memory note"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input value={newMemory} onChange={(e) => setNewMemory(e.target.value)} className={inputCls} placeholder="Add persistent agent memory note…" />
                <button
                  type="button"
                  onClick={async () => {
                    if (!newMemory.trim()) return;
                    const updatedNotes = [...(selected.memoryNotes || []), newMemory.trim()];
                    setNewMemory('');
                    await updateAgent(selected.id, { memoryNotes: updatedNotes });
                  }}
                  className={btnSecondaryCls}
                >
                  Add
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="text-[11px] font-semibold text-slate-400 mb-1">Tool Permissions</div>
                <div className="flex flex-wrap gap-1.5 mb-1.5">
                  {selected.toolPermissions.map((p) => (
                    <span key={p} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px] font-mono">
                      <CheckCircle2 className="h-3 w-3" /> {p}
                      <button
                        type="button"
                        onClick={() => updateAgent(selected.id, { toolPermissions: selected.toolPermissions.filter((x) => x !== p) })}
                        className="hover:text-rose-400 cursor-pointer ml-0.5"
                        title={`Remove ${p}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <input value={newTool} onChange={(e) => setNewTool(e.target.value)} className={inputCls} placeholder="Add tool (e.g. rag_search)" />
                  <button
                    type="button"
                    onClick={() => {
                      const v = newTool.trim();
                      if (!v || selected.toolPermissions.includes(v)) return;
                      setNewTool('');
                      void updateAgent(selected.id, { toolPermissions: [...selected.toolPermissions, v] });
                    }}
                    className={btnSecondaryCls}
                  >
                    Add
                  </button>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-slate-400 mb-1">Authorized Knowledge Scopes (RAG)</div>
                <div className="flex flex-wrap gap-1.5 mb-1.5">
                  {selected.knowledgeScopes.map((k) => (
                    <span key={k} className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 text-[10px]">
                      {k}
                      <button
                        type="button"
                        onClick={() => updateAgent(selected.id, { knowledgeScopes: selected.knowledgeScopes.filter((x) => x !== k) })}
                        className="hover:text-rose-400 cursor-pointer ml-0.5"
                        title={`Remove ${k}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <select value={newScope} onChange={(e) => setNewScope(e.target.value)} className={inputCls}>
                    <option value="">+ Select KB scope…</option>
                    {Array.from(new Set(['Company Policies', 'Standard Operating Procedures', 'Financial Guidelines', 'System Architecture', 'Brand Voices', 'Client Portfolio', 'Client Contracts', 'Support Knowledge Base', 'Campaign Benchmarks', 'Governance Policy', ...data.knowledgeItems.map((k) => k.scope)])).map((sc) => (
                      <option key={sc} value={sc}>{sc}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (!newScope || selected.knowledgeScopes.includes(newScope)) return;
                      const s = newScope;
                      setNewScope('');
                      void updateAgent(selected.id, { knowledgeScopes: [...selected.knowledgeScopes, s] });
                    }}
                    className={btnSecondaryCls}
                  >
                    Add
                  </button>
                </div>
              </div>
            </div>
            <div>
              <div className="text-[11px] font-semibold text-slate-400 mb-1">
                Recent Verifiable Executions ({data.taskExecutions.filter((ex) => ex.agentId === selected.id).length})
              </div>
              <div className="space-y-1.5 max-h-32 overflow-y-auto">
                {data.taskExecutions
                  .filter((ex) => ex.agentId === selected.id)
                  .slice(0, 6)
                  .map((ex) => (
                    <div key={ex.id} className="rounded-lg bg-[#070b15] border border-slate-800 px-2.5 py-1.5 text-[10px] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-slate-200 truncate">{ex.outputSummary || ex.errorMessage || 'Run recorded'}</div>
                        <div className="font-mono text-slate-500">
                          {ex.model} · {ex.latencyMs}ms · {ex.estimatedCostUsd === null ? 'cost not known' : `about $${ex.estimatedCostUsd.toFixed(4)}`} · #{ex.verificationHash}
                        </div>
                      </div>
                      <StatusBadge status={ex.status} />
                    </div>
                  ))}
                {data.taskExecutions.filter((ex) => ex.agentId === selected.id).length === 0 && (
                  <div className="text-[11px] text-slate-500">No executions logged yet for this agent.</div>
                )}
              </div>
            </div>
            <div className="flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-slate-800">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={async () => {
                    await apiCall(`/api/agents/${selected.id}?workspaceId=${data.activeWorkspaceId}`, { method: 'DELETE' });
                    setSelected(null);
                    notify('Agent removed.', 'info');
                    await onRefresh();
                  }}
                  className="inline-flex items-center gap-1 text-xs text-rose-400 hover:underline cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Remove Agent
                </button>
                {LABS_ENABLED && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await authFetch(`/api/training/modelfile?workspaceId=${data.activeWorkspaceId}&agentId=${selected.id}&baseModel=llama3.2`);
                      if (!res.ok) throw new Error('Modelfile generation failed');
                      const blob = await res.blob();
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url; a.download = `Modelfile-${selected.employeeCode.toLowerCase()}`; a.click();
                      URL.revokeObjectURL(url);
                      notify(`Downloaded Ollama Modelfile for ${selected.name}.`, 'success');
                    } catch (err) {
                      notify(err instanceof Error ? err.message : 'Download failed', 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1 text-xs text-sky-400 hover:underline cursor-pointer"
                >
                  <FileCode2 className="h-3.5 w-3.5" /> Ollama Modelfile
                </button>
                )}
              </div>
              <button type="button" onClick={() => setSelected(null)} className={btnSecondaryCls}>Close</button>
            </div>
          </div>
        </ModalShell>
      )}

      {showCreate && (
        <ModalShell title="Create AI Employee" onClose={() => setShowCreate(false)}>
          <form onSubmit={handleCreate} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="Name (e.g. Aria Vance)" />
              <input required value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputCls} placeholder="Role (e.g. SEO Strategist)" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })} className={inputCls}>
                {data.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <select value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} className={inputCls}>
                {availableModels.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
            <select value={form.autonomyLevel} onChange={(e) => setForm({ ...form, autonomyLevel: e.target.value })} className={inputCls}>
              <option value="autonomous">Autonomous</option>
              <option value="supervised">Supervised</option>
              <option value="approval_required">Approval Required</option>
            </select>
            <textarea rows={3} value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} className={inputCls} placeholder="Define scope, constraints, and expected deliverable format…" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCreate(false)} className={btnSecondaryCls}>Cancel</button>
              <button type="submit" className={btnPrimaryCls}>Deploy Employee</button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
}
