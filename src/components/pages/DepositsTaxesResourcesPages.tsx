import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Copy, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  NON_CASH_RESOURCES,
  formatMoney,
  formatMoneyCompact,
  formatResourceQty,
  summarizeResources,
} from '../../../shared/resources';
import { hasCapability, sumAmountsList } from '../../../shared/banking';
import { buildPnwDepositUrl, formatLocutusNote } from '../../../shared/pnwLinks';
import type { BankStore, BankTransaction, ResourceAmounts, ResourceKey, User } from '../../../shared/types';
import type { BootstrapResponse, PageKey } from '../../types/app';
import { ResourceIcon, StatCard, StatusBadge, TagPill, formatDateTime } from '../ui/Primitives';
import { api } from '../../lib/api';

export function MyAccountsPage({
  data,
  user,
  onNavigate,
}: {
  data: BootstrapResponse;
  user: User;
  onNavigate: (page: PageKey) => void;
}) {
  const { store, derived } = data;
  const nation = store.nations.find((n) => n.id === user.nationId);
  const acc = nation ? store.accounts.find((a) => a.category === 'member_deposit' && a.ownerId === nation.id) : null;
  const bal = acc ? derived.accountBalances[acc.id] : null;
  const entries = acc ? store.ledgerEntries.filter((e) => e.accountId === acc.id).slice(-15).reverse() : [];

  if (!acc || !bal || !nation) {
    return (
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-xl p-6 text-sm text-[#66788A]">
        Link a Politics &amp; War nation to activate your deposit account.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">My Accounts</h2>
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">Account {acc.accountCode} · Status: {acc.status}</p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('transfers')}
          className="px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] rounded-lg cursor-pointer"
        >
          Request Withdrawal
        </button>
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        <StatCard label="Available Cash" value={formatMoney(bal.available.money)} subtext="Ready for withdrawal" tone="positive" />
        <StatCard label="Reserved Cash" value={formatMoney(bal.reserved.money)} subtext="Locked by pending requests" tone={bal.reserved.money > 0 ? 'warning' : 'default'} />
        <StatCard label="Total Ledger Cash" value={formatMoney(bal.total.money)} subtext="Available + reserved" />
      </div>

      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-6">
        <h3 className="text-sm font-semibold text-[#10243A] dark:text-white mb-4">Recent Ledger Postings</h3>
        {/* Mobile stacked cards */}
        <div className="md:hidden divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
          {entries.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#66788A]">No ledger postings yet.</p>
          ) : (
            entries.map((e) => (
              <div key={e.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium capitalize text-[#172B40] dark:text-white">
                    {e.entryType.replace('_', ' ')} · {e.resource === 'money' ? 'Cash' : e.resource}
                  </p>
                  <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] mt-0.5 truncate">
                    {e.transactionRef} · {formatDateTime(e.createdAt)}
                  </p>
                  {e.note && <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-0.5">{e.note}</p>}
                </div>
                <span className={`font-mono text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 ${e.amount >= 0 ? 'text-[#16805D] dark:text-emerald-400' : 'text-[#C43E4B] dark:text-rose-400'}`}>
                  {e.resource === 'money' ? `${e.amount >= 0 ? '+' : ''}${formatMoney(e.amount, false)}` : `${e.amount >= 0 ? '+' : ''}${formatResourceQty(e.amount)}`}
                </span>
              </div>
            ))
          )}
        </div>
        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                <th className="py-2 pr-3 font-medium">Ref</th>
                <th className="py-2 px-3 font-medium">Date</th>
                <th className="py-2 px-3 font-medium">Entry Type</th>
                <th className="py-2 px-3 font-medium">Resource</th>
                <th className="py-2 px-3 font-medium text-right">Amount</th>
                <th className="py-2 pl-3 font-medium">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="py-2.5 pr-3 font-mono text-[#66788A]">{e.transactionRef}</td>
                  <td className="py-2.5 px-3 text-[#66788A] whitespace-nowrap">{formatDateTime(e.createdAt)}</td>
                  <td className="py-2.5 px-3 capitalize text-[#172B40] dark:text-white whitespace-nowrap">{e.entryType.replace('_', ' ')}</td>
                  <td className="py-2.5 px-3 capitalize text-[#172B40] dark:text-white">{e.resource === 'money' ? 'Cash' : e.resource}</td>
                  <td className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${e.amount >= 0 ? 'text-[#16805D] dark:text-emerald-400' : 'text-[#C43E4B] dark:text-rose-400'}`}>
                    {e.resource === 'money' ? `${e.amount >= 0 ? '+' : ''}${formatMoney(e.amount, false)}` : `${e.amount >= 0 ? '+' : ''}${formatResourceQty(e.amount)}`}
                  </td>
                  <td className="py-2.5 pl-3 text-[#66788A] dark:text-[#9AABBE]">{e.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function DepositsPage({
  store,
  user,
  onSelectTransaction,
  onFilterByTag,
  onNavigate,
}: {
  store: BankStore;
  user: User;
  onSelectTransaction: (tx: BankTransaction) => void;
  onFilterByTag: (tag: string) => void;
  onNavigate?: (page: PageKey) => void;
}) {
  const canViewAll = hasCapability(store, user.role, 'view_alliance_bank');
  const deposits = store.transactions.filter((t) => {
    if (t.category !== 'deposit') return false;
    return canViewAll || t.senderId === user.nationId;
  });
  const totals = sumAmountsList(deposits.map((d) => d.amounts));
  const unassigned = store.transactions.filter((t) => t.unassigned && t.category === 'unclassified');

  const [builderOpen, setBuilderOpen] = useState(true);
  const [depCash, setDepCash] = useState('');
  const memberNation = store.nations.find((n) => n.id === user.nationId);
  const [depNote, setDepNote] = useState(() =>
    formatLocutusNote({
      action: 'deposit',
      prefix: store.policies.locutusNotePrefix,
      nationName: memberNation?.name ?? user.displayName,
      gameNationId: memberNation?.gameNationId ?? user.gameNationId,
    })
  );
  const [depResources, setDepResources] = useState<Array<{ resource: ResourceKey; amount: string }>>([]);
  const [copied, setCopied] = useState(false);

  const prefilledDepositUrl = useMemo(() => {
    const out: ResourceAmounts = {};
    const cash = Number(depCash.replace(/[$,\s]/g, ''));
    if (Number.isFinite(cash) && cash > 0) out.money = cash;
    for (const line of depResources) {
      const qty = Number(line.amount.replace(/[,\s]/g, ''));
      if (Number.isFinite(qty) && qty > 0) {
        out[line.resource] = (out[line.resource] ?? 0) + qty;
      }
    }
    return buildPnwDepositUrl({
      allianceId: store.alliance.gameAllianceId,
      amounts: out,
      note: depNote.trim() || '#deposit',
    });
  }, [depCash, depNote, depResources, store.alliance.gameAllianceId]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(prefilledDepositUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-display font-bold text-[#10243A] dark:text-white">Deposits</h2>
        <p className="text-xs sm:text-sm text-[#66788A] dark:text-[#9AABBE] mt-0.5">
          Send funds using a prefilled Politics &amp; War deposit link. Sync imports tagged #deposits automatically.
        </p>
      </div>

      {/* Locutus-style Quick Deposit Link Builder */}
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl overflow-hidden">
        <button
          type="button"
          onClick={() => setBuilderOpen((v) => !v)}
          className="w-full px-4 sm:px-6 py-4 flex items-center justify-between gap-3 text-left cursor-pointer"
        >
          <div>
            <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">Quick Deposit Link Builder</h3>
            <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">Pre-fills your exact cash, resources, and note on Politics &amp; War</p>
          </div>
          {builderOpen ? <ChevronUp className="w-4 h-4 text-[#66788A] shrink-0" /> : <ChevronDown className="w-4 h-4 text-[#66788A] shrink-0" />}
        </button>

        {builderOpen && (
          <div className="px-4 sm:px-6 pb-5 pt-1 border-t border-[#E2E8F0] dark:border-[#293C51] space-y-4">
            <div className="grid sm:grid-cols-2 gap-3 pt-3">
              <div>
                <label htmlFor="dep-cash" className="block text-xs font-medium text-[#172B40] dark:text-white mb-1">Cash ($)</label>
                <input
                  id="dep-cash"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  value={depCash}
                  onChange={(e) => setDepCash(e.target.value)}
                  placeholder="e.g. 10000000"
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-sm font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="dep-note" className="block text-xs font-medium text-[#172B40] dark:text-white mb-1">Bank Note</label>
                <input
                  id="dep-note"
                  type="text"
                  value={depNote}
                  onChange={(e) => setDepNote(e.target.value)}
                  placeholder="#deposit"
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-sm rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
                />
              </div>
            </div>

            {depResources.length > 0 && (
              <div className="space-y-2">
                {depResources.map((line, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <select
                      aria-label="Deposit resource"
                      value={line.resource}
                      onChange={(e) => {
                        const next = [...depResources];
                        next[idx] = { ...next[idx], resource: e.target.value as ResourceKey };
                        setDepResources(next);
                      }}
                      className="w-36 min-h-[44px] sm:min-h-[36px] px-2.5 py-2 text-base sm:text-xs rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
                    >
                      {NON_CASH_RESOURCES.map((d) => <option key={d.id} value={d.id}>{d.displayName}</option>)}
                    </select>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      aria-label="Deposit resource quantity"
                      value={line.amount}
                      onChange={(e) => {
                        const next = [...depResources];
                        next[idx] = { ...next[idx], amount: e.target.value };
                        setDepResources(next);
                      }}
                      placeholder="Quantity"
                      className="flex-1 min-w-0 min-h-[44px] sm:min-h-[36px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
                    />
                    <button
                      type="button"
                      aria-label="Remove deposit resource"
                      onClick={() => setDepResources(depResources.filter((_, i) => i !== idx))}
                      className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center rounded-lg text-[#66788A] hover:text-[#C43E4B] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const unused = NON_CASH_RESOURCES.find((d) => !depResources.some((l) => l.resource === d.id));
                  setDepResources([...depResources, { resource: (unused?.id ?? 'food') as ResourceKey, amount: '' }]);
                }}
                className="min-h-[40px] sm:min-h-[34px] px-3 rounded-lg inline-flex items-center justify-center gap-1 text-xs font-medium text-[#087F5B] dark:text-emerald-400 border border-[#E2E8F0] dark:border-[#293C51] hover:bg-[#F5F7FB] dark:hover:bg-[#1A2C41] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Resource</span>
              </button>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] text-xs font-medium text-[#172B40] dark:text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copied ? 'Copied!' : 'Copy Link'}</span>
                </button>
                <a
                  href={prefilledDepositUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] px-5 py-2 rounded-lg bg-[#087F5B] hover:bg-[#06694B] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <span>Open P&amp;W Bank</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Total Cash Deposited" value={formatMoney(totals.money, false)} tone="positive" />
        <StatCard label="Number of Deposits" value={String(deposits.length)} subtext={canViewAll ? 'Alliance-wide' : 'Personal history'} />
        <StatCard label="Gasoline Deposited" value={`${formatResourceQty(totals.gasoline)} tons`} />
        <StatCard label="Food Deposited" value={`${formatResourceQty(totals.food)} tons`} />
      </div>

      {canViewAll && unassigned.length > 0 && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-amber-900 dark:text-amber-300">
              {unassigned.length} unassigned deposit(s) awaiting review
            </p>
            <p className="text-amber-800 dark:text-amber-200/80">
              Unlinked incoming deposits are preserved safely and never discarded. Resolve them inside Reconciliation.
            </p>
          </div>
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('reconciliation')}
              className="min-h-[40px] sm:min-h-[32px] px-3.5 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg whitespace-nowrap cursor-pointer"
            >
              Open Reconciliation
            </button>
          )}
        </div>
      )}

      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-6">
        <h3 className="text-sm font-semibold text-[#10243A] dark:text-white mb-4">Deposit History</h3>
        {/* Mobile stacked cards */}
        <div className="md:hidden divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
          {deposits.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#66788A]">No deposits synced yet.</p>
          ) : (
            deposits.map((tx) => (
              <button
                key={tx.id}
                type="button"
                onClick={() => onSelectTransaction(tx)}
                className="w-full py-3 first:pt-0 last:pb-0 text-left flex items-start justify-between gap-3 cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#172B40] dark:text-white truncate">{tx.senderName}</p>
                  <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] mt-0.5">
                    {tx.transactionRef} · {formatDateTime(tx.gameTimestamp)}
                  </p>
                  {summarizeResources(tx.amounts) !== '—' && (
                    <p className="text-xs text-[#66788A] mt-0.5 truncate">{summarizeResources(tx.amounts)}</p>
                  )}
                </div>
                <div className="text-right shrink-0 space-y-1">
                  <p className="font-mono text-sm font-semibold tabular-nums text-[#16805D] dark:text-emerald-400">
                    {tx.amounts.money ? `+${formatMoney(tx.amounts.money, false)}` : 'Resources'}
                  </p>
                  <StatusBadge status={tx.status} />
                </div>
              </button>
            ))
          )}
        </div>
        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                <th className="py-2.5 pr-3 font-medium">ID</th>
                <th className="py-2.5 px-3 font-medium">Date</th>
                <th className="py-2.5 px-3 font-medium">Sender</th>
                <th className="py-2.5 px-3 font-medium text-right">Cash</th>
                <th className="py-2.5 px-3 font-medium">Resources</th>
                <th className="py-2.5 px-3 font-medium">Tags</th>
                <th className="py-2.5 pl-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
              {deposits.map((tx) => (
                <tr key={tx.id} onClick={() => onSelectTransaction(tx)} className="hover:bg-[#F5F7FB] dark:hover:bg-[#1A2C41]/50 cursor-pointer">
                  <td className="py-3 pr-3 font-mono text-[#66788A]">{tx.transactionRef}</td>
                  <td className="py-3 px-3 text-[#66788A] whitespace-nowrap">{formatDateTime(tx.gameTimestamp)}</td>
                  <td className="py-3 px-3 font-medium text-[#172B40] dark:text-white whitespace-nowrap">{tx.senderName}</td>
                  <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-[#16805D] dark:text-emerald-400">
                    {tx.amounts.money ? `+${formatMoney(tx.amounts.money, false)}` : '—'}
                  </td>
                  <td className="py-3 px-3 text-[#66788A] dark:text-[#9AABBE] whitespace-nowrap">{summarizeResources(tx.amounts)}</td>
                  <td className="py-3 px-3">
                    <div className="flex flex-wrap gap-1">
                      {tx.autoTags.map((t) => <TagPill key={t} tag={t} tagDefs={store.tags} onClick={onFilterByTag} />)}
                    </div>
                  </td>
                  <td className="py-3 pl-3"><StatusBadge status={tx.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function TaxesPage({
  store,
  user,
  onFilterByTag,
}: {
  store: BankStore;
  user: User;
  onFilterByTag: (tag: string) => void;
}) {
  const canViewAll = hasCapability(store, user.role, 'view_alliance_bank');
  const activePolicy = store.taxPolicies[store.taxPolicies.length - 1] ?? {
    version: 1,
    name: 'Default Treasury Policy (100% Treasury)',
    memberCreditEnabled: false,
    cashCreditPercent: 0,
    resourceCreditPercent: 0,
  };
  const records = useMemo(
    () =>
      canViewAll
        ? store.taxRecords
        : store.taxRecords.filter((r) => r.nationId === user.nationId),
    [canViewAll, store.taxRecords, user.nationId]
  );

  const sums = useMemo(() => sumAmountsList(records.map((r) => r.amounts)), [records]);
  const creditSums = useMemo(
    () => sumAmountsList(records.map((r) => r.memberCredited)),
    [records]
  );
  const treasurySums = useMemo(
    () => sumAmountsList(records.map((r) => r.treasuryAllocated)),
    [records]
  );

  const prices = store.marketPrices.prices;
  const estimateValue = (amounts: Partial<Record<ResourceKey, number>>) => {
    let total = amounts.money ?? 0;
    for (const def of NON_CASH_RESOURCES) {
      const k = def.id as ResourceKey;
      total += (amounts[k] ?? 0) * (prices[k] ?? 0);
    }
    return total;
  };

  const totalEstTaxValue = useMemo(() => estimateValue(sums), [sums, prices]);
  const totalEstRebateValue = useMemo(() => estimateValue(creditSums), [creditSums, prices]);
  const totalEstTreasuryValue = useMemo(() => estimateValue(treasurySums), [treasurySums, prices]);

  const bracketById = useMemo(() => {
    const map = new Map<number, (typeof store.taxBrackets)[number]>();
    for (const b of store.taxBrackets) map.set(b.id, b);
    return map;
  }, [store.taxBrackets]);

  const memberRows = useMemo(() => {
    const visibleNations = canViewAll
      ? store.nations
      : store.nations.filter((n) => n.id === user.nationId);

    type RowAcc = {
      nationId: string;
      gameNationId: number;
      nationName: string;
      leaderName: string;
      taxBracketId: number | null;
      recordCount: number;
      grossList: Partial<Record<ResourceKey, number>>[];
      creditList: Partial<Record<ResourceKey, number>>[];
      treasuryList: Partial<Record<ResourceKey, number>>[];
    };

    const map = new Map<string, RowAcc>();
    for (const n of visibleNations) {
      map.set(n.id, {
        nationId: n.id,
        gameNationId: n.gameNationId,
        nationName: n.name,
        leaderName: n.leaderName,
        taxBracketId: n.taxBracketId,
        recordCount: 0,
        grossList: [],
        creditList: [],
        treasuryList: [],
      });
    }

    for (const r of records) {
      const existing = map.get(r.nationId);
      if (existing) {
        existing.recordCount += 1;
        existing.grossList.push(r.amounts);
        existing.creditList.push(r.memberCredited);
        existing.treasuryList.push(r.treasuryAllocated);
        if (existing.taxBracketId === null && r.taxBracketId !== null) {
          existing.taxBracketId = r.taxBracketId;
        }
      } else {
        map.set(r.nationId, {
          nationId: r.nationId,
          gameNationId: r.gameNationId,
          nationName: r.nationName,
          leaderName: '',
          taxBracketId: r.taxBracketId,
          recordCount: 1,
          grossList: [r.amounts],
          creditList: [r.memberCredited],
          treasuryList: [r.treasuryAllocated],
        });
      }
    }

    return Array.from(map.values())
      .map((entry) => {
        const gross = sumAmountsList(entry.grossList);
        const credited = sumAmountsList(entry.creditList);
        const treasury = sumAmountsList(entry.treasuryList);
        const estGrossValue = estimateValue(gross);
        const bracket = entry.taxBracketId !== null ? bracketById.get(entry.taxBracketId) : undefined;
        return {
          ...entry,
          gross,
          credited,
          treasury,
          estGrossValue,
          bracket,
        };
      })
      .sort((a, b) => b.estGrossValue - a.estGrossValue || b.recordCount - a.recordCount || a.nationName.localeCompare(b.nationName));
  }, [canViewAll, store.nations, user.nationId, records, bracketById, prices]);

  const topContributors = useMemo(() => {
    return memberRows
      .filter((r) => r.estGrossValue > 0)
      .slice(0, 6)
      .map((r) => ({ name: r.nationName, value: Math.round(r.estGrossValue) }));
  }, [memberRows]);

  const resourceTotalsGrid = useMemo(() => {
    const cashQty = sums.money ?? 0;
    const items = [
      {
        key: 'money' as ResourceKey,
        label: 'Cash',
        unit: 'USD',
        qty: cashQty,
        price: 1,
        estValue: cashQty,
      },
      ...NON_CASH_RESOURCES.map((def) => {
        const k = def.id as ResourceKey;
        const qty = sums[k] ?? 0;
        const price = prices[k] ?? 0;
        return {
          key: k,
          label: def.displayName,
          unit: def.unitLabel,
          qty,
          price,
          estValue: qty * price,
        };
      }),
    ];
    return items;
  }, [sums, prices]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Tax Tracking</h2>
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-0.5">
            Tracks all 12 taxed resources per member. All collected taxes go strictly to the Alliance Treasury and are <strong>never</strong> added to withdrawable deposits.
          </p>
        </div>
      </div>

      {/* Headline KPIs */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Est. Total Value Taxed"
          value={formatMoney(totalEstTaxValue, false)}
          subtext={`Cash + 11 resources · ${records.length} record${records.length === 1 ? '' : 's'}`}
        />
        <StatCard
          label="Cash Taxed"
          value={formatMoney(sums.money ?? 0, false)}
          subtext="Direct monetary taxes"
        />
        <StatCard
          label="Member Deposit Credit"
          value="$0"
          subtext="Taxes are strictly non-withdrawable"
          tone="default"
        />
        <StatCard
          label="Est. Treasury Allocated"
          value={formatMoney(totalEstTreasuryValue, false)}
          subtext="100% retained in alliance treasury"
        />
      </div>

      {/* All 12 Taxed Resources Grid */}
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">
              All 12 Taxed Resources
            </h3>
            <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-0.5">
              Totals across {canViewAll ? 'all alliance members' : 'your linked nation'} valued at current synced market prices.
            </p>
          </div>
          <span className="text-[11px] font-mono text-[#66788A] dark:text-[#9AABBE]">
            Est. Total: {formatMoney(totalEstTaxValue, false)}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {resourceTotalsGrid.map((item) => (
            <div
              key={item.key}
              className="p-3.5 rounded-xl bg-[#F5F7FB] dark:bg-[#1A2C41] border border-[#E2E8F0]/60 dark:border-[#293C51]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#172B40] dark:text-white">
                  <ResourceIcon resource={item.key} className="w-3.5 h-3.5 text-[#087F5B]" />
                  <span>{item.label}</span>
                </span>
                {item.key !== 'money' && (
                  <span className="text-[10px] font-mono text-[#66788A] dark:text-[#9AABBE]">
                    {item.price > 0 ? formatMoney(item.price, false) : '—'}
                  </span>
                )}
              </div>
              <p className="mt-2 font-mono text-sm font-semibold tabular-nums text-[#10243A] dark:text-white">
                {item.key === 'money'
                  ? formatMoney(item.qty, false)
                  : `${formatResourceQty(item.qty)} ${item.unit}`}
              </p>
              <p className="mt-0.5 text-[11px] font-mono tabular-nums text-[#66788A] dark:text-[#9AABBE]">
                {item.key === 'money' ? 'Face value' : `Est. ${formatMoney(item.estValue, false)}`}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Per-Member Tax Breakdown */}
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">
              {canViewAll ? 'Per-Member Tax Breakdown' : 'Your Nation Tax Summary'}
            </h3>
            <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-0.5">
              Tax bracket rates, taxed quantities across all 12 resources, estimated total value, rebates, and treasury share.
            </p>
          </div>
          <span className="text-[11px] font-mono text-[#66788A] dark:text-[#9AABBE]">
            {memberRows.length} nation{memberRows.length === 1 ? '' : 's'}
          </span>
        </div>
        {memberRows.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#66788A] dark:text-[#9AABBE] bg-[#F5F7FB] dark:bg-[#0B1420]/50 rounded-xl">
            No nations synced yet. Run a live sync in Game Integration to pull alliance members and tax brackets.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                  <th className="py-2.5 pr-3 font-medium">Nation</th>
                  <th className="py-2.5 px-3 font-medium">Tax Bracket (Cash / Res)</th>
                  <th className="py-2.5 px-3 font-medium text-right">Records</th>
                  <th className="py-2.5 px-3 font-medium text-right">Cash Taxed</th>
                  <th className="py-2.5 px-3 font-medium">Taxed Resources</th>
                  <th className="py-2.5 px-3 font-medium text-right">Est. Total Value</th>
                  <th className="py-2.5 px-3 font-medium text-right">Rebate Credited</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Treasury Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
                {memberRows.map((row) => (
                  <tr key={row.nationId}>
                    <td className="py-2.5 pr-3 whitespace-nowrap">
                      <p className="font-medium text-[#172B40] dark:text-white">
                        {row.nationName}{' '}
                        <span className="font-mono text-[11px] text-[#66788A]">#{row.gameNationId}</span>
                      </p>
                      {row.leaderName && (
                        <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE]">{row.leaderName}</p>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {row.bracket ? (
                        <span className="font-mono text-[#087F5B] dark:text-emerald-400 font-medium">
                          {row.bracket.name} ({row.bracket.moneyRate}% / {row.bracket.resourceRate}%)
                        </span>
                      ) : row.taxBracketId !== null ? (
                        <span className="font-mono text-[#66788A]">Bracket #{row.taxBracketId}</span>
                      ) : (
                        <span className="text-[#66788A]">Default / Unassigned</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#66788A]">
                      {row.recordCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#172B40] dark:text-white">
                      {formatMoney(row.gross.money ?? 0, false)}
                    </td>
                    <td className="py-2.5 px-3 text-[#66788A] dark:text-[#9AABBE] min-w-[200px]">
                      {summarizeResources(row.gross)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-[#10243A] dark:text-white">
                      {formatMoney(row.estGrossValue, false)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#16805D] dark:text-emerald-400">
                      {row.credited.money ? formatMoney(row.credited.money, false) : '—'}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-[#66788A] dark:text-[#9AABBE]">
                      {formatMoney(row.treasury.money ?? 0, false)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Tax Chart */}
        <div className="lg:col-span-7 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6">
          <h3 className="text-sm font-semibold text-[#10243A] dark:text-white mb-4">
            Top Contributing Nations (Est. Total Value)
          </h3>
          {topContributors.length === 0 ? (
            <div className="h-60 flex items-center justify-center rounded-xl bg-[#F5F7FB] dark:bg-[#0B1420]/50 text-xs text-[#66788A] dark:text-[#9AABBE] px-4 text-center">
              No tax records synced yet. Once Politics &amp; War reports taxes collected from members, top contributors will appear here.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topContributors} margin={{ top: 6, right: 8, left: 4, bottom: 0 }}>
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#66788A' }} axisLine={false} tickLine={false} />
                  <YAxis width={60} tick={{ fontSize: 11, fill: '#66788A' }} axisLine={false} tickLine={false} tickFormatter={(v) => formatMoneyCompact(Number(v))} />
                  <Tooltip formatter={(v: unknown) => [formatMoney(Number(v), false), 'Est. Value Taxed']} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                  <Bar dataKey="value" fill="#10243A" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Tax Brackets */}
        <div className="lg:col-span-5 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6">
          <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">Game Tax Brackets</h3>
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-0.5 mb-4">
            Synchronized read-only from Politics &amp; War. Edit rates directly in-game.
          </p>
          {store.taxBrackets.length === 0 ? (
            <div className="p-6 text-center rounded-xl bg-[#F5F7FB] dark:bg-[#0B1420]/50 text-xs text-[#66788A] dark:text-[#9AABBE]">
              No tax brackets synced yet.
            </div>
          ) : (
            <div className="space-y-3">
              {store.taxBrackets.map((b) => (
                <div key={b.id} className="p-3 rounded-xl bg-[#F5F7FB] dark:bg-[#1A2C41] flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-[#172B40] dark:text-white">{b.name}</p>
                    <p className="text-[#66788A] dark:text-[#9AABBE]">Bracket #{b.id} · {b.memberCount} members</p>
                  </div>
                  <span className="font-mono font-semibold text-[#087F5B] dark:text-emerald-400">
                    {b.moneyRate}% / {b.resourceRate}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Records */}
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6">
        <h3 className="text-sm font-semibold text-[#10243A] dark:text-white mb-4">Recent Tax Records</h3>
        {records.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#66788A] dark:text-[#9AABBE] bg-[#F5F7FB] dark:bg-[#0B1420]/50 rounded-xl">
            No tax records synced yet for this alliance.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                  <th className="py-2.5 pr-3 font-medium">Game Ref</th>
                  <th className="py-2.5 px-3 font-medium">Date</th>
                  <th className="py-2.5 px-3 font-medium">Nation</th>
                  <th className="py-2.5 px-3 font-medium">Bracket</th>
                  <th className="py-2.5 px-3 font-medium text-right">Gross Cash</th>
                  <th className="py-2.5 px-3 font-medium text-right">Member Credit</th>
                  <th className="py-2.5 px-3 font-medium text-right">Treasury</th>
                  <th className="py-2.5 px-3 font-medium">Taxed Resources</th>
                  <th className="py-2.5 pl-3 font-medium">Tags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
                {records.slice(0, 50).map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-3 font-mono text-[#66788A]">{r.gameRecordRef}</td>
                    <td className="py-2.5 px-3 text-[#66788A] whitespace-nowrap">{formatDateTime(r.taxTimestamp)}</td>
                    <td className="py-2.5 px-3 font-medium text-[#172B40] dark:text-white whitespace-nowrap">
                      {r.nationName}{' '}
                      <span className="font-mono text-[10px] text-[#66788A]">#{r.gameNationId}</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#66788A] whitespace-nowrap">
                      {r.taxBracketId !== null ? `#${r.taxBracketId}` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#172B40] dark:text-white">{formatMoney(r.amounts.money ?? 0, false)}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#16805D] dark:text-emerald-400">
                      {r.memberCredited.money ? formatMoney(r.memberCredited.money, false) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#66788A] dark:text-[#9AABBE]">
                      {formatMoney(r.treasuryAllocated.money ?? 0, false)}
                    </td>
                    <td className="py-2.5 px-3 text-[#66788A] dark:text-[#9AABBE] whitespace-nowrap">{summarizeResources(r.amounts)}</td>
                    <td className="py-2.5 pl-3">
                      <div className="flex gap-1">
                        {r.autoTags.slice(0, 3).map((t) => <TagPill key={t} tag={t} tagDefs={store.tags} onClick={onFilterByTag} />)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function ResourcesPage({ data, user }: { data: BootstrapResponse; user: User }) {
  const { store, derived } = data;
  const [mode, setMode] = useState<'qty' | 'value'>('value');
  const nation = store.nations.find((n) => n.id === user.nationId);
  const acc = nation ? store.accounts.find((a) => a.category === 'member_deposit' && a.ownerId === nation.id) : null;
  const bal = acc ? derived.accountBalances[acc.id] : null;
  const source = bal?.available ?? derived.allianceTotals.confirmedHoldings;

  const rows = NON_CASH_RESOURCES.map((def) => {
    const qty = source[def.id as ResourceKey] ?? 0;
    const price = store.marketPrices.prices[def.id as ResourceKey] ?? 0;
    return {
      def,
      name: def.displayName,
      qty,
      price,
      estValue: qty * price,
    };
  });
  const totalEst = rows.reduce((s, r) => s + r.estValue, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Resources &amp; Valuation</h2>
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-0.5">
            {store.marketPrices.pricingBasis === '7d_avg'
              ? `Using ${store.marketPrices.sampleCount}-day average Politics & War prices.`
              : 'Using average Politics & War trade prices.'}{' '}
            Auto-updates every 5 minutes (informational only, not cash). Last updated {formatDateTime(store.marketPrices.updatedAt)}.
          </p>
        </div>
        <div className="flex bg-[#F5F7FB] dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] p-1 rounded-lg text-xs">
          <button type="button" onClick={() => setMode('qty')} className={`px-3 py-1 rounded-md cursor-pointer ${mode === 'qty' ? 'bg-[#10243A] text-white dark:bg-[#087F5B]' : 'text-[#66788A]'}`}>Quantities</button>
          <button type="button" onClick={() => setMode('value')} className={`px-3 py-1 rounded-md cursor-pointer ${mode === 'value' ? 'bg-[#10243A] text-white dark:bg-[#087F5B]' : 'text-[#66788A]'}`}>Estimated Value</button>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 flex flex-col">
          <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">Portfolio Mix (Est. {formatMoneyCompact(totalEst)})</h3>
          <div className="h-64 mt-2">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={rows.filter((r) => (mode === 'value' ? r.estValue > 0 : r.qty > 0))}
                  dataKey={mode === 'value' ? 'estValue' : 'qty'}
                  nameKey="name"
                  innerRadius={58}
                  outerRadius={92}
                  paddingAngle={2}
                >
                  {rows.filter((r) => (mode === 'value' ? r.estValue > 0 : r.qty > 0)).map((r) => (
                    <Cell key={r.def.id} fill={r.def.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(v: unknown) => [mode === 'value' ? formatMoney(Number(v), false) : formatResourceQty(Number(v)), mode === 'value' ? 'Est. Value' : 'Qty']} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                  <th className="py-2 pr-3 font-medium">Resource (API Field)</th>
                  <th className="py-2 px-3 font-medium text-right">Quantity</th>
                  <th className="py-2 px-3 font-medium text-right">Ref. Price</th>
                  <th className="py-2 pl-3 font-medium text-right">Est. Cash Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
                {rows.map(({ def, qty, price, estValue }) => (
                  <tr key={def.id}>
                    <td className="py-2.5 pr-3 font-medium text-[#172B40] dark:text-white flex items-center gap-2">
                      <ResourceIcon resource={def.id as ResourceKey} className="w-3.5 h-3.5 text-[#087F5B]" />
                      <span>{def.displayName}</span>
                      <span className="font-mono text-[10px] text-[#66788A]">{def.gameField}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#172B40] dark:text-white">{formatResourceQty(qty)} {def.unitLabel}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#66788A]">{formatMoney(price, false)}</td>
                    <td className="py-2.5 pl-3 text-right font-mono font-semibold tabular-nums text-[#172B40] dark:text-white">{formatMoney(estValue, false)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

export function RequestsPage({
  store,
  user,
  onRefresh,
  notify,
}: {
  store: BankStore;
  user: User;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
}) {
  const isStaff = hasCapability(store, user.role, 'approve_transfer_standard');
  const requests = isStaff
    ? store.transferRequests
    : store.transferRequests.filter((r) => r.requesterId === user.id || r.recipientId === user.nationId);

  const handleCancel = async (id: string) => {
    try {
      await api.cancelTransfer(user.id, id);
      await onRefresh();
      notify('info', 'Request cancelled', 'Any reserved funds have been released.');
    } catch (err) {
      notify('error', 'Cancel failed', err instanceof Error ? err.message : 'Unable to cancel');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Withdrawal &amp; Transfer Requests</h2>
        <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-0.5">Track requests submitted via website or Discord.</p>
      </div>

      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl overflow-hidden">
        {/* Mobile stacked cards */}
        <div className="md:hidden divide-y divide-[#E2E8F0] dark:divide-[#293C51] p-4">
          {requests.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#66788A]">No requests yet.</p>
          ) : (
            requests.map((r) => (
              <div key={r.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#172B40] dark:text-white">{r.requestRef}</span>
                  <StatusBadge status={r.status} />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-[#172B40] dark:text-white truncate">{r.recipientName}</span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-[#172B40] dark:text-white shrink-0">
                    {r.amounts.money ? formatMoney(r.amounts.money, false) : '$0'}
                  </span>
                </div>
                <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE]">
                  {formatDateTime(r.createdAt)} · {r.sourceChannel}
                  {summarizeResources(r.amounts) !== '—' ? ` · ${summarizeResources(r.amounts)}` : ''}
                </p>
                {(r.status === 'pending_approval' || r.status === 'approved') && (
                  <button
                    type="button"
                    onClick={() => handleCancel(r.id)}
                    className="w-full min-h-[44px] rounded-lg border border-rose-200 dark:border-rose-800 text-xs font-medium text-[#C43E4B] cursor-pointer"
                  >
                    Cancel Request
                  </button>
                )}
              </div>
            ))
          )}
        </div>
        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#66788A] bg-[#F5F7FB] dark:bg-[#0B1420]/60 border-b border-[#E2E8F0] dark:border-[#293C51]">
                <th className="py-3 pl-5 pr-3 font-medium">Reference</th>
                <th className="py-3 px-3 font-medium">Date</th>
                <th className="py-3 px-3 font-medium">Recipient</th>
                <th className="py-3 px-3 font-medium text-right">Cash</th>
                <th className="py-3 px-3 font-medium">Resources</th>
                <th className="py-3 px-3 font-medium">Channel</th>
                <th className="py-3 px-3 font-medium">Status</th>
                <th className="py-3 pl-3 pr-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
              {requests.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 pl-5 pr-3 font-mono font-semibold text-[#172B40] dark:text-white">{r.requestRef}</td>
                  <td className="py-3 px-3 text-[#66788A] whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                  <td className="py-3 px-3 text-[#172B40] dark:text-white whitespace-nowrap">{r.recipientName}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#172B40] dark:text-white">{r.amounts.money ? formatMoney(r.amounts.money, false) : '—'}</td>
                  <td className="py-3 px-3 text-[#66788A] whitespace-nowrap">{summarizeResources(r.amounts)}</td>
                  <td className="py-3 px-3 capitalize text-[#66788A]">{r.sourceChannel}</td>
                  <td className="py-3 px-3"><StatusBadge status={r.status} /></td>
                  <td className="py-3 pl-3 pr-5 text-right">
                    {(r.status === 'pending_approval' || r.status === 'approved') && (
                      <button
                        type="button"
                        onClick={() => handleCancel(r.id)}
                        className="text-[#C43E4B] hover:underline font-medium cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                    {r.gameRecordRef && <span className="font-mono text-[#66788A]">{r.gameRecordRef}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
