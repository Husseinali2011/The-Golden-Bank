import React, { useEffect, useMemo, useState } from 'react';
import { Download, Search, X } from 'lucide-react';
import { ALL_RESOURCE_KEYS, RESOURCE_REGISTRY, formatMoney, summarizeResources } from '../../../shared/resources';
import { hasCapability } from '../../../shared/banking';
import type { BankStore, BankTransaction, ResourceKey, User } from '../../../shared/types';
import { downloadCsv } from '../../lib/csv';
import { EmptyState, StatusBadge, TagPill, formatDateTime } from '../ui/Primitives';

const QUICK_FILTERS: Array<{ label: string; value: string }> = [
  { label: 'All Activity', value: 'all' },
  { label: 'Deposits', value: 'deposit' },
  { label: 'Taxes', value: 'tax' },
  { label: 'Withdrawals', value: 'withdrawal' },
  { label: 'Transfers', value: 'transfer' },
  { label: 'Grants', value: 'grant' },
  { label: 'Loans', value: 'loan' },
];

export function TransactionsPage({
  store,
  user,
  initialTag,
  onClearInitialTag,
  onSelectTransaction,
}: {
  store: BankStore;
  user: User;
  initialTag?: string;
  onClearInitialTag?: () => void;
  onSelectTransaction: (tx: BankTransaction) => void;
}) {
  const [quickCat, setQuickCat] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState<string>(initialTag ?? '');
  useEffect(() => {
    if (initialTag) {
      setTagFilter(initialTag);
      setPage(1);
    }
  }, [initialTag]);
  const [resourceFilter, setResourceFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [minCash, setMinCash] = useState<string>('');
  const [sortBy, setSortBy] = useState<'date' | 'cash' | 'type' | 'status'>('date');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const canViewAll = hasCapability(store, user.role, 'view_alliance_bank');

  const scoped = useMemo(() => {
    if (canViewAll) return store.transactions;
    if (!user.nationId) return [];
    return store.transactions.filter(
      (t) => t.senderId === user.nationId || t.receiverId === user.nationId
    );
  }, [store.transactions, user, canViewAll]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minVal = minCash ? Number(minCash) : 0;

    let list = scoped.filter((t) => {
      if (quickCat !== 'all') {
        if (quickCat === 'transfer' && t.category !== 'transfer' && t.category !== 'alliance_transfer') return false;
        else if (quickCat !== 'transfer' && t.category !== quickCat) return false;
      }
      if (tagFilter) {
        const slug = tagFilter.replace(/^#+/, '').toLowerCase();
        if (!t.autoTags.includes(slug) && !t.customTags.includes(slug)) return false;
      }
      if (resourceFilter && !(t.amounts[resourceFilter as ResourceKey] ?? 0)) return false;
      if (statusFilter && t.status !== statusFilter) return false;
      if (minVal > 0 && (t.amounts.money ?? 0) < minVal) return false;
      if (q) {
        const hay = `${t.transactionRef} ${t.senderName} ${t.receiverName} ${t.originalGameNote} ${t.autoTags.join(' ')} ${t.customTags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list = [...list].sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'date') cmp = a.gameTimestamp.localeCompare(b.gameTimestamp);
      else if (sortBy === 'cash') cmp = (a.amounts.money ?? 0) - (b.amounts.money ?? 0);
      else if (sortBy === 'type') cmp = a.category.localeCompare(b.category);
      else if (sortBy === 'status') cmp = a.status.localeCompare(b.status);
      return sortDir === 'desc' ? -cmp : cmp;
    });

    return list;
  }, [scoped, quickCat, tagFilter, resourceFilter, statusFilter, minCash, search, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const rows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  const handleExport = () => {
    downloadCsv(
      `orbis-transactions-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Transaction ID', 'Game ID', 'Date', 'Type', 'Sender', 'Receiver', 'Cash', 'Resources', 'Tags', 'Status', 'Original Note'],
      filtered.map((t) => [
        t.transactionRef,
        t.gameRecordId ?? '',
        t.gameTimestamp,
        t.category,
        t.senderName,
        t.receiverName,
        t.amounts.money ?? 0,
        ALL_RESOURCE_KEYS.filter((k) => k !== 'money' && t.amounts[k]).map((k) => `${k}:${t.amounts[k]}`).join(' '),
        [...t.autoTags, ...t.customTags].map((x) => `#${x}`).join(' '),
        t.status,
        t.originalGameNote,
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-[#21190B] dark:text-white">Transaction History</h2>
          <p className="text-xs text-[#6B5F4B] dark:text-[#B0A38A] mt-0.5">
            {filtered.length} matching records · Click any hashtag to filter
          </p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#1C160C] dark:text-white bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] hover:border-[#9A6B0A] rounded-lg cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Quick Category Filters */}
      <div className="flex flex-wrap items-center gap-1.5">
        {QUICK_FILTERS.map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => {
              setQuickCat(f.value);
              setPage(1);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
              quickCat === f.value
                ? 'bg-[#21190B] text-white dark:bg-[#9A6B0A]'
                : 'bg-white dark:bg-[#15120C] text-[#6B5F4B] dark:text-[#B0A38A] border border-[#E6DEC9] dark:border-[#352C1D] hover:text-[#21190B] dark:hover:text-white'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Search & Multi-filter bar */}
      <div className="bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-xl p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-[#6B5F4B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search ID, nation, note, or #tag..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#9A6B0A]"
          />
        </div>

        <select
          aria-label="Filter by resource"
          value={resourceFilter}
          onChange={(e) => {
            setResourceFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-xs rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
        >
          <option value="">All Resources</option>
          {RESOURCE_REGISTRY.map((r) => (
            <option key={r.id} value={r.id}>{r.displayName}</option>
          ))}
        </select>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-xs rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
        >
          <option value="">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="needs_review">Needs Review</option>
          <option value="failed">Failed</option>
          <option value="pending_approval">Pending Approval</option>
        </select>

        <input
          type="number"
          value={minCash}
          onChange={(e) => {
            setMinCash(e.target.value);
            setPage(1);
          }}
          placeholder="Min cash ($)"
          className="px-3 py-2 text-xs rounded-lg border border-[#E6DEC9] dark:border-[#352C1D] bg-[#FAF7F0] dark:bg-[#0C0A07] text-[#1C160C] dark:text-white"
        />
      </div>

      {tagFilter && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-[#6B5F4B] dark:text-[#B0A38A]">Active hashtag filter:</span>
          <TagPill tag={tagFilter} tagDefs={store.tags} active />
          <button
            type="button"
            onClick={() => {
              setTagFilter('');
              onClearInitialTag?.();
            }}
            className="inline-flex items-center gap-1 text-[#6B5F4B] hover:text-[#1C160C] dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" /> Clear
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-white dark:bg-[#15120C] border border-[#E6DEC9] dark:border-[#352C1D] rounded-2xl overflow-hidden">
        {rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No matching transactions"
              description="Try clearing your search or hashtag filter to inspect additional records."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setQuickCat('all');
                    setTagFilter('');
                    setResourceFilter('');
                    setStatusFilter('');
                    setMinCash('');
                  }}
                  className="px-4 py-2 text-xs font-semibold bg-[#21190B] text-white rounded-lg cursor-pointer"
                >
                  Reset Filters
                </button>
              }
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[#6B5F4B] dark:text-[#B0A38A] bg-[#FAF7F0] dark:bg-[#0C0A07]/60 border-b border-[#E6DEC9] dark:border-[#352C1D]">
                    <th className="py-3 pl-5 pr-3 font-medium">ID</th>
                    <th className="py-3 px-3 font-medium">
                      <button type="button" onClick={() => handleSort('date')} className="hover:text-[#21190B] dark:hover:text-white cursor-pointer">
                        Date {sortBy === 'date' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </button>
                    </th>
                    <th className="py-3 px-3 font-medium">
                      <button type="button" onClick={() => handleSort('type')} className="hover:text-[#21190B] dark:hover:text-white cursor-pointer">
                        Type {sortBy === 'type' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </button>
                    </th>
                    <th className="py-3 px-3 font-medium">Sender</th>
                    <th className="py-3 px-3 font-medium">Receiver</th>
                    <th className="py-3 px-3 font-medium text-right">
                      <button type="button" onClick={() => handleSort('cash')} className="hover:text-[#21190B] dark:hover:text-white cursor-pointer">
                        Cash {sortBy === 'cash' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </button>
                    </th>
                    <th className="py-3 px-3 font-medium">Resources</th>
                    <th className="py-3 px-3 font-medium">Tags</th>
                    <th className="py-3 pl-3 pr-5 font-medium">
                      <button type="button" onClick={() => handleSort('status')} className="hover:text-[#21190B] dark:hover:text-white cursor-pointer">
                        Status {sortBy === 'status' ? (sortDir === 'desc' ? '↓' : '↑') : ''}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6DEC9] dark:divide-[#352C1D]">
                  {rows.map((tx) => (
                    <tr
                      key={tx.id}
                      onClick={() => onSelectTransaction(tx)}
                      className="hover:bg-[#FAF7F0] dark:hover:bg-[#201B12]/60 transition-colors cursor-pointer"
                    >
                      <td className="py-3 pl-5 pr-3 font-mono text-[#6B5F4B] dark:text-[#B0A38A] whitespace-nowrap">
                        {tx.transactionRef}
                      </td>
                      <td className="py-3 px-3 text-[#6B5F4B] dark:text-[#B0A38A] whitespace-nowrap">
                        {formatDateTime(tx.gameTimestamp)}
                      </td>
                      <td className="py-3 px-3 font-medium text-[#1C160C] dark:text-white capitalize whitespace-nowrap">
                        {tx.category.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-3 text-[#1C160C] dark:text-white whitespace-nowrap">{tx.senderName}</td>
                      <td className="py-3 px-3 text-[#1C160C] dark:text-white whitespace-nowrap">{tx.receiverName}</td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap text-[#1C160C] dark:text-white">
                        {tx.amounts.money ? formatMoney(tx.amounts.money, false) : '—'}
                      </td>
                      <td className="py-3 px-3 text-[#6B5F4B] dark:text-[#B0A38A] whitespace-nowrap">
                        {summarizeResources(tx.amounts, 2)}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap gap-1">
                          {[...tx.autoTags, ...tx.customTags].slice(0, 4).map((t) => (
                            <TagPill
                              key={t}
                              tag={t}
                              tagDefs={store.tags}
                              active={tagFilter.replace(/^#/, '') === t}
                              onClick={(slug) => {
                                setTagFilter(slug);
                                setPage(1);
                              }}
                            />
                          ))}
                        </div>
                      </td>
                      <td className="py-3 pl-3 pr-5">
                        <StatusBadge status={tx.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="px-5 py-3 border-t border-[#E6DEC9] dark:border-[#352C1D] flex items-center justify-between text-xs text-[#6B5F4B] dark:text-[#B0A38A]">
              <span>Page {currentPage} of {totalPages}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1 rounded-md border border-[#E6DEC9] dark:border-[#352C1D] disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1 rounded-md border border-[#E6DEC9] dark:border-[#352C1D] disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
