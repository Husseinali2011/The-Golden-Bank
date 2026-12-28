import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import {
  ALL_RESOURCE_KEYS,
  RESOURCE_MAP,
  RESOURCE_REGISTRY,
  formatMoney,
  formatResourceQty,
} from '../../../shared/resources';
import { hasCapability, sumAmountsList } from '../../../shared/banking';
import type { ReconciliationItem, ResourceKey, User } from '../../../shared/types';
import type { BootstrapResponse } from '../../types/app';
import { downloadCsv } from '../../lib/csv';
import { Modal, NationFlag, StatCard, StatusBadge, formatDateTime } from '../ui/Primitives';
import { api } from '../../lib/api';

export function AllianceBankPage({ data }: { data: BootstrapResponse }) {
  const { store, derived } = data;
  const totals = derived.allianceTotals;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Alliance Bank Overview</h2>
        <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-0.5">
          {store.alliance.name} (#{store.alliance.gameAllianceId}) · Clear separation between confirmed holdings, member obligations, and treasury.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Confirmed Game Bank Cash" value={formatMoney(totals.confirmedHoldings.money, false)} />
        <StatCard label="Member Deposit Obligations" value={formatMoney(totals.memberObligations.money, false)} subtext="Belongs to members" />
        <StatCard label="Alliance Treasury Cash" value={formatMoney(totals.treasuryTotal.money, false)} tone="positive" subtext={`Available: ${formatMoney(totals.treasuryAvailable.money, false)}`} />
        <StatCard label="Reserved (Pending)" value={formatMoney(totals.totalReserved.money, false)} tone="warning" />
      </div>

      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-6">
        <h3 className="text-sm font-semibold text-[#10243A] dark:text-white mb-4">Independent Resource Allocation</h3>
        {/* Mobile stacked cards */}
        <div className="md:hidden divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
          {derived.reconciliationRows.map((row) => {
            const fmt = (v: number) => (row.resource === 'money' ? formatMoney(v, false) : formatResourceQty(v));
            return (
              <div key={row.resource} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#172B40] dark:text-white">{row.displayName}</span>
                  <StatusBadge status={row.status} />
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  <span className="text-[#66788A]">Game: <strong className="font-mono text-[#172B40] dark:text-white">{fmt(row.confirmedHoldings)}</strong></span>
                  <span className="text-[#66788A]">Owed: <strong className="font-mono text-[#172B40] dark:text-white">{fmt(row.memberAllocations)}</strong></span>
                  <span className="text-[#66788A]">Treasury: <strong className="font-mono text-[#16805D] dark:text-emerald-400">{fmt(row.treasuryAllocation)}</strong></span>
                  <span className="text-[#66788A]">Diff: <strong className="font-mono text-[#172B40] dark:text-white">{row.difference === 0 ? '0' : fmt(row.difference)}</strong></span>
                </div>
              </div>
            );
          })}
        </div>
        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                <th className="py-2.5 pr-3 font-medium">Resource</th>
                <th className="py-2.5 px-3 font-medium text-right">Confirmed Game</th>
                <th className="py-2.5 px-3 font-medium text-right">Members Owed</th>
                <th className="py-2.5 px-3 font-medium text-right">Treasury</th>
                <th className="py-2.5 px-3 font-medium text-right">Reserved</th>
                <th className="py-2.5 px-3 font-medium text-right">Diff</th>
                <th className="py-2.5 pl-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
              {derived.reconciliationRows.map((row) => (
                <tr key={row.resource}>
                  <td className="py-2.5 pr-3 font-medium text-[#172B40] dark:text-white">{row.displayName}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#172B40] dark:text-white">
                    {row.resource === 'money' ? formatMoney(row.confirmedHoldings, false) : formatResourceQty(row.confirmedHoldings)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#66788A]">
                    {row.resource === 'money' ? formatMoney(row.memberAllocations, false) : formatResourceQty(row.memberAllocations)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#16805D] dark:text-emerald-400">
                    {row.resource === 'money' ? formatMoney(row.treasuryAllocation, false) : formatResourceQty(row.treasuryAllocation)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {row.reservedAmount > 0 ? (row.resource === 'money' ? formatMoney(row.reservedAmount, false) : formatResourceQty(row.reservedAmount)) : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-[#172B40] dark:text-white">
                    {row.difference === 0 ? '0' : row.resource === 'money' ? formatMoney(row.difference, false) : formatResourceQty(row.difference)}
                  </td>
                  <td className="py-2.5 pl-3"><StatusBadge status={row.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function MemberAccountsPage({ data }: { data: BootstrapResponse }) {
  const { store, derived } = data;
  const [search, setSearch] = useState('');

  const rows = store.nations
    .filter((n) => !search.trim() || n.name.toLowerCase().includes(search.toLowerCase()) || String(n.gameNationId).includes(search))
    .map((n) => {
      const acc = store.accounts.find((a) => a.category === 'member_deposit' && a.ownerId === n.id);
      const bal = acc ? derived.accountBalances[acc.id] : null;
      const bracket = store.taxBrackets.find((b) => b.id === n.taxBracketId);
      return { nation: n, acc, bal, bracket };
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Member Accounts</h2>
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">{store.nations.length} nations in {store.alliance.name}</p>
        </div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search nation or ID..."
          className="min-h-[44px] sm:min-h-[36px] px-3.5 py-2 text-base sm:text-xs rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#132235] text-[#172B40] dark:text-white w-full sm:w-64"
        />
      </div>

      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl overflow-hidden">
        {/* Mobile stacked cards */}
        <div className="md:hidden divide-y divide-[#E2E8F0] dark:divide-[#293C51] p-4">
          {rows.map(({ nation, bal, bracket }) => (
            <div key={nation.id} className="py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#172B40] dark:text-white flex items-center gap-2">
                  <NationFlag code={nation.flagCode} size="sm" />
                  <span className="truncate">{nation.name}</span>
                </p>
                <p className="text-[11px] text-[#66788A] mt-0.5 truncate">
                  #{nation.gameNationId} · {nation.leaderName}{bracket ? ` · ${bracket.name}` : ''}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-mono text-sm font-semibold tabular-nums text-[#172B40] dark:text-white">
                  {bal ? formatMoney(bal.available.money, false) : '—'}
                </p>
                {bal && bal.reserved.money > 0 && (
                  <p className="font-mono text-[10px] text-amber-700 dark:text-amber-400">
                    Res. {formatMoney(bal.reserved.money, false)}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#66788A] bg-[#F5F7FB] dark:bg-[#0B1420]/60 border-b border-[#E2E8F0] dark:border-[#293C51]">
                <th className="py-3 pl-5 pr-3 font-medium">Nation</th>
                <th className="py-3 px-3 font-medium">Leader</th>
                <th className="py-3 px-3 font-medium">Bracket</th>
                <th className="py-3 px-3 font-medium text-right">Available Cash</th>
                <th className="py-3 px-3 font-medium text-right">Reserved</th>
                <th className="py-3 px-3 font-medium text-right">Gasoline</th>
                <th className="py-3 pl-3 pr-5 font-medium text-right">Food</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
              {rows.map(({ nation, bal, bracket }) => (
                <tr key={nation.id} className="hover:bg-[#F5F7FB] dark:hover:bg-[#1A2C41]/40">
                  <td className="py-3 pl-5 pr-3 font-medium text-[#172B40] dark:text-white">
                    <div className="flex items-center gap-2.5 whitespace-nowrap">
                      <NationFlag code={nation.flagCode} size="sm" />
                      <span>{nation.name}</span>
                      <span className="font-mono text-[10px] text-[#66788A]">#{nation.gameNationId}</span>
                    </div>
                  </td>
                  <td className="py-3 px-3 text-[#66788A] whitespace-nowrap">{nation.leaderName}</td>
                  <td className="py-3 px-3 text-[#66788A] whitespace-nowrap">{bracket?.name ?? '—'}</td>
                  <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-[#172B40] dark:text-white">
                    {bal ? formatMoney(bal.available.money, false) : '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                    {bal && bal.reserved.money > 0 ? formatMoney(bal.reserved.money, false) : '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#66788A]">
                    {bal ? formatResourceQty(bal.available.gasoline) : '—'}
                  </td>
                  <td className="py-3 pl-3 pr-5 text-right font-mono tabular-nums text-[#66788A]">
                    {bal ? formatResourceQty(bal.available.food) : '—'}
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

export function ReconciliationPage({
  data,
  user,
  onRefresh,
  notify,
}: {
  data: BootstrapResponse;
  user: User;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
}) {
  const { store, derived } = data;
  const [selectedItem, setSelectedItem] = useState<ReconciliationItem | null>(null);
  const [resolveAction, setResolveAction] = useState<'allocate_treasury' | 'assign_member' | 'mark_reviewed'>('allocate_treasury');
  const [nationId, setNationId] = useState(store.nations[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjAccountId, setAdjAccountId] = useState('acc-treasury');
  const [adjResource, setAdjResource] = useState<ResourceKey>('money');
  const [adjAmount, setAdjAmount] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const canAdjust = hasCapability(store, user.role, 'create_adjustment');

  const handleResolve = async () => {
    if (!selectedItem) return;
    try {
      await api.resolveRecon(user.id, selectedItem.id, {
        action: resolveAction,
        nationId: resolveAction === 'assign_member' ? nationId : undefined,
        note: note || 'Resolved after reviewing game bank record',
      });
      setSelectedItem(null);
      setNote('');
      await onRefresh();
      notify('success', 'Reconciliation item updated');
    } catch (err) {
      notify('error', 'Failed to resolve', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleAdjustment = async () => {
    try {
      await api.createAdjustment(user.id, {
        accountId: adjAccountId,
        resource: adjResource,
        amount: Number(adjAmount),
        reason: adjReason,
      });
      setAdjOpen(false);
      setAdjAmount('');
      setAdjReason('');
      await onRefresh();
      notify('success', 'Adjustment posted', 'Compensating ledger entry created with full audit trail.');
    } catch (err) {
      notify('error', 'Adjustment failed', err instanceof Error ? err.message : 'Error');
    }
  };

  const unresolved = store.reconciliationItems.filter((i) => i.status === 'unresolved');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Reconciliation</h2>
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">
            Compares confirmed Politics &amp; War holdings against member + treasury allocations independently per resource.
          </p>
        </div>
        {canAdjust && (
          <button
            type="button"
            onClick={() => setAdjOpen(true)}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#10243A] dark:bg-[#087F5B] rounded-lg cursor-pointer"
          >
            Create Documented Adjustment
          </button>
        )}
      </div>

      {/* Unresolved queue */}
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 space-y-3">
        <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">
          Unresolved Discrepancies ({unresolved.length})
        </h3>
        {unresolved.length === 0 ? (
          <p className="text-xs text-[#16805D] dark:text-emerald-400">All reconciliation items are resolved.</p>
        ) : (
          unresolved.map((item) => (
            <div
              key={item.id}
              className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div>
                <p className="font-semibold text-[#172B40] dark:text-white">
                  {RESOURCE_MAP[item.resource].displayName}:{' '}
                  <span className="font-mono">
                    {item.resource === 'money' ? formatMoney(item.difference) : formatResourceQty(item.difference)}
                  </span>{' '}
                  · Ref <span className="font-mono">{item.sourceReference}</span>
                </p>
                <p className="text-[#66788A] dark:text-[#9AABBE] mt-0.5">{item.possibleReason}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedItem(item)}
                className="px-3.5 py-1.5 font-semibold text-white bg-[#10243A] dark:bg-[#087F5B] rounded-lg whitespace-nowrap cursor-pointer"
              >
                Resolve Item
              </button>
            </div>
          ))
        )}
      </div>

      {/* Full comparison table */}
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6">
        <h3 className="text-sm font-semibold text-[#10243A] dark:text-white mb-4">Resource-by-Resource Balance Check</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                <th className="py-2 pr-3 font-medium">Resource</th>
                <th className="py-2 px-3 font-medium text-right">Confirmed Game</th>
                <th className="py-2 px-3 font-medium text-right">Member Alloc.</th>
                <th className="py-2 px-3 font-medium text-right">Treasury Alloc.</th>
                <th className="py-2 px-3 font-medium text-right">Difference</th>
                <th className="py-2 pl-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
              {derived.reconciliationRows.map((row) => (
                <tr key={row.resource}>
                  <td className="py-2.5 pr-3 font-medium text-[#172B40] dark:text-white">{row.displayName}</td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#172B40] dark:text-white">
                    {row.resource === 'money' ? formatMoney(row.confirmedHoldings, false) : formatResourceQty(row.confirmedHoldings)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#66788A]">
                    {row.resource === 'money' ? formatMoney(row.memberAllocations, false) : formatResourceQty(row.memberAllocations)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#66788A]">
                    {row.resource === 'money' ? formatMoney(row.treasuryAllocation, false) : formatResourceQty(row.treasuryAllocation)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums text-[#172B40] dark:text-white">
                    {row.difference === 0 ? '0' : row.resource === 'money' ? formatMoney(row.difference, false) : formatResourceQty(row.difference)}
                  </td>
                  <td className="py-2.5 pl-3"><StatusBadge status={row.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={Boolean(selectedItem)} onClose={() => setSelectedItem(null)} title="Resolve Reconciliation Item">
        <div className="space-y-4 text-xs">
          <p className="text-[#66788A]">{selectedItem?.possibleReason}</p>
          <div>
            <label htmlFor="recon-action" className="block font-medium text-[#172B40] dark:text-white mb-1">Resolution Action</label>
            <select
              id="recon-action"
              value={resolveAction}
              onChange={(e) => setResolveAction(e.target.value as typeof resolveAction)}
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#0B1420] text-[#172B40] dark:text-white"
            >
              <option value="allocate_treasury">Allocate to Alliance Treasury</option>
              <option value="assign_member">Assign Deposit to Member Nation</option>
              <option value="mark_reviewed">Mark Reviewed (Leave Unallocated)</option>
            </select>
          </div>
          {resolveAction === 'assign_member' && (
            <div>
              <label htmlFor="recon-nation" className="block font-medium text-[#172B40] dark:text-white mb-1">Target Member Nation</label>
              <select
                id="recon-nation"
                value={nationId}
                onChange={(e) => setNationId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#0B1420] text-[#172B40] dark:text-white"
              >
                {store.nations.map((n) => (
                  <option key={n.id} value={n.id}>{n.name} (#{n.gameNationId})</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="recon-note" className="block font-medium text-[#172B40] dark:text-white mb-1">Documented Reason</label>
            <input
              id="recon-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Confirmed via Discord ticket #44"
              className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#0B1420] text-[#172B40] dark:text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSelectedItem(null)} className="px-4 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] cursor-pointer">Cancel</button>
            <button type="button" onClick={handleResolve} className="px-4 py-2 font-semibold text-white bg-[#087F5B] rounded-lg cursor-pointer">Save Resolution</button>
          </div>
        </div>
      </Modal>

      <Modal open={adjOpen} onClose={() => setAdjOpen(false)} title="Create Manual Ledger Adjustment" subtitle="Preserves all historical entries using compensating records tagged #adjustments.">
        <div className="space-y-4 text-xs">
          <div>
            <label htmlFor="adj-acc" className="block font-medium mb-1">Account</label>
            <select id="adj-acc" value={adjAccountId} onChange={(e) => setAdjAccountId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#0B1420]">
              {store.accounts.map((a) => <option key={a.id} value={a.id}>{a.ownerName} ({a.accountCode})</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="adj-res" className="block font-medium mb-1">Resource</label>
              <select id="adj-res" value={adjResource} onChange={(e) => setAdjResource(e.target.value as ResourceKey)} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#0B1420]">
                {RESOURCE_REGISTRY.map((r) => <option key={r.id} value={r.id}>{r.displayName}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="adj-amt" className="block font-medium mb-1">Signed Amount (+/-)</label>
              <input id="adj-amt" type="number" value={adjAmount} onChange={(e) => setAdjAmount(e.target.value)} placeholder="e.g. 500000 or -250" className="w-full px-3 py-2 font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#0B1420]" />
            </div>
          </div>
          <div>
            <label htmlFor="adj-reason" className="block font-medium mb-1">Reason (Required)</label>
            <input id="adj-reason" type="text" value={adjReason} onChange={(e) => setAdjReason(e.target.value)} placeholder="Opening correction or audited error fix" className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#0B1420]" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAdjOpen(false)} className="px-4 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] cursor-pointer">Cancel</button>
            <button type="button" onClick={handleAdjustment} className="px-4 py-2 font-semibold text-white bg-[#087F5B] rounded-lg cursor-pointer">Post Adjustment</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function ReportsPage({ data }: { data: BootstrapResponse }) {
  const { store, derived } = data;
  const [reportType, setReportType] = useState<'deposits' | 'taxes' | 'withdrawals' | 'treasury' | 'reconciliation'>('deposits');

  const summary = useMemo(() => {
    if (reportType === 'taxes') return sumAmountsList(store.taxRecords.map((t) => t.amounts));
    if (reportType === 'treasury') return derived.allianceTotals.treasuryTotal;
    if (reportType === 'reconciliation') return derived.allianceTotals.confirmedHoldings;
    const cat = reportType === 'deposits' ? 'deposit' : 'withdrawal';
    return sumAmountsList(store.transactions.filter((t) => t.category === cat && t.status === 'completed').map((t) => t.amounts));
  }, [reportType, store, derived]);

  const handleExport = () => {
    downloadCsv(
      `orbis-report-${reportType}.csv`,
      ['Resource', 'Amount'],
      ALL_RESOURCE_KEYS.map((k) => [RESOURCE_MAP[k].displayName, summary[k] ?? 0])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Reports &amp; Exports</h2>
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">Ledger-backed financial summaries with CSV export and print formatting.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#132235] rounded-lg cursor-pointer">
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#10243A] dark:bg-[#087F5B] rounded-lg cursor-pointer">
            <Printer className="w-3.5 h-3.5" /> Print Report
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 no-print">
        {(
          [
            ['deposits', 'Deposit Summary'],
            ['taxes', 'Tax Summary'],
            ['withdrawals', 'Withdrawal Summary'],
            ['treasury', 'Treasury Report'],
            ['reconciliation', 'Reconciliation Report'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setReportType(k)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer ${
              reportType === k ? 'bg-[#10243A] text-white dark:bg-[#087F5B]' : 'bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] text-[#66788A]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] dark:border-[#293C51] pb-4 mb-4">
          <div>
            <h3 className="text-lg font-display font-semibold text-[#10243A] dark:text-white capitalize">{reportType} Report</h3>
            <p className="text-xs text-[#66788A]">{store.branding.bankName} · {store.alliance.name} · Generated {formatDateTime(new Date().toISOString())}</p>
          </div>
          <span className="text-lg font-mono font-bold text-[#087F5B] dark:text-emerald-400">{formatMoney(summary.money, false)}</span>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {ALL_RESOURCE_KEYS.map((k) => (
            <div key={k} className="p-3 rounded-lg bg-[#F5F7FB] dark:bg-[#1A2C41] flex justify-between">
              <span className="text-[#66788A] dark:text-[#9AABBE]">{RESOURCE_MAP[k].displayName}</span>
              <span className="font-mono font-semibold text-[#172B40] dark:text-white">
                {k === 'money' ? formatMoney(summary[k], false) : formatResourceQty(summary[k])}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function GrantsLoansPage({
  data,
  user,
  onRefresh,
  notify,
}: {
  data: BootstrapResponse;
  user: User;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
}) {
  const { store } = data;
  const [tab, setTab] = useState<'grants' | 'loans'>('grants');
  const [borrowerId, setBorrowerId] = useState(store.nations[0]?.id ?? '');
  const [principal, setPrincipal] = useState('10000000');
  const [dueDate, setDueDate] = useState('2027-03-01');
  const canCreateLoan = hasCapability(store, user.role, 'prepare_transfer');

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createLoan(user.id, { borrowerNationId: borrowerId, principalCash: Number(principal), dueDate });
      await onRefresh();
      notify('success', 'Loan record created');
    } catch (err) {
      notify('error', 'Failed', err instanceof Error ? err.message : 'Unable to create loan');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Grants &amp; Loans</h2>
          <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">Disbursements tagged #grants and #loans · Repayments tagged #repayments.</p>
        </div>
        <div className="flex bg-[#F5F7FB] dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] p-1 rounded-lg text-xs">
          <button type="button" onClick={() => setTab('grants')} className={`px-3 py-1 rounded-md cursor-pointer ${tab === 'grants' ? 'bg-[#10243A] text-white dark:bg-[#087F5B]' : 'text-[#66788A]'}`}>Grants</button>
          <button type="button" onClick={() => setTab('loans')} className={`px-3 py-1 rounded-md cursor-pointer ${tab === 'loans' ? 'bg-[#10243A] text-white dark:bg-[#087F5B]' : 'text-[#66788A]'}`}>Loans</button>
        </div>
      </div>

      {tab === 'grants' ? (
        <div className="grid md:grid-cols-3 gap-4">
          {store.grantPrograms.map((g) => {
            const pct = Math.min(100, Math.round((g.spentCash / g.budgetCash) * 100));
            return (
              <div key={g.id} className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#172B40] dark:text-white">{g.name}</h3>
                    <StatusBadge status={g.status} />
                  </div>
                  <p className="mt-2 text-xs text-[#66788A] dark:text-[#9AABBE] leading-relaxed">{g.description}</p>
                  <p className="mt-3 text-xs text-[#172B40] dark:text-[#E8EFF7]"><strong>Cash limit:</strong> {formatMoney(g.cashLimit, false)}</p>
                  <p className="text-[11px] text-[#66788A] mt-0.5">{g.eligibleCriteria}</p>
                </div>
                <div className="mt-4 pt-3 border-t border-[#E2E8F0] dark:border-[#293C51] text-xs">
                  <div className="flex justify-between mb-1">
                    <span className="text-[#66788A]">Budget used ({pct}%)</span>
                    <span className="font-mono text-[#172B40] dark:text-white">{formatMoney(g.spentCash, false)} / {formatMoney(g.budgetCash, false)}</span>
                  </div>
                  <div className="w-full h-1.5 bg-[#F5F7FB] dark:bg-[#0B1420] rounded-full overflow-hidden">
                    <div className="h-full bg-[#087F5B]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-4">
          {canCreateLoan && (
            <form onSubmit={handleCreateLoan} className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-xl p-4 grid sm:grid-cols-4 gap-3 items-end text-xs">
              <div>
                <label className="block font-medium mb-1">Borrower</label>
                <select value={borrowerId} onChange={(e) => setBorrowerId(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]">
                  {store.nations.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Principal ($)</label>
                <input type="number" value={principal} onChange={(e) => setPrincipal(e.target.value)} className="w-full px-3 py-2 font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]" />
              </div>
              <div>
                <label className="block font-medium mb-1">Due Date</label>
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]" />
              </div>
              <button type="submit" className="px-4 py-2 font-semibold text-white bg-[#087F5B] rounded-lg cursor-pointer">Issue Loan Record</button>
            </form>
          )}
          <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl overflow-hidden">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[#66788A] bg-[#F5F7FB] dark:bg-[#0B1420]/60 border-b border-[#E2E8F0] dark:border-[#293C51]">
                  <th className="py-3 pl-5 pr-3 font-medium">Loan ID</th>
                  <th className="py-3 px-3 font-medium">Borrower</th>
                  <th className="py-3 px-3 font-medium text-right">Principal</th>
                  <th className="py-3 px-3 font-medium text-right">Repaid</th>
                  <th className="py-3 px-3 font-medium">Due Date</th>
                  <th className="py-3 pl-3 pr-5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
                {store.loans.map((l) => (
                  <tr key={l.id}>
                    <td className="py-3 pl-5 pr-3 font-mono text-[#172B40] dark:text-white">{l.loanRef}</td>
                    <td className="py-3 px-3 font-medium text-[#172B40] dark:text-white">{l.borrowerName}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">{formatMoney(l.principalCash, false)}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#16805D] dark:text-emerald-400">{formatMoney(l.repaidCash, false)}</td>
                    <td className="py-3 px-3 text-[#66788A]">{l.dueDate}</td>
                    <td className="py-3 pl-3 pr-5"><StatusBadge status={l.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
