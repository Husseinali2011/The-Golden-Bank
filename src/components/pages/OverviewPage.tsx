import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUpRight,
  Building2,
  Compass,
  ExternalLink,
  Grid2X2,
  KeyRound,
  Landmark,
  LifeBuoy,
  List,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  NON_CASH_RESOURCES,
  formatMoney,
  formatMoneyCompact,
  formatResourceQty,
  summarizeResources,
} from '../../../shared/resources';
import { hasCapability } from '../../../shared/banking';
import { buildPnwAllianceBankUrl, calculateNetWorthValue } from '../../../shared/pnwLinks';
import type { BankTransaction, ResourceKey, User } from '../../../shared/types';
import type { BootstrapResponse, PageKey } from '../../types/app';
import {
  NationFlag,
  ResourceIcon,
  StatCard,
  StatusBadge,
  TagPill,
  formatDateTime,
} from '../ui/Primitives';

const RANGE_DAYS: Record<string, number> = {
  '24h': 2,
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '1y': 90,
  all: 90,
};

export function OverviewPage({
  data,
  user,
  onNavigate,
  onSelectTransaction,
  onFilterByTag,
  onSyncNow,
  onOpenGuide,
  syncing,
}: {
  data: BootstrapResponse;
  user: User;
  onNavigate: (page: PageKey) => void;
  onSelectTransaction: (tx: BankTransaction) => void;
  onFilterByTag: (tag: string) => void;
  onSyncNow: () => Promise<void>;
  onOpenGuide?: () => void;
  syncing: boolean;
}) {
  const { store, derived } = data;
  const [resourceView, setResourceView] = useState<'grid' | 'table'>('grid');
  const [range, setRange] = useState<'24h' | '7d' | '30d' | '90d' | '1y' | 'all'>('30d');
  const [chartMetric, setChartMetric] = useState<'money' | 'gasoline' | 'food' | 'steel' | 'aluminum' | 'munitions' | 'uranium'>('money');

  const isMember = user.role === 'member';
  const isOwner = user.gameNationId === 640402 || user.id === 'usr-operator';
  const pnwBankUrl = buildPnwAllianceBankUrl(store.alliance.gameAllianceId);

  // --- MEMBER PORTAL VIEW ---
  if (isMember) {
    const memberAccount = store.accounts.find((a) => a.ownerId === user.nationId && a.category === 'member_deposit');
    const summary = memberAccount ? derived.accountBalances[memberAccount.id] : null;
    const nation = store.nations.find((n) => n.id === user.nationId);
    const totalTaxesCash = store.taxRecords.reduce((s, r) => s + (r.amounts.money ?? 0), 0);
    const pendingReqs = store.transferRequests.filter((r) => r.status === 'pending_approval' || r.status === 'approved').length;
    const openTickets = (store.supportTickets ?? []).filter((t) => t.status !== 'resolved').length;
    const netWorth = summary ? calculateNetWorthValue(summary.total, store.marketPrices.prices) : 0;

    return (
      <div className="space-y-5 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {nation && <NationFlag code={nation.flagCode} size="lg" />}
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl lg:text-3xl font-display font-bold tracking-tight text-[#10243A] dark:text-white truncate">
                {nation ? `${nation.name}` : user.displayName}
              </h2>
              <p className="text-xs sm:text-sm text-[#66788A] dark:text-[#9AABBE]">
                {nation ? `Member Banking Profile · #${nation.gameNationId}` : 'Verified Member Account'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('transfers')}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] rounded-lg cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              <span>Withdraw</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('deposits')}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-[#172B40] dark:text-[#E8EFF7] bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-lg cursor-pointer"
            >
              <ArrowDownLeft className="w-3.5 h-3.5" />
              <span>Deposit Link</span>
            </button>
            {onOpenGuide && (
              <button
                type="button"
                onClick={onOpenGuide}
                className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#172B40] dark:text-[#E8EFF7] bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-lg cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5 text-[#087F5B]" />
                <span>Guide</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('support')}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#172B40] dark:text-[#E8EFF7] bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-lg cursor-pointer"
            >
              <LifeBuoy className="w-3.5 h-3.5" />
              <span>Support</span>
            </button>
          </div>
        </div>

        <div className="rounded-2xl p-5 sm:p-6 lg:p-8 text-white balance-hero-gradient">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-white/75">Withdrawable Cash Balance</p>
              <p className="mt-1.5 text-3xl sm:text-4xl lg:text-5xl font-display font-bold tabular-nums tracking-tight">
                {formatMoney(summary?.available.money ?? 0)}
              </p>
            </div>
            <span className="text-xs font-mono text-white/80 bg-white/10 px-2.5 py-1 rounded-md">
              {memberAccount?.accountCode ?? 'MEMBER'}
            </span>
          </div>
          <div className="mt-6 pt-5 border-t border-white/15 grid grid-cols-2 sm:flex sm:flex-wrap gap-5 sm:gap-8 text-xs">
            <div>
              <p className="text-white/65">Est. Net Worth</p>
              <p className="mt-0.5 text-base sm:text-lg font-mono font-semibold tabular-nums">{formatMoneyCompact(netWorth)}</p>
            </div>
            <div>
              <p className="text-white/65">Reserved</p>
              <p className="mt-0.5 text-base sm:text-lg font-mono font-semibold tabular-nums">{formatMoney(summary?.reserved.money ?? 0)}</p>
            </div>
            <div>
              <p className="text-white/65">Taxes Paid (Cash)</p>
              <p className="mt-0.5 text-base sm:text-lg font-mono font-semibold tabular-nums">{formatMoney(totalTaxesCash)}</p>
            </div>
            <div>
              <p className="text-white/65">Deposited Cash</p>
              <p className="mt-0.5 text-base sm:text-lg font-mono font-semibold tabular-nums">{formatMoney(summary?.total.money ?? 0)}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
          <StatCard label="Pending Withdrawals" value={String(pendingReqs)} subtext="Waiting staff payout" />
          <StatCard label="Open Support Tickets" value={String(openTickets)} subtext="Direct line to gov" />
          <StatCard label="Personal API Key" value={user.hasPersonalApiKey ? 'Connected' : 'Optional'} subtext="Manage in Profile" />
        </div>

        <section className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="text-base font-display font-semibold text-[#10243A] dark:text-white">Your Recent Activity</h3>
            <button type="button" onClick={() => onNavigate('transactions')} className="text-xs font-medium text-[#087F5B] hover:underline cursor-pointer">
              View All
            </button>
          </div>
          {store.transactions.length === 0 ? (
            <p className="text-xs text-[#66788A] py-8 text-center">No deposits, withdrawals, or tax records recorded for your nation yet.</p>
          ) : (
            <>
              {/* Mobile list */}
              <div className="md:hidden divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
                {store.transactions.slice(0, 8).map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => onSelectTransaction(tx)}
                    className="w-full py-3 first:pt-0 last:pb-0 text-left flex items-start justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium capitalize text-[#172B40] dark:text-white">{tx.category.replace('_', ' ')}</p>
                      <p className="text-[11px] text-[#66788A] mt-0.5">{formatDateTime(tx.gameTimestamp)}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-sm font-semibold tabular-nums text-[#172B40] dark:text-white">
                        {tx.amounts.money ? formatMoney(tx.amounts.money, false) : 'Res'}
                      </p>
                      <StatusBadge status={tx.status} />
                    </div>
                  </button>
                ))}
              </div>
              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                      <th className="py-2 pr-3 font-medium">Type</th>
                      <th className="py-2 px-3 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium text-right">Cash</th>
                      <th className="py-2 px-3 font-medium">Resources</th>
                      <th className="py-2 pl-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
                    {store.transactions.slice(0, 8).map((tx) => (
                      <tr key={tx.id} onClick={() => onSelectTransaction(tx)} className="hover:bg-[#F5F7FB] dark:hover:bg-[#1A2C41]/60 cursor-pointer">
                        <td className="py-2.5 pr-3 font-medium text-[#172B40] dark:text-white capitalize">{tx.category.replace('_', ' ')}</td>
                        <td className="py-2.5 px-3 text-[#66788A] whitespace-nowrap">{formatDateTime(tx.gameTimestamp)}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#172B40] dark:text-white">{tx.amounts.money ? formatMoney(tx.amounts.money, false) : '—'}</td>
                        <td className="py-2.5 px-3 text-[#66788A] whitespace-nowrap">{summarizeResources(tx.amounts)}</td>
                        <td className="py-2.5 pl-3"><StatusBadge status={tx.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    );
  }

  // --- MAIN ALLIANCE (LEADERS, ECONS, ADMINS) VIEW ---
  const apiKeyConfigured = derived.pnwStatus.apiKeyConfigured;
  const bankMode = store.bankAccessMode ?? (apiKeyConfigured ? 'error' : 'unconfigured');
  const hasLiveSync = Boolean(store.lastFullSyncAt);
  const pricesLive = store.marketPrices.source === 'pnw_live';

  const authNation =
    store.nations.find((n) => n.id === store.authenticatedNationId) ??
    store.nations.find((n) => n.id === user.nationId) ??
    null;

  const isNationOnly = bankMode === 'nation_only';
  const holdings = isNationOnly
    ? store.personalHoldings ?? store.confirmedBankHoldings
    : store.confirmedBankHoldings;

  const reservedCash = isNationOnly ? 0 : derived.allianceTotals.totalReserved.money ?? 0;
  const totalCash = holdings.money ?? 0;
  const availableCash = Math.max(0, totalCash - reservedCash);
  const canTransfer = hasCapability(store, user.role, 'prepare_transfer');

  const pendingApprovals = store.transferRequests.filter((r) => r.status === 'pending_approval' || r.status === 'approved').length;
  const openSupport = (store.supportTickets ?? []).filter((t) => t.status !== 'resolved').length;
  const netWorthTotal = calculateNetWorthValue(holdings, store.marketPrices.prices);
  const canManageRoles = hasCapability(store, user.role, 'manage_roles');

  const chartData = useMemo(() => {
    const days = RANGE_DAYS[range] ?? 30;
    return store.historySnapshots.slice(-days);
  }, [store.historySnapshots, range]);

  const recentTxs = useMemo(() => store.transactions.slice(0, 7), [store.transactions]);

  const heroTitle =
    bankMode === 'alliance_bank' && store.alliance.gameAllianceId > 0
      ? `${store.alliance.name} — Main Alliance`
      : bankMode === 'nation_only' && authNation
      ? `${authNation.name} Holdings`
      : 'Main Alliance Bank';

  const roleBadgeText = isOwner
    ? 'Owner · #640402'
    : user.role === 'administrator'
    ? 'Admin Console'
    : user.role === 'offshore_holder'
    ? 'Bank Holder'
    : 'Gov Console';

  const heroSubtitle = !apiKeyConfigured
    ? `${roleBadgeText} · Awaiting PNW_API_KEY`
    : !hasLiveSync
    ? `${roleBadgeText} · Run Sync to load live balances`
    : bankMode === 'alliance_bank'
    ? `${roleBadgeText} · Alliance #${store.alliance.gameAllianceId} · ${store.alliance.memberCount} members`
    : authNation
    ? `${roleBadgeText} · Nation #${authNation.gameNationId}`
    : `${roleBadgeText} · Synced ${formatDateTime(store.lastFullSyncAt)}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          {authNation && <NationFlag code={authNation.flagCode} size="lg" />}
          <div className="min-w-0">
            <h2 className="text-2xl lg:text-3xl font-display font-bold tracking-tight text-[#10243A] dark:text-white truncate">
              {heroTitle}
            </h2>
            <p className="text-xs sm:text-sm text-[#66788A] dark:text-[#9AABBE] truncate">
              {heroSubtitle}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={syncing}
            onClick={onSyncNow}
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Sync P&W'}</span>
          </button>
          {onOpenGuide && (
            <button
              type="button"
              onClick={onOpenGuide}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#172B40] dark:text-[#E8EFF7] bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-lg whitespace-nowrap cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-[#087F5B]" />
              <span>Guide</span>
            </button>
          )}
          <a
            href={pnwBankUrl}
            target="_blank"
            rel="noreferrer"
            className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#172B40] dark:text-[#E8EFF7] bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-lg whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">P&amp;W Bank</span>
          </a>
          <button
            type="button"
            onClick={() => onNavigate('taxes')}
            className="hidden sm:inline-flex min-h-[38px] items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#172B40] dark:text-[#E8EFF7] bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-lg whitespace-nowrap cursor-pointer"
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Taxes</span>
          </button>
        </div>
      </div>

      {/* Three-Side Architecture Strip: Main Alliance · Offshore Holder · Members */}
      <div className="grid sm:grid-cols-3 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('game_integration')}
          className="stagger-1 card-interactive text-left bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] hover:border-[#087F5B] rounded-xl p-4 cursor-pointer"
        >
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE] flex items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-[#087F5B] dark:text-emerald-400" />
            <span>1. Main Alliance (Deposits)</span>
          </p>
          <p className="mt-1.5 text-lg font-mono font-bold text-[#10243A] dark:text-white tabular-nums truncate">
            {store.alliance.gameAllianceId > 0 ? `#${store.alliance.gameAllianceId}` : 'Setup API'}
          </p>
          <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] mt-0.5 truncate">
            {hasLiveSync ? `${formatMoneyCompact(totalCash)} tracked · ${store.transactions.length} records` : 'Connect deposit & tracking API'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('game_integration')}
          className="stagger-2 card-interactive text-left bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] hover:border-sky-500 rounded-xl p-4 cursor-pointer"
        >
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE] flex items-center gap-1.5">
            <Landmark className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span>2. Offshore Holder (Vault)</span>
          </p>
          <p className="mt-1.5 text-lg font-mono font-bold text-[#10243A] dark:text-white tabular-nums truncate">
            {store.offshore && store.offshore.allianceId > 0
              ? formatMoneyCompact(store.offshore.confirmedHoldings?.money ?? 0)
              : 'Not Linked'}
          </p>
          <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] mt-0.5 truncate">
            {store.offshore && store.offshore.allianceId > 0
              ? `Ally #${store.offshore.allianceId}${store.offshore.holderNationId ? ` · Holder #${store.offshore.holderNationId}` : ''}`
              : 'Configure offshore holder ID'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(canManageRoles || hasCapability(store, user.role, 'manage_members') ? 'members' : 'member_accounts')}
          className="stagger-3 card-interactive text-left bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] hover:border-[#087F5B] rounded-xl p-4 cursor-pointer"
        >
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE] flex items-center gap-1.5">
            {isOwner ? <ShieldCheck className="w-3.5 h-3.5 text-[#087F5B] dark:text-emerald-400" /> : <Users className="w-3.5 h-3.5 text-[#087F5B] dark:text-emerald-400" />}
            <span>3. Members &amp; Queue</span>
          </p>
          <p className="mt-1.5 text-lg font-mono font-bold text-[#10243A] dark:text-white tabular-nums">
            {store.users.length} registered
          </p>
          <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] mt-0.5">
            {pendingApprovals} withdrawal(s) · {openSupport} open ticket(s)
          </p>
        </button>
      </div>

      {!apiKeyConfigured && (
        <div className="bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <KeyRound className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-800 dark:text-amber-300/90 leading-relaxed max-w-2xl">
              Add <span className="font-mono font-semibold">PNW_API_KEY</span> in AI Studio <strong>Settings → Secrets</strong>, then click <strong>Sync from Politics &amp; War</strong>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('game_integration')}
            className="px-4 py-2 text-xs font-semibold text-amber-950 bg-amber-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            View Setup Status
          </button>
        </div>
      )}

      {apiKeyConfigured && store.lastSyncError && (
        <div className="bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 rounded-2xl p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-xs text-amber-800 dark:text-amber-300/90 break-words">{store.lastSyncError}</p>
        </div>
      )}

      {/* Main Balance Hero Card */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 min-w-0 rounded-2xl p-5 sm:p-6 lg:p-8 text-white balance-hero-gradient flex flex-col justify-between">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-white/75">
                {bankMode === 'alliance_bank'
                  ? 'Confirmed Main Alliance Bank Cash'
                  : bankMode === 'nation_only'
                  ? 'Personal Nation Cash'
                  : 'Confirmed Bank Cash'}
              </p>
              <p className="mt-1.5 text-3xl sm:text-4xl lg:text-5xl font-display font-bold tabular-nums tracking-tight break-words">
                {hasLiveSync ? formatMoney(availableCash) : '—'}
              </p>
            </div>
            <span className="text-xs font-mono text-white/75 bg-white/10 px-2.5 py-1 rounded-md whitespace-nowrap shrink-0">
              {bankMode === 'alliance_bank' && store.alliance.gameAllianceId > 0
                ? `ALLY-${store.alliance.gameAllianceId}`
                : bankMode === 'nation_only' && authNation
                ? `NAT-${authNation.gameNationId}`
                : 'LIVE'}
            </span>
          </div>

          <div className="mt-8 pt-6 border-t border-white/15 flex flex-wrap items-end justify-between gap-6">
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-5 sm:gap-8">
              <div>
                <p className="text-xs text-white/65">Est. Net Worth</p>
                <p className="mt-0.5 text-base sm:text-lg font-mono font-semibold tabular-nums">
                  {hasLiveSync ? formatMoneyCompact(netWorthTotal) : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-white/65">Reserved</p>
                <p className="mt-0.5 text-base sm:text-lg font-mono font-semibold tabular-nums">
                  {hasLiveSync ? formatMoney(reservedCash) : '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-white/65">Total Cash</p>
                <p className="mt-0.5 text-base sm:text-lg font-mono font-semibold tabular-nums">
                  {hasLiveSync ? formatMoney(totalCash) : '—'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate(canTransfer ? 'staff_transfers' : 'alliance_bank')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#10243A] bg-white hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <span>{canTransfer ? 'New Transfer' : 'View Bank'}</span>
              {canTransfer ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Historical Balance Chart */}
        <div className="lg:col-span-5 min-w-0 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-5 sm:p-6 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-[#172B40] dark:text-white">Balance History</h3>
              <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">Real synced snapshots</p>
            </div>
            <select
              aria-label="Chart metric"
              value={chartMetric}
              onChange={(e) => setChartMetric(e.target.value as typeof chartMetric)}
              className="text-xs px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
            >
              <option value="money">Cash</option>
              <option value="gasoline">Gasoline</option>
              <option value="food">Food</option>
              <option value="steel">Steel</option>
              <option value="aluminum">Aluminum</option>
              <option value="munitions">Munitions</option>
              <option value="uranium">Uranium</option>
            </select>
          </div>

          <div className="flex items-center gap-1 mb-3 overflow-x-auto">
            {(['24h', '7d', '30d', '90d', '1y', 'all'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  range === r
                    ? 'bg-[#10243A] text-white dark:bg-[#087F5B]'
                    : 'text-[#66788A] hover:bg-[#F5F7FB] dark:hover:bg-[#1A2C41]'
                }`}
              >
                {r.toUpperCase()}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-[170px] flex items-center justify-center">
            {chartData.length < 2 ? (
              <div className="text-center px-4 py-6">
                <p className="text-xs font-medium text-[#172B40] dark:text-white">
                  {chartData.length === 0 ? 'No snapshots recorded yet' : '1 real snapshot recorded'}
                </p>
                <p className="mt-1 text-[11px] text-[#66788A] dark:text-[#9AABBE]">
                  Sync data across time to build a live balance trend chart.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 4, right: 6, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="overviewGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#087F5B" stopOpacity={0.25} />
                      <stop offset="100%" stopColor="#087F5B" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(102,120,138,0.15)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#66788A' }} axisLine={false} tickLine={false} minTickGap={24} />
                  <YAxis
                    width={62}
                    domain={['auto', 'auto']}
                    tick={{ fontSize: 10, fill: '#66788A' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => (chartMetric === 'money' ? formatMoneyCompact(Number(v)) : String(v))}
                  />
                  <Tooltip
                    formatter={(v: unknown) => [
                      chartMetric === 'money' ? formatMoney(Number(v), false) : formatResourceQty(Number(v)),
                      chartMetric === 'money' ? 'Cash' : chartMetric,
                    ]}
                    contentStyle={{ fontSize: 12, borderRadius: 8, border: '1px solid #E2E8F0' }}
                  />
                  <Area type="monotone" dataKey={chartMetric} stroke="#087F5B" strokeWidth={2} fill="url(#overviewGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Resource Overview */}
      <section className="min-w-0 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
          <div>
            <h3 className="text-base font-display font-semibold text-[#10243A] dark:text-white">
              {isNationOnly ? 'Personal Resource Holdings' : 'Main Alliance Resource Holdings'}
            </h3>
            <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">
              {pricesLive
                ? `${store.marketPrices.pricingBasis === '7d_avg' ? `${store.marketPrices.sampleCount}-day avg` : 'Avg'} P&W trade prices · Auto-updates every 5 min · Updated ${formatDateTime(store.marketPrices.updatedAt)}`
                : 'Quantities synced every 5 min from Politics & War · Average prices load on sync'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-[#F5F7FB] dark:bg-[#0B1420] p-1 rounded-lg border border-[#E2E8F0] dark:border-[#293C51]">
              <button
                type="button"
                onClick={() => setResourceView('grid')}
                aria-label="Grid view"
                className={`p-1.5 rounded-md cursor-pointer ${resourceView === 'grid' ? 'bg-white dark:bg-[#1A2C41] shadow-sm text-[#10243A] dark:text-white' : 'text-[#66788A]'}`}
              >
                <Grid2X2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setResourceView('table')}
                aria-label="Table view"
                className={`p-1.5 rounded-md cursor-pointer ${resourceView === 'table' ? 'bg-white dark:bg-[#1A2C41] shadow-sm text-[#10243A] dark:text-white' : 'text-[#66788A]'}`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('resources')}
              className="text-xs font-medium text-[#087F5B] dark:text-emerald-400 hover:underline whitespace-nowrap cursor-pointer"
            >
              View Resources
            </button>
          </div>
        </div>

        {resourceView === 'grid' ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
            {NON_CASH_RESOURCES.map((def) => {
              const qty = holdings[def.id as ResourceKey] ?? 0;
              const price = store.marketPrices.prices[def.id as ResourceKey] ?? 0;
              return (
                <div key={def.id} className="p-3.5 rounded-xl bg-[#F5F7FB] dark:bg-[#1A2C41]">
                  <div className="flex items-center gap-2 text-xs text-[#66788A] dark:text-[#9AABBE]">
                    <ResourceIcon resource={def.id as ResourceKey} className="w-3.5 h-3.5 text-[#087F5B] dark:text-emerald-400" />
                    <span className="truncate font-medium">{def.displayName}</span>
                  </div>
                  <p className="mt-2 text-base font-mono font-semibold tabular-nums text-[#172B40] dark:text-white">
                    {hasLiveSync ? formatResourceQty(qty) : '—'}
                    {hasLiveSync && (
                      <span className="text-[10px] font-sans font-normal text-[#66788A] ml-1">
                        {qty === 1 && def.unitLabel === 'tons' ? 'ton' : def.unitLabel}
                      </span>
                    )}
                  </p>
                  <p className="text-[10px] text-[#66788A] mt-1 tabular-nums">
                    {pricesLive && hasLiveSync ? `Est. ${formatMoneyCompact(qty * price)}` : '—'}
                  </p>
                </div>
              );
            })}
            <div className="p-3.5 rounded-xl bg-[#10243A] dark:bg-[#0B1420] text-white border border-[#10243A] dark:border-[#293C51] flex flex-col justify-between">
              <p className="text-xs font-medium text-white/75 truncate">Est. Resource Value</p>
              <p className="mt-2 text-base font-mono font-semibold tabular-nums text-white">
                {pricesLive && hasLiveSync
                  ? formatMoneyCompact(
                      NON_CASH_RESOURCES.reduce((sum, def) => {
                        const qty = holdings[def.id as ResourceKey] ?? 0;
                        const price = store.marketPrices.prices[def.id as ResourceKey] ?? 0;
                        return sum + qty * price;
                      }, 0)
                    )
                  : '—'}
              </p>
              <p className="text-[10px] text-white/60 mt-1">{pricesLive ? 'Rolling avg · updates 5 min' : 'Awaiting avg prices'}</p>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                  <th className="py-2.5 pr-4 font-medium">Resource</th>
                  <th className="py-2.5 px-4 font-medium text-right">Holdings</th>
                  <th className="py-2.5 px-4 font-medium text-right">Avg Price</th>
                  <th className="py-2.5 pl-4 font-medium text-right">Est. Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
                {NON_CASH_RESOURCES.map((def) => {
                  const qty = holdings[def.id as ResourceKey] ?? 0;
                  const price = store.marketPrices.prices[def.id as ResourceKey] ?? 0;
                  return (
                    <tr key={def.id}>
                      <td className="py-2.5 pr-4 font-medium text-[#172B40] dark:text-white flex items-center gap-2">
                        <ResourceIcon resource={def.id as ResourceKey} className="w-3.5 h-3.5 text-[#087F5B]" />
                        <span>{def.displayName}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#172B40] dark:text-white">
                        {hasLiveSync ? `${formatResourceQty(qty)} ${def.unitLabel}` : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#66788A]">
                        {pricesLive ? formatMoney(price, false) : '—'}
                      </td>
                      <td className="py-2.5 pl-4 text-right font-mono tabular-nums text-[#172B40] dark:text-white">
                        {pricesLive && hasLiveSync ? formatMoney(qty * price, false) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recent Activity */}
      <section className="min-w-0 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <h3 className="text-base font-display font-semibold text-[#10243A] dark:text-white">Recent Activity</h3>
            <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">Real bankrecs &amp; taxrecs imported from Politics &amp; War</p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('transactions')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#087F5B] hover:underline whitespace-nowrap cursor-pointer"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>View Transactions</span>
          </button>
        </div>

        {recentTxs.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#66788A]">
            No transactions synced yet. Click "Sync from Politics &amp; War" to import recent bankrecs and taxrecs.
          </div>
        ) : (
          <>
            {/* Mobile stacked cards */}
            <div className="md:hidden divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
              {recentTxs.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  onClick={() => onSelectTransaction(tx)}
                  className="w-full py-3 first:pt-0 last:pb-0 text-left flex items-start justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium capitalize text-[#172B40] dark:text-white truncate">
                      {tx.category.replace('_', ' ')} · {tx.senderName}
                    </p>
                    <p className="text-[11px] text-[#66788A] mt-0.5">{formatDateTime(tx.gameTimestamp)}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-sm font-semibold tabular-nums text-[#172B40] dark:text-white">
                      {tx.amounts.money ? formatMoney(tx.amounts.money, false) : 'Res'}
                    </p>
                    <StatusBadge status={tx.status} />
                  </div>
                </button>
              ))}
            </div>
            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                    <th className="py-2.5 pr-4 font-medium">Type</th>
                    <th className="py-2.5 px-3 font-medium">Date</th>
                    <th className="py-2.5 px-3 font-medium">Counterparty</th>
                    <th className="py-2.5 px-3 font-medium text-right">Cash</th>
                    <th className="py-2.5 px-3 font-medium">Resources</th>
                    <th className="py-2.5 px-3 font-medium">Tags</th>
                    <th className="py-2.5 pl-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
                  {recentTxs.map((tx) => (
                    <tr
                      key={tx.id}
                      onClick={() => onSelectTransaction(tx)}
                      className="hover:bg-[#F5F7FB] dark:hover:bg-[#1A2C41]/60 transition-colors cursor-pointer"
                    >
                      <td className="py-3 pr-4 font-medium text-[#172B40] dark:text-white capitalize whitespace-nowrap">
                        {tx.category.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-3 text-[#66788A] whitespace-nowrap">{formatDateTime(tx.gameTimestamp)}</td>
                      <td className="py-3 px-3 text-[#172B40] dark:text-white whitespace-nowrap">{tx.senderName} → {tx.receiverName}</td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-[#172B40] dark:text-white">
                        {tx.amounts.money ? formatMoney(tx.amounts.money, false) : '—'}
                      </td>
                      <td className="py-3 px-3 text-[#66788A] whitespace-nowrap">{summarizeResources(tx.amounts)}</td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1">
                          {tx.autoTags.slice(0, 3).map((t) => (
                            <TagPill key={t} tag={t} tagDefs={store.tags} onClick={onFilterByTag} />
                          ))}
                        </div>
                      </td>
                      <td className="py-3 pl-3"><StatusBadge status={tx.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
