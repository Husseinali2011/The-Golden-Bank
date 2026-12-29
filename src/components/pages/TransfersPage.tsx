import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  CheckCircle2,
  Copy,
  ExternalLink,
  Plus,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  NON_CASH_RESOURCES,
  RESOURCE_MAP,
  formatMoney,
  formatResourceQty,
  summarizeResources,
} from '../../../shared/resources';
import {
  determineRequiredApprovals,
  evaluateAutoApproval,
  hasCapability,
  validateTransferFunds,
} from '../../../shared/banking';
import {
  buildPnwAllianceBankUrl,
  buildPnwDepositUrl,
  buildPnwNationUrl,
  buildPnwWithdrawUrl,
  formatLocutusNote,
  scaleBalanceAmount,
} from '../../../shared/pnwLinks';
import type { ResourceAmounts, ResourceKey, TransferRequest, User } from '../../../shared/types';
import type { BootstrapResponse } from '../../types/app';
import { Modal, StatusBadge, TagPill, formatDateTime } from '../ui/Primitives';
import { api } from '../../lib/api';

const QUICK_REASONS = [
  'Personal withdrawal',
  'City build',
  'Warchest',
  'Resource buy',
];

const GRANT_REASONS = ['City project', 'Infrastructure', 'Economic development', 'Warchest'];

const FRACTIONS = [
  { label: '25%', value: 0.25 },
  { label: '50%', value: 0.5 },
  { label: '75%', value: 0.75 },
  { label: 'MAX', value: 1 },
];

export function TransfersPage({
  mode,
  data,
  user,
  onRefresh,
  notify,
}: {
  mode: 'withdrawal' | 'grant_request' | 'staff';
  data: BootstrapResponse;
  user: User;
  onRefresh: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', title: string, desc?: string) => void;
}) {
  const { store, derived } = data;
  const canPrepareTransfers = hasCapability(store, user.role, 'prepare_transfer');
  const canStaffTransfer = mode === 'staff' && canPrepareTransfers;
  const canMemberRequest = hasCapability(store, user.role, 'request_withdrawal');
  const memberNation = store.nations.find((n) => n.id === user.nationId) ?? null;

  const [transferType, setTransferType] = useState<TransferRequest['transferType']>(
    mode === 'grant_request' ? 'grant_payment' : 'member_withdrawal'
  );
  const [recipientType, setRecipientType] = useState<'nation' | 'alliance'>('nation');
  const [recipientGameId, setRecipientGameId] = useState<number>(
    (canStaffTransfer ? store.nations[0]?.gameNationId : memberNation?.gameNationId) ??
      user.gameNationId ??
      store.nations[0]?.gameNationId ??
      0
  );
  const [fundingSource, setFundingSource] = useState<'member' | 'treasury'>('member');
  const [cashInput, setCashInput] = useState('');
  const [resourceLines, setResourceLines] = useState<Array<{ resource: ResourceKey; amount: string }>>([]);
  const [reason, setReason] = useState('');
  const [gameNote, setGameNote] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const isMemberGrantRequest = mode === 'grant_request' && canMemberRequest && !canPrepareTransfers;
  const quickReasons = isMemberGrantRequest ? GRANT_REASONS : QUICK_REASONS;

  // Quick deposit link builder state (shown when member balance is $0 or on toggle)
  const [depositCash, setDepositCash] = useState('');
  const defaultLocutusDepositNote = formatLocutusNote({
    action: 'deposit',
    prefix: store.policies.locutusNotePrefix,
    nationName: memberNation?.name ?? user.displayName,
    gameNationId: memberNation?.gameNationId ?? user.gameNationId,
  });
  const [depositNote, setDepositNote] = useState(defaultLocutusDepositNote);

  const resolvedRecipientGameId =
    canStaffTransfer && recipientGameId > 0
      ? recipientGameId
      : memberNation?.gameNationId ?? user.gameNationId ?? recipientGameId;
  const effectiveFundingSource = canStaffTransfer
    ? fundingSource
    : isMemberGrantRequest
      ? 'treasury'
      : 'member';

  const amounts = useMemo<ResourceAmounts>(() => {
    const out: ResourceAmounts = {};
    const cash = Number(cashInput.replace(/[$,\s]/g, ''));
    if (Number.isFinite(cash) && cash > 0) out.money = cash;
    for (const line of resourceLines) {
      const qty = Number(line.amount.replace(/[,\s]/g, ''));
      if (Number.isFinite(qty) && qty > 0) {
        out[line.resource] = (out[line.resource] ?? 0) + qty;
      }
    }
    return out;
  }, [cashInput, resourceLines]);

  const recipientEntity =
    recipientType === 'nation'
      ? store.nations.find((n) => n.gameNationId === resolvedRecipientGameId)
      : store.externalAlliances.find((a) => a.gameAllianceId === resolvedRecipientGameId);

  const fundingAccount =
    effectiveFundingSource === 'treasury'
      ? store.accounts.find((a) => a.category === 'alliance_treasury')
      : recipientType === 'nation' && recipientEntity
      ? store.accounts.find((a) => a.category === 'member_deposit' && a.ownerId === recipientEntity.id)
      : store.accounts.find((a) => a.category === 'member_deposit' && a.ownerId === user.nationId);

  const fundingBalance = fundingAccount ? derived.accountBalances[fundingAccount.id] : null;
  const available = isMemberGrantRequest ? null : fundingBalance?.available ?? null;
  const reserved = isMemberGrantRequest ? null : fundingBalance?.reserved ?? null;
  const hasPositiveAmount = Object.values(amounts).some((amount) => (amount ?? 0) > 0);
  const fundCheck = isMemberGrantRequest
    ? { valid: hasPositiveAmount, shortfalls: [], hasPositiveAmount }
    : available
      ? validateTransferFunds(amounts, available)
      : { valid: false, shortfalls: [], hasPositiveAmount: false };
  const requiredApprovals = determineRequiredApprovals(transferType, amounts, store.policies);
  const autoApprovalPreview = available
    ? evaluateAutoApproval({
        transferType,
        fundingSource: effectiveFundingSource,
        recipientType,
        amounts,
        available,
        policies: store.policies,
      })
    : { eligible: false, reason: '' };

  const totalAvailablePositive = useMemo(() => {
    if (!available) return false;
    return (
      (available.money ?? 0) > 0 ||
      NON_CASH_RESOURCES.some((r) => (available[r.id as ResourceKey] ?? 0) > 0)
    );
  }, [available]);

  const allianceId = store.alliance.gameAllianceId;
  const quickDepositUrl = useMemo(() => {
    const dCash = Number(depositCash.replace(/[$,\s]/g, ''));
    const depAmounts: ResourceAmounts = Number.isFinite(dCash) && dCash > 0 ? { money: dCash } : {};
    return buildPnwDepositUrl({
      allianceId,
      amounts: depAmounts,
      note: depositNote.trim() || '#deposit',
    });
  }, [allianceId, depositCash, depositNote]);

  const myRequests = useMemo(() => {
    return store.transferRequests
      .filter((r) => {
        if (mode === 'grant_request' && r.transferType !== 'grant_payment') return false;
        if (mode === 'withdrawal' && r.transferType !== 'member_withdrawal') return false;
        return r.requesterId === user.id || (user.nationId && r.recipientId === user.nationId);
      })
      .slice(0, 8);
  }, [mode, store.transferRequests, user.id, user.nationId]);

  const addResourceLine = () => {
    const unused = NON_CASH_RESOURCES.find((d) => !resourceLines.some((l) => l.resource === d.id));
    setResourceLines([...resourceLines, { resource: (unused?.id ?? 'food') as ResourceKey, amount: '' }]);
  };

  const applyCashFraction = (fraction: number) => {
    const avail = available?.money ?? 0;
    const val = scaleBalanceAmount(avail, fraction, true);
    setCashInput(val > 0 ? String(val) : '');
  };

  const applyResourceFraction = (idx: number, resource: ResourceKey, fraction: number) => {
    const avail = available?.[resource] ?? 0;
    const val = scaleBalanceAmount(avail, fraction, false);
    const next = [...resourceLines];
    next[idx] = { ...next[idx], amount: val > 0 ? String(val) : '' };
    setResourceLines(next);
  };

  const handleSubmit = async () => {
    setBusy(true);
    try {
      const effectiveReason =
        reason.trim() ||
        (isMemberGrantRequest
          ? 'Member grant request'
          : transferType === 'member_withdrawal'
            ? 'Member withdrawal'
            : 'Authorized alliance transfer');
      const res = (await api.createTransfer(user.id, {
        transferType,
        recipientType,
        recipientGameId: resolvedRecipientGameId,
        amounts,
        reason: effectiveReason,
        gameNote: gameNote.trim() || undefined,
        fundingSource: effectiveFundingSource,
        idempotencyKey: `web-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      })) as { request: TransferRequest };
      setReviewOpen(false);
      setCashInput('');
      setResourceLines([]);
      setReason('');
      setGameNote('');
      await onRefresh();
      notify(
        'success',
        isMemberGrantRequest
          ? `Grant request ${res.request.requestRef} submitted`
          : canStaffTransfer
            ? `Transfer request ${res.request.requestRef} submitted`
          : res.request.autoApproved
            ? `Request ${res.request.requestRef} auto-approved`
            : `Request ${res.request.requestRef} submitted`,
        isMemberGrantRequest
          ? `Pending ${res.request.requiredApprovals} staff approval(s). The request is reserved against the alliance grant pool.`
          : canStaffTransfer
            ? `Funds reserved pending ${res.request.requiredApprovals} approval(s) and payout confirmation.`
          : res.request.autoApproved
            ? 'Within leader-set limits — ready for immediate payout.'
            : `Funds reserved pending ${res.request.requiredApprovals} approval(s) and payout confirmation.`
      );
    } catch (err) {
      const apiErr = err as { status?: number; code?: string };
      if (apiErr.status === 401 && (apiErr.code === 'INVALID_SESSION' || apiErr.code === 'UNAUTHORIZED')) {
        return;
      }
      notify(
        'error',
        isMemberGrantRequest
          ? 'Grant request cannot be submitted'
          : canStaffTransfer
            ? 'Transfer cannot be submitted'
            : 'Withdrawal cannot be submitted',
        err instanceof Error ? err.message : 'Submission error'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCancelMyRequest = async (id: string) => {
    try {
      await api.cancelTransfer(user.id, id);
      await onRefresh();
      notify('info', 'Request cancelled', 'Reserved funds were released back to your available balance.');
    } catch (err) {
      notify('error', 'Cancel failed', err instanceof Error ? err.message : 'Unable to cancel request');
    }
  };

  const handleCopyDepositLink = async () => {
    try {
      await navigator.clipboard.writeText(quickDepositUrl);
      notify('success', 'Deposit link copied', 'Open it anytime to send funds on Politics & War.');
    } catch {
      notify('info', 'Copy unavailable', 'Use the Open P&W Bank button instead.');
    }
  };

  if (
    (mode === 'staff' && !canStaffTransfer) ||
    (mode !== 'staff' && (!canMemberRequest || (mode === 'grant_request' && canPrepareTransfers)))
  ) {
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 p-5 text-sm text-rose-800 dark:text-rose-200">
        You do not have permission to use this transfer page.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-display font-bold text-[#10243A] dark:text-white">
          {mode === 'staff' ? 'Staff Transfers' : mode === 'grant_request' ? 'Grant Request' : 'Withdraw Funds'}
        </h2>
        <p className="text-xs sm:text-sm text-[#66788A] dark:text-[#9AABBE] mt-0.5">
          {mode === 'grant_request'
            ? 'Request a grant from the alliance treasury. Staff review it before funds are paid; your deposit balance is not used.'
            : mode === 'staff'
              ? 'Send cash or resources to a nation or alliance from an authorized funding account.'
              : 'Request a withdrawal from your own deposit account. Funds reserve immediately and finalize once paid.'}
        </p>
      </div>

      {/* Empty balance helper with Locutus-style prefilled P&W Deposit Link */}
      {available && !totalAvailablePositive && fundingSource === 'member' && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/80 dark:bg-amber-950/30 p-4 sm:p-5 space-y-3">
          <div className="flex items-start gap-3">
            <ArrowDownLeft className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-amber-950 dark:text-amber-200">
                No withdrawable balance yet
              </p>
              <p className="text-xs text-amber-900/80 dark:text-amber-200/80 mt-0.5 leading-relaxed">
                Deposit cash or resources to {store.alliance.name} first using a prefilled Politics &amp; War bank link. Include <span className="font-mono font-semibold">#deposit</span> in the note so it credits your account automatically on sync.
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="number"
              min="0"
              inputMode="decimal"
              value={depositCash}
              onChange={(e) => setDepositCash(e.target.value)}
              placeholder="Deposit cash ($) e.g. 5000000"
              className="flex-1 min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-amber-300/70 dark:border-amber-700 bg-white dark:bg-[#0B1420] text-[#172B40] dark:text-white"
            />
            <input
              type="text"
              value={depositNote}
              onChange={(e) => setDepositNote(e.target.value)}
              placeholder="#deposit"
              className="sm:w-36 min-h-[44px] sm:min-h-[38px] px-3 py-2 text-base sm:text-xs rounded-lg border border-amber-300/70 dark:border-amber-700 bg-white dark:bg-[#0B1420] text-[#172B40] dark:text-white"
            />
            <div className="flex gap-2">
              <a
                href={quickDepositUrl}
                target="_blank"
                rel="noreferrer"
                className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-[#087F5B] hover:bg-[#06694B] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <span>Open P&amp;W Bank</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={handleCopyDepositLink}
                aria-label="Copy prefilled deposit link"
                className="min-h-[44px] sm:min-h-[38px] min-w-[44px] sm:min-w-[38px] px-3 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#132235] text-[#172B40] dark:text-white inline-flex items-center justify-center cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-5 lg:gap-6 items-start">
        {/* Form */}
        <div className="lg:col-span-7 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-6 space-y-5">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor={canStaffTransfer ? 'tx-type' : undefined} className="block text-xs font-medium text-[#172B40] dark:text-white mb-1.5">
                {canStaffTransfer ? 'Transfer Type' : 'Request Type'}
              </label>
              {canStaffTransfer ? <select
                id="tx-type"
                value={transferType}
                onChange={(e) => {
                  const val = e.target.value as TransferRequest['transferType'];
                  setTransferType(val);
                  if (val === 'alliance_transfer') {
                    setRecipientType('alliance');
                    setRecipientGameId(store.externalAlliances[0]?.gameAllianceId ?? 0);
                    setFundingSource('treasury');
                  } else if (val === 'grant_payment' || val === 'treasury_payment' || val === 'loan_disbursement') {
                    setRecipientType('nation');
                    setRecipientGameId(
                      store.nations[0]?.gameNationId ??
                        memberNation?.gameNationId ??
                        user.gameNationId ??
                        0
                    );
                    setFundingSource('treasury');
                  } else if (val === 'member_withdrawal') {
                    setRecipientType('nation');
                    setRecipientGameId(
                      store.nations[0]?.gameNationId ??
                        memberNation?.gameNationId ??
                        user.gameNationId ??
                        0
                    );
                    setFundingSource('member');
                  }
                }}
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-base sm:text-sm rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
              >
                <option value="member_withdrawal">{canStaffTransfer ? 'Member Withdrawal' : 'Withdraw from My Deposit'}</option>
                {canStaffTransfer && <option value="treasury_payment">Alliance Treasury Payment</option>}
                {canStaffTransfer && <option value="grant_payment">Grant Payment</option>}
                {canStaffTransfer && <option value="loan_disbursement">Loan Disbursement</option>}
                {canStaffTransfer && <option value="refund">Refund</option>}
                {canStaffTransfer && <option value="alliance_transfer">Alliance-to-Alliance Transfer</option>}
              </select> : (
                <div className="min-h-[44px] sm:min-h-[40px] px-3 py-2 flex items-center text-sm rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white">
                  {isMemberGrantRequest ? 'Alliance Grant Request' : 'Withdraw from My Deposit'}
                </div>
              )}
            </div>

            {canStaffTransfer && (
              <div>
                <label htmlFor="tx-funding" className="block text-xs font-medium text-[#172B40] dark:text-white mb-1.5">
                  Funding Account
                </label>
                <select
                  id="tx-funding"
                  value={fundingSource}
                  onChange={(e) => setFundingSource(e.target.value as 'member' | 'treasury')}
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-base sm:text-sm rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
                >
                  <option value="member">Member Deposit Account</option>
                  <option value="treasury">Alliance Treasury</option>
                </select>
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rec-type" className="block text-xs font-medium text-[#172B40] dark:text-white mb-1.5">
                Recipient Type
              </label>
              <select
                id="rec-type"
                value={recipientType}
                disabled={!canStaffTransfer}
                onChange={(e) => {
                  const next = e.target.value as 'nation' | 'alliance';
                  setRecipientType(next);
                  setRecipientGameId(
                    next === 'nation'
                      ? store.nations[0]?.gameNationId ?? 0
                      : store.externalAlliances[0]?.gameAllianceId ?? 0
                  );
                }}
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-base sm:text-sm rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white disabled:opacity-60"
              >
                <option value="nation">Nation</option>
                <option value="alliance">Alliance</option>
              </select>
            </div>

            <div>
              <label htmlFor="rec-select" className="block text-xs font-medium text-[#172B40] dark:text-white mb-1.5">
                Recipient
              </label>
              <select
                id="rec-select"
                value={resolvedRecipientGameId}
                disabled={!canStaffTransfer}
                onChange={(e) => setRecipientGameId(Number(e.target.value))}
                className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-base sm:text-sm rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white disabled:opacity-60"
              >
                {recipientType === 'nation' ? (
                  store.nations.length > 0 ? (
                    store.nations.map((n) => (
                      <option key={n.id} value={n.gameNationId}>
                        {n.name} (#{n.gameNationId})
                      </option>
                    ))
                  ) : (
                    <option value={resolvedRecipientGameId}>
                      {user.displayName} (#{resolvedRecipientGameId || '—'})
                    </option>
                  )
                ) : (
                  store.externalAlliances.map((a) => (
                    <option key={a.id} value={a.gameAllianceId}>
                      {a.name} (#{a.gameAllianceId})
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          {/* Cash input + 25/50/75/MAX quick-fill buttons */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label htmlFor="tx-cash" className="text-xs font-medium text-[#172B40] dark:text-white">
                Cash Amount ($)
              </label>
              {available && (
                <span className="text-[11px] font-mono text-[#66788A] dark:text-[#9AABBE]">
                  Avail: {formatMoney(available.money, false)}
                </span>
              )}
            </div>
            <input
              id="tx-cash"
              type="number"
              inputMode="decimal"
              min="0"
              value={cashInput}
              onChange={(e) => setCashInput(e.target.value)}
              placeholder="0"
              className="w-full min-h-[46px] sm:min-h-[42px] px-3.5 py-2.5 text-base sm:text-sm font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
            />
            <div className="grid grid-cols-4 gap-1.5 mt-2">
              {FRACTIONS.map((f) => (
                <button
                  key={f.label}
                  type="button"
                  disabled={!available || (available.money ?? 0) <= 0}
                  onClick={() => applyCashFraction(f.value)}
                  className="min-h-[38px] sm:min-h-[30px] rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#1A2C41] hover:border-[#087F5B] text-[11px] font-mono font-semibold text-[#172B40] dark:text-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Resource lines + quick-fill */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#172B40] dark:text-white">Resources</span>
              <button
                type="button"
                onClick={addResourceLine}
                className="min-h-[38px] sm:min-h-[30px] px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-semibold text-[#087F5B] dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Resource
              </button>
            </div>
            <div className="space-y-3">
              {resourceLines.map((line, idx) => {
                const availQty = available?.[line.resource] ?? 0;
                return (
                  <div
                    key={idx}
                    className="p-3 rounded-xl border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB]/60 dark:bg-[#0B1420]/60 space-y-2"
                  >
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="Resource type"
                        value={line.resource}
                        onChange={(e) => {
                          const next = [...resourceLines];
                          next[idx] = { ...next[idx], resource: e.target.value as ResourceKey };
                          setResourceLines(next);
                        }}
                        className="w-36 sm:w-40 min-h-[44px] sm:min-h-[36px] px-2.5 py-2 text-base sm:text-xs rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#132235] text-[#172B40] dark:text-white"
                      >
                        {NON_CASH_RESOURCES.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.displayName}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        aria-label="Resource amount"
                        value={line.amount}
                        onChange={(e) => {
                          const next = [...resourceLines];
                          next[idx] = { ...next[idx], amount: e.target.value };
                          setResourceLines(next);
                        }}
                        placeholder="Quantity"
                        className="flex-1 min-w-0 min-h-[44px] sm:min-h-[36px] px-3 py-2 text-base sm:text-xs font-mono rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#132235] text-[#172B40] dark:text-white"
                      />
                      <button
                        type="button"
                        aria-label="Remove resource row"
                        onClick={() => setResourceLines(resourceLines.filter((_, i) => i !== idx))}
                        className="min-w-[44px] min-h-[44px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center rounded-lg text-[#66788A] hover:text-[#C43E4B] hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-[#66788A] dark:text-[#9AABBE]">
                        Avail: {formatResourceQty(availQty)}
                      </span>
                      <div className="flex items-center gap-1">
                        {FRACTIONS.map((f) => (
                          <button
                            key={f.label}
                            type="button"
                            disabled={availQty <= 0}
                            onClick={() => applyResourceFraction(idx, line.resource, f.value)}
                            className="min-h-[32px] sm:min-h-[24px] px-2 rounded border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#132235] text-[10px] font-mono font-semibold text-[#172B40] dark:text-white disabled:opacity-40 cursor-pointer"
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Reason with quick chips */}
          <div className="space-y-2.5">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="tx-reason" className="block text-xs font-medium text-[#172B40] dark:text-white mb-1.5">
                  {isMemberGrantRequest ? 'Grant Purpose' : 'Reason'}
                </label>
                <input
                  id="tx-reason"
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={
                    isMemberGrantRequest
                      ? 'What will the grant support?'
                      : canStaffTransfer
                        ? 'e.g. approved project funding'
                        : 'Personal withdrawal'
                  }
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-base sm:text-sm rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="tx-note" className="block text-xs font-medium text-[#172B40] dark:text-white mb-1.5">
                  In-Game Bank Note (Optional)
                </label>
                <input
                  id="tx-note"
                  type="text"
                  value={gameNote}
                  onChange={(e) => setGameNote(e.target.value)}
                  placeholder="e.g. #city-build"
                  className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 text-base sm:text-sm rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-[#F5F7FB] dark:bg-[#0B1420] text-[#172B40] dark:text-white"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {quickReasons.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setReason(chip)}
                  className={`min-h-[34px] sm:min-h-[28px] px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer ${
                    reason === chip
                      ? 'bg-[#10243A] text-white border-[#10243A] dark:bg-[#087F5B] dark:border-[#087F5B]'
                      : 'border-[#E2E8F0] dark:border-[#293C51] text-[#66788A] dark:text-[#9AABBE] hover:border-[#087F5B]'
                  }`}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="button"
              disabled={!fundCheck.valid}
              onClick={() => setReviewOpen(true)}
              className="w-full sm:w-auto min-h-[46px] sm:min-h-[40px] px-6 py-2.5 text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] rounded-lg disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
            >
              {isMemberGrantRequest ? 'Review Grant Request' : canStaffTransfer ? 'Review Transfer' : 'Review Withdrawal'}
            </button>
          </div>
        </div>

        {/* Live Preview Sidebar */}
        <div className="lg:col-span-5 bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-6 space-y-4">
          <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">
            {isMemberGrantRequest ? 'Grant Request Preview' : 'Live Balance Preview'}
          </h3>
          <div className="text-xs space-y-2 pb-3 border-b border-[#E2E8F0] dark:border-[#293C51]">
            <div className="flex justify-between gap-2">
              <span className="text-[#66788A]">Funding Account</span>
              <span className="font-medium text-[#172B40] dark:text-white text-right">{fundingAccount?.ownerName ?? '—'}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#66788A]">Recipient</span>
              <span className="font-medium text-[#172B40] dark:text-white text-right">
                {recipientEntity?.name ?? user.displayName} (#{resolvedRecipientGameId || '—'})
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#66788A]">Approval Path</span>
              <span className={`font-mono font-semibold ${autoApprovalPreview.eligible ? 'text-[#087F5B] dark:text-emerald-400' : 'text-[#172B40] dark:text-white'}`}>
                {autoApprovalPreview.eligible ? 'Auto-Approved' : `${requiredApprovals} Manual`}
              </span>
            </div>
            {store.policies.autoApproveEnabled && (
              <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE]">
                Instant approval limit: up to {formatMoney(store.policies.autoApproveMaxCash ?? 0, false)} cash from withdrawable deposits (taxes excluded).
              </p>
            )}
          </div>

          {isMemberGrantRequest && (
            <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">
              Staff review grant requests against available treasury funds. Treasury balances are not shown here.
            </p>
          )}

          {available && (
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#66788A]">Withdrawable Deposits (No Taxes)</span>
                <span className="font-mono text-[#172B40] dark:text-white">{formatMoney(available.money, false)}</span>
              </div>
              {reserved && reserved.money > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#66788A]">Currently Reserved</span>
                  <span className="font-mono text-amber-700 dark:text-amber-400">{formatMoney(reserved.money, false)}</span>
                </div>
              )}
              {Object.entries(amounts).map(([k, amt]) => {
                const key = k as ResourceKey;
                const avail = available[key] ?? 0;
                const rem = avail - (amt ?? 0);
                return (
                  <div key={key} className="flex justify-between">
                    <span className="text-[#66788A]">After {RESOURCE_MAP[key].displayName}</span>
                    <span className={`font-mono font-semibold ${rem < 0 ? 'text-[#C43E4B]' : 'text-[#16805D] dark:text-emerald-400'}`}>
                      {key === 'money' ? formatMoney(rem, false) : formatResourceQty(rem)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {!fundCheck.valid && fundCheck.shortfalls.length > 0 && (
            <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-xs space-y-1">
              <p className="font-semibold text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" />
                Insufficient available balance
              </p>
              {fundCheck.shortfalls.map((s) => (
                <p key={s.resource} className="text-rose-700 dark:text-rose-200">
                  {s.displayName}: need {s.resource === 'money' ? formatMoney(s.required, false) : formatResourceQty(s.required)}, have {s.resource === 'money' ? formatMoney(s.available, false) : formatResourceQty(s.available)}.
                </p>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#293C51]">
            <p className="text-[11px] text-[#66788A] dark:text-[#9AABBE] leading-relaxed">
              {isMemberGrantRequest
                ? 'Flow: Submit grant request · Staff review and approval · Payout sent from the alliance treasury.'
                : 'Flow: Submit request · Approval by authorized staff · Payout sent via Bot Key or prefilled P&amp;W bank link · Confirmed with bankrec ID.'}
            </p>
          </div>

          <div className="flex flex-wrap gap-1">
            <TagPill
              tag={
                transferType === 'member_withdrawal'
                  ? 'withdrawals'
                  : transferType === 'grant_payment'
                  ? 'grants'
                  : transferType === 'alliance_transfer'
                  ? 'alliance-transfer'
                  : 'transfers'
              }
              tagDefs={store.tags}
            />
            {Object.keys(amounts).map((k) => (
              <TagPill key={k} tag={k === 'money' ? 'cash' : k} tagDefs={store.tags} />
            ))}
          </div>
        </div>
      </div>

      {/* Inline My Active & Recent Requests */}
      <section className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#10243A] dark:text-white">
              {mode === 'grant_request' ? 'My Grant Requests' : mode === 'staff' ? 'My Transfer Requests' : 'My Withdrawals'}
            </h3>
            <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">
              {mode === 'grant_request'
                ? 'Track requests for alliance treasury grants.'
                : 'Cancel a pending request to release its reserved funds.'}
            </p>
          </div>
          {allianceId > 0 && (
            <a
              href={buildPnwAllianceBankUrl(allianceId)}
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1 text-xs font-medium text-[#087F5B] hover:underline"
            >
              <span>Open P&amp;W Bank</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>

        {myRequests.length === 0 ? (
          <p className="text-xs text-[#66788A] py-6 text-center">
            {mode === 'grant_request' ? 'No grant requests yet.' : mode === 'staff' ? 'No transfer requests yet.' : 'No withdrawals yet.'}
          </p>
        ) : (
          <div className="divide-y divide-[#E2E8F0] dark:divide-[#293C51]">
            {myRequests.map((r) => {
              const canCancel = r.status === 'pending_approval' || r.status === 'approved';
              return (
                <div key={r.id} className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-[#10243A] dark:text-white">{r.requestRef}</span>
                      <StatusBadge status={r.status} />
                      <span className="text-[11px] text-[#66788A]">{formatDateTime(r.createdAt)}</span>
                    </div>
                    <p className="text-sm font-medium text-[#172B40] dark:text-white tabular-nums">
                      {r.amounts.money ? formatMoney(r.amounts.money, false) : '$0'}
                      {summarizeResources(r.amounts) !== '—' && (
                        <span className="text-xs font-normal text-[#66788A] dark:text-[#9AABBE]"> · {summarizeResources(r.amounts)}</span>
                      )}
                    </p>
                    <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">
                      {r.transferType === 'grant_payment' ? 'Grant' : 'Withdrawal'} · {r.reason}
                      {r.gameRecordRef ? ` · Bankrec #${r.gameRecordRef}` : ''}
                    </p>
                  </div>
                  {canCancel && (
                    <button
                      type="button"
                      onClick={() => handleCancelMyRequest(r.id)}
                      className="min-h-[44px] sm:min-h-[34px] px-3.5 py-2 rounded-lg border border-rose-200 dark:border-rose-800/70 text-xs font-medium text-[#C43E4B] hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <Modal
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        title={isMemberGrantRequest ? 'Confirm Grant Request' : canStaffTransfer ? 'Confirm Transfer Request' : 'Confirm Withdrawal Request'}
        subtitle={
          isMemberGrantRequest
            ? 'The request reserves the requested amount from the alliance grant pool pending approval.'
            : canStaffTransfer
              ? 'Funds reserve immediately from the selected account until payout is completed or cancelled.'
              : 'Funds reserve immediately until payout is completed or cancelled.'
        }
      >
        <div className="space-y-4 text-xs">
          <div className="p-4 rounded-xl bg-[#F5F7FB] dark:bg-[#1A2C41] space-y-2">
            <div className="flex justify-between gap-2">
              <span className="text-[#66788A]">Recipient</span>
              <strong className="text-[#172B40] dark:text-white text-right">
                {recipientEntity?.name ?? user.displayName} (#{resolvedRecipientGameId})
              </strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#66788A]">Cash</span>
              <strong className="font-mono text-[#172B40] dark:text-white">{formatMoney(amounts.money ?? 0)}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#66788A]">Resources</span>
              <strong className="text-[#172B40] dark:text-white text-right">{summarizeResources(amounts, 6)}</strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#66788A]">Approval Path</span>
              <strong className={autoApprovalPreview.eligible ? 'text-[#087F5B] dark:text-emerald-400' : 'text-[#172B40] dark:text-white'}>
                {autoApprovalPreview.eligible ? 'Auto-Approved (Instant)' : `${requiredApprovals} manual approval(s)`}
              </strong>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-[#66788A]">Reason</span>
              <strong className="text-[#172B40] dark:text-white text-right">
                {reason.trim() || (isMemberGrantRequest ? 'Member grant request' : canStaffTransfer ? 'Authorized alliance transfer' : 'Member withdrawal')}
              </strong>
            </div>
          </div>
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
            <button
              type="button"
              onClick={() => setReviewOpen(false)}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-medium rounded-lg border border-[#E2E8F0] dark:border-[#293C51] cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSubmit}
              className="min-h-[44px] sm:min-h-[38px] px-5 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] rounded-lg disabled:opacity-60 cursor-pointer"
            >
              {busy
                ? 'Submitting...'
                : isMemberGrantRequest
                  ? 'Submit Grant Request'
                  : canStaffTransfer
                    ? 'Submit Transfer Request'
                    : 'Submit Withdrawal Request'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function TransferQueuePage({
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
  const [filter, setFilter] = useState<'active' | 'pending_approval' | 'approved' | 'completed' | 'rejected' | 'all'>('active');
  const [confirmTarget, setConfirmTarget] = useState<TransferRequest | null>(null);
  const [gameRefInput, setGameRefInput] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const botKeyReady = derived.pnwStatus.botKeyConfigured;
  const allianceId = store.alliance.gameAllianceId;

  const list = store.transferRequests.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'active') return ['pending_approval', 'approved', 'needs_review', 'awaiting_confirmation'].includes(r.status);
    return r.status === filter;
  });

  const handleApprove = async (id: string) => {
    setBusyId(id);
    try {
      await api.approveTransfer(user.id, id, 'Approved in web Transfer Queue');
      await onRefresh();
      notify('success', 'Approval recorded', 'Ready to send via Bot Key or prefilled P&W link.');
    } catch (err) {
      notify('error', 'Approval blocked', err instanceof Error ? err.message : 'Unable to approve');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (id: string) => {
    setBusyId(id);
    try {
      await api.rejectTransfer(user.id, id, 'Rejected by reviewing staff');
      await onRefresh();
      notify('info', 'Request rejected', 'Reserved funds were released.');
    } catch (err) {
      notify('error', 'Reject failed', err instanceof Error ? err.message : 'Unable to reject');
    } finally {
      setBusyId(null);
    }
  };

  const handleExecuteBotPayout = async (r: TransferRequest) => {
    setBusyId(r.id);
    try {
      await api.executeTransfer(r.id);
      await onRefresh();
      notify('success', `Payout sent for ${r.requestRef}`, 'Politics & War Bot Key executed the transfer and finalized the ledger.');
    } catch (err) {
      notify('error', 'Bot payout failed', err instanceof Error ? err.message : 'Use the prefilled P&W payout link instead.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirm = async () => {
    if (!confirmTarget) return;
    if (!gameRefInput.trim()) {
      notify('error', 'Bank record ID required', 'Enter the numeric P&W bankrec ID from your bank activity.');
      return;
    }
    setBusyId(confirmTarget.id);
    try {
      await api.confirmTransfer(user.id, confirmTarget.id, gameRefInput.trim());
      setConfirmTarget(null);
      setGameRefInput('');
      await onRefresh();
      notify('success', 'Transfer completed', 'Game reference matched and ledger finalized.');
    } catch (err) {
      notify('error', 'Confirmation failed', err instanceof Error ? err.message : 'Unable to confirm');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl sm:text-2xl font-display font-bold text-[#10243A] dark:text-white">Transfer, Withdrawal &amp; Grant Queue</h2>
        <p className="text-xs sm:text-sm text-[#66788A] dark:text-[#9AABBE] mt-0.5">
          {botKeyReady
            ? 'P&W Bot Key is connected: send approved payouts through the API or use the prefilled link.'
            : 'API payouts need a P&W Bot Key configured in Game Integration. Otherwise, use the prefilled link and match its bank record ID.'}
        </p>
      </div>

      {/* Horizontal scrollable filter tabs for mobile */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {(
          [
            ['active', 'Active'],
            ['pending_approval', 'Pending'],
            ['approved', 'Ready to Pay'],
            ['completed', 'Completed'],
            ['rejected', 'Rejected'],
            ['all', 'All'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setFilter(k)}
            className={`min-h-[40px] sm:min-h-[34px] px-3.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer ${
              filter === k
                ? 'bg-[#10243A] text-white dark:bg-[#087F5B]'
                : 'bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] text-[#66788A]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {list.length === 0 ? (
          <div className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-8 text-center text-xs text-[#66788A]">
            No requests in this queue filter.
          </div>
        ) : (
          list.map((r) => {
            const prefilledUrl = buildPnwWithdrawUrl({
              allianceId,
              recipientType: r.recipientType,
              recipientName: r.recipientName,
              recipientGameId: r.recipientGameId,
              amounts: r.amounts,
              note: r.gameNote || `${r.requestRef} ${r.reason}`.trim(),
            });
            const isBusy = busyId === r.id;

            return (
              <div
                key={r.id}
                className="bg-white dark:bg-[#132235] border border-[#E2E8F0] dark:border-[#293C51] rounded-2xl p-4 sm:p-5 flex flex-col gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-mono text-sm font-bold text-[#10243A] dark:text-white">{r.requestRef}</span>
                    <StatusBadge status={r.status} />
                    <span className="text-[11px] text-[#66788A]">
                      {r.approvals.length}/{r.requiredApprovals} approvals · {formatDateTime(r.createdAt)}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-[#172B40] dark:text-white">
                    {r.recipientType === 'nation' && r.recipientGameId > 0 ? (
                      <a
                        href={buildPnwNationUrl(r.recipientGameId)}
                        target="_blank"
                        rel="noreferrer"
                        className="hover:underline"
                      >
                        {r.recipientName} (#{r.recipientGameId})
                      </a>
                    ) : (
                      <span>{r.recipientName} (#{r.recipientGameId})</span>
                    )}{' '}
                    —{' '}
                    <span className="font-mono font-semibold tabular-nums">
                      {r.amounts.money ? formatMoney(r.amounts.money, false) : '$0'}
                    </span>
                    {summarizeResources(r.amounts) !== '—' && (
                      <span className="text-[#66788A] dark:text-[#9AABBE]"> · {summarizeResources(r.amounts)}</span>
                    )}
                  </p>
                  <p className="text-xs text-[#66788A] dark:text-[#9AABBE]">
                    {r.transferType === 'grant_payment' ? 'Grant · ' : ''}{r.reason} · From {r.fundingAccountLabel}
                    {r.gameRecordRef ? ` · Bankrec #${r.gameRecordRef}` : ''}
                  </p>
                </div>

                {/* Action row — generous 44px touch targets on mobile */}
                <div className="flex flex-col sm:flex-row flex-wrap gap-2">
                  {r.status === 'pending_approval' && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleApprove(r.id)}
                        className="min-h-[44px] sm:min-h-[36px] px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReject(r.id)}
                        className="min-h-[44px] sm:min-h-[36px] px-4 py-2 text-xs font-medium text-[#C43E4B] border border-rose-200 dark:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg disabled:opacity-50 cursor-pointer"
                      >
                        Reject
                      </button>
                    </>
                  )}

                  {r.status === 'approved' && (
                    <>
                      {botKeyReady && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleExecuteBotPayout(r)}
                          className="min-h-[44px] sm:min-h-[36px] px-4 py-2 text-xs font-semibold text-white bg-[#087F5B] hover:bg-[#06694b] rounded-lg inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{isBusy ? 'Sending...' : 'Send via Bot Key'}</span>
                        </button>
                      )}
                      {allianceId > 0 && (
                        <a
                          href={prefilledUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="min-h-[44px] sm:min-h-[36px] px-4 py-2 text-xs font-semibold text-white bg-[#10243A] hover:bg-[#091827] dark:bg-[#1E3A5F] rounded-lg inline-flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Open Prefilled P&amp;W Payout</span>
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setConfirmTarget(r);
                          setGameRefInput('');
                        }}
                        className="min-h-[44px] sm:min-h-[36px] px-4 py-2 text-xs font-medium text-[#172B40] dark:text-white border border-[#E2E8F0] dark:border-[#293C51] hover:bg-[#F5F7FB] dark:hover:bg-[#1A2C41] rounded-lg inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#087F5B]" />
                        <span>Match Bankrec ID</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <Modal
        open={Boolean(confirmTarget)}
        onClose={() => setConfirmTarget(null)}
        title={`Confirm Payout — ${confirmTarget?.requestRef ?? ''}`}
        subtitle="Paste the Politics & War bank record ID to finalize this withdrawal."
      >
        <div className="space-y-4 text-xs">
          <div className="p-3.5 rounded-xl bg-[#F5F7FB] dark:bg-[#1A2C41] leading-relaxed">
            Sending <strong>{confirmTarget?.amounts.money ? formatMoney(confirmTarget.amounts.money) : '$0'}</strong>
            {confirmTarget && summarizeResources(confirmTarget.amounts) !== '—' && ` and ${summarizeResources(confirmTarget.amounts)}`}{' '}
            to <strong>{confirmTarget?.recipientName} (#{confirmTarget?.recipientGameId})</strong>.
          </div>
          <div>
            <label htmlFor="game-ref-input" className="block font-medium text-[#172B40] dark:text-white mb-1.5">
              Politics &amp; War Bank Record ID
            </label>
            <input
              id="game-ref-input"
              type="text"
              inputMode="numeric"
              value={gameRefInput}
              onChange={(e) => setGameRefInput(e.target.value)}
              placeholder="e.g. 12345678"
              className="w-full min-h-[44px] sm:min-h-[40px] px-3 py-2 font-mono text-base sm:text-sm rounded-lg border border-[#E2E8F0] dark:border-[#293C51] bg-white dark:bg-[#0B1420] text-[#172B40] dark:text-white"
            />
            <p className="mt-1 text-[11px] text-[#66788A] dark:text-[#9AABBE]">
              This is the transfer record ID shown in your Politics &amp; War bank activity. It identifies the payout; it is not an amount or fee.
            </p>
          </div>
          <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmTarget(null)}
              className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-[#E2E8F0] dark:border-[#293C51] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="min-h-[44px] sm:min-h-[38px] px-5 py-2 font-semibold text-white bg-[#087F5B] hover:bg-[#06694B] rounded-lg cursor-pointer"
            >
              Finalize Transfer
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
