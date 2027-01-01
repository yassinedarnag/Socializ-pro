import React, { useEffect, useState } from 'react';
import { HIDDEN_MODULES } from '../config/features.ts';
import {
  ChevronDown,
  LayoutDashboard,
  Network,
  Bot,
  Building2,
  CheckSquare,
  MessageSquare,
  Users,
  Share2,
  PenTool,
  Megaphone,
  TrendingUp,
  Headphones,
  Wallet,
  UserCheck,
  Workflow,
  BarChart3,
  Zap,
  Settings,
  Search,
  Sparkles,
  Bell,
  ShieldAlert,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  Plus,
  Upload,
  BookOpen,
  RotateCw,
  Layers,
  Rocket,
} from 'lucide-react';
import type { NavModuleId, WorkspaceRecord } from '../types/bos.ts';
import { EarthHorizonGraphic, MultiverseLogo } from './MultiverseBranding.tsx';

export interface SidebarItem {
  id: NavModuleId;
  num: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

// EXACT 18 sidebar sections in exact prompt order
export const SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'dashboard', num: '01', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'organization', num: '02', label: 'Organization', icon: Network },
  { id: 'workforce', num: '03', label: 'AI Workforce', icon: Bot },
  { id: 'departments', num: '04', label: 'Departments', icon: Building2 },
  { id: 'tasks', num: '05', label: 'Task Center', icon: CheckSquare },
  { id: 'communication', num: '06', label: 'Communication', icon: MessageSquare },
  { id: 'crm', num: '07', label: 'Clients & CRM', icon: Users },
  { id: 'social', num: '08', label: 'Social Media', icon: Share2 },
  { id: 'content', num: '09', label: 'Content Studio', icon: PenTool },
  { id: 'marketing', num: '10', label: 'Marketing', icon: Megaphone },
  { id: 'sales', num: '11', label: 'Sales', icon: TrendingUp },
  { id: 'support', num: '12', label: 'Customer Success', icon: Headphones },
  { id: 'finance', num: '13', label: 'Finance', icon: Wallet },
  { id: 'hr', num: '14', label: 'HR', icon: UserCheck },
  { id: 'operations', num: '15', label: 'Operations', icon: Workflow },
  { id: 'analytics', num: '16', label: 'Analytics', icon: BarChart3 },
  { id: 'automation', num: '17', label: 'Automation', icon: Zap },
  { id: 'settings', num: '18', label: 'Settings', icon: Settings },
];

interface ShellLayoutProps {
  activeModule: NavModuleId;
  onSelectModule: (id: NavModuleId) => void;
  /** Customers who wait for an answer. */
  waitingCustomers: number;
  onOpenMessages: () => void;
  workspaces: WorkspaceRecord[];
  activeWorkspaceId: string;
  onSwitchWorkspace: (wsId: string) => void;
  onOpenNewWorkspace: () => void;
  user: { displayName: string; email: string; role: string };
  onSignOut: () => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  aiConfigured: boolean;
  pendingApprovalsCount: number;
  openTasksCount: number;
  unreadMessagesCount: number;
  unreadNotificationsCount: number;
  onOpenSearch: () => void;
  onOpenCommand: () => void;
  onOpenImport: () => void;
  onOpenKnowledgeRag: () => void;
  onOpenNotifications: () => void;
  onOpenPendingApproval?: () => void;
  onOpenSaasConsole?: () => void;
  onOpenCustomerStudio?: () => void;
  dbReady?: boolean | null;
  onRefresh?: () => void;
  refreshing?: boolean;
  children: React.ReactNode;
}

export function ShellLayout({
  activeModule,
  waitingCustomers,
  onOpenMessages,
  onSelectModule,
  workspaces,
  activeWorkspaceId,
  onSwitchWorkspace,
  onOpenNewWorkspace,
  user,
  onSignOut,
  darkMode,
  onToggleTheme,
  aiConfigured,
  pendingApprovalsCount,
  openTasksCount,
  unreadMessagesCount,
  unreadNotificationsCount,
  onOpenSearch,
  onOpenCommand,
  onOpenImport,
  onOpenKnowledgeRag,
  onOpenNotifications,
  onOpenPendingApproval,
  onOpenSaasConsole,
  onOpenCustomerStudio,
  dbReady,
  onRefresh,
  refreshing,
  children,
}: ShellLayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState<boolean | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [nowText, setNowText] = useState('');

  useEffect(() => {
    if (!profileOpen) return;
    const onDocClick = () => setProfileOpen(false);
    const id = window.setTimeout(() => window.addEventListener('click', onDocClick), 0);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('click', onDocClick);
    };
  }, [profileOpen]);

  useEffect(() => {
    const tick = () => {
      try {
        setNowText(
          new Intl.DateTimeFormat('en-US', {
            timeZone: 'Africa/Casablanca',
            month: 'short',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }).format(new Date()),
        );
      } catch {
        setNowText(new Date().toISOString().slice(11, 16));
      }
    };
    tick();
    const timer = window.setInterval(tick, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0];

  // null: as it suits the page. Opening a tool from the search or a bell shows where you are.
  const toolsShown = toolsOpen ?? SIDEBAR_ITEMS.some((i) => i.id === activeModule);
  const ownerItem = (active: boolean) =>
    `flex min-h-10 w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[13px] font-semibold cursor-pointer ${
      active ? 'bg-orange-700 text-white' : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800/70'
    }`;

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-4 py-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80">
        <div className="flex items-center gap-2.5 min-w-0">
          <MultiverseLogo className="h-8 w-8 shrink-0" />
          <div className="min-w-0">
            <div className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
              MULTIVERSE <span className="text-orange-500 dark:text-orange-400">ADV</span>
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
              AI Business Operating System
            </div>
          </div>
        </div>
        <button
          type="button"
          className="lg:hidden p-1 text-slate-400 hover:text-white"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close sidebar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Workspace Selector */}
      <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800/70">
        <div className="flex items-center gap-1.5">
          <select
            value={activeWorkspaceId}
            onChange={(e) => onSwitchWorkspace(e.target.value)}
            aria-label="Active workspace"
            className="flex-1 min-w-0 rounded-lg bg-slate-100 dark:bg-[#0e1628] border border-slate-200 dark:border-slate-700/70 text-[11px] font-semibold text-slate-800 dark:text-slate-100 px-2 py-1.5 focus:outline-none focus:border-orange-500"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name} ({ws.type === 'internal_company' ? 'HQ' : 'SaaS'})
              </option>
            ))}
          </select>
          <button aria-label="Onboard customer SaaS workspace"
            type="button"
            onClick={onOpenNewWorkspace}
            title="Onboard customer SaaS workspace"
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/70 bg-slate-100 dark:bg-[#0e1628] text-slate-600 dark:text-slate-300 hover:text-orange-400 hover:border-orange-500/50 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1" aria-label="Main menu">
        <button
          type="button"
          aria-current={activeModule === 'owner_home' ? 'page' : undefined}
          onClick={() => {
            onSelectModule('owner_home');
            setMobileMenuOpen(false);
          }}
          className={ownerItem(activeModule === 'owner_home')}
          >
          <LayoutDashboard className="h-4 w-4 shrink-0" />
          <span className="truncate">Home</span>
        </button>
        <button
          type="button"
          aria-current={activeModule === 'owner_messages' ? 'page' : undefined}
          onClick={() => {
            onOpenMessages();
            setMobileMenuOpen(false);
          }}
          className={ownerItem(activeModule === 'owner_messages')}
          >
          <MessageSquare className="h-4 w-4 shrink-0" />
          <span className="flex-1 truncate">Messages</span>
          {waitingCustomers > 0 && <span className="rounded-full bg-rose-700 px-2 text-xs leading-5 text-white tabular-nums ring-1 ring-white/40">{waitingCustomers}<span className="sr-only"> waiting</span></span>}
        </button>
        {onOpenSaasConsole && (
          <button
            type="button"
            aria-current={activeModule === 'saas_console' ? 'page' : undefined}
            onClick={() => {
              onOpenSaasConsole();
              setMobileMenuOpen(false);
            }}
            className={ownerItem(activeModule === 'saas_console')}
          >
            <Layers className="h-4 w-4 shrink-0" />
            <span className="truncate">Plans &amp; System</span>
          </button>
        )}
        {onOpenCustomerStudio && (
          <button
            type="button"
            aria-current={false ? 'page' : undefined}
            onClick={() => {
              onOpenCustomerStudio();
              setMobileMenuOpen(false);
            }}
            className={ownerItem(false)}
          >
            <Rocket className="h-4 w-4 shrink-0" />
            <span className="truncate">See the customer side</span>
          </button>
        )}

        {/* The tools for running your own company. Closed, because they have nothing to do with the customers. */}
        <button type="button" aria-expanded={toolsShown} onClick={() => setToolsOpen(!toolsShown)} className={`${ownerItem(false)} mt-3`}>
          <Building2 className="h-4 w-4 shrink-0" />
          <span className="flex-1 truncate">Company tools</span>
          <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${toolsShown ? 'rotate-180' : ''}`} />
        </button>
        {toolsShown && (
          <div className="space-y-0.5 border-l border-slate-200 pl-2 dark:border-slate-800">
        {SIDEBAR_ITEMS.filter((item) => !HIDDEN_MODULES.includes(item.id)).map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.id;
          const badge =
            item.id === 'tasks' && openTasksCount > 0
              ? openTasksCount
              : item.id === 'communication' && unreadMessagesCount > 0
                ? unreadMessagesCount
                : 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectModule(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[12.5px] font-medium transition-all cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-orange-500/95 to-amber-500/85 text-white shadow-md shadow-orange-500/20'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
              <span className="truncate flex-1">{item.label}</span>
              {badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-semibold tabular-nums ${
                    active ? 'bg-white/25 text-white' : 'bg-rose-500/90 text-white'
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
          </div>
        )}
      </nav>

      {/* Bottom Status Card */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800/80">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0b1222] overflow-hidden relative p-3">
          <div className="relative z-10 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold text-slate-900 dark:text-white">
                MULTIVERSE BOS
              </div>
              <div
                className={`flex items-center gap-1.5 text-[10px] mt-0.5 ${
                  dbReady === false
                    ? 'text-rose-500 dark:text-rose-400'
                    : dbReady === true
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    dbReady === false ? 'bg-rose-500' : dbReady === true ? 'bg-emerald-400' : 'bg-slate-400'
                  }`}
                />
                {dbReady === false ? 'DB Unreachable' : dbReady === true ? 'PostgreSQL Live' : 'Checking DB…'}
              </div>
            </div>
            <span className="text-[10px] font-mono text-slate-400">v2.0</span>
          </div>
          <EarthHorizonGraphic className="w-full h-7 mt-1 opacity-75" />
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen cockpit-bg flex text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 xl:w-64 shrink-0 border-r border-slate-200 dark:border-slate-800/80 bg-white/95 dark:bg-[#070b15]/95 backdrop-blur-xl sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] h-full bg-white dark:bg-[#070b15] border-r border-slate-800 z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Persistent Top Navigation Bar */}
        <header className="sticky top-0 z-30 h-14 px-3 sm:px-5 border-b border-slate-200 dark:border-slate-800/80 bg-white/85 dark:bg-[#070b15]/85 backdrop-blur-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              className="lg:hidden p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="min-w-0 hidden sm:block">
              <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {activeWs?.name || 'MULTIVERSE ADVANCE'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {activeModule === 'owner_home'
                  ? 'Home'
                  : activeModule === 'owner_messages'
                  ? 'Messages'
                  : activeModule === 'saas_console'
                  ? 'Plans & System'
                  : `${SIDEBAR_ITEMS.find((i) => i.id === activeModule)?.num} · ${SIDEBAR_ITEMS.find((i) => i.id === activeModule)?.label}`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Global Search Trigger */}
            <button
              type="button"
              onClick={onOpenSearch}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-[#0c1322] text-xs text-slate-500 dark:text-slate-400 hover:border-orange-500/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Search className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Search…</span>
              <kbd className="hidden md:inline text-[10px] font-mono px-1 rounded bg-slate-200/70 dark:bg-slate-800 text-slate-500">
                ⌘K
              </kbd>
            </button>

            {/* AI Command Center */}
            <button
              type="button"
              onClick={onOpenCommand}
              title="Open AI Command Center (Ctrl/Cmd+J)"
              className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-400 hover:to-amber-400 text-white text-xs font-semibold shadow-md shadow-orange-500/20 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">AI Command</span>
              <kbd className="hidden 2xl:inline text-[9px] font-mono px-1 rounded bg-white/20 text-white">⌘J</kbd>
            </button>

            {/* Universal Data Import */}
            <button
              type="button"
              onClick={onOpenImport}
              title="Import CSV/JSON data or restore workspace backup"
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/70 bg-slate-50 dark:bg-[#0c1322] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-orange-500/50 hover:text-orange-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Import</span>
            </button>

            {/* Knowledge Base, Hybrid RAG & Open-Source AI Hub */}
            <button
              type="button"
              onClick={onOpenKnowledgeRag}
              title="Open Knowledge Base, Hybrid RAG, Ollama & Training Hub"
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 text-xs font-semibold text-sky-600 dark:text-sky-300 hover:border-sky-400 hover:text-sky-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden lg:inline">KB &amp; RAG</span>
            </button>

            {/* System Health / Time */}
            <div className="hidden 2xl:flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1322] text-[11px] whitespace-nowrap shrink-0">
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${aiConfigured ? 'bg-emerald-400' : 'bg-amber-400'}`}
              />
              <span className="text-slate-600 dark:text-slate-300 font-medium">
                {aiConfigured ? 'AI Ready' : 'AI Key Missing'}
              </span>
              <span className="text-slate-400">|</span>
              <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {nowText}
              </span>
            </div>

            {/* Pending Approvals Indicator */}
            {pendingApprovalsCount > 0 && (
              <button
                type="button"
                onClick={() => (onOpenPendingApproval ? onOpenPendingApproval() : onSelectModule('dashboard'))}
                title={`Review ${pendingApprovalsCount} pending approval(s)`}
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300 text-[11px] font-semibold cursor-pointer hover:bg-amber-500/20 whitespace-nowrap shrink-0"
              >
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                <span className="font-mono tabular-nums">{pendingApprovalsCount}</span>
              </button>
            )}

            {/* Internal Messages */}
            <button
              type="button"
              onClick={() => onSelectModule('communication')}
              aria-label="Internal messages"
              title="Internal messages & AI channels"
              className="relative p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1322] text-slate-600 dark:text-slate-300 hover:text-orange-400 cursor-pointer"
            >
              <MessageSquare className="h-4 w-4" />
              {unreadMessagesCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-sky-500 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                  {unreadMessagesCount}
                </span>
              )}
            </button>

            {/* Notifications */}
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label="Notifications"
              className="relative p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1322] text-slate-600 dark:text-slate-300 hover:text-orange-400 cursor-pointer"
            >
              <Bell className="h-4 w-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                  {unreadNotificationsCount}
                </span>
              )}
            </button>

            {/* Manual Workspace Sync */}
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                aria-label="Refresh workspace"
                title="Refresh PostgreSQL workspace data"
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1322] text-slate-600 dark:text-slate-300 hover:text-orange-400 cursor-pointer disabled:opacity-50"
              >
                <RotateCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            )}

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1322] text-slate-600 dark:text-slate-300 hover:text-orange-400 cursor-pointer"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Profile Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((p) => !p)}
                className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0c1322] text-xs cursor-pointer"
              >
                <span className="h-6 w-6 rounded-full bg-orange-500/20 text-orange-400 border border-orange-500/40 flex items-center justify-center font-bold text-[10px]">
                  {(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden md:inline font-medium text-slate-800 dark:text-slate-100 max-w-[100px] truncate">
                  {user.displayName}
                </span>
              </button>
              {profileOpen && (
                <div onClick={(e) => e.stopPropagation()} className="absolute right-0 mt-1.5 w-52 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0c1322] shadow-xl p-2 z-50">
                  <div className="px-2 py-1.5 border-b border-slate-200 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {user.displayName}
                    </div>
                    <div className="text-[10px] text-slate-500 truncate">{user.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onSelectModule('settings');
                    }}
                    className="w-full mt-1 flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Settings className="h-3.5 w-3.5" /> Account Settings
                  </button>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" /> Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Scrollable Workspace */}
        <main className="flex-1 p-4 sm:p-5 lg:p-6 max-w-[1680px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
