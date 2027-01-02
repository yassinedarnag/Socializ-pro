import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  authFetch,
  getLocalSessionUser,
  logOut,
  restoreLocalSession,
  subscribeLocalSession,
  type LocalSessionUser,
} from './lib/firebase.ts';
import { listenForChanges } from './lib/liveUpdates.ts';
import type { BosBootstrapPayload, NavModuleId } from './types/bos.ts';
import { AuthGate } from './components/AuthGate.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ShellLayout } from './components/ShellLayout.tsx';
import { DashboardModule } from './components/modules/DashboardModule.tsx';
import { OrganizationModule, WorkforceModule } from './components/modules/OrgAndWorkforceModules.tsx';
import { DepartmentsModule, TaskCenterModule } from './components/modules/DeptAndTaskModules.tsx';
import { CommunicationModule, CrmModule } from './components/modules/CommAndCrmModules.tsx';
import { SocialMediaModule, ContentStudioModule } from './components/modules/SocialAndContentModules.tsx';
import { MarketingModule, SalesModule, SupportModule } from './components/modules/GrowthAndSuccessModules.tsx';
import { FinanceModule, HrModule } from './components/modules/FinanceAndHrModules.tsx';
import {
  AnalyticsModule,
  AutomationModule,
  OperationsModule,
  SettingsModule,
} from './components/modules/OpsAnalyticsAutoSettings.tsx';
import {
  AiCommandDrawer,
  ApprovalReviewModal,
  GlobalSearchModal,
  NewWorkspaceModal,
  NotificationsDrawer,
} from './components/modules/GlobalOverlays.tsx';
import { DataImportModal } from './components/modules/DataImportModal.tsx';
import { KnowledgeRagHub } from './components/modules/KnowledgeRagModule.tsx';
import { CustomerPortal } from './components/customer/CustomerPortal.tsx';
import { PublicApprovalBoardPage } from './components/customer/PublicApprovalBoardPage.tsx';
import { IntakePage } from './components/customer/IntakePage.tsx';
import { ClientPortal } from './components/customer/ClientPortal.tsx';
import { ResetPasswordPage } from './components/PasswordPages.tsx';
import { InvitePage } from './components/customer/InvitePage.tsx';
import { ReturnPage } from './components/customer/ReturnPage.tsx';
import { PublicLeadFormPage } from './components/customer/PublicLeadFormPage.tsx';
import { useEveryMinute } from './lib/useEveryMinute.ts';
import { ExampleNotice } from './components/modules/ExampleNotice.tsx';
import { OwnerMessages } from './components/modules/OwnerMessages.tsx';
import { OwnerHome } from './components/modules/OwnerHome.tsx';
import { OwnerSaasConsole, type ConsoleTab } from './components/modules/OwnerSaasConsole.tsx';
import type { ImportEntityType } from './utils/importExport.ts';

const LAST_WORKSPACE_KEY = 'mv_last_workspace';
function readLastWorkspace(): string {
  try {
    return window.localStorage.getItem(LAST_WORKSPACE_KEY) || '';
  } catch {
    return '';
  }
}
function saveLastWorkspace(id: string): void {
  try {
    window.localStorage.setItem(LAST_WORKSPACE_KEY, id);
  } catch {
    // Storage is blocked: the first workspace opens next time.
  }
}

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [localUser, setLocalUser] = useState<LocalSessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const authUser = localUser || firebaseUser;
  const [data, setData] = useState<BosBootstrapPayload | null>(null);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');
  const [activeModule, setActiveModule] = useState<NavModuleId>(() => (window.location.hash === '#open=messages' ? 'owner_messages' : 'owner_home'));
  const [talkTo, setTalkTo] = useState<string | null>(null);
  const [waitingCustomers, setWaitingCustomers] = useState(0);
  const [consoleTab, setConsoleTab] = useState<ConsoleTab>('tenants');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const saved = window.localStorage.getItem('mv_theme');
      return saved ? saved === 'dark' : true;
    } catch {
      return true;
    }
  });

  const [searchOpen, setSearchOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importEntity, setImportEntity] = useState<ImportEntityType>('clients');
  const [ragHubOpen, setRagHubOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [newWsOpen, setNewWsOpen] = useState(false);
  const [reviewApprovalId, setReviewApprovalId] = useState<string | null>(null);
  const [customerPreviewWsId, setCustomerPreviewWsId] = useState<string | null>(null);
  const [dbReady, setDbReady] = useState<boolean | null>(null);
  // The key sits after the # so it is never sent to a server or saved in its logs.
  const [inviteToken, setInviteToken] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('invite') || '');
  const [resetToken, setResetToken] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('reset') || '');
  const [liveRefreshTick, setLiveRefreshTick] = useState(0);
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' | 'info' } | null>(null);

  const notify = useCallback((msg: string, tone: 'success' | 'error' | 'info' = 'info') => {
    setToast({ msg, tone });
    window.setTimeout(() => setToast(null), 4000);
  }, []);

  // A button whose request failed without its own message still has to say so.
  useEffect(() => {
    const onFailed = (e: PromiseRejectionEvent) => {
      if (!(e.reason instanceof Error)) return;
      console.error(e.reason);
      e.preventDefault();
      notify(e.reason.message || 'That did not work. Try again.', 'error');
    };
    window.addEventListener('unhandledrejection', onFailed);
    return () => window.removeEventListener('unhandledrejection', onFailed);
  }, [notify]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem('mv_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage quota errors
    }
  }, [darkMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    // Wait for the reload check too, or a signed-in person would briefly see the sign-in form.
    const restored = restoreLocalSession();
    const markReady = () => void restored.then(() => setAuthReady(true));
    const readyTimer = window.setTimeout(markReady, 450);
    const unsubLocal = subscribeLocalSession((user) => {
      setLocalUser(user);
      if (user) setAuthReady(true);
      if (!user && !auth.currentUser) {
        setData(null);
        setActiveWorkspaceId('');
        setCustomerPreviewWsId(null);
      }
    });
    const unsubFb = onAuthStateChanged(auth, (user) => {
      window.clearTimeout(readyTimer);
      setFirebaseUser(user);
      markReady();
      if (!user && !getLocalSessionUser()) {
        setData(null);
        setActiveWorkspaceId('');
        setCustomerPreviewWsId(null);
      }
    });
    return () => {
      window.clearTimeout(readyTimer);
      unsubLocal();
      unsubFb();
    };
  }, []);

  const apiCall = useCallback(async (url: string, init: RequestInit = {}) => {
    const res = await authFetch(url, init);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(body?.error || `Request failed (${res.status})`);
    }
    return body;
  }, []);

  const loadBootstrap = useCallback(
    async (wsIdOverride?: string) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const wsParam = wsIdOverride ?? activeWorkspaceId;
        const url = wsParam
          ? `/api/bootstrap?workspaceId=${encodeURIComponent(wsParam)}`
          : '/api/bootstrap';
        const payload = (await apiCall(url)) as BosBootstrapPayload;
        setData(payload);
        setActiveWorkspaceId(payload.activeWorkspaceId);
        saveLastWorkspace(payload.activeWorkspaceId);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load workspace from PostgreSQL.');
      } finally {
        setLoading(false);
      }
    },
    [apiCall, activeWorkspaceId],
  );

  /** The same data without the loading state. If it fails, the page keeps what it has; the next change tries again. */
  const refreshInBackground = useCallback(
    async (workspaceId: string) => {
      try {
        setData((await apiCall(`/api/bootstrap?workspaceId=${encodeURIComponent(workspaceId)}`)) as BosBootstrapPayload);
      } catch (err) {
        console.error('Live refresh failed', err);
      }
    },
    [apiCall],
  );

  useEffect(() => {
    // An open invitation comes first: loading would give a new teammate a workspace of their own.
    if (authReady && authUser && !data && !inviteToken && !resetToken) {
      void loadBootstrap(readLastWorkspace());
    }
  }, [authReady, authUser, data, inviteToken, resetToken, loadBootstrap]);

  useEffect(() => {
    if (!authUser) return;
    let active = true;
    fetch('/api/ready')
      .then((r) => r.json().then((b) => ({ ok: r.ok, ready: Boolean(b?.ready) })))
      .then((res) => {
        if (active) setDbReady(res.ok && res.ready);
      })
      .catch(() => {
        if (active) setDbReady(false);
      });
    return () => {
      active = false;
    };
  }, [authUser, activeWorkspaceId]);

  // Live updates: what someone else, a job or a webhook changed appears without reloading the page.
  useEffect(() => {
    // A client approver has no live updates. The page loads again after every answer.
    if (!authUser || !activeWorkspaceId || data?.activeRole === 'client') return;
    return listenForChanges(activeWorkspaceId, () => {
      setLiveRefreshTick((t) => t + 1);
      void refreshInBackground(activeWorkspaceId);
    });
  }, [authUser, activeWorkspaceId, data?.activeRole, refreshInBackground]);

  const isStaff = Boolean(data) && (localUser?.role || data?.user.role || '').toLowerCase() !== 'customer';
  const loadWaiting = useCallback(() => {
    // A missing number is no reason to disturb. The page itself shows errors.
    if (isStaff) apiCall('/api/owner/messages/waiting').then((r: { waiting: number }) => setWaitingCustomers(r.waiting)).catch(() => undefined);
  }, [isStaff, apiCall]);
  useEveryMinute(loadWaiting);

  if (window.location.pathname.startsWith('/return/')) {
    return (
      <ErrorBoundary>
        <ReturnPage />
      </ErrorBoundary>
    );
  }

  // Public shareable customer lead-capture page (no authentication required)
  const publicLeadFormWsId =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('leadForm')?.trim() || ''
      : '';
  if (publicLeadFormWsId) {
    return (
      <ErrorBoundary>
        <PublicLeadFormPage workspaceId={publicLeadFormWsId} />
      </ErrorBoundary>
    );
  }

  // Public shareable client content approval board (no authentication required)
  const publicApprovalToken =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('approveBoard')?.trim() || ''
      : '';
  if (publicApprovalToken) {
    return (
      <ErrorBoundary>
        <PublicApprovalBoardPage token={publicApprovalToken} />
      </ErrorBoundary>
    );
  }

  const intakeToken = new URLSearchParams(window.location.search).get('intake')?.trim() || '';
  if (intakeToken) {
    return (
      <ErrorBoundary>
        <IntakePage token={intakeToken} />
      </ErrorBoundary>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-screen cockpit-bg flex items-center justify-center text-slate-300 text-sm">
        Loading…
      </div>
    );
  }

  if (resetToken) {
    return (
      <ErrorBoundary>
        <ResetPasswordPage
          token={resetToken}
          signedIn={Boolean(authUser)}
          onDone={() => {
            window.history.replaceState(null, '', '/');
            setData(null);
            setResetToken('');
          }}
        />
      </ErrorBoundary>
    );
  }

  if (inviteToken) {
    return (
      <ErrorBoundary>
        <InvitePage
          token={inviteToken}
          signedInEmail={authUser?.email ?? null}
          onDone={(wsId) => {
            window.history.replaceState(null, '', '/');
            if (wsId) saveLastWorkspace(wsId);
            setData(null);
            setInviteToken('');
          }}
        />
      </ErrorBoundary>
    );
  }

  if (!authUser) {
    return <AuthGate errorMessage={errorMsg} />;
  }

  if (!data) {
    return (
      <div className="min-h-screen cockpit-bg flex flex-col items-center justify-center gap-3 text-slate-200 p-6">
        <div className="text-sm font-semibold">
          {loading ? 'Loading your workspace…' : errorMsg || 'Workspace unavailable.'}
        </div>
        {!loading && errorMsg && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void loadBootstrap()}
              className="px-4 py-2 rounded-xl bg-orange-500 text-white text-xs font-semibold cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => void logOut()}
              className="px-4 py-2 rounded-xl border border-slate-700 text-xs text-slate-300 cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        )}
      </div>
    );
  }

  const isCustomerRole = (localUser?.role || data.user.role || '').toLowerCase() === 'customer';

  if (isCustomerRole && data.activeRole === 'client') {
    return (
      <ErrorBoundary>
        <ClientPortal
          key={data.activeWorkspaceId}
          workspaceId={data.activeWorkspaceId}
          workspaces={data.workspaces}
          brand={data.agencyBrand ?? null}
          userName={data.user.displayName}
          darkMode={darkMode}
          liveRefreshTick={liveRefreshTick}
          apiCall={apiCall}
          onSwitchWorkspace={(wsId) => void loadBootstrap(wsId)}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onSignOut={() => void logOut()}
        />
      </ErrorBoundary>
    );
  }

  if (isCustomerRole || customerPreviewWsId) {
    return (
      <ErrorBoundary>
        <CustomerPortal
          key={customerPreviewWsId || data.activeWorkspaceId}
          workspaceId={customerPreviewWsId || data.activeWorkspaceId}
          workspaces={isCustomerRole ? data.workspaces : []}
          onSwitchWorkspace={(wsId) => void loadBootstrap(wsId)}
          agencyBrand={isCustomerRole ? (data.agencyBrand ?? null) : null}
          onBrandChanged={() => void refreshInBackground(data.activeWorkspaceId)}
          user={data.user}
          apiCall={apiCall}
          notify={notify}
          darkMode={darkMode}
          liveRefreshTick={liveRefreshTick}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onSignOut={() => {
            setCustomerPreviewWsId(null);
            void logOut();
          }}
          onBackToOwner={isCustomerRole ? undefined : () => setCustomerPreviewWsId(null)}
        />
        {toast && (
          <div
            className={`fixed bottom-5 right-5 z-[60] rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-2xl ${
              toast.tone === 'error'
                ? 'border-rose-500/50 bg-rose-950/95 text-rose-200'
                : toast.tone === 'success'
                  ? 'border-emerald-500/50 bg-emerald-950/95 text-emerald-200'
                  : 'border-sky-500/50 bg-slate-900/95 text-sky-200'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </ErrorBoundary>
    );
  }

  const moduleProps = {
    data,
    onRefresh: () => loadBootstrap(activeWorkspaceId),
    onNavigate: setActiveModule,
    apiCall,
    notify,
    onOpenApproval: (id: string) => setReviewApprovalId(id),
    onOpenImport: (entity?: ImportEntityType) => {
      setImportEntity(entity ?? 'clients');
      setImportOpen(true);
    },
    onOpenKnowledgeRag: () => setRagHubOpen(true),
  };

  const openConsole = (tab: ConsoleTab) => {
    setConsoleTab(tab);
    setActiveModule('saas_console');
    window.scrollTo({ top: 0 });
  };

  const openMessages = (uid: string | null) => {
    setRagHubOpen(false);
    setTalkTo(uid);
    setActiveModule('owner_messages');
    window.scrollTo({ top: 0 });
  };

  const renderModule = () => {
    switch (activeModule) {
      case 'dashboard': return <DashboardModule {...moduleProps} />;
      case 'organization': return <OrganizationModule {...moduleProps} />;
      case 'workforce': return <WorkforceModule {...moduleProps} />;
      case 'departments': return <DepartmentsModule {...moduleProps} />;
      case 'tasks': return <TaskCenterModule {...moduleProps} />;
      case 'communication': return <CommunicationModule {...moduleProps} />;
      case 'crm': return <CrmModule {...moduleProps} />;
      case 'social': return <SocialMediaModule {...moduleProps} />;
      case 'content': return <ContentStudioModule {...moduleProps} />;
      case 'marketing': return <MarketingModule {...moduleProps} />;
      case 'sales': return <SalesModule {...moduleProps} />;
      case 'support': return <SupportModule {...moduleProps} />;
      case 'finance': return <FinanceModule {...moduleProps} />;
      case 'hr': return <HrModule {...moduleProps} />;
      case 'operations': return <OperationsModule {...moduleProps} />;
      case 'analytics': return <AnalyticsModule {...moduleProps} />;
      case 'automation': return <AutomationModule {...moduleProps} />;
      case 'settings': return <SettingsModule {...moduleProps} />;
      case 'owner_home':
        return (
          <OwnerHome
            apiCall={apiCall}
            notify={notify}
            name={data.user.displayName?.split(' ')[0] ?? ''}
            onLookInside={(wsId) => setCustomerPreviewWsId(wsId)}
            onOpenPlans={() => openConsole('tenants')}
            onOpenLaunchCheck={() => openConsole('system')}
            onOpenMessages={openMessages}
          />
        );
      case 'owner_messages':
        return <OwnerMessages key={talkTo} apiCall={apiCall} startWith={talkTo} onChanged={loadWaiting} />;
      case 'saas_console':
        return (
          <OwnerSaasConsole
            key={consoleTab}
            initialTab={consoleTab}
            {...moduleProps}
            onOpenCustomerPreview={(wsId) => setCustomerPreviewWsId(wsId)}
          />
        );
      default: return <DashboardModule {...moduleProps} />;
    }
  };

  const activeApproval = reviewApprovalId
    ? data.approvals.find((a) => a.id === reviewApprovalId) ?? null
    : null;

  return (
    <ErrorBoundary>
    <ShellLayout
      activeModule={activeModule}
      waitingCustomers={waitingCustomers}
      onOpenMessages={() => openMessages(null)}
      onSelectModule={(id) => {
        setRagHubOpen(false);
        setActiveModule(id);
      }}
      workspaces={data.workspaces}
      activeWorkspaceId={data.activeWorkspaceId}
      onSwitchWorkspace={(wsId) => void loadBootstrap(wsId)}
      onOpenNewWorkspace={() => setNewWsOpen(true)}
      user={data.user}
      onSignOut={() => void logOut()}
      darkMode={darkMode}
      onToggleTheme={() => setDarkMode((d) => !d)}
      aiConfigured={data.aiConfigured || (data.aiProviders || []).some((p) => p.status === 'active' || p.status === 'connected')}
      pendingApprovalsCount={data.approvals.filter((a) => a.status === 'pending').length}
      openTasksCount={data.tasks.filter((t) => t.status !== 'completed' && t.status !== 'cancelled').length}
      unreadMessagesCount={data.messages.filter((m) => !m.read).length}
      unreadNotificationsCount={data.notifications.filter((n) => !n.read).length}
      onOpenSearch={() => setSearchOpen(true)}
      onOpenCommand={() => setCommandOpen(true)}
      onOpenImport={() => {
        setImportEntity('clients');
        setImportOpen(true);
      }}
      onOpenKnowledgeRag={() => setRagHubOpen(true)}
      onOpenNotifications={() => setNotificationsOpen(true)}
      onOpenPendingApproval={() => {
        const firstPending = data.approvals.find((a) => a.status === 'pending');
        if (firstPending) setReviewApprovalId(firstPending.id);
        else setActiveModule('dashboard');
      }}
      onOpenSaasConsole={() => {
        setRagHubOpen(false);
        openConsole('tenants');
      }}
      onOpenCustomerStudio={() => setCustomerPreviewWsId(data.activeWorkspaceId)}
      dbReady={dbReady}
      onRefresh={() => void loadBootstrap(activeWorkspaceId)}
      refreshing={loading}
    >
      {ragHubOpen ? (
        <KnowledgeRagHub
          data={data}
          apiCall={apiCall}
          onRefresh={() => loadBootstrap(data.activeWorkspaceId)}
          notify={notify}
          onOpenImport={(entity) => {
            setImportEntity(entity ?? 'knowledge_items');
            setImportOpen(true);
          }}
          onClose={() => setRagHubOpen(false)}
        />
      ) : (
        <>
          {!activeModule.startsWith('owner_') && <ExampleNotice apiCall={apiCall} notify={notify} onRemoved={() => void loadBootstrap()} />}
          {renderModule()}
        </>
      )}

      {searchOpen && (
        <GlobalSearchModal
          workspaceId={data.activeWorkspaceId}
          apiCall={apiCall}
          onNavigate={(mod) => {
            setRagHubOpen(false);
            setActiveModule(mod);
          }}
          onClose={() => setSearchOpen(false)}
        />
      )}
      {commandOpen && (
        <AiCommandDrawer
          workspaceId={data.activeWorkspaceId}
          apiCall={apiCall}
          onRefresh={() => loadBootstrap(data.activeWorkspaceId)}
          onClose={() => setCommandOpen(false)}
        />
      )}
      {importOpen && (
        <DataImportModal
          data={data}
          initialEntity={importEntity}
          apiCall={apiCall}
          onRefresh={() => loadBootstrap(data.activeWorkspaceId)}
          notify={notify}
          onClose={() => setImportOpen(false)}
        />
      )}
      {notificationsOpen && (
        <NotificationsDrawer
          data={data}
          apiCall={apiCall}
          onRefresh={() => loadBootstrap(data.activeWorkspaceId)}
          notify={notify}
          onClose={() => setNotificationsOpen(false)}
        />
      )}
      {activeApproval && (
        <ApprovalReviewModal
          approval={activeApproval}
          workspaceId={data.activeWorkspaceId}
          apiCall={apiCall}
          onRefresh={() => loadBootstrap(data.activeWorkspaceId)}
          notify={notify}
          onClose={() => setReviewApprovalId(null)}
        />
      )}
      {newWsOpen && (
        <NewWorkspaceModal
          apiCall={apiCall}
          onCreated={async (wsId) => {
            notify('Customer SaaS workspace created.', 'success');
            await loadBootstrap(wsId);
          }}
          onClose={() => setNewWsOpen(false)}
        />
      )}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-[60] rounded-xl border px-4 py-2.5 text-xs font-semibold shadow-2xl ${
            toast.tone === 'error'
              ? 'border-rose-500/50 bg-rose-950/95 text-rose-200'
              : toast.tone === 'success'
                ? 'border-emerald-500/50 bg-emerald-950/95 text-emerald-200'
                : 'border-sky-500/50 bg-slate-900/95 text-sky-200'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </ShellLayout>
    </ErrorBoundary>
  );
}
