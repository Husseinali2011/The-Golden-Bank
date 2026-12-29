import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Infinity as InfinityIcon, KeyRound, Landmark, RefreshCw, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { hasCapability } from '../../../shared/banking';
import { formatMoney, formatResourceQty, NON_CASH_RESOURCES } from '../../../shared/resources';
import { formatLocutusNote } from '../../../shared/pnwLinks';
import type { ResourceKey, RoleName, TagDefinition, TransactionCategory, User } from '../../../shared/types';
import type { BootstrapResponse, PageKey } from '../../types/app';
import { BrandLogo, NationFlag, StatCard, StatusBadge, TagPill, formatDateTime } from '../ui/Primitives';
import { FirebaseSyncCard } from '../FirebaseSyncCard';
import { AdminAnalyticsSection } from './AdminAnalyticsSection';
import { api } from '../../lib/api';

const APPROVAL_ROLE_IDS = new Set(['econ', 'senior_banker', 'leader']);

export function AdminDashboardPage({ data, onNavigate }: { data: BootstrapResponse; onNavigate: (p: PageKey) => void }) {
  const { store, derived } = data;
  const pendingTransfers = store.transferRequests.filter((r) => r.status === 'pending_approval' || r.status === 'approved').length;
  const unclassified = store.transactions.filter((t) => t.category === 'unclassified' && t.status === 'needs_review').length;
  const reconOpen = store.reconciliationItems.filter((i) => i.status === 'unresolved').length;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Administration Dashboard</h2>
        <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">Alliance-wide health, queue depth, sync status, and reconciliation summary.</p>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Actual Alliance Bank Cash" value={formatMoney(derived.allianceTotals.confirmedHoldings.money, false)} />
        <StatCard label="Treasury Allocation" value={formatMoney(derived.allianceTotals.treasuryTotal.money, false)} tone="positive" />
        <StatCard label="Pending / Approved Queue" value={String(pendingTransfers)} tone={pendingTransfers > 0 ? 'warning' : 'default'} />
        <StatCard label="Unresolved Discrepancies" value={String(reconOpen)} subtext={`${unclassified} unclassified tx`} tone={reconOpen > 0 ? 'warning' : 'positive'} />
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        {[
          { label: 'Review Transfer Queue', desc: `${pendingTransfers} item(s) waiting for action.`, target: 'transfer_queue' as PageKey },
          { label: 'Resolve Reconciliation', desc: `${reconOpen} discrepancy item(s) flagged.`, target: 'reconciliation' as PageKey },
          { label: 'Configure Tax Policy', desc: `Active: ${store.taxPolicies[store.taxPolicies.length - 1]?.name ?? 'Default'}`, target: 'tax_settings' as PageKey },
          { label: 'Manage Hashtags', desc: `${store.tags.length} system and custom tags.`, target: 'hashtag_settings' as PageKey },
          { label: 'Branding & Colors', desc: `Active brand: ${store.branding.bankName}`, target: 'branding' as PageKey },
          { label: 'Run Game Sync', desc: `Last sync: ${formatDateTime(store.lastFullSyncAt)}`, target: 'game_integration' as PageKey },
        ].map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => onNavigate(card.target)}
            className="text-left bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] hover:border-[#087F5B] rounded-xl p-5 transition-colors cursor-pointer"
          >
            <h3 className="text-sm font-semibold text-[#172B40] dark:text-white">{card.label}</h3>
            <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-1">{card.desc}</p>
          </button>
        ))}
      </div>

      <AdminAnalyticsSection data={data} />
    </div>
  );
}

export function MembersPage({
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
  const isOwner =
    user.role === 'administrator' &&
    (user.gameNationId === 640402 || user.nationId === 'nat-640402');

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'registered' | 'staff' | 'members'>('all');

  const handleRoleChange = async (targetId: string, role: RoleName) => {
    try {
      await api.updateMemberRole(user.id, targetId, role);
      await onRefresh();
      const roleObj = store.roles.find((r) => r.id === role);
      notify('success', 'Role updated', `Assigned role: ${roleObj?.name ?? role.replace('_', ' ')}`);
    } catch (err) {
      notify('error', 'Update blocked', err instanceof Error ? err.message : 'Error');
    }
  };

  const handleApproveLink = async (targetId: string) => {
    try {
      await api.approveNationLink(user.id, targetId);
      await onRefresh();
      notify('success', 'Nation ownership verified');
    } catch (err) {
      notify('error', 'Failed', err instanceof Error ? err.message : 'Error');
    }
  };

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return store.users.filter((u) => {
      const n = store.nations.find((x) => x.id === u.nationId);
      const isStaff = ['administrator', 'leader', 'econ', 'senior_banker', 'banker', 'auditor', 'offshore_holder'].includes(u.role);
      const isRegistered = u.linkStatus === 'verified';
      if (filter === 'registered' && !isRegistered) return false;
      if (filter === 'staff' && !isStaff) return false;
      if (filter === 'members' && isStaff) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.discordUsername.toLowerCase().includes(q) ||
        String(u.gameNationId ?? '').includes(q) ||
        (n?.name.toLowerCase().includes(q) ?? false)
      );
    });
  }, [filter, search, store.nations, store.users]);

  const roleCounts = useMemo(() => {
    const admins = store.users.filter((u) => u.role === 'administrator').length;
    const gov = store.users.filter((u) => ['leader', 'econ', 'senior_banker', 'banker', 'auditor', 'offshore_holder'].includes(u.role)).length;
    const registered = store.users.filter((u) => u.linkStatus === 'verified').length;
    return { admins, gov, registered };
  }, [store.users]);

  const getTierLabel = (u: User) => {
    const isTargetOwner = u.gameNationId === 640402 || u.nationId === 'nat-640402';
    if (isTargetOwner) return 'Owner';
    if (u.role === 'administrator') return 'Admin';
    if (['leader', 'econ', 'senior_banker', 'banker'].includes(u.role)) return 'Gov / Staff';
    if (u.role === 'auditor') return 'Auditor';
    if (u.role === 'offshore_holder') return 'Bank Holder';
    return 'Member';
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl sm:text-2xl font-display font-bold text-[#10243A] dark:text-white">Members &amp; Admin Roles</h2>
        <p className="text-xs sm:text-sm text-[#66788A] dark:text-[#9AABBE] mt-0.5">
          {isOwner
            ? 'You are recognized as Owner (#640402). Promote any registered nation to Admin, Leader, Econ, Banker, Auditor, or Member.'
            : 'Read-only directory. Only the Owner (#640402) can promote or demote accounts.'}
        </p>
      </div>

      {isOwner && (
        <div className="rounded-2xl border border-[#087F5B]/30 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#087F5B] text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-[#10243A] dark:text-white">Owner Access Active · Nation #640402</p>
              <p className="text-xs text-[#425466] dark:text-[#C5D2E0] mt-0.5">
                {roleCounts.registered} verified · {roleCounts.admins} admin · {roleCounts.gov} gov/staff
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono font-semibold text-[#087F5B] dark:text-emerald-400">
            Owner Locked
          </span>
        </div>
      )}

      {/* Search & Filter Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
          {(
            [
              ['all', `All (${store.users.length})`],
              ['registered', 'Registered Users'],
              ['staff', 'Admins & Gov'],
              ['members', 'Members'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`min-h-[40px] sm:min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
                filter === k
                  ? 'bg-[#10243A] text-white dark:bg-[#087F5B]'
                  : 'bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] text-[#66788A]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative sm:w-64">
          <Search className="w-4 h-4 text-[#66788A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search nation or ID..."
            className="w-full min-h-[44px] sm:min-h-[36px] pl-9 pr-3 py-1.5 text-base sm:text-xs rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#132235] text-[#172B40] dark:text-white"
          />
        </div>
      </div>

      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl overflow-hidden">
        {/* Mobile stacked cards */}
        <div className="md:hidden divide-y divide-[#E2E8F0] dark:divide-[#293C51] p-4">
          {filteredUsers.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#66788A]">No matching users found.</p>
          ) : (
            filteredUsers.map((u) => {
              const n = store.nations.find((x) => x.id === u.nationId);
              const isTargetOwner = u.gameNationId === 640402 || u.nationId === 'nat-640402';
              return (
                <div key={u.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#172B40] dark:text-white truncate">{u.displayName}</p>
                      <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] mt-0.5 flex items-center gap-1.5">
                        {n ? (
                          <>
                            <NationFlag code={n.flagCode} size="sm" />
                            <span className="truncate">{n.name} #{n.gameNationId}</span>
                          </>
                        ) : (
                          <span>Unlinked · {u.gameNationId ? `#${u.gameNationId}` : '—'}</span>
                        )}
                      </p>
                    </div>
                    <span className={`text-[11px] font-semibold shrink-0 ${isTargetOwner || u.role === 'administrator' ? 'text-[#087F5B] dark:text-emerald-400' : 'text-[#66788A]'}`}>
                      {getTierLabel(u)}
                    </span>
                  </div>

                  {u.linkStatus === 'verification_pending' && (
                    <button
                      type="button"
                      onClick={() => handleApproveLink(u.id)}
                      className="w-full min-h-[44px] text-xs font-semibold bg-[#087F5B] text-white rounded-lg cursor-pointer"
                    >
                      Approve Nation Link
                    </button>
                  )}

                  {isTargetOwner ? (
                    <div className="min-h-[40px] px-3 rounded-lg bg-[#10243A] text-white dark:bg-[#087F5B] text-xs font-semibold flex items-center justify-center">
                      Owner (Locked)
                    </div>
                  ) : isOwner ? (
                    <select
                      aria-label={`Role for ${u.displayName}`}
                      value={u.role}
                      onChange={(e) => handleRoleChange(u.id, e.target.value as RoleName)}
                      className="w-full min-h-[44px] px-3 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-base text-[#172B40] dark:text-white"
                    >
                      {store.roles.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-xs text-[#66788A] capitalize">Role: {u.role.replace('_', ' ')}</p>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#66788A] bg-[#F5F7FB] dark:bg-[#0B1420]/60 border-b border-[#E2E8F0] dark:border-[#293C51]">
                <th className="py-3 pl-5 pr-3 font-medium">User</th>
                <th className="py-3 px-3 font-medium">Linked Nation</th>
                <th className="py-3 px-3 font-medium">Verification</th>
                <th className="py-3 px-3 font-medium">Tier</th>
                <th className="py-3 pl-3 pr-5 font-medium">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
              {filteredUsers.map((u) => {
                const n = store.nations.find((x) => x.id === u.nationId);
                const isTargetOwner = u.gameNationId === 640402 || u.nationId === 'nat-640402';
                return (
                  <tr key={u.id}>
                    <td className="py-3 pl-5 pr-3">
                      <p className="font-medium text-[#172B40] dark:text-white">{u.displayName}</p>
                      {isOwner && (u.role === 'administrator' || isTargetOwner) && (
                        <p className="text-[11px] font-mono text-[#66788A] dark:text-[#9AABBE]">
                          {u.adminEmail || 'Email pending'}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {n ? (
                        <span className="inline-flex items-center gap-1.5">
                          <NationFlag code={n.flagCode} size="sm" />
                          <span>{n.name} (#{n.gameNationId})</span>
                        </span>
                      ) : (
                        <span className="text-[#66788A]">{u.gameNationId ? `Nation #${u.gameNationId}` : 'Unlinked'}</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      {u.linkStatus === 'verification_pending' ? (
                        <button
                          type="button"
                          onClick={() => handleApproveLink(u.id)}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-[#087F5B] text-white rounded-md cursor-pointer"
                        >
                          Approve Link
                        </button>
                      ) : (
                        <span className="capitalize text-[#66788A]">{u.linkStatus.replace('_', ' ')}</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`text-[11px] font-semibold ${
                          isTargetOwner || u.role === 'administrator'
                            ? 'text-[#087F5B] dark:text-emerald-400'
                            : ['leader', 'econ', 'senior_banker', 'banker'].includes(u.role)
                            ? 'text-[#10243A] dark:text-sky-300'
                            : 'text-[#66788A]'
                        }`}
                      >
                        {getTierLabel(u)}
                      </span>
                    </td>
                    <td className="py-3 pl-3 pr-5">
                      {isTargetOwner ? (
                        <span className="inline-flex items-center px-2.5 py-1 rounded-md bg-[#10243A] text-white dark:bg-[#087F5B] text-[11px] font-semibold">
                          Owner (Locked)
                        </span>
                      ) : isOwner ? (
                        <select
                          aria-label={`Role for ${u.displayName}`}
                          value={u.role}
                          onChange={(e) => handleRoleChange(u.id, e.target.value as RoleName)}
                          className="px-2.5 py-1.5 rounded-md border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
                        >
                          {store.roles.map((r) => (
                            <option key={r.id} value={r.id}>{r.name}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="capitalize text-[#66788A]">{u.role.replace('_', ' ')}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function RolesPage({ data }: { data: BootstrapResponse }) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Roles &amp; Permissions</h2>
        <p className="mt-1 text-xs text-[#66788A] dark:text-[#9AABBE]">
          Transfer approvals are limited to Econ Officer, High Gov, Alliance Leader, and Owner #640402.
        </p>
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        {data.store.roles.map((r) => {
          const isApprovalRole = APPROVAL_ROLE_IDS.has(r.id);
          const isOwner = r.id === 'administrator';
          return (
            <div key={r.id} className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#172B40] dark:text-white">{r.name}</h3>
                <span className="text-[11px] font-mono text-[#087F5B] dark:text-emerald-400">
                  {isOwner ? (
                    <span className="inline-flex items-center gap-1" aria-label="Owner-only unlimited cash approval limit">
                      Owner limit: <InfinityIcon size={13} aria-hidden="true" /> Unlimited
                    </span>
                  ) : isApprovalRole ? (
                    <>
                      Cash limit:{' '}
                      {r.cashApprovalLimit >= Number.MAX_SAFE_INTEGER ? (
                        <span className="inline-flex items-center gap-1" aria-label="Unlimited">
                          <InfinityIcon size={13} aria-hidden="true" />
                          Unlimited
                        </span>
                      ) : (
                        formatMoney(r.cashApprovalLimit, false)
                      )}
                    </>
                  ) : (
                    'No approval access'
                  )}
                </span>
              </div>
              <p className="text-xs text-[#66788A] dark:text-[#9AABBE] mt-1">{r.description}</p>
              <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] font-mono text-[#66788A]">
                {r.capabilities.map((c) => (
                  <span key={c} className="px-2 py-0.5 rounded bg-[#F5F7FB] dark:bg-[#1A2C41] capitalize">
                    {c.replaceAll('_', ' ')}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function BankingSettingsPage({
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
  const [p, setP] = useState(data.store.policies);
  useEffect(() => {
    setP(data.store.policies);
  }, [data.store.policies]);

  const resLimits = p.autoApproveMaxResources ?? {};
  const setResLimit = (key: ResourceKey, raw: string) => {
    const val = Math.max(0, Number(raw) || 0);
    setP({
      ...p,
      autoApproveMaxResources: { ...resLimits, [key]: val },
    });
  };

  const sampleDepositNote = formatLocutusNote({
    action: 'deposit',
    prefix: p.locutusNotePrefix,
    nationName: 'Example Nation',
    gameNationId: 640402,
    detail: 'Savings',
  });
  const sampleWithdrawNote = formatLocutusNote({
    action: 'withdrawal',
    prefix: p.locutusNotePrefix,
    requestRef: 'REQ-1001',
    nationName: 'Example Nation',
    gameNationId: 640402,
    detail: 'City build',
  });

  const save = async () => {
    try {
      await api.updatePolicies(user.id, p);
      await onRefresh();
      notify('success', 'Banking policies saved');
    } catch (err) {
      notify('error', 'Save failed', err instanceof Error ? err.message : 'Error');
    }
  };
  return (
    <div className="space-y-6 max-w-3xl">
      <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Banking Settings</h2>
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 space-y-6 text-xs">
        <div className="pb-4 border-b border-[#E2E8F0] dark:border-[#293C51]">
          <strong className="block text-[#172B40] dark:text-white">Live API Mode</strong>
          <span className="text-[#66788A] dark:text-[#9AABBE]">All balances and transactions are synced exclusively from the Politics &amp; War GraphQL v3 API.</span>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-medium text-[#172B40] dark:text-white mb-1">Second Approval Cash Threshold ($)</label>
            <input type="number" min="0" value={p.secondApprovalThresholdCash} onChange={(e) => setP({ ...p, secondApprovalThresholdCash: Number(e.target.value) })} className="w-full px-3 py-2 font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white" />
          </div>
          <div>
            <label className="block font-medium text-[#172B40] dark:text-white mb-1">Member Departure Policy</label>
            <select value={p.departurePolicy} onChange={(e) => setP({ ...p, departurePolicy: e.target.value as typeof p.departurePolicy })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white">
              <option value="freeze_for_review">Freeze for review</option>
              <option value="allow_final_withdrawal">Allow final withdrawal</option>
              <option value="transfer_to_treasury">Transfer to treasury after notice</option>
            </select>
          </div>
        </div>

        {/* Auto-Approval Limits */}
        <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#293C51] space-y-4">
          <label className="flex items-start justify-between gap-4 cursor-pointer">
            <div>
              <strong className="block text-sm text-[#172B40] dark:text-white">Auto-Approve Withdrawals Within Limits</strong>
              <span className="text-[#66788A] dark:text-[#9AABBE]">
                Member withdrawals from their own deposit balance (taxes strictly excluded) skip manual approval when cash and every resource stay within the limits below.
              </span>
            </div>
            <input
              type="checkbox"
              className="mt-1 h-4 w-4 accent-[#087F5B]"
              checked={Boolean(p.autoApproveEnabled)}
              onChange={(e) => setP({ ...p, autoApproveEnabled: e.target.checked })}
            />
          </label>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-[#172B40] dark:text-white mb-1">Auto-Approve Max Cash ($)</label>
              <input
                type="number"
                min="0"
                disabled={!p.autoApproveEnabled}
                value={p.autoApproveMaxCash ?? 0}
                onChange={(e) => setP({ ...p, autoApproveMaxCash: Math.max(0, Number(e.target.value) || 0) })}
                className="w-full px-3 py-2 font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white disabled:opacity-50"
              />
            </div>
            <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] self-end pb-1">
              Set any resource limit to <span className="font-mono">0</span> to require manual review for that resource.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {NON_CASH_RESOURCES.map((def) => {
              const k = def.id as ResourceKey;
              return (
                <div key={k}>
                  <label className="block text-[11px] text-[#66788A] dark:text-[#9AABBE] mb-1">
                    {def.displayName} max
                  </label>
                  <input
                    type="number"
                    min="0"
                    disabled={!p.autoApproveEnabled}
                    value={resLimits[k] ?? 0}
                    onChange={(e) => setResLimit(k, e.target.value)}
                    className="w-full px-2.5 py-1.5 font-mono text-[11px] rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white disabled:opacity-50"
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* Locutus Note Sync Settings */}
        <div className="pt-4 border-t border-[#E2E8F0] dark:border-[#293C51] space-y-3">
          <div>
            <strong className="block text-sm text-[#172B40] dark:text-white">Locutus Bank Note Sync</strong>
            <span className="text-[#66788A] dark:text-[#9AABBE]">
              Standardizes prefilled Politics &amp; War deposit (<span className="font-mono">d_note</span>) and payout (<span className="font-mono">w_note</span>) strings to match Locutus bank flows.
            </span>
          </div>
          <div className="max-w-xs">
            <label className="block font-medium text-[#172B40] dark:text-white mb-1">Note Prefix</label>
            <input
              type="text"
              maxLength={24}
              value={p.locutusNotePrefix ?? 'OrbisBank'}
              onChange={(e) => setP({ ...p, locutusNotePrefix: e.target.value })}
              className="w-full px-3 py-2 font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
            />
          </div>
          <div className="p-3 rounded-xl bg-[#F5F7FB] dark:bg-[#0B1420]/70 border border-[#E2E8F0] dark:border-[#293C51] space-y-1.5 font-mono text-[11px] text-[#172B40] dark:text-[#C5D2E0]">
            <p className="break-all"><span className="text-[#66788A]">Deposit:</span> {sampleDepositNote}</p>
            <p className="break-all"><span className="text-[#66788A]">Withdraw:</span> {sampleWithdrawNote}</p>
          </div>
        </div>

        <button type="button" onClick={save} className="px-5 py-2.5 font-semibold text-white bg-[#087F5B] hover:bg-[#06694B] rounded-lg cursor-pointer">
          Save Banking Settings
        </button>
      </div>
    </div>
  );
}

export function TaxSettingsPage({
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
  const active = data.store.taxPolicies[data.store.taxPolicies.length - 1];
  const [name, setName] = useState(active.name);
  useEffect(() => {
    setName(active.name);
  }, [active.id, active.name]);

  const save = async () => {
    try {
      await api.updateTaxPolicy(user.id, {
        name,
        memberCreditEnabled: false,
        cashCreditPercent: 0,
        resourceCreditPercent: 0,
      });
      await onRefresh();
      notify('success', 'Tax policy updated', 'Collected taxes remain strictly separate from withdrawable member deposits.');
    } catch (err) {
      notify('error', 'Failed', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Tax Settings</h2>
        <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">All collected taxes go strictly to the Alliance Treasury and are never added to withdrawable member deposits.</p>
      </div>
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 space-y-4 text-xs">
        <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/35 border border-sky-200 dark:border-sky-800/60 text-sky-900 dark:text-sky-200 leading-relaxed">
          <strong>Strict Tax Separation Enforced:</strong> 100% of cash and resources collected from Politics &amp; War <span className="font-mono">taxrecs</span> are stored exclusively in the Alliance Treasury. Member deposit credits from taxes are permanently locked at <strong>0%</strong> so taxes can never be withdrawn by members.
        </div>
        <div>
          <label className="block font-medium text-[#172B40] dark:text-white mb-1">Active Policy Label</label>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white" />
        </div>
        <div className="grid grid-cols-2 gap-4 text-[11px]">
          <div className="p-3 rounded-xl bg-[#F5F7FB] dark:bg-[#0B1420]/70 border border-[#E2E8F0] dark:border-[#293C51]">
            <p className="text-[#66788A]">Member Deposit Credit</p>
            <p className="mt-1 font-mono font-bold text-[#172B40] dark:text-white">0% (Locked)</p>
          </div>
          <div className="p-3 rounded-xl bg-[#F5F7FB] dark:bg-[#0B1420]/70 border border-[#E2E8F0] dark:border-[#293C51]">
            <p className="text-[#66788A]">Alliance Treasury Share</p>
            <p className="mt-1 font-mono font-bold text-[#087F5B] dark:text-emerald-400">100% (Non-Withdrawable)</p>
          </div>
        </div>
        <button type="button" onClick={save} className="px-5 py-2.5 font-semibold text-white bg-[#087F5B] hover:bg-[#06694B] rounded-lg cursor-pointer">
          Save Policy Label (v{active.version + 1})
        </button>
      </div>
    </div>
  );
}

export function HashtagSettingsPage({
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
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<TagDefinition['color']>('teal');
  const [autoRuleHint, setAutoRuleHint] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.upsertTag(user.id, {
        slug,
        label: `#${slug}`,
        description,
        color,
        enabled: true,
        applicableCategories: ['grant', 'transfer', 'deposit'] as TransactionCategory[],
        autoRuleHint,
      });
      setSlug('');
      setDescription('');
      setAutoRuleHint('');
      await onRefresh();
      notify('success', 'Custom hashtag created');
    } catch (err) {
      notify('error', 'Failed', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Hashtag Settings</h2>
      <form onSubmit={handleCreate} className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-5 grid sm:grid-cols-4 gap-3 items-end text-xs">
        <div>
          <label className="block font-medium mb-1">Tag Slug</label>
          <input type="text" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="war-rebuild" className="w-full px-3 py-2 font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]" />
        </div>
        <div>
          <label className="block font-medium mb-1">Description</label>
          <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Alliance rebuild aid" className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]" />
        </div>
        <div>
          <label className="block font-medium mb-1">Color &amp; Keyword</label>
          <div className="flex gap-2">
            <select value={color} onChange={(e) => setColor(e.target.value as TagDefinition['color'])} className="px-2 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]">
              {['emerald', 'blue', 'amber', 'purple', 'teal', 'indigo', 'green', 'slate', 'red'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input type="text" value={autoRuleHint} onChange={(e) => setAutoRuleHint(e.target.value)} placeholder="keyword" className="flex-1 min-w-0 px-2.5 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]" />
          </div>
        </div>
        <button type="submit" className="px-4 py-2 font-semibold text-white bg-[#087F5B] rounded-lg cursor-pointer">Create Tag</button>
      </form>

      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl divide-y divide-[#E2E8F0] dark:divide-[#293C51] text-xs">
        {data.store.tags.map((t) => (
          <div key={t.id} className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <TagPill tag={t.slug} tagDefs={data.store.tags} />
              <span className="text-[#66788A] dark:text-[#9AABBE]">{t.description}</span>
            </div>
            <span className="text-[11px] font-mono text-[#66788A] capitalize">{t.kind.replace('_', ' ')}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function GameIntegrationPage({
  data,
  user,
  onRefresh,
  notify,
}: {
  data: BootstrapResponse;
  user: User;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
  onNavigate?: (p: PageKey) => void;
}) {
  const { store, derived } = data;
  const canManage = hasCapability(store, user.role, 'manage_integrations');

  const [busy, setBusy] = useState(false);
  const [savingMain, setSavingMain] = useState(false);
  const [clearingMain, setClearingMain] = useState(false);
  const [mainAllianceIdInput, setMainAllianceIdInput] = useState(
    String(derived.pnwStatus.mainAllianceIdOverride ?? store.alliance.gameAllianceId ?? '')
  );
  const [mainApiKeyInput, setMainApiKeyInput] = useState('');
  const [mainBotKeyInput, setMainBotKeyInput] = useState('');
  const [senderApiKeyInput, setSenderApiKeyInput] = useState('');
  const [clearingSender, setClearingSender] = useState(false);

  // Offshore Holder Bank (separate money vault) state
  const [offshoreAllianceId, setOffshoreAllianceId] = useState(
    store.offshore?.allianceId ? String(store.offshore.allianceId) : ''
  );
  const [offshoreHolderNationId, setOffshoreHolderNationId] = useState(
    store.offshore?.holderNationId ? String(store.offshore.holderNationId) : ''
  );
  const [offshoreApiKeyInput, setOffshoreApiKeyInput] = useState('');
  const [offshoreBotKeyInput, setOffshoreBotKeyInput] = useState('');
  const [savingOffshore, setSavingOffshore] = useState(false);
  const [syncingOffshore, setSyncingOffshore] = useState(false);
  const [clearingOffshore, setClearingOffshore] = useState(false);

  useEffect(() => {
    const resolved = derived.pnwStatus.mainAllianceIdOverride ?? store.alliance.gameAllianceId;
    if (resolved) setMainAllianceIdInput(String(resolved));
  }, [derived.pnwStatus.mainAllianceIdOverride, store.alliance.gameAllianceId]);

  useEffect(() => {
    if (store.offshore?.allianceId) setOffshoreAllianceId(String(store.offshore.allianceId));
    if (store.offshore?.holderNationId) setOffshoreHolderNationId(String(store.offshore.holderNationId));
  }, [store.offshore?.allianceId, store.offshore?.holderNationId]);

  const triggerSync = async () => {
    setBusy(true);
    try {
      const res = (await api.runSync(user.id, 'all')) as { job: { note: string; importedCount: number; skippedDuplicates: number } };
      await onRefresh();
      notify('success', 'Synchronization finished', res.job.note);
    } catch (err) {
      notify('error', 'Sync failed', err instanceof Error ? err.message : 'Error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMainAlliance = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedId = mainAllianceIdInput.trim();
    const parsedId = trimmedId ? Number(trimmedId.replace(/[^\d]/g, '')) : undefined;
    if (trimmedId && (!Number.isInteger(parsedId) || (parsedId ?? 0) <= 0)) {
      notify('error', 'Invalid Alliance ID', 'Enter a valid numeric Politics & War Alliance ID.');
      return;
    }

    setSavingMain(true);
    try {
      const res = await api.configureMainAlliance({
        allianceId: parsedId ?? null,
        apiKey: mainApiKeyInput.trim() || undefined,
        botKey: mainBotKeyInput.trim() || undefined,
        senderApiKey: senderApiKeyInput.trim() || undefined,
      });
      setMainApiKeyInput('');
      setMainBotKeyInput('');
      setSenderApiKeyInput('');
      await onRefresh();
      notify('success', 'Main Alliance updated & synced', res.job?.note || 'Saved encrypted credentials.');
    } catch (err) {
      notify('error', 'Save failed', err instanceof Error ? err.message : 'Unable to update Main Alliance.');
    } finally {
      setSavingMain(false);
    }
  };

  const handleClearMainKeys = async () => {
    setClearingMain(true);
    try {
      await api.clearMainKeys();
      setMainApiKeyInput('');
      setMainBotKeyInput('');
      await onRefresh();
      notify('info', 'Saved keys removed', 'Reverted to server environment defaults if configured.');
    } catch (err) {
      notify('error', 'Clear failed', err instanceof Error ? err.message : 'Unable to clear saved keys.');
    } finally {
      setClearingMain(false);
    }
  };

  const handleClearSenderKey = async () => {
    setClearingSender(true);
    try {
      await api.clearSenderKey();
      setSenderApiKeyInput('');
      await onRefresh();
      notify('info', 'Sender key removed', 'Verification messages will use the Main Alliance API key (or Offshore key fallback).');
    } catch (err) {
      notify('error', 'Clear failed', err instanceof Error ? err.message : 'Unable to remove sender key.');
    } finally {
      setClearingSender(false);
    }
  };

  const handleSaveOffshore = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedAlliance = Number(offshoreAllianceId.replace(/[^\d]/g, ''));
    const cleanedHolder = offshoreHolderNationId.trim()
      ? Number(offshoreHolderNationId.replace(/[^\d]/g, ''))
      : null;
    if (!Number.isInteger(cleanedAlliance) || cleanedAlliance <= 0) {
      notify('error', 'Invalid Offshore Alliance ID', 'Enter the numeric ID of the offshore bank holding the money.');
      return;
    }
    setSavingOffshore(true);
    try {
      await api.configureOffshore({
        allianceId: cleanedAlliance,
        holderNationId: cleanedHolder && cleanedHolder > 0 ? cleanedHolder : null,
        apiKey: offshoreApiKeyInput.trim() || undefined,
        botKey: offshoreBotKeyInput.trim() || undefined,
      });
      setOffshoreApiKeyInput('');
      setOffshoreBotKeyInput('');
      await onRefresh();
      notify('success', 'Offshore holder saved', `Offshore alliance #${cleanedAlliance} is configured.`);
    } catch (err) {
      notify('error', 'Offshore save failed', err instanceof Error ? err.message : 'Unable to configure offshore holder.');
    } finally {
      setSavingOffshore(false);
    }
  };

  const handleSyncOffshore = async () => {
    setSyncingOffshore(true);
    try {
      await api.syncOffshore();
      await onRefresh();
      notify('success', 'Offshore holdings synced', 'Refreshed live treasury balance from Politics & War.');
    } catch (err) {
      notify('error', 'Offshore sync failed', err instanceof Error ? err.message : 'Unable to sync offshore.');
    } finally {
      setSyncingOffshore(false);
    }
  };

  const handleClearOffshoreKeys = async () => {
    setClearingOffshore(true);
    try {
      await api.clearOffshoreKeys();
      setOffshoreApiKeyInput('');
      setOffshoreBotKeyInput('');
      await onRefresh();
      notify('info', 'Offshore keys cleared', 'Saved offshore API and bot keys were removed.');
    } catch (err) {
      notify('error', 'Clear failed', err instanceof Error ? err.message : 'Unable to clear offshore keys.');
    } finally {
      setClearingOffshore(false);
    }
  };

  const effectiveAllianceId =
    derived.pnwStatus.mainAllianceIdOverride ??
    derived.pnwStatus.allianceIdConfigured ??
    store.alliance.gameAllianceId;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Game Integration (Politics &amp; War)</h2>
          <p className="text-xs text-[#66788A]">{derived.pnwStatus.note}</p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={triggerSync}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] rounded-lg disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
          <span>Run Synchronization</span>
        </button>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Main API Key"
          value={derived.pnwStatus.apiKeyConfigured ? 'Configured' : 'Not Set'}
          subtext={derived.pnwStatus.mainApiKeyOverrideConfigured ? 'Custom vault key active' : 'Environment key'}
        />
        <StatCard
          label="Main Alliance ID"
          value={effectiveAllianceId ? `#${effectiveAllianceId}` : 'Auto-detect'}
          subtext={derived.pnwStatus.mainAllianceIdOverride ? 'Custom override active' : store.alliance.name}
        />
        <StatCard
          label="Bot Key"
          value={derived.pnwStatus.botKeyConfigured ? 'Configured' : 'Manual Workflow'}
          subtext={derived.pnwStatus.mainBotKeyOverrideConfigured ? 'Custom vault key active' : 'Optional'}
        />
        <StatCard
          label="Last Sync"
          value={store.lastFullSyncAt ? formatDateTime(store.lastFullSyncAt) : 'Never synced'}
          subtext={store.bankAccessMode === 'alliance_bank' ? 'Alliance Bank (view_bank)' : store.bankAccessMode === 'nation_only' ? 'Nation Holdings Only' : 'Awaiting API Key'}
        />
      </div>

      {/* 1. Main Alliance API Connection (Deposits & Member Tracking) */}
      {canManage && (
        <form
          onSubmit={handleSaveMainAlliance}
          className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-6 space-y-4 text-xs card-interactive"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0] dark:border-[#293C51]">
            <div>
              <h3 className="text-sm font-display font-semibold text-[#10243A] dark:text-white inline-flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#087F5B] dark:text-emerald-400" />
                <span>1. Main Alliance API — Deposits &amp; Member Tracking</span>
              </h3>
              <p className="text-[#66788A] dark:text-[#9AABBE] mt-0.5">
                This is the main alliance where members deposit money and resources. This API key tracks member balances, tax brackets, deposits, and transaction history.
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[#087F5B] dark:text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>AES-256-GCM</span>
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="main-alliance-id" className="block font-medium text-[#172B40] dark:text-white mb-1">
                Alliance ID
              </label>
              <input
                id="main-alliance-id"
                type="text"
                inputMode="numeric"
                value={mainAllianceIdInput}
                onChange={(e) => setMainAllianceIdInput(e.target.value)}
                placeholder="e.g. 15888"
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
              />
            </div>
            <div className="flex items-end">
              <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] leading-relaxed">
                Tip: Because Politics &amp; War blocks self-messaging, set a separate sender nation&apos;s API key below so Owner <span className="font-mono">#640402</span> can always receive 6-digit login codes.
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="main-api-key" className="flex items-center justify-between font-medium text-[#172B40] dark:text-white mb-1">
                <span>Alliance API Key</span>
                <span className="text-[10px] font-mono text-[#66788A]">
                  {derived.pnwStatus.mainApiKeyOverrideConfigured ? 'Custom Saved' : derived.pnwStatus.apiKeyConfigured ? 'Env Key' : 'Not Set'}
                </span>
              </label>
              <input
                id="main-api-key"
                type="password"
                autoComplete="off"
                value={mainApiKeyInput}
                onChange={(e) => setMainApiKeyInput(e.target.value)}
                placeholder="Leave blank to keep current key"
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
              />
            </div>

            <div>
              <label htmlFor="main-bot-key" className="flex items-center justify-between font-medium text-[#172B40] dark:text-white mb-1">
                <span>Bot Key (Optional · Automated Payouts)</span>
                <span className="text-[10px] font-mono text-[#66788A]">
                  {derived.pnwStatus.mainBotKeyOverrideConfigured ? 'Custom Saved' : derived.pnwStatus.botKeyConfigured ? 'Env Key' : 'Not Set'}
                </span>
              </label>
              <input
                id="main-bot-key"
                type="password"
                autoComplete="off"
                value={mainBotKeyInput}
                onChange={(e) => setMainBotKeyInput(e.target.value)}
                placeholder="Leave blank to keep current key"
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
              />
            </div>
          </div>

          <div className="pt-1 border-t border-[#E2E8F0] dark:border-[#293C51]">
            <label htmlFor="verification-sender-key" className="flex items-center justify-between font-medium text-[#172B40] dark:text-white mb-1 pt-3">
              <span>Verification Sender API Key (Optional)</span>
              <span className="text-[10px] font-mono text-[#66788A]">
                {derived.pnwStatus.senderApiKeyConfigured ? 'Custom Sender Saved' : 'Uses Main Key'}
              </span>
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="verification-sender-key"
                type="password"
                autoComplete="off"
                value={senderApiKeyInput}
                onChange={(e) => setSenderApiKeyInput(e.target.value)}
                placeholder="Second nation API key used solely to send 6-digit login codes"
                className="flex-1 min-w-0 min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
              />
              {derived.pnwStatus.senderApiKeyConfigured && (
                <button
                  type="button"
                  disabled={clearingSender}
                  onClick={handleClearSenderKey}
                  className="min-h-[44px] sm:min-h-[38px] px-3.5 py-2 text-xs font-medium text-[#C43E4B] border border-rose-200 dark:border-rose-800 rounded-lg cursor-pointer"
                >
                  {clearingSender ? 'Removing...' : 'Remove'}
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <button
              type="submit"
              disabled={savingMain}
              className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] disabled:opacity-60 rounded-lg cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${savingMain ? 'animate-spin' : ''}`} />
              <span>{savingMain ? 'Saving & Syncing...' : 'Save Settings & Sync'}</span>
            </button>

            {(derived.pnwStatus.mainApiKeyOverrideConfigured || derived.pnwStatus.mainBotKeyOverrideConfigured) && (
              <button
                type="button"
                disabled={clearingMain}
                onClick={handleClearMainKeys}
                className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#C43E4B] border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{clearingMain ? 'Removing...' : 'Remove Saved Keys'}</span>
              </button>
            )}
          </div>
        </form>
      )}

      {/* 2. Offshore Holder Bank (Money Vault) */}
      {canManage && (
        <form
          onSubmit={handleSaveOffshore}
          className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-6 space-y-4 text-xs card-interactive"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0] dark:border-[#293C51]">
            <div>
              <h3 className="text-sm font-display font-semibold text-[#10243A] dark:text-white inline-flex items-center gap-2">
                <Landmark className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <span>2. Offshore Holder Bank — Money Vault</span>
              </h3>
              <p className="text-[#66788A] dark:text-[#9AABBE] mt-0.5">
                The offshore alliance simply holds the alliance&apos;s money and fulfills approved payouts. Track its Alliance ID, Holder Nation ID, and optional offshore API/Bot keys here.
              </p>
            </div>
            <span className="text-[11px] font-mono text-sky-600 dark:text-sky-400">
              {store.offshore?.allianceId ? formatMoney(store.offshore.confirmedHoldings?.money ?? 0, false) : 'Unconfigured'}
            </span>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="offshore-alliance-id" className="block font-medium text-[#172B40] dark:text-white mb-1">
                Offshore Alliance ID
              </label>
              <input
                id="offshore-alliance-id"
                type="text"
                inputMode="numeric"
                value={offshoreAllianceId}
                onChange={(e) => setOffshoreAllianceId(e.target.value)}
                placeholder="e.g. 16200"
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="offshore-holder-id" className="block font-medium text-[#172B40] dark:text-white mb-1">
                Offshore Holder Nation ID
              </label>
              <input
                id="offshore-holder-id"
                type="text"
                inputMode="numeric"
                value={offshoreHolderNationId}
                onChange={(e) => setOffshoreHolderNationId(e.target.value)}
                placeholder="e.g. 640402"
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="offshore-api-key" className="flex items-center justify-between font-medium text-[#172B40] dark:text-white mb-1">
                <span>Offshore API Key (Optional)</span>
                <span className="text-[10px] font-mono text-[#66788A]">
                  {store.offshore?.apiKeyConfigured ? 'Custom Saved' : 'Not Set'}
                </span>
              </label>
              <input
                id="offshore-api-key"
                type="password"
                autoComplete="off"
                value={offshoreApiKeyInput}
                onChange={(e) => setOffshoreApiKeyInput(e.target.value)}
                placeholder="Leave blank to keep current key"
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="offshore-bot-key" className="flex items-center justify-between font-medium text-[#172B40] dark:text-white mb-1">
                <span>Offshore Bot Key (Optional)</span>
                <span className="text-[10px] font-mono text-[#66788A]">
                  {store.offshore?.botKeyConfigured ? 'Custom Saved' : 'Not Set'}
                </span>
              </label>
              <input
                id="offshore-bot-key"
                type="password"
                autoComplete="off"
                value={offshoreBotKeyInput}
                onChange={(e) => setOffshoreBotKeyInput(e.target.value)}
                placeholder="Leave blank to keep current key"
                className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={savingOffshore}
                className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 text-xs font-semibold text-white bg-[#10243A] hover:bg-[#091827] dark:bg-sky-600 dark:hover:bg-sky-500 disabled:opacity-60 rounded-lg transition-all active:scale-[0.98] cursor-pointer"
              >
                <Landmark className="w-3.5 h-3.5" />
                <span>{savingOffshore ? 'Saving...' : 'Save Offshore Holder'}</span>
              </button>
              {store.offshore && store.offshore.allianceId > 0 && (
                <button
                  type="button"
                  disabled={syncingOffshore}
                  onClick={handleSyncOffshore}
                  className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-[#172B40] dark:text-[#E8EFF7] border border-[#E2E8F0] dark:border-[#293C51] hover:bg-[#F5F7FB] dark:hover:bg-[#1A2C41] rounded-lg cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingOffshore ? 'animate-spin' : ''}`} />
                  <span>{syncingOffshore ? 'Syncing...' : 'Sync Offshore'}</span>
                </button>
              )}
            </div>
            {(store.offshore?.apiKeyConfigured || store.offshore?.botKeyConfigured) && (
              <button
                type="button"
                disabled={clearingOffshore}
                onClick={handleClearOffshoreKeys}
                className="min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#C43E4B] border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg disabled:opacity-60 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{clearingOffshore ? 'Clearing...' : 'Remove Offshore Keys'}</span>
              </button>
            )}
          </div>
        </form>
      )}

      {/* 3. Firebase Cloud Database */}
      <FirebaseSyncCard data={data} notify={notify} />

      {!derived.pnwStatus.apiKeyConfigured && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
          Enter your Main Alliance API Key above (or add <span className="font-mono font-semibold">PNW_API_KEY</span> in AI Studio <strong>Settings → Secrets</strong>). API keys stay strictly encrypted on the server and are never returned to the browser.
        </div>
      )}

      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-5">
        <h3 className="text-sm font-semibold text-[#10243A] dark:text-white mb-3">Recent Synchronization Jobs</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#66788A] border-b border-[#E2E8F0] dark:border-[#293C51]">
                <th className="py-2 pr-3">Job</th>
                <th className="py-2 px-3">Finished</th>
                <th className="py-2 px-3 text-right">Imported</th>
                <th className="py-2 px-3 text-right">Duplicates Skipped</th>
                <th className="py-2 pl-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
              {store.syncJobs.map((j) => (
                <tr key={j.id}>
                  <td className="py-2.5 pr-3 font-mono text-[#172B40] dark:text-white">{j.jobType}</td>
                  <td className="py-2.5 px-3 text-[#66788A] whitespace-nowrap">{formatDateTime(j.finishedAt)}</td>
                  <td className="py-2.5 px-3 text-right font-mono">{j.importedCount}</td>
                  <td className="py-2.5 px-3 text-right font-mono">{j.skippedDuplicates}</td>
                  <td className="py-2.5 pl-3 text-[#66788A]">{j.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function BrandingPage({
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
  const [b, setB] = useState(data.store.branding);
  useEffect(() => {
    setB(data.store.branding);
  }, [data.store.branding]);
  const save = async () => {
    try {
      await api.updateBranding(user.id, b);
      await onRefresh();
      notify('success', 'Branding saved', 'Applied immediately across website and Discord embeds.');
    } catch (err) {
      notify('error', 'Failed', err instanceof Error ? err.message : 'Error');
    }
  };
  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">Branding &amp; Appearance</h2>
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 space-y-4 text-xs">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1">Bank Name</label>
              <input type="text" value={b.bankName} onChange={(e) => setB({ ...b, bankName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]" />
            </div>
            <div>
              <label className="block font-medium mb-1">Logo Abbreviation</label>
              <input type="text" maxLength={3} value={b.logoText} onChange={(e) => setB({ ...b, logoText: e.target.value })} className="w-full px-3 py-2 font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]" />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1">Alliance Name</label>
              <input type="text" value={b.allianceName} onChange={(e) => setB({ ...b, allianceName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]" />
            </div>
            <div>
              <label className="block font-medium mb-1">Alliance ID</label>
              <input type="number" value={b.allianceId} onChange={(e) => setB({ ...b, allianceId: Number(e.target.value) })} className="w-full px-3 py-2 font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420]" />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1">Primary Color</label>
              <input type="color" value={b.primaryColor} onChange={(e) => setB({ ...b, primaryColor: e.target.value })} className="w-full h-9 rounded cursor-pointer" />
            </div>
            <div>
              <label className="block font-medium mb-1">Secondary Accent Color</label>
              <input type="color" value={b.secondaryColor} onChange={(e) => setB({ ...b, secondaryColor: e.target.value })} className="w-full h-9 rounded cursor-pointer" />
            </div>
          </div>
          <button type="button" onClick={save} className="px-5 py-2.5 font-semibold text-white bg-[#087F5B] rounded-lg cursor-pointer">Save Branding</button>
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 space-y-4">
          <p className="text-xs font-medium text-[#66788A]">Live Brand Preview</p>
          <div className="flex items-center gap-3">
            <BrandLogo abbreviation={b.logoText} primaryColor={b.primaryColor} secondaryColor={b.secondaryColor} size="lg" />
            <div>
              <p className="text-lg font-display font-bold text-[#10243A] dark:text-white">{b.bankName}</p>
              <p className="text-xs text-[#66788A]">{b.allianceName} (#{b.allianceId})</p>
            </div>
          </div>
          <div
            className="rounded-xl p-5 text-white"
            style={{ background: `linear-gradient(135deg, ${b.primaryColor} 0%, ${b.secondaryColor} 100%)` }}
          >
            <p className="text-xs text-white/75">Sample Card Theme</p>
            <p className="text-2xl font-display font-bold tracking-tight mt-1">{b.bankName}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ActivityLogPage({ data }: { data: BootstrapResponse }) {
  return (
    <div className="space-y-5">
      <h2 className="text-xl sm:text-2xl font-display font-bold text-[#10243A] dark:text-white">Activity Log</h2>
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl overflow-hidden">
        {/* Mobile stacked cards */}
        <div className="md:hidden divide-y divide-[#E2E8F0] dark:divide-[#293C51] p-4">
          {data.store.activityLog.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#66788A]">No activity logged yet.</p>
          ) : (
            data.store.activityLog.map((e) => (
              <div key={e.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#172B40] dark:text-white truncate">{e.actorName}</span>
                  <span className="text-[11px] text-[#66788A] shrink-0">{formatDateTime(e.timestamp)}</span>
                </div>
                <p className="font-mono text-[11px] text-[#087F5B] dark:text-emerald-400">
                  {e.action} · {e.entityId}
                </p>
                {e.reason && <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">{e.reason}</p>}
              </div>
            ))
          )}
        </div>
        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#66788A] bg-[#F5F7FB] dark:bg-[#0B1420]/60 border-b border-[#E2E8F0] dark:border-[#293C51]">
                <th className="py-3 pl-5 pr-3">Timestamp</th>
                <th className="py-3 px-3">Actor</th>
                <th className="py-3 px-3">Action</th>
                <th className="py-3 px-3">Entity</th>
                <th className="py-3 pl-3 pr-5">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
              {data.store.activityLog.map((e) => (
                <tr key={e.id}>
                  <td className="py-3 pl-5 pr-3 text-[#66788A] whitespace-nowrap">{formatDateTime(e.timestamp)}</td>
                  <td className="py-3 px-3 font-medium text-[#172B40] dark:text-white whitespace-nowrap">{e.actorName}</td>
                  <td className="py-3 px-3 font-mono text-[#087F5B] dark:text-emerald-400">{e.action}</td>
                  <td className="py-3 px-3 font-mono text-[#66788A]">{e.entityId}</td>
                  <td className="py-3 pl-3 pr-5 text-[#66788A]">{e.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function SystemStatusPage({
  data,
  onResetDemo,
  notify,
}: {
  data: BootstrapResponse;
  onResetDemo: () => void;
  notify?: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
}) {
  const { store, derived } = data;
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white">System Status</h2>
        {confirming ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="px-3.5 py-2 text-xs font-medium border border-[#E2E8F0] dark:border-[#293C51] rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                onResetDemo();
              }}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#C43E4B] hover:bg-rose-700 rounded-lg cursor-pointer"
            >
              Confirm Clear
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="px-4 py-2 text-xs font-semibold text-[#C43E4B] border border-rose-200 dark:border-rose-800 rounded-lg cursor-pointer"
          >
            Clear Local Cache
          </button>
        )}
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Operating Mode" value={store.bankAccessMode === 'alliance_bank' ? 'Live Bank' : store.bankAccessMode === 'nation_only' ? 'Nation Only' : 'Awaiting API Key'} />
        <StatCard label="Ledger Entries" value={formatResourceQty(store.ledgerEntries.length)} />
        <StatCard label="Transactions" value={String(store.transactions.length)} />
        <StatCard label="P&W API Key" value={derived.pnwStatus.apiKeyConfigured ? 'Configured' : 'Not Configured'} />
      </div>
      <FirebaseSyncCard data={data} notify={notify} />
    </div>
  );
}

export function AccountProfilePage({
  data,
  user,
  section,
  theme,
  onToggleTheme,
  onRefresh,
  notify,
}: {
  data: BootstrapResponse;
  user: User;
  section: PageKey;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onRefresh?: () => Promise<void>;
  notify?: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
}) {
  const nation = data.store.nations.find((n) => n.id === user.nationId);
  const [nationInput, setNationInput] = useState('');
  const [linking, setLinking] = useState(false);
  const [personalKey, setPersonalKey] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const isOwner = user.gameNationId === 640402 || user.nationId === 'nat-640402';
  const isAdminOrOwner = user.role === 'administrator' || isOwner;
  const [adminEmailInput, setAdminEmailInput] = useState(user.adminEmail || '');
  const [savingEmail, setSavingEmail] = useState(false);
  const [notifPrefs, setNotifPrefs] = useState({
    deposits: true,
    withdrawals: true,
    taxes: true,
    security: true,
  });

  const handleUpdateAdminEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = adminEmailInput.trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(cleaned)) {
      notify?.('error', 'Invalid email', 'Please enter a valid email address.');
      return;
    }
    setSavingEmail(true);
    try {
      const res = await api.saveAdminEmail(cleaned);
      setAdminEmailInput(res.user.adminEmail || cleaned);
      await onRefresh?.();
      notify?.(
        'success',
        res.updated ? 'Admin email updated' : 'Admin email saved',
        'Use this email address each time you log in as Owner or Admin.'
      );
    } catch (err) {
      notify?.('error', 'Could not update email', err instanceof Error ? err.message : 'Unable to save email');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleSavePersonalKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!personalKey.trim()) return;
    setSavingKey(true);
    try {
      await api.savePersonalKey(personalKey.trim());
      setPersonalKey('');
      await onRefresh?.();
      notify?.('success', 'Personal API key saved', 'Encrypted on the server for optional automated banking.');
    } catch (err) {
      notify?.('error', 'Failed to save key', err instanceof Error ? err.message : 'Invalid API key');
    } finally {
      setSavingKey(false);
    }
  };

  const handleRevokePersonalKey = async () => {
    setSavingKey(true);
    try {
      await api.revokePersonalKey();
      await onRefresh?.();
      notify?.('info', 'Personal API key removed', 'Deleted from the server vault.');
    } catch (err) {
      notify?.('error', 'Failed to remove key', err instanceof Error ? err.message : 'Error');
    } finally {
      setSavingKey(false);
    }
  };

  const handleLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinking(true);
    try {
      const res = (await api.linkNation(user.id, nationInput)) as { verificationCode: string };
      await onRefresh?.();
      notify?.('success', 'Verification started', `Code ${res.verificationCode} generated for admin review.`);
    } catch (err) {
      notify?.('error', 'Link failed', err instanceof Error ? err.message : 'Unable to link nation');
    } finally {
      setLinking(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-5">
      <h2 className="text-2xl font-display font-bold text-[#10243A] dark:text-white capitalize">
        {section.replace('_', ' ')}
      </h2>
      <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 space-y-4 text-sm">
        <div className="flex justify-between"><span className="text-[#66788A]">Display Name</span><strong className="text-[#172B40] dark:text-white">{user.displayName}</strong></div>
        <div className="flex justify-between"><span className="text-[#66788A]">Discord Identity</span><strong className="font-mono text-[#172B40] dark:text-white">@{user.discordUsername}</strong></div>
        <div className="flex justify-between"><span className="text-[#66788A]">Role</span><strong className="capitalize text-[#087F5B] dark:text-emerald-400">{user.role.replace('_', ' ')}</strong></div>
        <div className="flex justify-between"><span className="text-[#66788A]">Verification State</span><StatusBadge status={user.linkStatus === 'verified' ? 'completed' : 'pending_approval'} /></div>
        {nation && (
          <div className="flex justify-between pt-3 border-t border-[#E2E8F0] dark:border-[#293C51]">
            <span className="text-[#66788A]">Linked Nation</span>
            <strong className="inline-flex items-center gap-2 text-[#172B40] dark:text-white">
              <NationFlag code={nation.flagCode} size="sm" />
              {nation.name} (#{nation.gameNationId})
            </strong>
          </div>
        )}
      </div>

      {/* Admin / Owner Email Settings */}
      {isAdminOrOwner && (section === 'profile' || section === 'preferences') && (
        <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 space-y-4 text-xs">
          <div>
            <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">Admin Login Email</h3>
            <p className="text-[#66788A] dark:text-[#9AABBE] mt-0.5 leading-relaxed">
              Owner and Admin accounts enter their registered email address every time they log in (no email code is sent). You can update it here anytime.
            </p>
          </div>
          <form onSubmit={handleUpdateAdminEmail} className="flex flex-wrap gap-2">
            <input
              type="email"
              required
              autoComplete="email"
              value={adminEmailInput}
              onChange={(e) => setAdminEmailInput(e.target.value)}
              placeholder="admin@example.com"
              className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
            />
            <button
              type="submit"
              disabled={savingEmail || !adminEmailInput.trim()}
              className="px-4 py-2 font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {savingEmail ? 'Saving...' : 'Update Email'}
            </button>
          </form>
        </div>
      )}

      {/* Optional Personal API Key Card */}
      {(section === 'profile' || section === 'linked_nation') && (
        <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">Personal API Key (Optional)</h3>
              <p className="text-[#66788A] mt-0.5">
                Used only for optional automated banking. Encrypted on the server and never sent back to your browser.
              </p>
            </div>
            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#F5F7FB] dark:bg-[#1A2C41] text-[#172B40] dark:text-white">
              {user.hasPersonalApiKey ? 'Connected' : 'Not connected'}
            </span>
          </div>
          <form onSubmit={handleSavePersonalKey} className="flex flex-wrap gap-2">
            <input
              type="password"
              autoComplete="off"
              value={personalKey}
              onChange={(e) => setPersonalKey(e.target.value)}
              placeholder={user.hasPersonalApiKey ? 'Enter new key to replace saved key' : 'Paste your P&W API key'}
              className="flex-1 min-w-[200px] px-3 py-2 font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
            />
            <button
              type="submit"
              disabled={savingKey || !personalKey.trim()}
              className="px-4 py-2 font-semibold text-white bg-[#087F5B] rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {savingKey ? 'Saving...' : 'Save Key'}
            </button>
            {user.hasPersonalApiKey && (
              <button
                type="button"
                disabled={savingKey}
                onClick={handleRevokePersonalKey}
                className="px-3 py-2 font-medium text-[#C43E4B] border border-rose-200 dark:border-rose-800 rounded-lg cursor-pointer"
              >
                Remove
              </button>
            )}
          </form>
        </div>
      )}

      {section === 'linked_nation' && user.linkStatus !== 'verified' && (
        <form onSubmit={handleLink} className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 space-y-4 text-xs">
          <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">Link Politics &amp; War Nation</h3>
          {user.verificationCode && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200">
              Pending verification code: <strong className="font-mono">{user.verificationCode}</strong>. Ask an administrator to approve your link in Members.
            </div>
          )}
          <div>
            <label htmlFor="profile-nation-input" className="block font-medium text-[#172B40] dark:text-white mb-1.5">Nation ID or URL</label>
            <input
              id="profile-nation-input"
              type="text"
              value={nationInput}
              onChange={(e) => setNationInput(e.target.value)}
              placeholder="Enter your Politics & War Nation ID"
              className="w-full px-3.5 py-2 font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
            />
            <p className="mt-1 text-[#66788A]">Your nation must appear in the synced alliance roster.</p>
          </div>
          <button type="submit" disabled={linking} className="px-4 py-2 font-semibold text-white bg-[#087F5B] rounded-lg disabled:opacity-60 cursor-pointer">
            {linking ? 'Submitting...' : 'Start Verification'}
          </button>
        </form>
      )}

      {section === 'preferences' && onToggleTheme && (
        <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 flex items-center justify-between text-xs">
          <div>
            <p className="font-semibold text-[#172B40] dark:text-white">Interface Theme</p>
            <p className="text-[#66788A]">Current appearance: <span className="capitalize">{theme}</span> mode</p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-4 py-2 font-semibold text-white bg-[#10243A] dark:bg-[#087F5B] rounded-lg cursor-pointer"
          >
            Switch to {theme === 'dark' ? 'Light' : 'Dark'} Mode
          </button>
        </div>
      )}

      {section === 'notification_settings' && (
        <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-6 space-y-3 text-xs">
          <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">Alert Preferences</h3>
          {(
            [
              ['deposits', 'Deposit confirmations'],
              ['withdrawals', 'Withdrawal approvals & status changes'],
              ['taxes', 'Weekly tax summary alerts'],
              ['security', 'Reconciliation & role change alerts'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center justify-between py-2 border-b border-[#E2E8F0] dark:border-[#293C51] last:border-0">
              <span className="text-[#172B40] dark:text-white">{label}</span>
              <input
                type="checkbox"
                checked={notifPrefs[key]}
                onChange={(e) => {
                  setNotifPrefs((prev) => ({ ...prev, [key]: e.target.checked }));
                  notify?.('info', 'Preference updated', `${label} ${e.target.checked ? 'enabled' : 'muted'}.`);
                }}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
