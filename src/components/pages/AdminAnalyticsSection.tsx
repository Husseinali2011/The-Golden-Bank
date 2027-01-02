import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, Search } from 'lucide-react';
import { calculateEstimatedValue } from '../../../shared/banking';
import { formatMoney, formatMoneyCompact, summarizeResources } from '../../../shared/resources';
import type { BankTransaction, TransactionCategory } from '../../../shared/types';
import type { BootstrapResponse } from '../../types/app';
import { StatusBadge, formatDateTime } from '../ui/Primitives';

const OUTGOING_CATEGORIES = new Set<TransactionCategory>([
  'withdrawal',
  'grant',
  'loan',
  'refund',
  'treasury',
  'alliance_transfer',
]);

const CATEGORY_LABELS: Record<string, string> = {
  withdrawal: 'Withdrawals',
  grant: 'Grants',
  loan: 'Loans',
  refund: 'Refunds',
  treasury: 'Treasury',
  alliance_transfer: 'Alliance Transfers',
};

const CATEGORY_COLORS: Record<string, string> = {
  withdrawal: '#F59E0B',
  grant: '#14B8A6',
  loan: '#6366F1',
  refund: '#38BDF8',
  treasury: '#64748B',
  alliance_transfer: '#A855F7',
};

type RangeKey = '7d' | '30d' | '90d' | 'all';

function getCutoffMs(range: RangeKey): number {
  if (range === 'all') return 0;
  const days = range === '7d' ? 7 : range === '30d' ? 30 : 90;
  return Date.now() - days * 86_400_000;
}

export function AdminAnalyticsSection({ data }: { data: BootstrapResponse }) {
  const { store } = data;
  const prices = store.marketPrices.prices;

  const [range, setRange] = useState<RangeKey>('30d');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const cutoff = useMemo(() => getCutoffMs(range), [range]);

  const inRangeTxs = useMemo(
    () =>
      store.transactions.filter((t) => {
        if (cutoff === 0) return true;
        const ts = Date.parse(t.gameTimestamp);
        return Number.isNaN(ts) || ts >= cutoff;
      }),
    [cutoff, store.transactions]
  );

  const inRangeTaxes = useMemo(
    () =>
      store.taxRecords.filter((t) => {
        if (cutoff === 0) return true;
        const ts = Date.parse(t.taxTimestamp);
        return Number.isNaN(ts) || ts >= cutoff;
      }),
    [cutoff, store.taxRecords]
  );

  const outgoingTxs = useMemo(
    () =>
      inRangeTxs.filter(
        (t) =>
          OUTGOING_CATEGORIES.has(t.category) &&
          t.status !== 'rejected' &&
          t.status !== 'cancelled' &&
          (t.senderType === 'alliance' || t.senderGameId === store.alliance.gameAllianceId)
      ),
    [inRangeTxs, store.alliance.gameAllianceId]
  );

  const depositTxs = useMemo(
    () => inRangeTxs.filter((t) => t.category === 'deposit' && t.status === 'completed'),
    [inRangeTxs]
  );

  const summary = useMemo(() => {
    let spentCash = 0;
    let spentEstTotal = 0;
    let depositCash = 0;
    let depositEstTotal = 0;
    let taxCash = 0;
    let taxEstTotal = 0;

    for (const tx of outgoingTxs) {
      spentCash += tx.amounts.money ?? 0;
      spentEstTotal += calculateEstimatedValue(tx.amounts, prices);
    }
    for (const tx of depositTxs) {
      depositCash += tx.amounts.money ?? 0;
      depositEstTotal += calculateEstimatedValue(tx.amounts, prices);
    }
    for (const rec of inRangeTaxes) {
      taxCash += rec.amounts.money ?? 0;
      taxEstTotal += calculateEstimatedValue(rec.amounts, prices);
    }
    return { spentCash, spentEstTotal, depositCash, depositEstTotal, taxCash, taxEstTotal };
  }, [depositTxs, inRangeTaxes, outgoingTxs, prices]);

  // 1. Spending over time + Deposits vs Taxes (kept separate)
  const timelineData = useMemo(() => {
    const map = new Map<
      string,
      { day: string; label: string; spent: number; deposits: number; taxes: number }
    >();
    const ensure = (iso: string) => {
      const day = iso ? iso.slice(0, 10) : 'Unknown';
      let row = map.get(day);
      if (!row) {
        const dt = Date.parse(day);
        const label = Number.isNaN(dt)
          ? day
          : new Date(dt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        row = { day, label, spent: 0, deposits: 0, taxes: 0 };
        map.set(day, row);
      }
      return row;
    };

    for (const tx of outgoingTxs) {
      ensure(tx.gameTimestamp).spent += Math.round(calculateEstimatedValue(tx.amounts, prices));
    }
    for (const tx of depositTxs) {
      ensure(tx.gameTimestamp).deposits += Math.round(calculateEstimatedValue(tx.amounts, prices));
    }
    for (const rec of inRangeTaxes) {
      ensure(rec.taxTimestamp).taxes += Math.round(calculateEstimatedValue(rec.amounts, prices));
    }

    return Array.from(map.values()).sort((a, b) => a.day.localeCompare(b.day));
  }, [depositTxs, inRangeTaxes, outgoingTxs, prices]);

  // 2. Spending by category ("On What")
  const byCategoryData = useMemo(() => {
    const map = new Map<string, { category: string; label: string; value: number; cash: number; count: number; color: string }>();
    for (const tx of outgoingTxs) {
      const key = tx.category;
      const cur = map.get(key) ?? {
        category: key,
        label: CATEGORY_LABELS[key] ?? key,
        value: 0,
        cash: 0,
        count: 0,
        color: CATEGORY_COLORS[key] ?? '#64748B',
      };
      cur.cash += tx.amounts.money ?? 0;
      cur.value += calculateEstimatedValue(tx.amounts, prices);
      cur.count += 1;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.value - a.value);
  }, [outgoingTxs, prices]);

  // 3. Top recipients ("To Whom")
  const topRecipients = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        gameId: number | null;
        type: 'nation' | 'alliance' | 'system';
        cash: number;
        totalEst: number;
        count: number;
        categories: Set<string>;
      }
    >();
    for (const tx of outgoingTxs) {
      const key = `${tx.receiverType}:${tx.receiverId}`;
      const cur = map.get(key) ?? {
        key,
        name: tx.receiverName,
        gameId: tx.receiverGameId,
        type: tx.receiverType,
        cash: 0,
        totalEst: 0,
        count: 0,
        categories: new Set<string>(),
      };
      cur.cash += tx.amounts.money ?? 0;
      cur.totalEst += calculateEstimatedValue(tx.amounts, prices);
      cur.count += 1;
      cur.categories.add(CATEGORY_LABELS[tx.category] ?? tx.category);
      map.set(key, cur);
    }
    return Array.from(map.values())
      .map((r) => ({ ...r, categoriesLabel: Array.from(r.categories).join(', ') }))
      .sort((a, b) => b.totalEst - a.totalEst)
      .slice(0, 10);
  }, [outgoingTxs, prices]);

  // 4. Filterable full outgoing table
  const filteredTableRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return outgoingTxs.filter((tx) => {
      if (catFilter !== 'all' && tx.category !== catFilter) return false;
      if (!q) return true;
      return (
        tx.receiverName.toLowerCase().includes(q) ||
        tx.transactionRef.toLowerCase().includes(q) ||
        tx.originalGameNote.toLowerCase().includes(q) ||
        String(tx.receiverGameId ?? '').includes(q)
      );
    });
  }, [catFilter, outgoingTxs, search]);

  const handleExportCsv = () => {
    const headers = [
      'Ref',
      'Date',
      'Category',
      'Recipient',
      'Recipient ID',
      'Cash ($)',
      'Resources',
      'Est Total Value ($)',
      'Game Note',
      'Status',
    ];
    const escape = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = filteredTableRows.map((tx: BankTransaction) => [
      tx.transactionRef,
      tx.gameTimestamp,
      CATEGORY_LABELS[tx.category] ?? tx.category,
      tx.receiverName,
      tx.receiverGameId ?? '',
      Math.round((tx.amounts.money ?? 0) * 100) / 100,
      summarizeResources(tx.amounts, 12),
      Math.round(calculateEstimatedValue(tx.amounts, prices)),
      tx.originalGameNote,
      tx.status,
    ]);
    const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `alliance-spending-${range}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-display font-bold text-[#21190B] dark:text-white">
            Alliance Spending &amp; Flow Analytics
          </h3>
          <p className="text-xs text-[#6B5F4B] dark:text-[#B0A38A]">
            How much was spent, on what, to whom — with member deposits and non-withdrawable taxes strictly separated.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex p-1 rounded-lg bg-[#FAF7F0] dark:bg-[#0C0A07] border border-[#E6DEC9] dark:border-[#352C1D] text-[11px]">
            {(['7d', '30d', '90d', 'all'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-2.5 py-1 rounded-md font-medium uppercase cursor-pointer transition-colors ${
                  range === r
                    ? 'bg-[#9A6B0A] text-white dark:bg-[#D4A017] dark:text-[#161005]'
                    : 'text-[#6B5F4B] hover:text-[#1C160C] dark:hover:text-[#F5EFE1]'
                }`}
              >
                {r === 'all' ? 'All' : r}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredTableRows.length === 0}
            className="min-h-[34px] px-3 py-1.5 rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-white dark:bg-[#15120C] text-xs font-medium text-[#1C160C] dark:text-white inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      {/* Period Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] p-4">
          <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A]">Total Outgoing Cash</p>
          <p className="mt-1 font-mono text-lg font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {formatMoney(summary.spentCash, false)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B5F4B]">{outgoingTxs.length} payouts</p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] p-4">
          <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A]">Est. Total Value Spent</p>
          <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#21190B] dark:text-white">
            {formatMoney(summary.spentEstTotal, false)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B5F4B]">Cash + priced resources</p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] p-4">
          <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A]">Member Deposits (Withdrawable)</p>
          <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[#15803D] dark:text-emerald-400">
            {formatMoney(summary.depositEstTotal, false)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B5F4B]">{formatMoney(summary.depositCash, false)} cash · {depositTxs.length} tx</p>
        </div>
        <div className="rounded-xl bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] p-4">
          <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A]">Taxes Collected (Non-Withdrawable)</p>
          <p className="mt-1 font-mono text-lg font-bold tabular-nums text-sky-600 dark:text-sky-400">
            {formatMoney(summary.taxEstTotal, false)}
          </p>
          <p className="mt-0.5 text-[11px] text-[#6B5F4B]">{formatMoney(summary.taxCash, false)} cash · {inRangeTaxes.length} records</p>
        </div>
      </div>

      {/* Charts Row 1 */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] p-5">
          <h4 className="text-sm font-semibold text-[#21190B] dark:text-white mb-1">Spending Over Time</h4>
          <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A] mb-4">Estimated total value sent out per day</p>
          {timelineData.length === 0 ? (
            <div className="h-56 flex items-center justify-center rounded-xl bg-[#FAF7F0] dark:bg-[#0C0A07]/50 text-xs text-[#6B5F4B]">
              No outgoing payouts recorded in this timeframe yet.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timelineData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="spendGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#D4A017" stopOpacity={0.42} />
                      <stop offset="95%" stopColor="#D4A017" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#5A4A2E" opacity={0.28} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#B0A38A' }} axisLine={false} tickLine={false} />
                  <YAxis width={58} tick={{ fontSize: 11, fill: '#B0A38A' }} axisLine={false} tickLine={false} tickFormatter={(v) => formatMoneyCompact(Number(v))} />
                  <Tooltip
                    formatter={(v: unknown) => [formatMoney(Number(v), false), 'Spent (Est.)']}
                    contentStyle={{ backgroundColor: '#15120C', borderColor: '#352C1D', borderRadius: 10, fontSize: 12, color: '#F5EFE1' }}
                  />
                  <Area type="monotone" dataKey="spent" stroke="#D4A017" strokeWidth={2.25} fill="url(#spendGrad)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] p-5">
          <h4 className="text-sm font-semibold text-[#21190B] dark:text-white mb-1">Spent On What (By Category)</h4>
          <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A] mb-4">Withdrawals, grants, loans, refunds &amp; transfers</p>
          {byCategoryData.length === 0 ? (
            <div className="h-56 flex items-center justify-center rounded-xl bg-[#FAF7F0] dark:bg-[#0C0A07]/50 text-xs text-[#6B5F4B]">
              No category spending yet.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byCategoryData} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#B0A38A' }} axisLine={false} tickLine={false} tickFormatter={(v) => formatMoneyCompact(Number(v))} />
                  <YAxis type="category" dataKey="label" width={104} tick={{ fontSize: 11, fill: '#B0A38A' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(v: unknown) => [formatMoney(Number(v), false), 'Est. Value']}
                    contentStyle={{ backgroundColor: '#15120C', borderColor: '#352C1D', borderRadius: 10, fontSize: 12, color: '#fff' }}
                  />
                  <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                    {byCategoryData.map((entry) => (
                      <Cell key={entry.category} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Charts Row 2: Deposits vs Taxes + Top Recipients */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] p-5">
          <h4 className="text-sm font-semibold text-[#21190B] dark:text-white mb-1">
            Deposits vs. Taxes Collected (Kept Separate)
          </h4>
          <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A] mb-4">
            Green = withdrawable member deposits · Blue = non-withdrawable alliance taxes
          </p>
          {timelineData.length === 0 ? (
            <div className="h-56 flex items-center justify-center rounded-xl bg-[#FAF7F0] dark:bg-[#0C0A07]/50 text-xs text-[#6B5F4B]">
              No deposit or tax records synced in this timeframe.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={timelineData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#352C1D" opacity={0.25} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#B0A38A' }} axisLine={false} tickLine={false} />
                  <YAxis width={58} tick={{ fontSize: 11, fill: '#B0A38A' }} axisLine={false} tickLine={false} tickFormatter={(v) => formatMoneyCompact(Number(v))} />
                  <Tooltip
                    formatter={(v: unknown, name: unknown) => [
                      formatMoney(Number(v), false),
                      name === 'deposits' ? 'Member Deposits (Withdrawable)' : 'Taxes (Non-Withdrawable)',
                    ]}
                    contentStyle={{ backgroundColor: '#15120C', borderColor: '#352C1D', borderRadius: 10, fontSize: 12, color: '#fff' }}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="deposits" name="Deposits" fill="#10B981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="taxes" name="Taxes" fill="#38BDF8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] p-5">
          <h4 className="text-sm font-semibold text-[#21190B] dark:text-white mb-1">Top Recipients (To Whom)</h4>
          <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A] mb-4">Highest total outgoing value by nation or alliance</p>
          {topRecipients.length === 0 ? (
            <div className="h-56 flex items-center justify-center rounded-xl bg-[#FAF7F0] dark:bg-[#0C0A07]/50 text-xs text-[#6B5F4B]">
              No recipients recorded yet.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
              {topRecipients.map((r, idx) => {
                const maxVal = topRecipients[0]?.totalEst || 1;
                const pct = Math.max(4, Math.round((r.totalEst / maxVal) * 100));
                return (
                  <div key={r.key} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[#1C160C] dark:text-white font-medium">
                        {idx + 1}. {r.name}{' '}
                        <span className="font-mono text-[10px] text-[#6B5F4B]">
                          #{r.gameId ?? '—'}
                        </span>
                      </span>
                      <span className="font-mono font-semibold tabular-nums text-[#21190B] dark:text-white shrink-0">
                        {formatMoney(r.totalEst, false)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#FAF7F0] dark:bg-[#0C0A07] overflow-hidden">
                      <div className="h-full rounded-full bg-gradient-to-r from-[#9A6B0A] to-[#E5BE4E]" style={{ width: `${pct}%` }} />
                    </div>
                    <p className="text-[10px] text-[#6B5F4B] dark:text-[#B0A38A]">
                      {r.count} payout{r.count === 1 ? '' : 's'} · {r.categoriesLabel} · Cash {formatMoney(r.cash, false)}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Full Outgoing Data Table */}
      <div className="rounded-2xl bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold text-[#21190B] dark:text-white">
              All Spending Data ({filteredTableRows.length})
            </h4>
            <p className="text-[11px] text-[#6B5F4B] dark:text-[#B0A38A]">
              Every recorded outgoing transaction with recipient, purpose, cash, resources, and Locutus bank note.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              aria-label="Filter spending category"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="min-h-[38px] px-3 py-1.5 text-xs rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
            >
              <option value="all">All Categories</option>
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6B5F4B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search recipient, ref, note..."
                className="w-full sm:w-52 min-h-[38px] pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
              />
            </div>
          </div>
        </div>

        {filteredTableRows.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#6B5F4B] bg-[#FAF7F0] dark:bg-[#0C0A07]/50 rounded-xl">
            No outgoing transactions match this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[#6B5F4B] border-b border-[#E6DEC9] dark:border-[#352C1D]">
                  <th className="py-2 pr-3 font-medium">Ref</th>
                  <th className="py-2 px-3 font-medium">Date</th>
                  <th className="py-2 px-3 font-medium">Category</th>
                  <th className="py-2 px-3 font-medium">To Whom</th>
                  <th className="py-2 px-3 font-medium text-right">Cash</th>
                  <th className="py-2 px-3 font-medium">Resources</th>
                  <th className="py-2 px-3 font-medium text-right">Est. Value</th>
                  <th className="py-2 px-3 font-medium">Bank Note</th>
                  <th className="py-2 pl-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6DEC9] dark:divide-[#352C1D]">
                {filteredTableRows.slice(0, 100).map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 pr-3 font-mono text-[#6B5F4B] whitespace-nowrap">{tx.transactionRef}</td>
                    <td className="py-2.5 px-3 text-[#6B5F4B] whitespace-nowrap">{formatDateTime(tx.gameTimestamp)}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-[#1C160C] dark:text-white font-medium">
                      {CATEGORY_LABELS[tx.category] ?? tx.category}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-[#1C160C] dark:text-white">
                      {tx.receiverName} <span className="font-mono text-[10px] text-[#6B5F4B]">#{tx.receiverGameId ?? '—'}</span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400 whitespace-nowrap">
                      {tx.amounts.money ? formatMoney(tx.amounts.money, false) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[#6B5F4B] dark:text-[#B0A38A] whitespace-nowrap">
                      {summarizeResources(tx.amounts)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-[#21190B] dark:text-white whitespace-nowrap">
                      {formatMoney(calculateEstimatedValue(tx.amounts, prices), false)}
                    </td>
                    <td className="py-2.5 px-3 text-[#6B5F4B] dark:text-[#B0A38A] max-w-[220px] truncate" title={tx.originalGameNote}>
                      {tx.originalGameNote || '—'}
                    </td>
                    <td className="py-2.5 pl-3"><StatusBadge status={tx.status} /></td>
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
