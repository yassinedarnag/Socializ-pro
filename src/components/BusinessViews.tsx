import { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Plus,
  Rocket,
  ShieldCheck,
} from 'lucide-react';
import type {
  ApprovalRequest,
  AutomationRule,
  KnowledgeItem,
  OSState,
  PostItem,
} from '../types/os';
import {
  computeAgentMetrics,
  computeFinancials,
  formatCurrency,
  formatRelativeTime,
  getTimeSeriesData,
} from '../utils/metrics';
import { BusinessPerformanceChart } from './Charts';

export function ClientsView({
  state,
  workspaceId,
  onOpenOnboard,
}: {
  state: OSState;
  workspaceId: string;
  onOpenOnboard: () => void;
}) {
  const clients = state.clients.filter((c) => c.workspaceId === workspaceId);
  const tenants = state.workspaces.filter((w) => w.type === 'saas_tenant');

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
            Clients, CRM & SaaS Tenants
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Dual business model: managed paying agency retainers alongside self-serve external SaaS workspaces
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenOnboard}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#f97316] hover:bg-[#ea580c] text-white text-xs font-semibold cursor-pointer"
        >
          <Rocket className="w-3.5 h-3.5" />
          Onboard SaaS Customer
        </button>
      </div>

      {/* Paying Clients Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-medium">Client</th>
              <th className="py-3 px-3 font-medium">Industry</th>
              <th className="py-3 px-3 font-medium">Tier</th>
              <th className="py-3 px-3 font-medium">Status</th>
              <th className="py-3 px-3 font-medium text-right">Deliverables</th>
              <th className="py-3 px-3 font-medium text-right">Monthly Value</th>
              <th className="py-3 px-4 font-medium text-right">Growth</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {clients.map((cli) => (
              <tr key={cli.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-3 px-4">
                  <div className="font-semibold text-slate-900 dark:text-white">{cli.name}</div>
                  <div className="text-[11px] text-slate-500">{cli.code} · {cli.contactName}</div>
                </td>
                <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{cli.industry}</td>
                <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{cli.tier}</td>
                <td className="py-3 px-3 capitalize text-slate-700 dark:text-slate-200">
                  {cli.contractStatus.replace('_', ' ')}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                  {cli.deliverablesCompleted}
                </td>
                <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatCurrency(cli.monthlyValue)}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-500 font-semibold">
                  ↑ {cli.growthPct}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* External SaaS Tenant Workspaces (Milestone 9) */}
      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold font-display text-slate-900 dark:text-white">
          Provisioned SaaS Tenant Workspaces ({tenants.length})
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {tenants.map((t) => (
            <div key={t.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-semibold text-sm text-slate-900 dark:text-white">{t.name}</div>
                  <div className="text-[11px] text-slate-500">{t.industry} · {t.plan}</div>
                </div>
                <span className="font-mono text-xs text-emerald-500 font-semibold">
                  {formatCurrency(t.monthlyFee)}/mo
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Owner: {t.ownerName} · {t.totalAgentSeats} AI seats provisioned
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SocialMediaView({
  state,
  workspaceId,
  onPublishPost,
}: {
  state: OSState;
  workspaceId: string;
  onPublishPost: (post: Omit<PostItem, 'id'>) => void;
}) {
  const posts = state.posts.filter((p) => p.workspaceId === workspaceId);
  const [platform, setPlatform] = useState<PostItem['platform']>('Instagram');
  const [handle, setHandle] = useState('@socializ_official');
  const [caption, setCaption] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!caption.trim()) return;
    onPublishPost({
      workspaceId,
      platform,
      handle: handle.trim() || '@socializ_official',
      caption: caption.trim(),
      status: 'published',
      engagementRate: 0,
      authorAgentId: 'agt-dir-social',
      scheduledFor: new Date().toISOString(),
    });
    setCaption('');
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 max-w-[1440px] mx-auto">
      <div className="xl:col-span-7 space-y-3">
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
          Social Media Publishing Feed
        </h2>
        <div className="space-y-2.5">
          {posts.map((post) => (
            <div key={post.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span className="font-semibold text-pink-500">{post.platform} · {post.handle}</span>
                <span className="capitalize">{post.status.replace('_', ' ')} · {formatRelativeTime(post.scheduledFor)}</span>
              </div>
              <p className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed">{post.caption}</p>
              {post.engagementRate ? (
                <div className="text-[11px] font-mono text-emerald-500">Engagement: {post.engagementRate}%</div>
              ) : null}
            </div>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-5 space-y-3.5 h-fit text-xs">
        <h3 className="text-sm font-semibold font-display text-slate-900 dark:text-white">
          Publish Verified Post
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="sm-plat" className="block text-slate-500 mb-1">Platform</label>
            <select id="sm-plat" value={platform} onChange={(e) => setPlatform(e.target.value as PostItem['platform'])} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
              <option>Instagram</option>
              <option>LinkedIn</option>
              <option>X</option>
              <option>TikTok</option>
            </select>
          </div>
          <div>
            <label htmlFor="sm-handle" className="block text-slate-500 mb-1">Account</label>
            <input id="sm-handle" value={handle} onChange={(e) => setHandle(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white" />
          </div>
        </div>
        <div>
          <label htmlFor="sm-cap" className="block text-slate-500 mb-1">Post Caption</label>
          <textarea id="sm-cap" rows={4} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Write or paste approved campaign copy..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
        </div>
        <button type="submit" disabled={!caption.trim()} className="w-full py-2.5 rounded-lg bg-pink-600 hover:bg-pink-500 disabled:opacity-50 text-white font-semibold cursor-pointer">
          Publish to Feed & Increment KPI
        </button>
      </form>
    </div>
  );
}

export function FinanceView({
  state,
  workspaceId,
  onMarkInvoicePaid,
}: {
  state: OSState;
  workspaceId: string;
  onMarkInvoicePaid: (invoiceId: string) => void;
}) {
  const fin = computeFinancials(state, workspaceId);
  const invoices = state.invoices.filter((i) => i.workspaceId === workspaceId);

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div>
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
          Finance & Compute Ledger
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Revenue, operating expenses, shared model execution cost, and invoice settlement
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-orange-500/35 bg-white dark:bg-[#0c1322] p-4">
          <div className="text-xs text-slate-500">Total Revenue</div>
          <div className="text-2xl font-bold font-display tabular-nums text-orange-500 mt-1">
            {formatCurrency(fin.totalRevenue)}
          </div>
        </div>
        <div className="rounded-xl border border-purple-500/35 bg-white dark:bg-[#0c1322] p-4">
          <div className="text-xs text-slate-500">Total Expenses</div>
          <div className="text-2xl font-bold font-display tabular-nums text-purple-500 mt-1">
            {formatCurrency(fin.totalExpenses)}
          </div>
        </div>
        <div className="rounded-xl border border-emerald-500/35 bg-white dark:bg-[#0c1322] p-4">
          <div className="text-xs text-slate-500">Net Profit</div>
          <div className="text-2xl font-bold font-display tabular-nums text-emerald-500 mt-1">
            {formatCurrency(fin.netProfit)}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-medium">Reference</th>
              <th className="py-3 px-3 font-medium">Counterparty</th>
              <th className="py-3 px-3 font-medium">Type</th>
              <th className="py-3 px-3 font-medium">Status</th>
              <th className="py-3 px-3 font-medium text-right">Amount</th>
              <th className="py-3 px-4 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {invoices.map((inv) => (
              <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                <td className="py-3 px-4 font-mono text-slate-900 dark:text-white">{inv.number}</td>
                <td className="py-3 px-3 text-slate-700 dark:text-slate-300">{inv.clientName}</td>
                <td className="py-3 px-3 capitalize text-slate-500">{inv.type}</td>
                <td className="py-3 px-3 capitalize font-medium text-slate-800 dark:text-slate-200">{inv.status}</td>
                <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {formatCurrency(inv.amount)}
                </td>
                <td className="py-3 px-4 text-right">
                  {inv.status === 'pending' ? (
                    <button
                      type="button"
                      onClick={() => onMarkInvoicePaid(inv.id)}
                      className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      Mark Paid
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500">Settled</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function OperationsView({
  state,
  workspaceId,
  onReviewApproval,
  onAddKnowledge,
}: {
  state: OSState;
  workspaceId: string;
  onReviewApproval: (approval: ApprovalRequest) => void;
  onAddKnowledge: (item: Omit<KnowledgeItem, 'id' | 'updatedAt'>) => void;
}) {
  const approvals = state.approvals.filter((a) => a.workspaceId === workspaceId);
  const knowledge = state.knowledge.filter((k) => k.workspaceId === workspaceId);
  const [title, setTitle] = useState('');
  const [scope, setScope] = useState('Brand Voices');
  const [summary, setSummary] = useState('');

  const handleAddKnowledge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !summary.trim()) return;
    onAddKnowledge({
      workspaceId,
      title: title.trim(),
      scope,
      departmentIds: state.departments.filter((d) => d.workspaceId === workspaceId).map((d) => d.id),
      summary: summary.trim(),
      authorId: 'agt-ceo',
    });
    setTitle('');
    setSummary('');
  };

  return (
    <div className="space-y-6 max-w-[1440px] mx-auto">
      <div>
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
          Operations, Approvals & Shared Intelligence
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Controlled autonomy audit queue and authorized company knowledge base shared across departments
        </p>
      </div>

      {/* Approvals Queue */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold font-display text-slate-900 dark:text-white">
          <ShieldCheck className="w-4 h-4 text-orange-500" />
          Executive Approval Queue ({approvals.filter((a) => a.status === 'pending').length} pending)
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
          {approvals.map((apr) => (
            <div key={apr.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-semibold text-slate-900 dark:text-white">{apr.title} · {apr.subtitle}</div>
                <div className="text-slate-500 mt-0.5">{apr.rationale}</div>
              </div>
              <div className="flex items-center gap-2.5">
                <span className={`font-mono text-[11px] uppercase font-semibold ${apr.status === 'pending' ? 'text-orange-500' : apr.status === 'approved' ? 'text-emerald-500' : 'text-rose-500'}`}>
                  {apr.status.replace('_', ' ')}
                </span>
                {apr.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => onReviewApproval(apr)}
                    className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white font-semibold cursor-pointer"
                  >
                    Review
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Shared Company Knowledge */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold font-display text-slate-900 dark:text-white">
            <BookOpen className="w-4 h-4 text-blue-400" />
            Authorized Company Knowledge ({knowledge.length})
          </div>
          {knowledge.map((k) => (
            <div key={k.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-1">
              <div className="flex justify-between text-[11px] text-slate-500">
                <span className="text-blue-500 font-medium">{k.scope}</span>
                <span>{formatRelativeTime(k.updatedAt)}</span>
              </div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white">{k.title}</div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{k.summary}</p>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddKnowledge} className="xl:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-3 h-fit text-xs">
          <div className="font-semibold text-sm text-slate-900 dark:text-white">Add Shared Knowledge Record</div>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Policy or brief title..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
          <select value={scope} onChange={(e) => setScope(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2.5 py-2 text-slate-900 dark:text-white">
            <option>Brand Voices</option>
            <option>Company Strategy</option>
            <option>Governance Policy</option>
            <option>Campaign Benchmarks</option>
            <option>System Architecture</option>
          </select>
          <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Key facts injected into authorized AI employee context..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-3 py-2 text-slate-900 dark:text-white" />
          <button type="submit" disabled={!title.trim() || !summary.trim()} className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold cursor-pointer">
            <Plus className="w-3.5 h-3.5" /> Save to Shared Intelligence
          </button>
        </form>
      </div>
    </div>
  );
}

export function AutomationView({
  state,
  workspaceId,
  onUpdateRule,
}: {
  state: OSState;
  workspaceId: string;
  onUpdateRule: (rule: AutomationRule) => void;
}) {
  const rules = state.automations.filter((r) => r.workspaceId === workspaceId);

  return (
    <div className="space-y-4 max-w-[1440px] mx-auto">
      <div>
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
          Controlled Autonomy & Automation Rules
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Configure spend approval thresholds and escalation gates enforced on every task dispatch
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {rules.map((rule) => (
          <div key={rule.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-white">{rule.name}</div>
                <div className="text-slate-500 mt-0.5">Trigger: {rule.trigger}</div>
              </div>
              <button
                type="button"
                onClick={() => onUpdateRule({ ...rule, enabled: !rule.enabled })}
                className={`px-3 py-1 rounded-md font-semibold cursor-pointer ${
                  rule.enabled ? 'bg-emerald-500/20 text-emerald-500' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                }`}
              >
                {rule.enabled ? 'Enabled' : 'Paused'}
              </button>
            </div>
            <div className="text-slate-600 dark:text-slate-300">Action: {rule.action}</div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="flex items-center gap-2 text-slate-500">
                Approval Threshold ($)
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={rule.approvalThresholdUsd}
                  onChange={(e) =>
                    onUpdateRule({
                      ...rule,
                      approvalThresholdUsd: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-24 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#080d18] px-2 py-1 font-mono text-slate-900 dark:text-white"
                />
              </label>
              <span className="font-mono text-slate-500">{rule.executionsCount} triggers</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnalyticsView({ state, workspaceId }: { state: OSState; workspaceId: string }) {
  const fin = computeFinancials(state, workspaceId);
  const series = getTimeSeriesData('30d', fin);
  const agents = state.agents.filter((a) => a.workspaceId === workspaceId);

  return (
    <div className="space-y-5 max-w-[1440px] mx-auto">
      <div>
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">
          Performance & Revenue Analytics
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Measured completion rates, shared model compute efficiency, and profitability trend
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-5 h-[300px]">
        <BusinessPerformanceChart data={series} />
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
            <tr>
              <th className="py-3 px-4 font-medium">Agent</th>
              <th className="py-3 px-3 font-medium">Model</th>
              <th className="py-3 px-3 font-medium text-right">Completed</th>
              <th className="py-3 px-3 font-medium text-right">Failed</th>
              <th className="py-3 px-3 font-medium text-right">Success Rate</th>
              <th className="py-3 px-4 font-medium text-right">Session Cost</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {agents.map((a) => {
              const m = computeAgentMetrics(a, state.tasks, state.executions);
              return (
                <tr key={a.id}>
                  <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">{a.name}</td>
                  <td className="py-2.5 px-3 font-mono text-blue-400">{a.model}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">{m.completedCount}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-500">{m.failedCount}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-500 font-semibold">{m.successRate}%</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">${m.totalCostUsd.toFixed(4)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function SecondarySimpleViews({
  mode,
  state,
  workspaceId,
  onOpenCreateTask,
  onOpenCreateAgent,
  onResetWorkspace,
  aiConfigured,
}: {
  mode: 'content' | 'campaigns' | 'hr' | 'settings';
  state: OSState;
  workspaceId: string;
  onOpenCreateTask: (assigneeId?: string) => void;
  onOpenCreateAgent: () => void;
  onResetWorkspace: () => void;
  aiConfigured: boolean | null;
}) {
  if (mode === 'content') {
    const contentTasks = state.tasks.filter(
      (t) => t.workspaceId === workspaceId && (t.departmentId === 'dept-content' || t.departmentId === 'dept-creative')
    );
    return (
      <div className="space-y-4 max-w-[1440px] mx-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">Content Studio</h2>
            <p className="text-xs text-slate-500">Client deliverables, threads, scripts, and brand-voice QA routed to Content & Creative</p>
          </div>
          <button type="button" onClick={() => onOpenCreateTask('agt-dir-content')} className="px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer">
            + New Content Brief
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {contentTasks.map((t) => (
            <div key={t.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-2">
              <div className="flex justify-between text-[11px] font-mono">
                <span className="text-blue-400 uppercase">{t.status.replace('_', ' ')}</span>
                <span className="text-slate-500">{t.verificationHash ?? 'Pending'}</span>
              </div>
              <div className="font-semibold text-sm text-slate-900 dark:text-white">{t.title}</div>
              <p className="text-xs text-slate-600 dark:text-slate-300">{t.output || t.description}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'campaigns') {
    const campaigns = state.campaigns.filter((c) => c.workspaceId === workspaceId);
    return (
      <div className="space-y-4 max-w-[1440px] mx-auto">
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">Campaigns & Paid Media</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {campaigns.map((cmp) => (
            <div key={cmp.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-orange-500 font-semibold">{cmp.channel}</span>
                <span className="capitalize font-mono text-slate-500">{cmp.status.replace('_', ' ')}</span>
              </div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">{cmp.name}</div>
              <div className="text-slate-500">{cmp.targetObjective}</div>
              <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800 font-mono tabular-nums">
                <span>{formatCurrency(cmp.spentUsd)} / {formatCurrency(cmp.budgetUsd)}</span>
                <span className="text-emerald-500 font-semibold">{cmp.roas ? `${cmp.roas}x ROAS` : 'Gated'}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (mode === 'hr') {
    const depts = state.departments.filter((d) => d.workspaceId === workspaceId);
    return (
      <div className="space-y-4 max-w-[1440px] mx-auto">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">AI Workforce HR & Capacity</h2>
            <p className="text-xs text-slate-500">Manage role charters, department seat allocations, and shared model budgets</p>
          </div>
          <button type="button" onClick={onOpenCreateAgent} className="px-3.5 py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold cursor-pointer">
            + Hire AI Employee
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {depts.map((d) => {
            const count = state.agents.filter((a) => a.departmentId === d.id).length;
            return (
              <div key={d.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-4 space-y-1.5 text-xs">
                <div className="font-semibold text-sm text-slate-900 dark:text-white">{d.name}</div>
                <div className="text-slate-500">Configured profiles: {count} · Allocated seats: {d.seatCount}</div>
                <div className="text-slate-500">Budget: {formatCurrency(d.monthlyBudget)}/mo</div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 max-w-[880px] mx-auto">
      <h2 className="text-xl font-bold font-display text-slate-900 dark:text-white">Operating System Settings</h2>
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0c1322] p-5 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-semibold text-sm text-slate-900 dark:text-white">Server-Side Shared Model Fleet</div>
            <div className="text-slate-500 mt-0.5">
              One shared Gemini backend powers all specialized agents (flash-lite, helium, 4-hydrogen).
            </div>
          </div>
          <span className={`inline-flex items-center gap-1.5 font-mono font-semibold ${aiConfigured ? 'text-emerald-500' : 'text-amber-500'}`}>
            <CheckCircle2 className="w-3.5 h-3.5" />
            {aiConfigured ? 'Connected' : 'Configure in Secrets'}
          </span>
        </div>
        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <div className="font-semibold text-slate-900 dark:text-white">Reset Workspace Seed Data</div>
            <div className="text-slate-500">Restores default SOCIALIZ HQ agency records and sample SaaS tenant.</div>
          </div>
          <button
            type="button"
            onClick={onResetWorkspace}
            className="px-3.5 py-2 rounded-lg border border-rose-500/40 text-rose-500 hover:bg-rose-500/10 font-semibold cursor-pointer"
          >
            Reset OS Data
          </button>
        </div>
      </div>
    </div>
  );
}
