import React from 'react';
import {
  Activity,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRightLeft,
  BarChart3,
  BookOpen,
  Building2,
  ClipboardList,
  Coins,
  Compass,
  Database,
  FileText,
  Gift,
  Hash,
  Home,
  LayoutDashboard,
  LifeBuoy,
  MessageSquare,
  Palette,
  Receipt,
  Scale,
  Server,
  Settings,
  ShieldCheck,
  Send,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { hasCapability } from '../../shared/banking';
import type { BankStore, User } from '../../shared/types';
import type { PageKey } from '../types/app';
import { BrandLogo } from './ui/Primitives';

interface NavEntry {
  key: PageKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: boolean;
  badge?: number;
}

export function Sidebar({
  store,
  user,
  activePage,
  onNavigate,
  onOpenGuide,
  mobileOpen,
  onCloseMobile,
}: {
  store: BankStore;
  user: User;
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  onOpenGuide?: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}) {
  const canViewAlliance = hasCapability(store, user.role, 'view_alliance_bank');
  const canApprove = hasCapability(store, user.role, 'approve_transfer_standard');
  const canReconcile = hasCapability(store, user.role, 'reconcile_records');
  const canReports = hasCapability(store, user.role, 'view_reports');
  const canSupportStaff = hasCapability(store, user.role, 'manage_support');
  const canAdmin =
    hasCapability(store, user.role, 'manage_settings') ||
    hasCapability(store, user.role, 'manage_members') ||
    hasCapability(store, user.role, 'manage_integrations');

  const pendingQueueCount = store.transferRequests.filter(
    (r) => r.status === 'pending_approval' || r.status === 'approved' || r.status === 'needs_review'
  ).length;
  const unresolvedReconCount = store.reconciliationItems.filter((i) => i.status === 'unresolved').length;
  const openSupportCount = (store.supportTickets ?? []).filter((t) => t.status !== 'resolved').length;

  const isOwner = user.gameNationId === 640402 || user.id === 'usr-operator';
  const sideLabel = isOwner
    ? 'Owner · #640402'
    : user.role === 'administrator'
    ? 'Admin'
    : user.role === 'offshore_holder'
    ? 'Bank Holder'
    : ['leader', 'econ', 'senior_banker', 'banker', 'auditor'].includes(user.role)
    ? 'Alliance Gov'
    : 'Member Portal';

  const mainItems: NavEntry[] = [
    { key: 'overview', label: 'Overview', icon: Home, visible: true },
    { key: 'my_accounts', label: 'My Accounts', icon: Wallet, visible: true },
    { key: 'transactions', label: 'Transactions', icon: ArrowLeftRight, visible: true },
    { key: 'deposits', label: 'Deposits', icon: ArrowDownLeft, visible: true },
    { key: 'taxes', label: 'Taxes', icon: Receipt, visible: true },
    { key: 'transfers', label: 'Withdraw Funds', icon: ArrowRightLeft, visible: hasCapability(store, user.role, 'request_withdrawal') },
    { key: 'grant_request', label: 'Grant Request', icon: Gift, visible: hasCapability(store, user.role, 'request_withdrawal') && !hasCapability(store, user.role, 'prepare_transfer') },
    { key: 'resources', label: 'Resources', icon: Coins, visible: true },
    { key: 'requests', label: 'Requests', icon: ClipboardList, visible: true },
    {
      key: 'support',
      label: canSupportStaff ? 'Support Inbox' : 'Support',
      icon: LifeBuoy,
      visible: true,
      badge: canSupportStaff && openSupportCount > 0 ? openSupportCount : undefined,
    },
    {
      key: 'grants_loans',
      label: 'Grants & Loans',
      icon: BookOpen,
      visible: store.policies.grantsEnabled || store.policies.loansEnabled,
    },
  ];

  const allianceItems: NavEntry[] = (
    [
      { key: 'alliance_bank', label: 'Alliance Bank', icon: Building2, visible: canViewAlliance },
      { key: 'staff_transfers', label: 'Staff Transfers', icon: Send, visible: hasCapability(store, user.role, 'prepare_transfer') },
      { key: 'member_accounts', label: 'Member Accounts', icon: Users, visible: hasCapability(store, user.role, 'view_member_accounts') },
      {
        key: 'transfer_queue',
        label: 'Transfer Queue',
        icon: ClipboardList,
        visible: canApprove,
        badge: pendingQueueCount > 0 ? pendingQueueCount : undefined,
      },
      {
        key: 'reconciliation',
        label: 'Reconciliation',
        icon: Scale,
        visible: canReconcile,
        badge: unresolvedReconCount > 0 ? unresolvedReconCount : undefined,
      },
      { key: 'reports', label: 'Reports', icon: BarChart3, visible: canReports },
    ] satisfies NavEntry[]
  ).filter((i) => i.visible);

  const adminItems: NavEntry[] = (
    [
      { key: 'admin_dashboard', label: 'Admin Dashboard', icon: LayoutDashboard, visible: canAdmin },
      { key: 'members', label: 'Members', icon: Users, visible: hasCapability(store, user.role, 'manage_members') },
      { key: 'roles', label: 'Roles & Permissions', icon: ShieldCheck, visible: hasCapability(store, user.role, 'manage_roles') },
      { key: 'banking_settings', label: 'Banking Settings', icon: Settings, visible: hasCapability(store, user.role, 'manage_settings') },
      { key: 'tax_settings', label: 'Tax Settings', icon: Receipt, visible: hasCapability(store, user.role, 'manage_settings') },
      { key: 'hashtag_settings', label: 'Hashtag Settings', icon: Hash, visible: hasCapability(store, user.role, 'manage_tags') },
      { key: 'discord_integration', label: 'Discord Integration', icon: MessageSquare, visible: canAdmin },
      { key: 'game_integration', label: 'Game Integration', icon: Database, visible: canAdmin || canReconcile },
      { key: 'activity_log', label: 'Activity Log', icon: Activity, visible: canAdmin || canReports },
      { key: 'branding', label: 'Branding', icon: Palette, visible: hasCapability(store, user.role, 'manage_settings') },
      { key: 'system_status', label: 'System Status', icon: Server, visible: canAdmin },
    ] satisfies NavEntry[]
  ).filter((i) => i.visible);

  const renderGroup = (title: string, items: NavEntry[]) => {
    if (items.length === 0) return null;
    return (
      <div className="mb-5">
        <p className="px-3 mb-1.5 text-[11px] font-semibold tracking-wide text-[#6B5F4B] dark:text-[#B0A38A]">
          {title}
        </p>
        <div className="space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  onNavigate(item.key);
                  onCloseMobile();
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-[13px] font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer active:scale-[0.99] ${
                  active
                    ? 'nav-item-active font-semibold'
                    : 'text-[#1C160C]/80 dark:text-[#F5EFE1]/80 hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] hover:text-[#21190B] dark:hover:text-[#F5EFE1]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white dark:text-[#161005]' : 'text-[#6B5F4B] dark:text-[#B0A38A]'}`} />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded-full ${
                      active
                        ? 'bg-white/25 text-white dark:bg-[#161005]/20 dark:text-[#161005]'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const sidebarContent = (
    <div className="h-full flex flex-col bg-white dark:bg-[#15120C] border-r border-[#E6DEC9] dark:border-[#352C1D]">
      <div className="h-16 px-4 flex items-center justify-between gap-2 border-b border-[#E6DEC9] dark:border-[#352C1D] shrink-0">
        <button
          type="button"
          onClick={() => {
            onNavigate('overview');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 min-w-0 cursor-pointer"
        >
          <BrandLogo
            abbreviation={store.branding.logoText}
            primaryColor={store.branding.primaryColor}
            secondaryColor={store.branding.secondaryColor}
            size="sm"
          />
          <div className="text-left min-w-0">
            <p className="text-sm font-display font-bold text-[#21190B] dark:text-white truncate">
              {store.branding.bankName}
            </p>
            <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A] truncate">
              {store.branding.allianceName}
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 rounded-lg text-[#6B5F4B] hover:bg-slate-100 dark:hover:bg-[#201B12]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Primary navigation">
        {renderGroup('Member Banking', mainItems)}
        {renderGroup('Alliance & Offshore', allianceItems)}
        {renderGroup('Admin & Cloud DB', adminItems)}
      </nav>

      <div className="p-3 border-t border-[#E6DEC9] dark:border-[#352C1D] space-y-2 text-[11px] text-[#6B5F4B] dark:text-[#B0A38A]">
        {onOpenGuide && (
          <button
            type="button"
            onClick={() => {
              onOpenGuide();
              onCloseMobile();
            }}
            className="w-full min-h-[40px] sm:min-h-[34px] flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] text-[#1C160C] dark:text-white hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] text-xs font-medium cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5 text-[#9A6B0A] dark:text-[#E5BE4E]" />
            <span>Setup &amp; Banking Guide</span>
          </button>
        )}
        <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[#FAF7F0] dark:bg-[#201B12]">
          <span className="inline-flex items-center gap-1.5 truncate">
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate font-medium text-[#1C160C] dark:text-white">{sideLabel}</span>
          </span>
          {!isOwner && (
            <span className="font-mono shrink-0 ml-2">
              {user.gameNationId ? `#${user.gameNationId}` : '—'}
            </span>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0 no-print">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="modal-backdrop-enter fixed inset-0 bg-[#090704]/75 backdrop-blur-[1px]" onClick={onCloseMobile} />
          <div className="modal-panel-enter relative w-72 max-w-[85vw] h-full z-10">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
