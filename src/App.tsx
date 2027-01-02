/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { api, setAuthToken, setUnauthorizedHandler } from './lib/api';
import type { AuthStatusResponse, BootstrapResponse, PageKey, ToastMessage } from './types/app';
import type { BankTransaction, User } from '../shared/types';
import { LandingPage } from './components/LandingPage';
import { AuthModal } from './components/AuthModal';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { MobileBottomNav } from './components/MobileBottomNav';
import { WizardGuide, getWizardStorageKey } from './components/WizardGuide';
import { TransactionDrawer } from './components/TransactionDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AdminEmailGate, requiresAdminEmail } from './components/AdminEmailGate';
import { OverviewPage } from './components/pages/OverviewPage';
import { TransactionsPage } from './components/pages/TransactionsPage';
import {
  DepositsPage,
  MyAccountsPage,
  RequestsPage,
  ResourcesPage,
  TaxesPage,
} from './components/pages/DepositsTaxesResourcesPages';
import { TransferQueuePage, TransfersPage } from './components/pages/TransfersPage';
import {
  AllianceBankPage,
  GrantsLoansPage,
  MemberAccountsPage,
  ReconciliationPage,
  ReportsPage,
} from './components/pages/AlliancePages';
import { SupportPage } from './components/pages/SupportPage';
import { DiscordIntegrationPage } from './components/pages/DiscordIntegrationPage';
import {
  AccountProfilePage,
  ActivityLogPage,
  AdminDashboardPage,
  BankingSettingsPage,
  BrandingPage,
  GameIntegrationPage,
  HashtagSettingsPage,
  MembersPage,
  RolesPage,
  SystemStatusPage,
  TaxSettingsPage,
} from './components/pages/AdminPages';

const PAGE_TITLES: Record<PageKey, string> = {
  landing: 'The Golden Bank',
  overview: 'Overview',
  my_accounts: 'My Accounts',
  transactions: 'Transactions',
  deposits: 'Deposits',
  taxes: 'Taxes',
  transfers: 'Withdraw Funds',
  grant_request: 'Grant Request',
  staff_transfers: 'Staff Transfers',
  resources: 'Resources',
  requests: 'Requests',
  grants_loans: 'Grants & Loans',
  alliance_bank: 'Alliance Bank',
  offshore_bank: 'Alliance Bank',
  support: 'Support',
  member_accounts: 'Member Accounts',
  transfer_queue: 'Transfer Queue',
  reconciliation: 'Reconciliation',
  reports: 'Reports',
  admin_dashboard: 'Admin Dashboard',
  members: 'Members & Admin Roles',
  roles: 'Roles & Permissions',
  banking_settings: 'Banking Settings',
  tax_settings: 'Tax Settings',
  hashtag_settings: 'Hashtag Settings',
  discord_integration: 'Discord Integration',
  game_integration: 'Game Integration',
  activity_log: 'Activity Log',
  branding: 'Branding',
  system_status: 'System Status',
  profile: 'Profile',
  linked_nation: 'Linked Nation',
  discord_account: 'Discord Account',
  preferences: 'Preferences',
  notification_settings: 'Notification Settings',
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [sessionActive, setSessionActive] = useState(false);
  const [adminEmailConfirmed, setAdminEmailConfirmed] = useState(false);
  const [hasAdminEmail, setHasAdminEmail] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const lastAutoRefreshRef = useRef<number>(Date.now());
  const [data, setData] = useState<BootstrapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activePage, setActivePage] = useState<PageKey>('landing');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return localStorage.getItem('orbis_theme') === 'light' ? 'light' : 'dark';
  });

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedTx, setSelectedTx] = useState<BankTransaction | null>(null);
  const [tagFilterForTx, setTagFilterForTx] = useState<string>('');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [syncing, setSyncing] = useState(false);

  const notify = useCallback((type: ToastMessage['type'], title: string, description?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, title, description }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadPublicStatus = useCallback(async () => {
    try {
      const st = await api.authStatus();
      setAuthStatus(st);
    } catch {
      // ignore transient boot error
    }
  }, []);

  const restoreSession = useCallback(async () => {
    try {
      const [statusResult, sessionResult] = await Promise.allSettled([
        api.authStatus(),
        api.authSession(),
      ]);
      if (statusResult.status === 'fulfilled') {
        setAuthStatus(statusResult.value);
      }
      if (
        sessionResult.status === 'fulfilled' &&
        sessionResult.value.authenticated &&
        sessionResult.value.user
      ) {
        const payload = await api.bootstrap();
        setAuthUser(sessionResult.value.user);
        setAdminEmailConfirmed(sessionResult.value.adminEmailConfirmed !== false);
        setHasAdminEmail(Boolean(sessionResult.value.hasAdminEmail || sessionResult.value.user.adminEmail?.trim()));
        setSessionActive(true);
        setData(payload);
        setActivePage('overview');
        lastAutoRefreshRef.current = Date.now();
      } else {
        setAuthToken(null);
        setSessionActive(false);
        setAdminEmailConfirmed(false);
        setHasAdminEmail(false);
        setAuthUser(null);
        setData(null);
      }
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401 || status === 403) {
        setAuthToken(null);
        setSessionActive(false);
        setAdminEmailConfirmed(false);
        setAuthUser(null);
        setData(null);
        setActivePage('landing');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const payload = await api.bootstrap();
      setData(payload);
      const updatedMe = payload.store.users.find((u) => u.id === authUser?.id);
      if (updatedMe) setAuthUser(updatedMe);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        setAuthToken(null);
        setSessionActive(false);
        setAdminEmailConfirmed(false);
        setAuthUser(null);
        setData(null);
        setActivePage('landing');
        return;
      }
      notify('error', 'Refresh failed', err instanceof Error ? err.message : 'Unable to reach banking server');
    }
  }, [authUser?.id, notify]);

  useEffect(() => {
    // Clear any legacy localStorage session key from older versions
    localStorage.removeItem('orbis_user_id');
    restoreSession();
  }, [restoreSession]);

  useEffect(() => {
    setUnauthorizedHandler((message) => {
      setAuthToken(null);
      setSessionActive(false);
      setAdminEmailConfirmed(false);
      setAuthUser(null);
      setData(null);
      setSelectedTx(null);
      setActivePage('landing');
      setAuthModalOpen(true);
      notify('error', 'Session expired', message);
    });
    return () => setUnauthorizedHandler(null);
  }, [notify]);

  useEffect(() => {
    const AUTO_REFRESH_MS = 5 * 60 * 1000;
    const runQuietRefresh = () => {
      lastAutoRefreshRef.current = Date.now();
      if (sessionActive && authUser?.id) {
        void api
          .bootstrap()
          .then((payload) => {
            setData(payload);
            const updatedMe = payload.store.users.find((u) => u.id === authUser.id);
            if (updatedMe) setAuthUser(updatedMe);
          })
          .catch(() => {
            // Quiet background refresh; 401 is handled globally by unauthorizedHandler
          });
      } else {
        void loadPublicStatus();
      }
    };
    const timer = setInterval(runQuietRefresh, AUTO_REFRESH_MS);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastAutoRefreshRef.current >= AUTO_REFRESH_MS) {
        runQuietRefresh();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [sessionActive, authUser?.id, loadPublicStatus]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('orbis_theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!data) return;
    document.documentElement.style.setProperty('--brand-primary', data.store.branding.primaryColor);
    document.documentElement.style.setProperty('--brand-secondary', data.store.branding.secondaryColor);
  }, [data]);

  const handleAuthenticated = async (
    token: string,
    user: User,
    emailConfirmed?: boolean,
    emailExists?: boolean
  ) => {
    setAuthToken(token);
    setSessionActive(true);
    setAdminEmailConfirmed(emailConfirmed !== false);
    setHasAdminEmail(Boolean(emailExists || user.adminEmail?.trim()));
    setAuthUser(user);
    const payload = await api.bootstrap();
    setData(payload);
    setActivePage('overview');
    lastAutoRefreshRef.current = Date.now();
    const seen = localStorage.getItem(getWizardStorageKey(user));
    if (!seen) {
      setWizardOpen(true);
    }
  };

  const handleSignOut = async () => {
    await api.authLogout().catch(() => {});
    setAuthToken(null);
    setSessionActive(false);
    setAdminEmailConfirmed(false);
    setHasAdminEmail(false);
    setAuthUser(null);
    setData(null);
    setSelectedTx(null);
    setActivePage('landing');
    loadPublicStatus();
  };

  const handleFilterByTag = (tag: string) => {
    setTagFilterForTx(tag);
    setSelectedTx(null);
    setActivePage('transactions');
  };

  const handleMarkNotificationsRead = async () => {
    if (!authUser) return;
    await api.markNotificationsRead(authUser.id);
    await refresh();
  };

  const handleResetDemo = async () => {
    await api.resetDemo();
    await refresh();
    notify('info', 'Local cache cleared', 'Cached sync records were cleared. Re-sync from Politics & War when ready.');
  };

  const handleSyncNow = async () => {
    if (!authUser) return;
    setSyncing(true);
    try {
      const res = (await api.runSync(authUser.id, 'all')) as {
        job: { status: string; note: string };
      };
      await refresh();
      if (res.job.status === 'completed') {
        notify('success', 'Live sync completed', res.job.note);
      } else {
        notify('error', 'Sync not completed', res.job.note);
      }
    } catch (err) {
      notify('error', 'Sync failed', err instanceof Error ? err.message : 'Unable to sync');
    } finally {
      setSyncing(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-2 border-[#D4A017] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-[#6B5F4B] dark:text-[#B0A38A]">Loading The Golden Bank...</p>
        </div>
      </div>
    );
  }

  const activeUser = data && sessionActive && authUser
    ? data.store.users.find((u) => u.id === authUser.id) ?? authUser
    : null;

  if (!activeUser || !data || activePage === 'landing') {
    return (
      <ErrorBoundary>
        <LandingPage
          status={authStatus}
          onSignIn={() => setAuthModalOpen(true)}
          theme={theme}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        />
        <AuthModal
          open={authModalOpen}
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={handleAuthenticated}
          notify={notify}
          bankName={authStatus?.bankName || 'The Golden Bank'}
          serverApiKeyConfigured={Boolean(authStatus?.serverApiKeyConfigured)}
        />
        {/* Toasts */}
        <div className="fixed bottom-4 right-4 z-[60] space-y-2 max-w-sm w-full pointer-events-none no-print">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="toast-enter pointer-events-auto bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-xl shadow-xl p-3.5 flex items-start gap-2.5 text-xs"
            >
              {t.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#16805D] dark:text-emerald-400 shrink-0 mt-0.5" />}
              {t.type === 'error' && <XCircle className="w-4 h-4 text-[#C43E4B] dark:text-rose-400 shrink-0 mt-0.5" />}
              {t.type === 'info' && <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />}
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-[#1C160C] dark:text-white">{t.title}</p>
                {t.description && <p className="text-[#6B5F4B] dark:text-[#B0A38A] mt-0.5">{t.description}</p>}
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                aria-label="Dismiss notification"
                className="text-[#6B5F4B] hover:text-[#1C160C] dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </ErrorBoundary>
    );
  }

  const renderPage = () => {
    switch (activePage) {
      case 'overview':
        return (
          <OverviewPage
            data={data}
            user={activeUser}
            onNavigate={setActivePage}
            onSelectTransaction={setSelectedTx}
            onFilterByTag={handleFilterByTag}
            onSyncNow={handleSyncNow}
            onOpenGuide={() => setWizardOpen(true)}
            syncing={syncing}
          />
        );
      case 'my_accounts':
        return <MyAccountsPage data={data} user={activeUser} onNavigate={setActivePage} />;
      case 'transactions':
        return (
          <TransactionsPage
            store={data.store}
            user={activeUser}
            initialTag={tagFilterForTx}
            onClearInitialTag={() => setTagFilterForTx('')}
            onSelectTransaction={setSelectedTx}
          />
        );
      case 'deposits':
        return (
          <DepositsPage
            store={data.store}
            user={activeUser}
            onSelectTransaction={setSelectedTx}
            onFilterByTag={handleFilterByTag}
            onNavigate={setActivePage}
          />
        );
      case 'taxes':
        return <TaxesPage store={data.store} user={activeUser} onFilterByTag={handleFilterByTag} />;
      case 'resources':
        return <ResourcesPage data={data} user={activeUser} />;
      case 'requests':
        return <RequestsPage store={data.store} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'transfers':
        return <TransfersPage mode="withdrawal" data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'grant_request':
        return <TransfersPage mode="grant_request" data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'staff_transfers':
        return <TransfersPage mode="staff" data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'grants_loans':
        return <GrantsLoansPage data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'alliance_bank':
      case 'offshore_bank':
        return <AllianceBankPage data={data} />;
      case 'support':
        return <SupportPage data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'member_accounts':
        return <MemberAccountsPage data={data} />;
      case 'transfer_queue':
        return <TransferQueuePage data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'reconciliation':
        return <ReconciliationPage data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'reports':
        return <ReportsPage data={data} />;
      case 'admin_dashboard':
        return <AdminDashboardPage data={data} onNavigate={setActivePage} />;
      case 'members':
        return <MembersPage data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'roles':
        return <RolesPage data={data} />;
      case 'banking_settings':
        return <BankingSettingsPage data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'tax_settings':
        return <TaxSettingsPage data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'hashtag_settings':
        return <HashtagSettingsPage data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'discord_integration':
        return <DiscordIntegrationPage data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'game_integration':
        return (
          <GameIntegrationPage
            data={data}
            user={activeUser}
            onRefresh={refresh}
            notify={notify}
            onNavigate={setActivePage}
          />
        );
      case 'activity_log':
        return <ActivityLogPage data={data} />;
      case 'branding':
        return <BrandingPage data={data} user={activeUser} onRefresh={refresh} notify={notify} />;
      case 'system_status':
        return <SystemStatusPage data={data} onResetDemo={handleResetDemo} notify={notify} />;
      default:
        return (
          <AccountProfilePage
            data={data}
            user={activeUser}
            section={activePage}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            onRefresh={refresh}
            notify={notify}
          />
        );
    }
  };

  return (
    <ErrorBoundary>
      <div className="min-h-screen flex bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-[#F5EFE1] transition-colors duration-200">
        <Sidebar
          store={data.store}
          user={activeUser}
          activePage={activePage}
          onNavigate={(p) => {
            if (p !== 'transactions') setTagFilterForTx('');
            setActivePage(p);
          }}
          onOpenGuide={() => setWizardOpen(true)}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />

        <div className="flex-1 min-w-0 flex flex-col">
          <TopBar
            store={data.store}
            user={activeUser}
            pageTitle={PAGE_TITLES[activePage]}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
            onNavigate={setActivePage}
            onSelectTransaction={setSelectedTx}
            onSwitchUser={() => setAuthModalOpen(true)}
            onSignOut={handleSignOut}
            onMarkNotificationsRead={handleMarkNotificationsRead}
          />

          <main className="flex-1 min-w-0 overflow-x-clip p-3.5 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-[1400px] w-full mx-auto">
            <div key={activePage} className="page-enter">
              {renderPage()}
            </div>
          </main>
        </div>

      <MobileBottomNav
        store={data.store}
        user={activeUser}
        activePage={activePage}
        onNavigate={(p) => {
          if (p !== 'transactions') setTagFilterForTx('');
          setActivePage(p);
        }}
        onOpenMenu={() => setMobileMenuOpen(true)}
      />

      <WizardGuide
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        user={activeUser}
        allianceId={data.store.alliance.gameAllianceId}
        allianceName={data.store.alliance.name}
        bankName={data.store.branding.bankName}
        onNavigate={(p) => {
          if (p !== 'transactions') setTagFilterForTx('');
          setActivePage(p);
        }}
      />

      <TransactionDrawer
        transaction={selectedTx}
        tagDefs={data.store.tags}
        onClose={() => setSelectedTx(null)}
        onTagClick={handleFilterByTag}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
        notify={notify}
        bankName={data.store.branding.bankName}
        serverApiKeyConfigured={data.derived.pnwStatus.apiKeyConfigured}
      />

      {requiresAdminEmail(activeUser, adminEmailConfirmed) && (
        <AdminEmailGate
          user={activeUser}
          hasRegisteredEmail={hasAdminEmail || Boolean(activeUser.adminEmail?.trim())}
          onConfirmed={async (updatedUser, token) => {
            if (token) setAuthToken(token);
            setAdminEmailConfirmed(true);
            setHasAdminEmail(Boolean(updatedUser.adminEmail?.trim()));
            setAuthUser(updatedUser);
            await refresh();
          }}
          onSignOut={handleSignOut}
          notify={notify}
        />
      )}

        {/* Toasts */}
        <div className="fixed bottom-20 lg:bottom-4 left-4 right-4 sm:left-auto sm:right-4 z-[60] space-y-2 sm:max-w-sm pointer-events-none no-print">
          {toasts.map((t) => (
            <div
              key={t.id}
              className="toast-enter pointer-events-auto bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-xl shadow-xl p-3.5 flex items-start gap-2.5 text-xs"
            >
              {t.type === 'success' && <CheckCircle2 className="w-4 h-4 text-[#16805D] dark:text-emerald-400 shrink-0 mt-0.5" />}
              {t.type === 'error' && <XCircle className="w-4 h-4 text-[#C43E4B] dark:text-rose-400 shrink-0 mt-0.5" />}
              {t.type === 'info' && <Info className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />}
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-[#1C160C] dark:text-white">{t.title}</p>
                {t.description && <p className="text-[#6B5F4B] dark:text-[#B0A38A] mt-0.5">{t.description}</p>}
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                aria-label="Dismiss notification"
                className="text-[#6B5F4B] hover:text-[#1C160C] dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </ErrorBoundary>
  );
}
