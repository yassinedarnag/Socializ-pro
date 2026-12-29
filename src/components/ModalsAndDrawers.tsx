import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  KeyRound,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type {
  Agent,
  ApprovalRequest,
  AutonomyLevel,
  Client,
  Department,
  ExecutionRecord,
  OSState,
  SensitivityCategory,
  SharedModelId,
  Task,
  TaskPriority,
  ToolPermission,
} from '../types/os';
import {
  checkAutonomyPolicy,
  computeAgentMetrics,
  formatCurrency,
  formatRelativeTime,
  wouldCreateCycle,
} from '../utils/metrics';
import { AgentAvatar } from './IconsAndAvatars';

const ALL_TOOLS: Array<{ id: ToolPermission; label: string }> = [
  { id: 'read_crm', label: 'Read CRM & Clients' },
  { id: 'draft_content', label: 'Draft Deliverables' },
  { id: 'publish_social', label: 'Publish Social' },
  { id: 'manage_campaigns', label: 'Manage Campaigns' },
  { id: 'read_finance', label: 'Read Finance' },
  { id: 'propose_payment', label: 'Propose Payments' },
  { id: 'assign_tasks', label: 'Assign Tasks' },
  { id: 'access_knowledge', label: 'Shared Knowledge' },
  { id: 'manage_hr', label: 'Workforce HR' },
];

export function ApprovalReviewModal({
  approval,
  requester,
  department,
  onClose,
  onDecision,
}: {
  approval: ApprovalRequest;
  requester?: Agent;
  department?: Department;
  onClose: () => void;
  onDecision: (
    approvalId: string,
    decision: 'approved' | 'rejected' | 'revision_requested',
    note: string
  ) => void;
}) {
  const [note, setNote] = useState('');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="approval-modal-title"
        className="w-full max-w-[520px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c1322] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-orange-500/20 text-orange-500 flex items-center justify-center">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 id="approval-modal-title" className="text-[16px] font-semibold font-display text-slate-900 dark:text-white">
                Executive Approval Required
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {department?.name ?? 'Operations'} · Risk: {approval.riskLevel.toUpperCase()}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close approval modal"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm">
          <div className="flex items-center justify-between gap-4 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <div className="font-semibold text-base text-slate-900 dark:text-white">
                {approval.title}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {approval.subtitle} · Requested by {requester?.name ?? 'AI Agent'}
              </div>
            </div>
            {approval.amountUsd !== undefined && (
              <div className="text-right">
                <div className="text-lg font-bold font-mono tabular-nums text-orange-500">
                  {formatCurrency(approval.amountUsd)}
                </div>
                <div className="text-[10px] text-slate-500">Financial Impact</div>
              </div>
            )}
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Agent Rationale
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {approval.rationale}
            </p>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Action Executed Upon Approval
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {approval.impactSummary}
            </p>
          </div>

          <div>
            <label
              htmlFor="approval-decision-note"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              Executive Note (recorded in audit log)
            </label>
            <textarea
              id="approval-decision-note"
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional note for the requesting director..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-orange-500/50"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-[#080d18] border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => onDecision(approval.id, 'rejected', note)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-semibold cursor-pointer"
          >
            <XCircle className="w-3.5 h-3.5" />
            Reject
          </button>
          <button
            type="button"
            onClick={() => onDecision(approval.id, 'revision_requested', note)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Request Revision
          </button>
          <button
            type="button"
            onClick={() => onDecision(approval.id, 'approved', note)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Approve
          </button>
        </div>
      </div>
    </div>
  );
}

export function AgentInspectorDrawer({
  agent,
  state,
  onClose,
  onUpdateAgent,
  onCreateTaskForAgent,
  onExecuteTask,
  executingTaskId,
}: {
  agent: Agent;
  state: OSState;
  onClose: () => void;
  onUpdateAgent: (updated: Agent) => void;
  onCreateTaskForAgent: (agentId: string) => void;
  onExecuteTask: (task: Task) => void;
  executingTaskId: string | null;
}) {
  const [model, setModel] = useState<SharedModelId>(agent.model);
  const [autonomy, setAutonomy] = useState<AutonomyLevel>(agent.autonomyLevel);
  const [instructions, setInstructions] = useState(agent.instructions);
  const [savedNotice, setSavedNotice] = useState(false);

  const metrics = computeAgentMetrics(agent, state.tasks, state.executions);
  const dept = state.departments.find((d) => d.id === agent.departmentId);
  const manager = agent.managerId
    ? state.agents.find((a) => a.id === agent.managerId)
    : undefined;
  const directReports = state.agents.filter((a) => a.managerId === agent.id);
  const agentTasks = state.tasks.filter((t) => t.assigneeId === agent.id);
  const agentExecs: ExecutionRecord[] = state.executions
    .filter((e) => e.agentId === agent.id)
    .slice(0, 6);

  const handleSave = () => {
    onUpdateAgent({
      ...agent,
      model,
      autonomyLevel: autonomy,
      instructions: instructions.trim() || agent.instructions,
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <button
        type="button"
        aria-label="Close inspector backdrop"
        className="flex-1 cursor-default"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${agent.name} configuration drawer`}
        className="w-full max-w-[490px] h-full overflow-y-auto border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#090f1d] shadow-2xl p-5 space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <AgentAvatar seed={agent.avatarSeed} size={58} ringColor={agent.accentColor} />
            <div className="min-w-0">
              <h2 className="text-lg font-bold font-display text-slate-900 dark:text-white truncate">
                {agent.name}
              </h2>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {agent.role} · {dept?.name}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Reports to:{' '}
                <span className="text-slate-800 dark:text-slate-200 font-medium">
                  {manager ? `${manager.name} (${manager.shortTitle})` : 'Yassine (Human CEO)'}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close agent inspector"
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Real Measured Performance */}
        <div className="grid grid-cols-4 gap-2 text-center border-y border-slate-200 dark:border-slate-800 py-3">
          <div>
            <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {metrics.completedCount}
            </div>
            <div className="text-[10px] text-slate-500">Completed</div>
          </div>
          <div>
            <div className="text-base font-bold font-mono tabular-nums text-rose-500">
              {metrics.failedCount}
            </div>
            <div className="text-[10px] text-slate-500">Failed</div>
          </div>
          <div>
            <div className="text-base font-bold font-mono tabular-nums text-emerald-500">
              {metrics.successRate}%
            </div>
            <div className="text-[10px] text-slate-500">Success</div>
          </div>
          <div>
            <div className="text-base font-bold font-mono tabular-nums text-blue-400">
              {metrics.queuedCount}
            </div>
            <div className="text-[10px] text-slate-500">Queue</div>
          </div>
        </div>

        {/* Shared Model & Controlled Autonomy Config */}
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
            <Cpu className="w-3.5 h-3.5 text-orange-500" />
            Shared Model & Governance Configuration
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="agt-model" className="block text-[11px] text-slate-500 mb-1">
                Shared Model Route
              </label>
              <select
                id="agt-model"
                value={model}
                onChange={(e) => setModel(e.target.value as SharedModelId)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0c1322] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Fast)</option>
                <option value="gemini-helium">gemini-helium (Balanced)</option>
                <option value="gemini-4-hydrogen">gemini-4-hydrogen (Executive)</option>
              </select>
            </div>
            <div>
              <label htmlFor="agt-autonomy" className="block text-[11px] text-slate-500 mb-1">
                Autonomy Level
              </label>
              <select
                id="agt-autonomy"
                value={autonomy}
                onChange={(e) => setAutonomy(e.target.value as AutonomyLevel)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0c1322] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="autonomous">Autonomous (routine)</option>
                <option value="supervised">Supervised (50% cap)</option>
                <option value="approval_required">Approval Required</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="agt-instructions" className="block text-[11px] text-slate-500 mb-1">
              Dedicated Instruction Set
            </label>
            <textarea
              id="agt-instructions"
              rows={3}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0c1322] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 leading-relaxed"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer"
            >
              Save Config
            </button>
            {savedNotice && (
              <span className="text-xs text-emerald-500 font-medium">Saved to OS</span>
            )}
            <button
              type="button"
              onClick={() => onCreateTaskForAgent(agent.id)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer ml-auto"
            >
              + Assign Task
            </button>
          </div>
        </div>

        {/* Permissions & Knowledge Scopes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              <KeyRound className="w-3.5 h-3.5 text-blue-400" />
              Tool Permissions
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              {agent.toolPermissions.map((p) => p.replace('_', ' ')).join(' · ')}
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Authorized Knowledge
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
              {agent.knowledgeScopes.join(' · ')}
            </div>
          </div>
        </div>

        {/* Objectives & Direct Reports */}
        <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Defined Objectives
          </div>
          <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
            {agent.objectives.map((o) => (
              <li key={o}>{o}</li>
            ))}
          </ul>
          {directReports.length > 0 && (
            <div className="text-[11px] text-slate-500 pt-1">
              Direct Reports: {directReports.map((r) => r.name).join(', ')}
            </div>
          )}
        </div>

        {/* Task Queue */}
        <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Assigned Queue ({agentTasks.length})
          </div>
          {agentTasks.length === 0 ? (
            <p className="text-xs text-slate-500">No active tasks queued.</p>
          ) : (
            <div className="space-y-2">
              {agentTasks.map((t) => (
                <div
                  key={t.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1322] p-2.5 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {t.title}
                      </div>
                      <div className="text-[10.5px] text-slate-500 mt-0.5">
                        {t.status.replace('_', ' ')} · {t.priority} priority
                      </div>
                    </div>
                    {(t.status === 'queued' || t.status === 'failed') && (
                      <button
                        type="button"
                        disabled={executingTaskId === t.id}
                        onClick={() => onExecuteTask(t)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-[10.5px] font-semibold cursor-pointer shrink-0"
                      >
                        <Play className="w-3 h-3" />
                        {executingTaskId === t.id ? 'Running...' : t.status === 'failed' ? 'Retry' : 'Run'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Execution History & Verifiable Outputs */}
        <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Verifiable Execution History
          </div>
          {agentExecs.length === 0 ? (
            <p className="text-xs text-slate-500">No executions recorded in this session yet.</p>
          ) : (
            <div className="space-y-2">
              {agentExecs.map((exe) => (
                <div
                  key={exe.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[10.5px]">
                    <span className={exe.status === 'completed' ? 'text-emerald-500' : 'text-rose-500'}>
                      {exe.status.toUpperCase()} · {exe.verificationHash}
                    </span>
                    <span className="text-slate-500">
                      {exe.latencyMs}ms · {formatRelativeTime(exe.timestamp)}
                    </span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-300 leading-relaxed">
                    {exe.status === 'completed' ? exe.outputSummary : exe.errorMessage}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

export function CreateAgentModal({
  departments,
  agents,
  workspaceId,
  onClose,
  onCreate,
}: {
  departments: Department[];
  agents: Agent[];
  workspaceId: string;
  onClose: () => void;
  onCreate: (agent: Agent) => void;
}) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [departmentId, setDepartmentId] = useState(departments[0]?.id ?? '');
  const [managerId, setManagerId] = useState<string>(agents[0]?.id ?? '');
  const [tier, setTier] = useState<Agent['tier']>('specialist');
  const [model, setModel] = useState<SharedModelId>('gemini-helium');
  const [autonomy, setAutonomy] = useState<AutonomyLevel>('supervised');
  const [instructions, setInstructions] = useState('');
  const [objective, setObjective] = useState('');
  const [selectedTools, setSelectedTools] = useState<ToolPermission[]>([
    'read_crm',
    'draft_content',
    'access_knowledge',
  ]);
  const [error, setError] = useState('');

  const toggleTool = (id: ToolPermission) => {
    setSelectedTools((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !role.trim() || !instructions.trim()) {
      setError('Name, role, and dedicated instruction set are required.');
      return;
    }
    const newId = `agt-${Date.now()}`;
    if (wouldCreateCycle(agents, newId, managerId || null)) {
      setError('Invalid reporting line: circular hierarchy detected.');
      return;
    }
    const dept = departments.find((d) => d.id === departmentId);
    onCreate({
      id: newId,
      workspaceId,
      name: name.trim(),
      shortTitle: name.trim().slice(0, 14),
      role: role.trim(),
      tier,
      departmentId,
      managerId: managerId || null,
      model,
      thinkingLevel: model === 'gemini-4-hydrogen' ? 'medium' : 'low',
      autonomyLevel: autonomy,
      status: 'active',
      instructions: instructions.trim(),
      objectives: [objective.trim() || `Deliver verified weekly outputs for ${dept?.name ?? 'assigned team'}`],
      toolPermissions: selectedTools.length ? selectedTools : ['access_knowledge'],
      knowledgeScopes: ['Company Strategy', 'Brand Voices'],
      memoryNotes: [`Created using shared ${model} model fleet.`],
      avatarSeed: ['spec-1', 'spec-2', 'spec-3', 'mkt-dir'][agents.length % 4],
      accentColor: dept?.color ?? 'orange',
      reportingCadence: 'Daily',
      costPerRunUsd: model === 'gemini-3.5-flash-lite' ? 0.002 : model === 'gemini-helium' ? 0.004 : 0.008,
      historicalCompleted: 0,
      historicalFailed: 0,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-agent-title"
        className="w-full max-w-[560px] max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c1322] shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 id="create-agent-title" className="text-base font-semibold font-display text-slate-900 dark:text-white">
            Create Specialized AI Employee
          </h2>
          <button type="button" onClick={onClose} aria-label="Close modal" className="p-1 text-slate-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3.5 text-xs">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-500">
              {error}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ca-name" className="block text-slate-600 dark:text-slate-300 mb-1">Agent Name *</label>
              <input id="ca-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Tariq SEO" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
            </div>
            <div>
              <label htmlFor="ca-role" className="block text-slate-600 dark:text-slate-300 mb-1">Role Title *</label>
              <input id="ca-role" value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Technical SEO Specialist" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="ca-dept" className="block text-slate-600 dark:text-slate-300 mb-1">Department</label>
              <select id="ca-dept" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="ca-tier" className="block text-slate-600 dark:text-slate-300 mb-1">Hierarchy Tier</label>
              <select id="ca-tier" value={tier} onChange={(e) => setTier(e.target.value as Agent['tier'])} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                <option value="specialist">Specialist</option>
                <option value="director">Director</option>
                <option value="executive">Executive</option>
              </select>
            </div>
            <div>
              <label htmlFor="ca-mgr" className="block text-slate-600 dark:text-slate-300 mb-1">Reports To</label>
              <select id="ca-mgr" value={managerId} onChange={(e) => setManagerId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                <option value="">Human CEO</option>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ca-model" className="block text-slate-600 dark:text-slate-300 mb-1">Shared Model</label>
              <select id="ca-model" value={model} onChange={(e) => setModel(e.target.value as SharedModelId)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite ($0.002/run)</option>
                <option value="gemini-helium">gemini-helium ($0.004/run)</option>
                <option value="gemini-4-hydrogen">gemini-4-hydrogen ($0.008/run)</option>
              </select>
            </div>
            <div>
              <label htmlFor="ca-auto" className="block text-slate-600 dark:text-slate-300 mb-1">Autonomy Policy</label>
              <select id="ca-auto" value={autonomy} onChange={(e) => setAutonomy(e.target.value as AutonomyLevel)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                <option value="autonomous">Autonomous</option>
                <option value="supervised">Supervised</option>
                <option value="approval_required">Approval Required</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="ca-inst" className="block text-slate-600 dark:text-slate-300 mb-1">Instruction Set *</label>
            <textarea id="ca-inst" rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Describe exact responsibilities, quality rules, and escalation criteria..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
          </div>
          <div>
            <label htmlFor="ca-obj" className="block text-slate-600 dark:text-slate-300 mb-1">Primary Measurable Objective</label>
            <input id="ca-obj" value={objective} onChange={(e) => setObjective(e.target.value)} placeholder="e.g. Deliver 10 verified keyword briefs per week" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
          </div>
          <div>
            <div className="text-slate-600 dark:text-slate-300 mb-1.5">Tool Permissions</div>
            <div className="grid grid-cols-3 gap-1.5">
              {ALL_TOOLS.map((tool) => (
                <label key={tool.id} className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedTools.includes(tool.id)}
                    onChange={() => toggleTool(tool.id)}
                    className="accent-orange-500"
                  />
                  <span className="truncate">{tool.label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-[#080d18] border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-slate-800 cursor-pointer">Cancel</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer">Provision AI Employee</button>
        </div>
      </form>
    </div>
  );
}

export function CreateTaskModal({
  state,
  workspaceId,
  defaultAssigneeId,
  onClose,
  onCreateTask,
}: {
  state: OSState;
  workspaceId: string;
  defaultAssigneeId?: string;
  onClose: () => void;
  onCreateTask: (payload: {
    title: string;
    description: string;
    assigneeId: string;
    clientId?: string;
    priority: TaskPriority;
    category: SensitivityCategory;
    estimatedCostUsd: number;
  }) => void;
}) {
  const agents = state.agents.filter((a) => a.workspaceId === workspaceId);
  const clients = state.clients.filter((c) => c.workspaceId === workspaceId);
  const rules = state.automations.filter((r) => r.workspaceId === workspaceId);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assigneeId, setAssigneeId] = useState(defaultAssigneeId || agents[0]?.id || '');
  const [clientId, setClientId] = useState(clients[0]?.id ?? '');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [category, setCategory] = useState<SensitivityCategory>('routine');
  const [estimatedCost, setEstimatedCost] = useState('0.01');
  const [error, setError] = useState('');

  const selectedAgent = agents.find((a) => a.id === assigneeId);
  const policyPreview = selectedAgent
    ? checkAutonomyPolicy(
        {
          category,
          estimatedCostUsd: Number(estimatedCost) || 0,
          agent: selectedAgent,
        },
        rules
      )
    : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim() || !assigneeId) {
      setError('Title, brief, and assignee are required.');
      return;
    }
    onCreateTask({
      title: title.trim(),
      description: description.trim(),
      assigneeId,
      clientId: clientId || undefined,
      priority,
      category,
      estimatedCostUsd: Math.max(0, Number(estimatedCost) || 0),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-task-title"
        className="w-full max-w-[520px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c1322] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 id="create-task-title" className="text-base font-semibold font-display text-slate-900 dark:text-white">
            Dispatch Task to AI Workforce
          </h2>
          <button type="button" onClick={onClose} aria-label="Close modal" className="p-1 text-slate-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-3.5 text-xs">
          {error && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-500">{error}</div>}
          <div>
            <label htmlFor="ct-title" className="block text-slate-600 dark:text-slate-300 mb-1">Task Title *</label>
            <input id="ct-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Draft Q1 hospitality launch campaign" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
          </div>
          <div>
            <label htmlFor="ct-desc" className="block text-slate-600 dark:text-slate-300 mb-1">Execution Brief *</label>
            <textarea id="ct-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Provide deliverables, audience, and measurable target..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ct-agent" className="block text-slate-600 dark:text-slate-300 mb-1">Assign AI Employee</label>
              <select id="ct-agent" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.shortTitle})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="ct-client" className="block text-slate-600 dark:text-slate-300 mb-1">Client Context</label>
              <select id="ct-client" value={clientId} onChange={(e) => setClientId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                <option value="">Internal Company</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="ct-cat" className="block text-slate-600 dark:text-slate-300 mb-1">Category</label>
              <select id="ct-cat" value={category} onChange={(e) => setCategory(e.target.value as SensitivityCategory)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                <option value="routine">Routine Work</option>
                <option value="client_delivery">Client Delivery</option>
                <option value="external_publish">External Publish</option>
                <option value="budget_spend">Budget Spend</option>
                <option value="contract">Contract Update</option>
                <option value="payment_release">Payment Release</option>
              </select>
            </div>
            <div>
              <label htmlFor="ct-pri" className="block text-slate-600 dark:text-slate-300 mb-1">Priority</label>
              <select id="ct-pri" value={priority} onChange={(e) => setPriority(e.target.value as TaskPriority)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div>
              <label htmlFor="ct-cost" className="block text-slate-600 dark:text-slate-300 mb-1">Est. Impact ($)</label>
              <input id="ct-cost" type="number" min="0" step="0.01" value={estimatedCost} onChange={(e) => setEstimatedCost(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 font-mono text-slate-900 dark:text-white" />
            </div>
          </div>

          {policyPreview && (
            <div
              className={`rounded-lg border px-3 py-2.5 flex items-start gap-2 ${
                policyPreview.requiresApproval
                  ? 'border-orange-500/40 bg-orange-500/10 text-orange-600 dark:text-orange-300'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {policyPreview.requiresApproval ? (
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-semibold">
                  {policyPreview.requiresApproval
                    ? 'Routes to Pending Approvals Gate'
                    : 'Authorized for Autonomous Execution'}
                </div>
                <div className="text-[11px] opacity-90 mt-0.5">{policyPreview.reason}</div>
              </div>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-[#080d18] border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-xs text-slate-600 dark:text-slate-300 cursor-pointer">Cancel</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer">
            {policyPreview?.requiresApproval ? 'Submit for Approval' : 'Create Task'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function OnboardCustomerModal({
  onClose,
  onOnboard,
}: {
  onClose: () => void;
  onOnboard: (payload: {
    companyName: string;
    industry: string;
    contactName: string;
    contactEmail: string;
    engagementType: 'saas_workspace' | 'agency_retainer';
    plan: 'Starter Workforce' | 'Growth Agency' | 'Enterprise OS';
    monthlyFee: number;
    starterPack: 'social_growth' | 'revenue_ops' | 'full_company';
  }) => void;
}) {
  const [companyName, setCompanyName] = useState('');
  const [industry, setIndustry] = useState('Hospitality & Travel');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [engagementType, setEngagementType] = useState<'saas_workspace' | 'agency_retainer'>('saas_workspace');
  const [plan, setPlan] = useState<'Starter Workforce' | 'Growth Agency' | 'Enterprise OS'>('Growth Agency');
  const [starterPack, setStarterPack] = useState<'social_growth' | 'revenue_ops' | 'full_company'>('full_company');
  const [error, setError] = useState('');

  const feeMap = {
    'Starter Workforce': 990,
    'Growth Agency': 2950,
    'Enterprise OS': 5800,
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim() || !contactName.trim() || !contactEmail.trim()) {
      setError('Company name, primary contact name, and email are required.');
      return;
    }
    onOnboard({
      companyName: companyName.trim(),
      industry,
      contactName: contactName.trim(),
      contactEmail: contactEmail.trim(),
      engagementType,
      plan,
      monthlyFee: feeMap[plan],
      starterPack,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboard-title"
        className="w-full max-w-[560px] rounded-2xl border border-orange-500/35 bg-white dark:bg-[#0c1322] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-orange-500/15 to-transparent">
          <div>
            <h2 id="onboard-title" className="text-base font-bold font-display text-slate-900 dark:text-white">
              External Customer Onboarding & Launch
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Provision a paying agency client or isolated SaaS AI workforce tenant
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close onboarding modal" className="p-1 text-slate-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 text-xs">
          {error && <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-500">{error}</div>}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setEngagementType('saas_workspace')}
              className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                engagementType === 'saas_workspace'
                  ? 'border-orange-500 bg-orange-500/15 text-slate-900 dark:text-white'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              <div className="font-semibold">SaaS Tenant Workspace</div>
              <div className="text-[11px] opacity-80 mt-0.5">Customer operates own AI team</div>
            </button>
            <button
              type="button"
              onClick={() => setEngagementType('agency_retainer')}
              className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                engagementType === 'agency_retainer'
                  ? 'border-orange-500 bg-orange-500/15 text-slate-900 dark:text-white'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
              }`}
            >
              <div className="font-semibold">Managed AI Agency Client</div>
              <div className="text-[11px] opacity-80 mt-0.5">SOCIALIZ delivers on retainer</div>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ob-co" className="block text-slate-600 dark:text-slate-300 mb-1">Company Name *</label>
              <input id="ob-co" value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="e.g. Sahara Solar Group" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
            </div>
            <div>
              <label htmlFor="ob-ind" className="block text-slate-600 dark:text-slate-300 mb-1">Industry</label>
              <select id="ob-ind" value={industry} onChange={(e) => setIndustry(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                <option>Hospitality & Travel</option>
                <option>Real Estate</option>
                <option>Technology & SaaS</option>
                <option>E-Commerce & Retail</option>
                <option>Renewable Energy</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ob-name" className="block text-slate-600 dark:text-slate-300 mb-1">Executive Contact *</label>
              <input id="ob-name" value={contactName} onChange={(e) => setContactName(e.target.value)} placeholder="e.g. Karim Bennani" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
            </div>
            <div>
              <label htmlFor="ob-email" className="block text-slate-600 dark:text-slate-300 mb-1">Work Email *</label>
              <input id="ob-email" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="karim@company.example" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ob-plan" className="block text-slate-600 dark:text-slate-300 mb-1">Commercial Tier</label>
              <select id="ob-plan" value={plan} onChange={(e) => setPlan(e.target.value as typeof plan)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                <option value="Starter Workforce">Starter Workforce — $990/mo</option>
                <option value="Growth Agency">Growth Agency — $2,950/mo</option>
                <option value="Enterprise OS">Enterprise OS — $5,800/mo</option>
              </select>
            </div>
            <div>
              <label htmlFor="ob-pack" className="block text-slate-600 dark:text-slate-300 mb-1">Starter AI Workforce Pack</label>
              <select id="ob-pack" value={starterPack} onChange={(e) => setStarterPack(e.target.value as typeof starterPack)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
                <option value="social_growth">Social & Content Team (3 agents)</option>
                <option value="revenue_ops">Sales & RevOps Team (3 agents)</option>
                <option value="full_company">Full Department OS (Exec + Depts)</option>
              </select>
            </div>
          </div>

          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-emerald-700 dark:text-emerald-300 flex items-center justify-between">
            <span>Commercial Contract & Onboarding Invoice</span>
            <span className="font-mono font-bold tabular-nums">{formatCurrency(feeMap[plan])}/mo</span>
          </div>
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-[#080d18] border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-xs text-slate-600 dark:text-slate-300 cursor-pointer">Cancel</button>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#f97316] hover:bg-[#ea580c] text-white text-xs font-semibold cursor-pointer">
            Launch Customer Workspace
          </button>
        </div>
      </form>
    </div>
  );
}

export function DepartmentDetailModal({
  department,
  state,
  onClose,
  onInspectAgent,
  onCreateTask,
}: {
  department: Department;
  state: OSState;
  onClose: () => void;
  onInspectAgent: (agent: Agent) => void;
  onCreateTask: (assigneeId?: string) => void;
}) {
  const deptAgents = state.agents.filter((a) => a.departmentId === department.id);
  const director = state.agents.find((a) => a.id === department.directorAgentId);
  const deptTasks = state.tasks.filter((t) => t.departmentId === department.id);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${department.name} department details`}
        className="w-full max-w-[600px] max-h-[88vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c1322] shadow-2xl"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-lg font-bold font-display text-slate-900 dark:text-white">
              {department.name} Department
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Target: {department.monthlyTargetLabel} · Budget: {formatCurrency(department.monthlyBudget)}/mo
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close department dialog" className="p-1.5 text-slate-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 space-y-4 text-xs">
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{department.mission}</p>
          <div>
            <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">Core Responsibilities</div>
            <div className="text-slate-600 dark:text-slate-400">{department.responsibilities.join(' · ')}</div>
          </div>
          <div>
            <div className="font-semibold text-slate-800 dark:text-slate-200 mb-2">
              Assigned AI Staff ({deptAgents.length} configured · {department.seatCount} seats)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {deptAgents.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    onInspectAgent(a);
                  }}
                  className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-orange-500/50 bg-slate-50 dark:bg-[#080d18] text-left cursor-pointer"
                >
                  <AgentAvatar seed={a.avatarSeed} size={36} ringColor={a.accentColor} />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">{a.name}</div>
                    <div className="text-[10.5px] text-slate-500 truncate">{a.role}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
              Department Tasks ({deptTasks.length})
            </div>
            {deptTasks.length === 0 ? (
              <p className="text-slate-500">No tasks currently assigned to this department.</p>
            ) : (
              <div className="space-y-1.5">
                {deptTasks.map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 dark:border-slate-800/70">
                    <span className="text-slate-800 dark:text-slate-200 truncate">{t.title}</span>
                    <span className="font-mono text-[10.5px] text-slate-500 shrink-0">{t.status.replace('_', ' ')}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex justify-end gap-2 px-5 py-3.5 bg-slate-50 dark:bg-[#080d18] border-t border-slate-200 dark:border-slate-800">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-lg text-xs text-slate-600 dark:text-slate-300 cursor-pointer">Close</button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onCreateTask(director?.id);
            }}
            className="px-4 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer"
          >
            + Dispatch Dept Task
          </button>
        </div>
      </div>
    </div>
  );
}

// Keep unused Client import referenced cleanly if needed later
export type { Client };
