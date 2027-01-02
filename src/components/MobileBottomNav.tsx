import React from 'react';
import {
  ArrowDownLeft,
  ArrowRightLeft,
  Building2,
  ClipboardList,
  Home,
  Menu,
  Receipt,
  Send,
  Users,
} from 'lucide-react';
import { hasCapability } from '../../shared/banking';
import type { BankStore, User } from '../../shared/types';
import type { PageKey } from '../types/app';

interface BottomTab {
  key: PageKey | '__menu__';
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

export function MobileBottomNav({
  store,
  user,
  activePage,
  onNavigate,
  onOpenMenu,
}: {
  store: BankStore;
  user: User;
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  onOpenMenu: () => void;
}) {
  const canApprove = hasCapability(store, user.role, 'approve_transfer_standard');
  const canPrepareTransfers = hasCapability(store, user.role, 'prepare_transfer');
  const canManageMembers = hasCapability(store, user.role, 'manage_members');
  const canViewAlliance = hasCapability(store, user.role, 'view_alliance_bank');
  const isStaff = canPrepareTransfers || canApprove || canManageMembers || canViewAlliance;

  const pendingQueueCount = store.transferRequests.filter(
    (r) => r.status === 'pending_approval' || r.status === 'approved' || r.status === 'needs_review'
  ).length;

  const tabs: BottomTab[] = isStaff
    ? [
        { key: 'overview', label: 'Home', icon: Home },
        {
          key: canApprove ? 'transfer_queue' : canPrepareTransfers ? 'staff_transfers' : 'transfers',
          label: canApprove ? 'Queue' : canPrepareTransfers ? 'Transfer' : 'Withdraw',
          icon: canApprove ? ClipboardList : canPrepareTransfers ? Send : ArrowRightLeft,
          badge: canApprove && pendingQueueCount > 0 ? pendingQueueCount : undefined,
        },
        {
          key: canManageMembers ? 'members' : 'member_accounts',
          label: 'Members',
          icon: Users,
        },
        {
          key: 'alliance_bank',
          label: 'Bank',
          icon: Building2,
        },
        { key: '__menu__', label: 'Menu', icon: Menu },
      ]
    : [
        { key: 'overview', label: 'Home', icon: Home },
        { key: 'transfers', label: 'Withdraw', icon: ArrowRightLeft },
        { key: 'deposits', label: 'Deposits', icon: ArrowDownLeft },
        { key: 'taxes', label: 'Taxes', icon: Receipt },
        { key: '__menu__', label: 'Menu', icon: Menu },
      ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#15120C]/95 backdrop-blur border-t border-[#E6DEC9] dark:border-[#352C1D] pb-[env(safe-area-inset-bottom)] no-print"
    >
      <div className="h-14 grid grid-cols-5 items-stretch px-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isMenu = tab.key === '__menu__';
          const active = !isMenu && activePage === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => (isMenu ? onOpenMenu() : onNavigate(tab.key as PageKey))}
              aria-current={active ? 'page' : undefined}
              className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-[10px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-[#9A6B0A] dark:text-[#E5BE4E]'
                  : 'text-[#6B5F4B] dark:text-[#B0A38A] active:bg-[#FAF7F0] dark:active:bg-[#201B12]'
              }`}
            >
              {active && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-0.5 rounded-full bg-[#9A6B0A] dark:bg-[#E5BE4E]" aria-hidden="true" />
              )}
              <span className="relative">
                <Icon className="w-5 h-5" />
                {tab.badge !== undefined && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                    {tab.badge > 9 ? '9+' : tab.badge}
                  </span>
                )}
              </span>
              <span className="leading-none truncate max-w-full">{tab.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
