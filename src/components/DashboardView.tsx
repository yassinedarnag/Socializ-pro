import { useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronDown,
  Cog,
  FileSignature,
  FileText,
  HeartHandshake,
  Instagram,
  Megaphone,
  Monitor,
  Palette,
  Receipt,
  Share2,
  TrendingUp,
  UserPlus,
  Users,
  Wallet,
  AlertTriangle,
} from 'lucide-react';
import type {
  AccentColor,
  Agent,
  ApprovalRequest,
  Client,
  Department,
  NavSection,
  OSState,
} from '../types/os';
import {
  computeDepartmentEfficiency,
  computeFinancials,
  computeWorkforceBreakdown,
  formatCurrency,
  getTimeSeriesData,
} from '../utils/metrics';
import { BusinessPerformanceChart, Sparkline, WorkforceDonut } from './Charts';
import { AgentAvatar, SkylineBannerGraphic, SocializLogo } from './IconsAndAvatars';

const DEPT_ICON_MAP = {
  megaphone: Megaphone,
  share: Share2,
  file: FileText,
  trending: TrendingUp,
  wallet: Wallet,
  cog: Cog,
  users: Users,
  palette: Palette,
  heart: HeartHandshake,
  monitor: Monitor,
};

const COLOR_CLASSES: Record<
  AccentColor,
  {
    border: string;
    iconBg: string;
    iconText: string;
    cardTint: string;
    glow: string;
  }
> = {
  orange: {
    border: 'border-orange-500/45 dark:border-orange-500/45',
    iconBg: 'bg-orange-500/20',
    iconText: 'text-orange-500 dark:text-orange-400',
    cardTint: 'from-orange-500/12 via-transparent to-transparent',
    glow: 'hover:border-orange-400/75',
  },
  purple: {
    border: 'border-purple-500/45 dark:border-purple-500/45',
    iconBg: 'bg-purple-500/20',
    iconText: 'text-purple-500 dark:text-purple-400',
    cardTint: 'from-purple-500/12 via-transparent to-transparent',
    glow: 'hover:border-purple-400/75',
  },
  green: {
    border: 'border-emerald-500/45 dark:border-emerald-500/45',
    iconBg: 'bg-emerald-500/20',
    iconText: 'text-emerald-600 dark:text-emerald-400',
    cardTint: 'from-emerald-500/12 via-transparent to-transparent',
    glow: 'hover:border-emerald-400/75',
  },
  blue: {
    border: 'border-blue-500/45 dark:border-blue-500/45',
    iconBg: 'bg-blue-500/20',
    iconText: 'text-blue-600 dark:text-blue-400',
    cardTint: 'from-blue-500/12 via-transparent to-transparent',
    glow: 'hover:border-blue-400/75',
  },
  pink: {
    border: 'border-fuchsia-500/45 dark:border-fuchsia-500/45',
    iconBg: 'bg-fuchsia-500/20',
    iconText: 'text-fuchsia-600 dark:text-fuchsia-400',
    cardTint: 'from-fuchsia-500/12 via-transparent to-transparent',
    glow: 'hover:border-fuchsia-400/75',
  },
  cyan: {
    border: 'border-cyan-500/45 dark:border-cyan-500/45',
    iconBg: 'bg-cyan-500/20',
    iconText: 'text-cyan-600 dark:text-cyan-400',
    cardTint: 'from-cyan-500/12 via-transparent to-transparent',
    glow: 'hover:border-cyan-400/75',
  },
};

export function DashboardView({
  state,
  workspaceId,
  onNavigate,
  onInspectAgent,
  onReviewApproval,
  onSelectDepartment,
  onOpenOnboard,
}: {
  state: OSState;
  workspaceId: string;
  onNavigate: (nav: NavSection) => void;
  onInspectAgent: (agent: Agent) => void;
  onReviewApproval: (approval: ApprovalRequest) => void;
  onSelectDepartment: (dept: Department) => void;
  onOpenOnboard: () => void;
}) {
  const [range, setRange] = useState<'7d' | '30d' | '90d'>('30d');

  const financials = computeFinancials(state, workspaceId);
  const breakdown = computeWorkforceBreakdown(state, workspaceId);
  const timeSeries = getTimeSeriesData(range, financials);

  const departments = state.departments.filter((d) => d.workspaceId === workspaceId);
  const clients = state.clients
    .filter((c) => c.workspaceId === workspaceId)
    .sort((a, b) => b.monthlyValue - a.monthlyValue)
    .slice(0, 5);
  const pendingApprovals = state.approvals
    .filter((a) => a.workspaceId === workspaceId && a.status === 'pending')
    .slice(0, 4);
  const activities = state.activities
    .filter((a) => a.workspaceId === workspaceId)
    .slice(0, 5);

  const allWsAgents = state.agents.filter((a) => a.workspaceId === workspaceId);
  const stripAgents = (
    allWsAgents.some((a) => a.showInStrip)
      ? allWsAgents.filter((a) => a.showInStrip)
      : allWsAgents
  ).slice(0, 10);

  const kpiCards = [
    {
      label: 'Total Revenue',
      value: formatCurrency(financials.totalRevenue),
      delta: `+${financials.revenueDeltaPct}%`,
      positive: true,
      color: 'orange' as AccentColor,
      icon: BarChart3,
      spark: [12, 16, 15, 19, 17, 23, 21, 28, 31],
      nav: 'finance' as NavSection,
    },
    {
      label: 'Total Expenses',
      value: formatCurrency(financials.totalExpenses),
      delta: `+${financials.expensesDeltaPct}%`,
      positive: true,
      color: 'purple' as AccentColor,
      icon: Wallet,
      spark: [9, 11, 13, 12, 15, 14, 17, 19, 18],
      nav: 'finance' as NavSection,
    },
    {
      label: 'Net Profit',
      value: formatCurrency(financials.netProfit),
      delta: `${financials.profitDeltaPct >= 0 ? '+' : ''}${financials.profitDeltaPct}%`,
      positive: financials.netProfit >= 0,
      color: 'green' as AccentColor,
      icon: TrendingUp,
      spark: [6, 9, 8, 12, 11, 16, 15, 19, 22],
      nav: 'analytics' as NavSection,
    },
    {
      label: 'Active Clients',
      value: financials.activeClientsCount.toLocaleString('en-US'),
      delta: '',
      positive: true,
      color: 'blue' as AccentColor,
      icon: Users,
      spark: [10, 13, 14, 17, 18, 22, 26, 29, 34],
      nav: 'clients' as NavSection,
    },
    {
      label: 'Published Posts',
      value: financials.publishedPostsCount.toLocaleString('en-US'),
      delta: '+14.7%',
      positive: true,
      color: 'pink' as AccentColor,
      icon: FileText,
      spark: [14, 16, 19, 18, 22, 24, 23, 28, 32],
      nav: 'social' as NavSection,
    },
  ];

  const getActivityIcon = (type: string) => {
    switch (type) {
      case 'post':
        return { Icon: Instagram, bg: 'bg-pink-500/20 text-pink-400' };
      case 'campaign':
        return { Icon: CheckCircle2, bg: 'bg-emerald-500/20 text-emerald-400' };
      case 'client':
        return { Icon: UserPlus, bg: 'bg-blue-500/20 text-blue-400' };
      case 'invoice':
        return { Icon: Receipt, bg: 'bg-purple-500/20 text-purple-400' };
      case 'error':
        return { Icon: AlertTriangle, bg: 'bg-rose-500/20 text-rose-400' };
      default:
        return { Icon: CheckCircle2, bg: 'bg-orange-500/20 text-orange-400' };
    }
  };

  const getApprovalIcon = (category: ApprovalRequest['category']) => {
    if (category === 'contract') return FileSignature;
    if (category === 'payment_release') return Wallet;
    return Briefcase;
  };

  return (
    <div className="space-y-3 max-w-[1600px] mx-auto">
      {/* Row 1: 5 Luminous KPI Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
        {kpiCards.map((kpi, idx) => {
          const palette = COLOR_CLASSES[kpi.color];
          const Icon = kpi.icon;
          return (
            <button
              key={kpi.label}
              type="button"
              onClick={() => onNavigate(kpi.nav)}
              className={`kpi-chamfer relative text-left rounded-xl border ${palette.border} ${palette.glow} bg-gradient-to-br ${palette.cardTint} bg-white dark:bg-[#0c1322] px-3.5 py-3 transition-all duration-150 cursor-pointer flex flex-col justify-between min-h-[104px]`}
            >
              <div className="flex items-start gap-2.5">
                <div
                  className={`w-9 h-9 rounded-lg ${palette.iconBg} ${palette.iconText} flex items-center justify-center shrink-0`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11.5px] font-medium text-slate-600 dark:text-slate-300 truncate">
                    {kpi.label}
                  </div>
                  <div className="flex items-baseline gap-1.5 mt-0.5 flex-wrap">
                    <span className="text-[20px] font-bold font-display tabular-nums leading-tight text-slate-900 dark:text-white">
                      {kpi.value}
                    </span>
                    {kpi.delta && (
                      <span
                        className={`text-[10.5px] font-mono font-semibold tabular-nums ${
                          kpi.positive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                        }`}
                      >
                        {kpi.positive ? '↑' : '↓'} {kpi.delta.replace(/^[+-]/, '')}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="mt-1.5 -mx-1">
                <Sparkline data={kpi.spark} color={kpi.color} height={24} idSuffix={`kpi-${idx}`} />
              </div>
            </button>
          );
        })}
      </section>

      {/* Row 2: Business Performance | AI Workforce Status | Recent Activity */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        {/* Chart Card (6 cols) */}
        <div className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0c1322] p-3.5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <h2 className="text-[14px] font-semibold font-display text-slate-900 dark:text-white">
              Business Performance Overview
            </h2>
            <div className="relative">
              <select
                aria-label="Select chart time range"
                value={range}
                onChange={(e) => setRange(e.target.value as '7d' | '30d' | '90d')}
                className="appearance-none pl-3 pr-7 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-[#080d18] text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:ring-2 focus:ring-orange-500/50"
              >
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
                <option value="90d">Last 90 Days</option>
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2 top-1/2 -translate-y-1/2" />
            </div>
          </div>
          <div className="flex-1">
            <BusinessPerformanceChart data={timeSeries} />
          </div>
        </div>

        {/* AI Workforce Status Card (3 cols) */}
        <div className="xl:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0c1322] p-3.5 flex flex-col justify-between">
          <h2 className="text-[14px] font-semibold font-display text-slate-900 dark:text-white mb-2">
            AI Workforce Status
          </h2>

          <div className="flex items-center justify-between gap-3 my-auto">
            <WorkforceDonut breakdown={breakdown} />
            <div className="flex-1 space-y-2 text-xs min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                  Active
                </span>
                <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white whitespace-nowrap">
                  {breakdown.activeCount} <span className="text-slate-500">({breakdown.activePct}%)</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                  Working
                </span>
                <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white whitespace-nowrap">
                  {breakdown.workingCount} <span className="text-slate-500">({breakdown.workingPct}%)</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <span className="w-2 h-2 rounded-full bg-indigo-400 shrink-0" />
                  Idle
                </span>
                <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white whitespace-nowrap">
                  {breakdown.idleCount} <span className="text-slate-500">({breakdown.idlePct}%)</span>
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                  Error
                </span>
                <span className="font-mono tabular-nums font-medium text-slate-900 dark:text-white whitespace-nowrap">
                  {breakdown.errorCount} <span className="text-slate-500">({breakdown.errorPct}%)</span>
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-2 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <Sparkline data={[40, 48, 44, 62, 55, 58, 52]} color="green" height={30} idSuffix="wf" />
            </div>
            <button
              type="button"
              onClick={() => onNavigate('workforce')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:border-orange-500/50 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              View Details
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Recent Activity Card (3 cols) */}
        <div className="xl:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0c1322] p-3.5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2 className="text-[14px] font-semibold font-display text-slate-900 dark:text-white">
              Recent Activity
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('operations')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-orange-500 cursor-pointer whitespace-nowrap"
            >
              View All <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="space-y-2 flex-1">
            {activities.map((act) => {
              const { Icon, bg } = getActivityIcon(act.type);
              return (
                <div key={act.id} className="flex items-start gap-2.5">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${bg}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12.5px] font-medium text-slate-900 dark:text-slate-100 truncate">
                        {act.title}
                      </span>
                      {act.metaRight && (
                        <span
                          className={`text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                            act.metaColor === 'green'
                              ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                              : act.metaColor === 'red'
                              ? 'text-rose-500 font-semibold'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {act.metaRight}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {act.subtitle}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Row 3: Departments Performance | Top Clients | Pending Approvals */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        {/* Departments Grid (6 cols) */}
        <div className="xl:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0c1322] p-3.5">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h2 className="text-[14px] font-semibold font-display text-slate-900 dark:text-white">
              Departments Performance
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('departments')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-orange-500 cursor-pointer whitespace-nowrap"
            >
              View All <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
            {departments.slice(0, 10).map((dept) => {
              const eff = computeDepartmentEfficiency(dept.id, state, workspaceId);
              const palette = COLOR_CLASSES[dept.color];
              const Icon = DEPT_ICON_MAP[dept.icon] ?? Building2;
              const compactLabel =
                dept.shortName === 'Customer Success'
                  ? 'Support'
                  : dept.shortName === 'Creative Studio'
                  ? 'Creative'
                  : dept.shortName === 'Social Media'
                  ? 'Social'
                  : dept.shortName;
              return (
                <button
                  key={dept.id}
                  type="button"
                  onClick={() => onSelectDepartment(dept)}
                  title={dept.name}
                  className={`text-left rounded-lg border ${palette.border} ${palette.glow} bg-gradient-to-br ${palette.cardTint} bg-slate-50 dark:bg-[#0a101e] p-2 transition-all cursor-pointer flex flex-col justify-between min-h-[74px]`}
                >
                  <div className="flex items-start gap-1.5">
                    <div className={`w-6 h-6 rounded-md ${palette.iconBg} ${palette.iconText} flex items-center justify-center shrink-0`}>
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10.5px] font-medium text-slate-700 dark:text-slate-200 truncate">
                        {compactLabel}
                      </div>
                      <div className="text-[15px] font-bold font-display tabular-nums leading-tight text-slate-900 dark:text-white">
                        {eff}%
                      </div>
                    </div>
                  </div>
                  <div className="mt-1">
                    <Sparkline
                      data={dept.sparkline}
                      color={dept.color}
                      height={18}
                      idSuffix={`d-${dept.id}`}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Top Clients (3 cols) */}
        <div className="xl:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0c1322] p-3.5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2 className="text-[14px] font-semibold font-display text-slate-900 dark:text-white">
              Top Clients
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('clients')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-orange-500 cursor-pointer whitespace-nowrap"
            >
              View All <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="space-y-1.5 flex-1">
            {clients.map((cli: Client) => {
              const palette = COLOR_CLASSES[cli.accentColor];
              const initials = cli.name
                .split(' ')
                .slice(0, 2)
                .map((w) => w[0])
                .join('');
              return (
                <button
                  key={cli.id}
                  type="button"
                  onClick={() => onNavigate('clients')}
                  className="w-full flex items-center justify-between gap-2.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg px-1 -mx-1 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-7 h-7 rounded-md ${palette.iconBg} ${palette.iconText} text-[10px] font-bold flex items-center justify-center shrink-0`}
                    >
                      {initials}
                    </div>
                    <span className="text-[12.5px] font-medium text-slate-800 dark:text-slate-100 truncate">
                      {cli.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0 font-mono tabular-nums text-[12px]">
                    <span className="text-slate-900 dark:text-white font-semibold">
                      {formatCurrency(cli.monthlyValue)}
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400 text-[11px] min-w-[34px] text-right">
                      ↑ {cli.growthPct}%
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Pending Approvals (3 cols — full room for readable titles) */}
        <div className="xl:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0c1322] p-3.5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2 className="text-[14px] font-semibold font-display text-slate-900 dark:text-white">
              Pending Approvals
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('operations')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-orange-500 cursor-pointer whitespace-nowrap shrink-0"
            >
              View All <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          {pendingApprovals.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-3 text-xs text-slate-500 dark:text-slate-400">
              <CheckCircle2 className="w-5 h-5 text-emerald-500 mb-1" />
              All decisions reviewed
            </div>
          ) : (
            <div className="space-y-2 flex-1">
              {pendingApprovals.map((apr) => {
                const Icon = getApprovalIcon(apr.category);
                return (
                  <div
                    key={apr.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-orange-500/20 bg-orange-500/5 px-2.5 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-md bg-orange-500/20 text-orange-500 dark:text-orange-400 flex items-center justify-center shrink-0">
                        <Icon className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-semibold text-slate-900 dark:text-white truncate">
                          {apr.title}
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate">
                          {apr.subtitle}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onReviewApproval(apr)}
                      className="px-2.5 py-1 rounded-md bg-[#f97316] hover:bg-[#ea580c] text-white text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Review
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Row 4: AI Workforce Roster Strip + SOCIALIZ Commercial Launch Banner */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-3">
        <div className="xl:col-span-9 rounded-xl border border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0c1322] px-4 py-3">
          <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
            <div className="flex items-center gap-3">
              <h2 className="text-[14px] font-semibold font-display text-slate-900 dark:text-white">
                AI Workforce
              </h2>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                All Teams Active
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('organization')}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:text-orange-500 cursor-pointer whitespace-nowrap"
            >
              View Organization <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-10 gap-2">
            {stripAgents.map((agent) => (
              <button
                key={agent.id}
                type="button"
                onClick={() => onInspectAgent(agent)}
                className="group flex flex-col items-center text-center p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <div className="transition-transform duration-150 group-hover:scale-105">
                  <AgentAvatar seed={agent.avatarSeed} size={46} ringColor={agent.accentColor} />
                </div>
                <span className="mt-1 text-[10.5px] font-semibold text-slate-900 dark:text-white truncate w-full">
                  {agent.shortTitle}
                </span>
                <span
                  className={`flex items-center gap-1 text-[9.5px] mt-0.5 ${
                    agent.status === 'error'
                      ? 'text-rose-500'
                      : agent.status === 'idle'
                      ? 'text-slate-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      agent.status === 'error'
                        ? 'bg-rose-500'
                        : agent.status === 'idle'
                        ? 'bg-slate-400'
                        : 'bg-emerald-500'
                    }`}
                  />
                  {agent.status === 'error' ? 'Error' : agent.status === 'idle' ? 'Idle' : 'Online'}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Bottom Right Launch Banner (Milestone 9 Commercial Launch) */}
        <div className="xl:col-span-3 relative rounded-xl overflow-hidden border border-orange-500/35 bg-[#080c17] p-3.5 flex flex-col justify-between min-h-[124px]">
          <SkylineBannerGraphic />
          <div className="relative z-10">
            <div className="flex items-center gap-2">
              <SocializLogo size={22} />
              <span className="font-display font-bold text-[17px] tracking-wide text-white">
                SOCIALIZ
              </span>
            </div>
            <div className="text-[12px] font-semibold text-white mt-1.5">
              Smarter. Faster. Stronger.
            </div>
            <div className="text-[10.5px] text-slate-300 mt-0.5">
              Powered by AI. Built for the Future.
            </div>
          </div>
          <div className="relative z-10 mt-2 flex justify-end">
            <button
              type="button"
              onClick={onOpenOnboard}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#f97316] hover:bg-[#ea580c] text-white text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-[0_0_20px_rgba(249,115,22,0.35)]"
            >
              Explore More
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
