import React, { useMemo, useState } from 'react';
import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  Moon,
  Search,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import type { BankStore, BankTransaction, User } from '../../shared/types';
import type { PageKey } from '../types/app';
import { formatMoney } from '../../shared/resources';

export function TopBar({
  store,
  user,
  pageTitle,
  theme,
  onToggleTheme,
  onOpenMobileMenu,
  onNavigate,
  onSelectTransaction,
  onSwitchUser,
  onSignOut,
  onMarkNotificationsRead,
}: {
  store: BankStore;
  user: User;
  pageTitle: string;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (page: PageKey) => void;
  onSelectTransaction: (tx: BankTransaction) => void;
  onSwitchUser: () => void;
  onSignOut: () => void;
  onMarkNotificationsRead: () => void;
}) {
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const userNotifs = store.notifications.filter((n) => n.userId === user.id);
  const unreadCount = userNotifs.filter((n) => !n.read).length;

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const nations = store.nations
      .filter((n) => n.name.toLowerCase().includes(q) || String(n.gameNationId).includes(q))
      .slice(0, 4);
    const txs = store.transactions
      .filter(
        (t) =>
          t.transactionRef.toLowerCase().includes(q) ||
          t.senderName.toLowerCase().includes(q) ||
          t.receiverName.toLowerCase().includes(q) ||
          t.autoTags.some((tag) => tag.includes(q.replace(/^#/, ''))) ||
          t.customTags.some((tag) => tag.includes(q.replace(/^#/, '')))
      )
      .slice(0, 4);
    const requests = store.transferRequests
      .filter((r) => r.requestRef.toLowerCase().includes(q) || r.recipientName.toLowerCase().includes(q))
      .slice(0, 3);
    return { nations, txs, requests };
  }, [query, store]);

  return (
    <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 dark:bg-[#15120C]/95 backdrop-blur border-b border-[#E6DEC9] dark:border-[#352C1D] px-3 sm:px-4 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 no-print">
      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden min-w-[44px] min-h-[44px] -ml-1.5 flex items-center justify-center rounded-lg text-[#6B5F4B] hover:bg-slate-100 dark:hover:bg-[#201B12] cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A] hidden sm:block truncate">
            {store.branding.bankName} · {store.branding.allianceName}
          </p>
          <h1 className="text-base sm:text-lg font-display font-semibold text-[#21190B] dark:text-white truncate leading-tight">
            {pageTitle}
          </h1>
        </div>
      </div>

      {/* Global Search */}
      <div className="hidden md:block relative flex-1 max-w-sm">
        <label htmlFor="global-search" className="sr-only">
          Search nations, transactions, tags, or requests
        </label>
        <Search className="w-4 h-4 text-[#6B5F4B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          id="global-search"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setSearchFocused(true)}
          onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
          placeholder="Search nations, TX ID, #tags..."
          className="w-full pl-9 pr-3 py-1.5 text-sm rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9A6B0A]"
        />
        {searchFocused && searchResults && (
          <div className="absolute left-0 right-0 mt-1.5 bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-xl shadow-xl p-2 z-50 text-xs max-h-80 overflow-y-auto">
            {searchResults.nations.length === 0 && searchResults.txs.length === 0 && searchResults.requests.length === 0 ? (
              <p className="p-3 text-center text-[#6B5F4B]">No matches found</p>
            ) : (
              <>
                {searchResults.nations.length > 0 && (
                  <div className="mb-2">
                    <p className="px-2 py-1 text-[10px] font-semibold text-[#6B5F4B]">Nations</p>
                    {searchResults.nations.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          onNavigate('member_accounts');
                          setQuery('');
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] flex justify-between cursor-pointer"
                      >
                        <span className="font-medium text-[#1C160C] dark:text-white">{n.name}</span>
                        <span className="font-mono text-[#6B5F4B]">#{n.gameNationId}</span>
                      </button>
                    ))}
                  </div>
                )}
                {searchResults.txs.length > 0 && (
                  <div className="mb-2">
                    <p className="px-2 py-1 text-[10px] font-semibold text-[#6B5F4B]">Transactions</p>
                    {searchResults.txs.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onSelectTransaction(t);
                          setQuery('');
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] flex justify-between gap-2 cursor-pointer"
                      >
                        <span className="truncate text-[#1C160C] dark:text-white">{t.transactionRef} · {t.senderName}</span>
                        <span className="font-mono text-[#9A6B0A] shrink-0">
                          {t.amounts.money ? formatMoney(t.amounts.money, false) : t.category}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {searchResults.requests.length > 0 && (
                  <div>
                    <p className="px-2 py-1 text-[10px] font-semibold text-[#6B5F4B]">Transfer Requests</p>
                    {searchResults.requests.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          onNavigate('requests');
                          setQuery('');
                        }}
                        className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] flex justify-between cursor-pointer"
                      >
                        <span className="font-medium text-[#1C160C] dark:text-white">{r.requestRef} · {r.recipientName}</span>
                        <span className="text-[#6B5F4B]">{r.status.replace('_', ' ')}</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Right actions */}
      <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 rounded-lg text-[#6B5F4B] hover:text-[#21190B] dark:hover:text-white hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] transition-colors cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {/* Notifications */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setNotifOpen((v) => !v);
              setMenuOpen(false);
            }}
            aria-label="Open notifications"
            className="relative min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-2 rounded-lg text-[#6B5F4B] hover:text-[#21190B] dark:hover:text-white hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] transition-colors cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 sm:top-1 sm:right-1 w-4 h-4 text-[9px] font-mono font-bold rounded-full bg-[#C43E4B] text-white flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-xl shadow-xl z-50 overflow-hidden">
              <div className="px-4 py-3 border-b border-[#E6DEC9] dark:border-[#352C1D] flex items-center justify-between">
                <span className="text-xs font-semibold text-[#1C160C] dark:text-white">Notifications</span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onMarkNotificationsRead();
                      setNotifOpen(false);
                    }}
                    className="text-[11px] text-[#9A6B0A] dark:text-[#E5BE4E] hover:underline cursor-pointer"
                  >
                    Mark all read
                  </button>
                )}
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[#E6DEC9] dark:divide-[#352C1D]">
                {userNotifs.length === 0 ? (
                  <p className="p-4 text-xs text-center text-[#6B5F4B]">All caught up.</p>
                ) : (
                  userNotifs.slice(0, 8).map((n) => (
                    <div
                      key={n.id}
                      className={`p-3.5 text-xs ${n.read ? 'opacity-70' : 'bg-[#FAF2DC]/60 dark:bg-[#2A200C]/50'}`}
                    >
                      <p className="font-semibold text-[#1C160C] dark:text-white">{n.title}</p>
                      <p className="text-[#6B5F4B] dark:text-[#B0A38A] mt-0.5 leading-relaxed">{n.message}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Account Menu */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setMenuOpen((v) => !v);
              setNotifOpen(false);
            }}
            className="flex items-center gap-2 pl-2 pr-2.5 py-1.5 rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] transition-colors cursor-pointer"
          >
            <span className="w-7 h-7 rounded-md bg-gradient-to-br from-[#21190B] to-[#9A6B0A] dark:from-[#D4A017] dark:to-[#9A6B0A] text-white dark:text-[#161005] text-[11px] font-bold flex items-center justify-center shrink-0">
              {user.avatarInitials}
            </span>
            <span className="hidden sm:block text-left leading-tight">
              <span className="block text-xs font-semibold text-[#1C160C] dark:text-white whitespace-nowrap">{user.displayName}</span>
              <span className="block text-[10px] text-[#6B5F4B] dark:text-[#B0A38A] capitalize whitespace-nowrap">{user.role.replace('_', ' ')}</span>
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-[#6B5F4B]" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-xl shadow-xl py-1.5 z-50 text-xs">
              {(
                [
                  ['profile', 'Profile'],
                  ['linked_nation', 'Linked Nation'],
                  ['discord_account', 'Discord Account'],
                  ['preferences', 'Preferences'],
                  ['notification_settings', 'Notification Settings'],
                ] as Array<[PageKey, string]>
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    onNavigate(k);
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-3.5 py-2 text-[#1C160C] dark:text-[#F5EFE1] hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] flex items-center gap-2 cursor-pointer"
                >
                  <UserIcon className="w-3.5 h-3.5 text-[#6B5F4B]" />
                  <span>{label}</span>
                </button>
              ))}
              <div className="my-1 border-t border-[#E6DEC9] dark:border-[#352C1D]" />
              <button
                type="button"
                onClick={() => {
                  onSwitchUser();
                  setMenuOpen(false);
                }}
                className="w-full text-left px-3.5 py-2 text-[#9A6B0A] dark:text-[#E5BE4E] font-medium hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] cursor-pointer"
              >
                Verify Another Nation
              </button>
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  setMenuOpen(false);
                }}
                className="w-full text-left px-3.5 py-2 text-[#C43E4B] hover:bg-[#FAF7F0] dark:hover:bg-[#201B12] flex items-center gap-2 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
