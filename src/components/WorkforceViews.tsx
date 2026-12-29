import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  MessageSquare,
  Play,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
} from 'lucide-react';
import type {
  Agent,
  ApprovalRequest,
  Department,
  OSState,
  Task,
  TaskStatus,
} from '../types/os';
import {
  computeAgentMetrics,
  computeDepartmentEfficiency,
  formatCurrency,
  formatRelativeTime,
} from '../utils/metrics';
import { AgentAvatar } from './IconsAndAvatars';
import { Sparkline } from './Charts';

export function OrganizationView({
  state,
  workspaceId,
  onInspectAgent,
  onOpenCreateAgent,
}: {
  state: OSState;
  workspaceId: string;
  onInspectAgent: (agent: Agent) => void;
  onOpenCreateAgent: () => void;
}) {
  const agents = state.agents.filter((a) => a.workspaceId === workspaceId);
  const executives = agents.filter((a) => a.tier === 'executive');
  const directors = agents.filter((a) => a.tier === 'director');
  const specialists = agents.filter((a) => a.tier === 'specialist');

  const renderTier = (title: string, subtitle: string, list: Agent[]) => (
    <div className="space-y-2.5">
      <div className="flex items-baseline justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
        <h3 className="text-sm font-semibold font-display text-slate-900 dark:text-white">{title}</h3>
        <span className="text-[11px] text-slate-500">{subtitle}</span>
      </div>
      {list.length === 0 ? (
        <p className="text-xs text-slate-500 py-2">No agents in this tier for this workspace.</p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {list.map((agent) => {
            const dept = state.departments.find((d) => d.id === agent.departmentId);
            const mgr = agent.managerId
              ? state.agents.find((a) => a.id === agent.managerId)
              : undefined;
            const metrics = computeAgentMetrics(agent, state.tasks, state.executions);
            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => onInspectAgent(agent)}
                className="text-left rounded-xl border border-slate-200 dark:border-slate-800 hover:border-orange-500/50 bg-white dark:bg-[#0c1322] p-3.5 transition-all cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <AgentAvatar seed={agent.avatarSeed} size={42} ringColor={agent.accentColor} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">
                      {agent.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {agent.role}
                    </div>
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                  <div className="flex justify-between gap-2">
                    <span>Department</span>
                    <span className="text-slate-800 dark:text-slate-200 font-medium truncate">{dept?.shortName ?? 'Ops'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Reports to</span>
                    <span className="text-slate-800 dark:text-slate-200 truncate">{mgr?.shortTitle ?? 'Human CEO'}</span>
                  </div>
                  <div className="flex justify-between gap-2 font-mono tabular-nums">
                    <span>Success</span>
                    <span className="text-emerald-500 font-semibold">{metrics.successRate}% ({metrics.completedCount})</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
            Organization Hierarchy
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Human CEO oversight at top · Specialists report to Directors · Directors report to Executives
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCreateAgent}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add AI Employee
        </button>
      </div>

      {/* Human Governance Root */}
      <div className="rounded-xl border border-orange-500/40 bg-gradient-to-r from-orange-500/12 via-white to-white dark:from-orange-500/12 dark:via-[#0c1322] dark:to-[#0c1322] p-4 flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3.5">
          <AgentAvatar seed="ceo" size={48} ringColor="orange" />
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              Yassine — Human CEO & Final Approval Authority
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400">
              Governs spend thresholds, contracts, disbursements, and external workspace launches
            </div>
          </div>
        </div>
        <div className="font-mono text-xs text-orange-500 font-semibold">
          {agents.length} configured AI staff
        </div>
      </div>

      {renderTier('Executive Leadership', 'Cross-department strategy, margin & architecture', executives)}
      {renderTier('Department Directors', 'Own departmental KPIs, budgets & specialist queues', directors)}
      {renderTier('Operational Specialists', 'Execute client deliverables and recurring workflows', specialists)}
    </div>
  );
}

export function WorkforceView({
  state,
  workspaceId,
  onInspectAgent,
  onOpenCreateAgent,
}: {
  state: OSState;
  workspaceId: string;
  onInspectAgent: (agent: Agent) => void;
  onOpenCreateAgent: () => void;
}) {
  const [query, setQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | Agent['tier']>('all');

  const agents = state.agents
    .filter((a) => a.workspaceId === workspaceId)
    .filter((a) => (tierFilter === 'all' ? true : a.tier === tierFilter))
    .filter((a) => {
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        a.name.toLowerCase().includes(q) ||
        a.role.toLowerCase().includes(q) ||
        a.model.toLowerCase().includes(q)
      );
    });

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
            AI Workforce Directory
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            One shared Gemini model fleet powering uniquely configured agents, permissions, and verifiable execution histories
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCreateAgent}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Provision AI Employee
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="relative flex-1 min-w-[220px] max-w-[380px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search agents by name, role, or model..."
            aria-label="Search AI workforce"
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] text-xs text-slate-900 dark:text-white"
          />
        </div>
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#0c1322] border border-slate-200 dark:border-slate-800">
          {(['all', 'executive', 'director', 'specialist'] as const).map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setTierFilter(tier)}
              className={`px-3 py-1 rounded-md text-xs font-medium capitalize cursor-pointer whitespace-nowrap ${
                tierFilter === tier
                  ? 'bg-orange-500 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tier}
            </button>
          ))}
        </div>
      </div>

      {/* Data Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-3 px-4 font-medium">Agent Identity</th>
              <th className="py-3 px-3 font-medium">Department</th>
              <th className="py-3 px-3 font-medium">Shared Model</th>
              <th className="py-3 px-3 font-medium">Autonomy</th>
              <th className="py-3 px-3 font-medium text-right">Completed</th>
              <th className="py-3 px-3 font-medium text-right">Success Rate</th>
              <th className="py-3 px-4 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {agents.map((agent) => {
              const dept = state.departments.find((d) => d.id === agent.departmentId);
              const metrics = computeAgentMetrics(agent, state.tasks, state.executions);
              return (
                <tr key={agent.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-2.5">
                      <AgentAvatar seed={agent.avatarSeed} size={34} ringColor={agent.accentColor} />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{agent.name}</div>
                        <div className="text-[11px] text-slate-500">{agent.role}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">{dept?.name ?? '—'}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-blue-500 dark:text-blue-400 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1">
                      <Cpu className="w-3 h-3" />
                      {agent.model}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 capitalize">
                    {agent.autonomyLevel.replace('_', ' ')}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                    {metrics.completedCount}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 font-semibold">
                    {metrics.successRate}%
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onInspectAgent(agent)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:border-orange-500 text-slate-700 dark:text-slate-200 text-[11px] font-medium cursor-pointer"
                    >
                      Configure
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function DepartmentsView({
  state,
  workspaceId,
  onSelectDepartment,
}: {
  state: OSState;
  workspaceId: string;
  onSelectDepartment: (dept: Department) => void;
}) {
  const departments = state.departments.filter((d) => d.workspaceId === workspaceId);

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      <div>
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
          Departments & Targets
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Every department has an accountable director, specialist staff, monthly budget, and live efficiency score
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {departments.map((dept) => {
          const eff = computeDepartmentEfficiency(dept.id, state, workspaceId);
          const director = state.agents.find((a) => a.id === dept.directorAgentId);
          const staffCount = state.agents.filter((a) => a.departmentId === dept.id).length;
          return (
            <button
              key={dept.id}
              type="button"
              onClick={() => onSelectDepartment(dept)}
              className="text-left rounded-xl border border-slate-200 dark:border-slate-800 hover:border-orange-500/50 bg-white dark:bg-[#0c1322] p-4 flex flex-col justify-between gap-3 transition-all cursor-pointer"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold font-display text-slate-900 dark:text-white">
                      {dept.name}
                    </h3>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Director: {director?.name ?? 'Assigned Lead'} · {staffCount} active / {dept.seatCount} seats
                    </div>
                  </div>
                  <div className="text-2xl font-bold font-display tabular-nums text-orange-500">
                    {eff}%
                  </div>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-2.5 leading-relaxed">
                  {dept.mission}
                </p>
              </div>
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">Target: {dept.monthlyTargetLabel}</span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 font-semibold">
                    {formatCurrency(dept.monthlyBudget)}/mo
                  </span>
                </div>
                <Sparkline data={dept.sparkline} color={dept.color} height={24} idSuffix={`dv-${dept.id}`} />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function TaskCenterView({
  state,
  workspaceId,
  onOpenCreateTask,
  onExecuteTask,
  onReviewApproval,
  executingTaskId,
}: {
  state: OSState;
  workspaceId: string;
  onOpenCreateTask: () => void;
  onExecuteTask: (task: Task, opts?: { simulateFailure?: boolean }) => void;
  onReviewApproval: (approval: ApprovalRequest) => void;
  executingTaskId: string | null;
}) {
  const [filter, setFilter] = useState<'all' | TaskStatus>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const tasks = state.tasks
    .filter((t) => t.workspaceId === workspaceId)
    .filter((t) => (filter === 'all' ? true : t.status === filter));

  const tabs: Array<{ id: 'all' | TaskStatus; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'queued', label: 'Queued' },
    { id: 'awaiting_approval', label: 'Awaiting Approval' },
    { id: 'completed', label: 'Completed' },
    { id: 'failed', label: 'Failed' },
  ];

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
            Task Center & Execution Queue
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Run real Gemini-powered agent work, inspect verifiable outputs, handle failures, and enforce approval gates
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenCreateTask}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Dispatch Task
        </button>
      </div>

      <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-[#0c1322] border border-slate-200 dark:border-slate-800 w-fit overflow-x-auto">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
              filter === tab.id
                ? 'bg-orange-500 text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="space-y-2.5">
        {tasks.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-8 text-center text-xs text-slate-500">
            No tasks match this status filter.
          </div>
        ) : (
          tasks.map((task) => {
            const agent = state.agents.find((a) => a.id === task.assigneeId);
            const dept = state.departments.find((d) => d.id === task.departmentId);
            const approval = task.approvalId
              ? state.approvals.find((a) => a.id === task.approvalId)
              : undefined;
            const isExpanded = expandedId === task.id;
            const isRunning = executingTaskId === task.id;

            const statusColor =
              task.status === 'completed'
                ? 'text-emerald-500'
                : task.status === 'failed' || task.status === 'rejected'
                ? 'text-rose-500'
                : task.status === 'awaiting_approval'
                ? 'text-orange-500'
                : 'text-blue-400';

            return (
              <div
                key={task.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[11px] font-mono font-semibold uppercase ${statusColor}`}>
                        {task.status.replace('_', ' ')}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-[11px] text-slate-500">
                        {dept?.name} · {task.priority} priority
                      </span>
                      {task.verificationHash && (
                        <>
                          <span className="text-slate-400">·</span>
                          <span className="font-mono text-[10.5px] text-emerald-500">
                            {task.verificationHash}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-1">
                      {task.title}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      {task.description}
                    </p>
                    <div className="text-[11px] text-slate-500 mt-1.5">
                      Assigned to <span className="text-slate-800 dark:text-slate-200 font-medium">{agent?.name ?? 'Agent'}</span> ({agent?.model}) · Impact: {formatCurrency(task.estimatedCostUsd)} · {formatRelativeTime(task.createdAt)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {task.status === 'awaiting_approval' && approval && approval.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => onReviewApproval(approval)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Review Approval
                      </button>
                    )}

                    {(task.status === 'queued' || task.status === 'failed' || task.status === 'running') && (
                      <>
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() => onExecuteTask(task)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                        >
                          {task.status === 'failed' ? <RotateCcw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          {isRunning ? 'Executing...' : task.status === 'failed' ? 'Retry via AI' : 'Execute via AI'}
                        </button>
                        <button
                          type="button"
                          disabled={isRunning}
                          onClick={() => onExecuteTask(task, { simulateFailure: true })}
                          className="px-2.5 py-1.5 rounded-lg border border-rose-500/35 text-rose-500 hover:bg-rose-500/10 text-[11px] font-medium cursor-pointer"
                        >
                          Test Failure
                        </button>
                      </>
                    )}

                    {(task.output || task.error) && (
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : task.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-medium cursor-pointer"
                      >
                        {isExpanded ? 'Hide Output' : 'Inspect Output'}
                      </button>
                    )}
                  </div>
                </div>

                {task.error && (isExpanded || task.status === 'failed') && (
                  <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">Execution Error (retries: {task.retryCount}): </span>
                      {task.error}
                    </div>
                  </div>
                )}

                {task.output && isExpanded && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                    <div className="flex items-center gap-1.5 text-emerald-500 font-semibold mb-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Verifiable Output ({task.verificationHash})
                    </div>
                    {task.output}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function CommunicationView({
  state,
  workspaceId,
  onSendMessage,
  isSending,
  sendError,
}: {
  state: OSState;
  workspaceId: string;
  onSendMessage: (payload: {
    channel: string;
    recipientId: string;
    subject: string;
    body: string;
    requestAiReply: boolean;
  }) => Promise<void>;
  isSending: boolean;
  sendError: string;
}) {
  const agents = state.agents.filter((a) => a.workspaceId === workspaceId);
  const messages = state.messages.filter((m) => m.workspaceId === workspaceId);

  const [recipientId, setRecipientId] = useState(agents[0]?.id ?? '');
  const [channel, setChannel] = useState('#executive-sync');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [requestAiReply, setRequestAiReply] = useState(true);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() || !recipientId) return;
    await onSendMessage({
      channel,
      recipientId,
      subject: subject.trim() || 'Cross-department directive',
      body: body.trim(),
      requestAiReply,
    });
    setSubject('');
    setBody('');
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 max-w-[1440px] mx-auto">
      <div className="xl:col-span-7 space-y-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
            Inter-Agent Communication
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Direct coordination threads between AI employees, directors, and executive governance
          </p>
        </div>

        <div className="space-y-2.5">
          {messages.map((msg) => {
            const sender = state.agents.find((a) => a.id === msg.senderId);
            const recip = state.agents.find((a) => a.id === msg.recipientId);
            return (
              <div
                key={msg.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                  <span className="font-mono text-orange-500">{msg.channel}</span>
                  <span>{formatRelativeTime(msg.timestamp)}</span>
                </div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  {msg.subject}
                </div>
                <div className="text-[11px] text-slate-500">
                  From <span className="font-medium text-slate-800 dark:text-slate-200">{sender?.name ?? 'Human CEO'}</span> → <span className="font-medium text-slate-800 dark:text-slate-200">{recip?.name ?? 'Agent'}</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-1 whitespace-pre-wrap">
                  {msg.body}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-5 space-y-3.5 h-fit"
      >
        <div className="flex items-center gap-2 text-sm font-semibold font-display text-slate-900 dark:text-white">
          <MessageSquare className="w-4 h-4 text-orange-500" />
          Send Executive Directive / Handoff
        </div>
        {sendError && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            {sendError}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div>
            <label htmlFor="msg-recip" className="block text-slate-500 mb-1">Recipient Agent</label>
            <select id="msg-recip" value={recipientId} onChange={(e) => setRecipientId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.shortTitle})</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="msg-ch" className="block text-slate-500 mb-1">Channel</label>
            <select id="msg-ch" value={channel} onChange={(e) => setChannel(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
              <option>#executive-sync</option>
              <option>#ops-incidents</option>
              <option>#content-delivery</option>
              <option>#sales-pipeline</option>
            </select>
          </div>
        </div>
        <div className="text-xs">
          <label htmlFor="msg-subj" className="block text-slate-500 mb-1">Subject</label>
          <input id="msg-subj" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Confirm Q1 hospitality launch timeline" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
        </div>
        <div className="text-xs">
          <label htmlFor="msg-body" className="block text-slate-500 mb-1">Message</label>
          <textarea id="msg-body" rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Ask the agent to coordinate with another department or report status..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
          <input type="checkbox" checked={requestAiReply} onChange={(e) => setRequestAiReply(e.target.checked)} className="accent-orange-500" />
          Request live AI reply using recipient&apos;s shared model
        </label>
        <button
          type="submit"
          disabled={isSending || !body.trim()}
          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          {isSending ? 'Waiting for Agent Reply...' : 'Dispatch Message'}
        </button>
      </form>
    </div>
  );
}
