import fs from 'fs';
import path from 'path';
import {
  calculateTaxAllocation,
  classifyTransactionTags,
  computeAccountBalances,
  computeAllianceTotals,
  computeReconciliationRows,
  determineRequiredApprovals,
  evaluateAutoApproval,
  getMemberAccount,
  getTreasuryAccount,
  hasCapability,
  normalizeTagSlug,
  validateTransferFunds,
} from '../../shared/banking';
import {
  formatLocutusNote,
  normalizeBankRecRef,
  sanitizeLocutusPrefix,
} from '../../shared/pnwLinks';
import {
  ALL_RESOURCE_KEYS,
  RESOURCE_MAP,
  addExact,
  formatMoney,
  formatResourceQty,
  roundDecimal,
} from '../../shared/resources';
import { createEmptyLiveStore } from '../../shared/emptyStore';
import {
  PNW_QUERIES,
  executePnwQuery,
  getPnwIntegrationStatus,
} from '../pnw/client';
import { KeyVault } from '../security/auth';
import {
  hasNullBankFields,
  hasVisibleNationResources,
  mapPnwBankRec,
  mapPnwNation,
  mapPnwTaxBrackets,
  mapPnwTaxRec,
  mapAveragePnwTradePrices,
  parseAllResourceHoldings,
  type PnwRawAlliance,
  type PnwRawNation,
  type PnwRawTradePrices,
} from '../pnw/mapper';
import type {
  ActivityEvent,
  BankStore,
  BankTransaction,
  BankingPolicyConfig,
  BrandingConfig,
  DiscordConfig,
  LedgerEntry,
  LoanRecord,
  NotificationItem,
  ReconciliationItem,
  ResourceAmounts,
  ResourceKey,
  RoleName,
  TagDefinition,
  TaxPolicy,
  TransactionCategory,
  TransferRequest,
  User,
} from '../../shared/types';

export class BankingError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;
  constructor(message: string, code = 'BANKING_ERROR', statusCode = 400, details?: unknown) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

const DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR?.trim() || 'data');
const STORE_PATH = path.join(DATA_DIR, 'orbis-bank-store.json');

let memoryStore: BankStore | null = null;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function getStore(): BankStore {
  if (memoryStore) return memoryStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as BankStore;
      // Discard any legacy seeded demo store so zero fake stats persist
      const isLegacyDemo =
        parsed?.policies?.demoMode === true ||
        parsed?.alliance?.gameAllianceId === 9421 ||
        parsed?.users?.some((u) => u.id === 'usr-member' && u.displayName === 'David Chen');
      if (!isLegacyDemo && parsed && Array.isArray(parsed.users) && parsed.users.length > 0) {
        memoryStore = parsed;
        return memoryStore;
      }
    }
  } catch (err) {
    console.warn('Could not load persisted store, initializing clean live store:', err);
  }
  memoryStore = createEmptyLiveStore();
  persistStore(memoryStore);
  return memoryStore;
}

export function persistStore(store: BankStore): void {
  ensureDir();
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function resetDemoStore(): BankStore {
  memoryStore = createEmptyLiveStore();
  persistStore(memoryStore);
  return memoryStore;
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

const OWNER_NATION_ID = 640402;
const TRANSFER_APPROVER_ROLES = new Set<RoleName>(['econ', 'senior_banker', 'leader']);

export function canApproveTransfers(store: BankStore, user: User): boolean {
  if (user.role === 'administrator' && user.gameNationId === OWNER_NATION_ID) return true;
  return (
    TRANSFER_APPROVER_ROLES.has(user.role) &&
    hasCapability(store, user.role, 'approve_transfer_standard')
  );
}

export function isOwnerSecondApprovalOverride(user: User, hasAlreadyApproved: boolean): boolean {
  return hasAlreadyApproved && user.role === 'administrator' && user.gameNationId === OWNER_NATION_ID;
}

export function matchManuallyConfirmedPayout(
  store: BankStore,
  bankRec: BankTransaction,
  allianceGameId: number
): { request: TransferRequest; transaction: BankTransaction } | null {
  if (
    bankRec.category !== 'withdrawal' ||
    bankRec.senderType !== 'alliance' ||
    bankRec.senderGameId !== allianceGameId ||
    bankRec.receiverType !== 'nation' ||
    bankRec.receiverGameId === null
  ) {
    return null;
  }

  const bankRecTime = Date.parse(bankRec.gameTimestamp);
  if (!Number.isFinite(bankRecTime)) return null;
  const matches: Array<{ request: TransferRequest; transaction: BankTransaction }> = [];

  for (const request of store.transferRequests) {
    if (
      request.status !== 'completed' ||
      request.transferType !== 'member_withdrawal' ||
      request.recipientGameId !== bankRec.receiverGameId ||
      (bankRec.associatedRequestId !== null &&
        bankRec.associatedRequestId.toUpperCase() !== request.requestRef.toUpperCase()) ||
      ALL_RESOURCE_KEYS.some(
        (resource) => (request.amounts[resource] ?? 0) !== (bankRec.amounts[resource] ?? 0)
      )
    ) {
      continue;
    }

    const completedAt = Date.parse(request.completedAt ?? request.updatedAt);
    if (!Number.isFinite(completedAt) || Math.abs(bankRecTime - completedAt) > 72 * 60 * 60 * 1000) {
      continue;
    }

    const transactions = store.transactions.filter(
      (candidate) =>
        candidate.sourceFeed === 'platform' &&
        candidate.category === 'withdrawal' &&
        candidate.associatedRequestId === request.requestRef &&
        candidate.receiverGameId === bankRec.receiverGameId &&
        ALL_RESOURCE_KEYS.every(
          (resource) => (candidate.amounts[resource] ?? 0) === (bankRec.amounts[resource] ?? 0)
        )
    );
    if (transactions.length === 1) matches.push({ request, transaction: transactions[0] });
  }

  return matches.length === 1 ? matches[0] : null;
}

function logActivity(
  store: BankStore,
  actor: Pick<User, 'id' | 'displayName' | 'role'> | 'system',
  action: string,
  entityType: string,
  entityId: string,
  reason: string,
  previousValue?: string,
  newValue?: string
): void {
  const evt: ActivityEvent = {
    id: makeId('act'),
    actorId: actor === 'system' ? 'system' : actor.id,
    actorName: actor === 'system' ? 'Sync Worker' : actor.displayName,
    actorRole: actor === 'system' ? 'system' : actor.role,
    action,
    entityType,
    entityId,
    reason,
    previousValue,
    newValue,
    timestamp: nowIso(),
  };
  store.activityLog.unshift(evt);
}

function pushNotification(
  store: BankStore,
  userId: string,
  type: NotificationItem['type'],
  title: string,
  message: string,
  relatedId?: string
): void {
  store.notifications.unshift({
    id: makeId('notif'),
    userId,
    type,
    title,
    message,
    relatedId,
    read: false,
    createdAt: nowIso(),
  });
}

function requireUser(store: BankStore, userId: string): User {
  const user = store.users.find((u) => u.id === userId);
  if (!user) throw new BankingError('User account not found', 'USER_NOT_FOUND', 404);
  if (user.accountStatus === 'suspended') {
    throw new BankingError('This account is suspended', 'ACCOUNT_SUSPENDED', 403);
  }
  return user;
}

export function getActiveTaxPolicy(store: BankStore): TaxPolicy {
  return [...store.taxPolicies].sort((a, b) => b.version - a.version)[0];
}

export const BankAccountService = {
  getBalances(accountId: string) {
    const store = getStore();
    const acc = store.accounts.find((a) => a.id === accountId);
    return computeAccountBalances(accountId, store.ledgerEntries, store.transferRequests, acc?.category);
  },
  getMemberBalancesByNation(nationId: string) {
    const store = getStore();
    const acc = getMemberAccount(store, nationId);
    if (!acc) return null;
    return {
      account: acc,
      balances: computeAccountBalances(acc.id, store.ledgerEntries, store.transferRequests, acc.category),
    };
  },
  getAllianceSummary() {
    const store = getStore();
    return {
      ...computeAllianceTotals(store),
      reconciliation: computeReconciliationRows(store),
    };
  },
};

export const DepositService = {
  importGameDeposit(params: {
    gameRecordId: string;
    senderGameNationId: number;
    senderName?: string;
    amounts: ResourceAmounts;
    originalGameNote: string;
    gameTimestamp?: string;
  }): { imported: boolean; duplicate: boolean; unassigned: boolean; transaction: BankTransaction | null } {
    const store = getStore();
    if (store.importedSourceIds.includes(params.gameRecordId)) {
      return {
        imported: false,
        duplicate: true,
        unassigned: false,
        transaction: store.transactions.find((t) => t.gameRecordId === params.gameRecordId) ?? null,
      };
    }

    const nation = store.nations.find((n) => n.gameNationId === params.senderGameNationId);
    const ts = params.gameTimestamp ?? nowIso();
    const ref = `TX-${1100 + store.transactions.length + 1}`;
    const cleanAmounts: ResourceAmounts = {};
    for (const k of ALL_RESOURCE_KEYS) {
      const val = roundDecimal(params.amounts[k] ?? 0, 2);
      if (val > 0) cleanAmounts[k] = val;
    }

    const classified = classifyTransactionTags({
      category: nation ? 'deposit' : 'unclassified',
      amounts: cleanAmounts,
      originalGameNote: params.originalGameNote,
      customTagDefs: store.tags,
    });

    // Update confirmed game bank holdings
    for (const k of ALL_RESOURCE_KEYS) {
      const amt = cleanAmounts[k] ?? 0;
      if (amt > 0) {
        store.confirmedBankHoldings[k] = addExact(store.confirmedBankHoldings[k], amt, 2);
      }
    }

    store.importedSourceIds.push(params.gameRecordId);

    const tx: BankTransaction = {
      id: makeId('tx'),
      transactionRef: ref,
      gameRecordId: params.gameRecordId,
      category: nation ? 'deposit' : 'unclassified',
      status: nation ? 'completed' : 'needs_review',
      senderType: 'nation',
      senderId: nation ? nation.id : `external-${params.senderGameNationId}`,
      senderName: nation ? nation.name : params.senderName ?? `Nation #${params.senderGameNationId}`,
      senderGameId: params.senderGameNationId,
      receiverType: 'alliance',
      receiverId: store.alliance.id,
      receiverName: store.alliance.name,
      receiverGameId: store.alliance.gameAllianceId,
      amounts: cleanAmounts,
      originalGameNote: params.originalGameNote,
      autoTags: classified.autoTags,
      customTags: classified.matchedCustomTags,
      associatedRequestId: null,
      sourceFeed: 'bankrecs',
      unassigned: !nation,
      gameTimestamp: ts,
      importedAt: nowIso(),
    };
    store.transactions.unshift(tx);

    if (nation) {
      const acc = getMemberAccount(store, nation.id);
      if (acc) {
        for (const k of ALL_RESOURCE_KEYS) {
          const amt = cleanAmounts[k] ?? 0;
          if (amt > 0) {
            store.ledgerEntries.push({
              id: makeId('led'),
              transactionRef: ref,
              accountId: acc.id,
              resource: k,
              amount: amt,
              entryType: 'deposit',
              note: `Confirmed deposit (${params.gameRecordId})`,
              createdAt: ts,
              createdBy: 'sync-worker',
            });
          }
        }
      }
      const linkedUser = store.users.find((u) => u.nationId === nation.id);
      if (linkedUser) {
        pushNotification(
          store,
          linkedUser.id,
          'deposit',
          'Deposit received',
          `Confirmed deposit ${ref} credited to ${nation.name} (${tx.autoTags.map((t) => `#${t}`).join(' ')}).`,
          ref
        );
      }
    } else {
      for (const k of ALL_RESOURCE_KEYS) {
        const amt = cleanAmounts[k] ?? 0;
        if (amt > 0) {
          store.reconciliationItems.unshift({
            id: makeId('recon'),
            resource: k,
            difference: amt,
            confirmedHoldings: store.confirmedBankHoldings[k],
            memberAllocations: 0,
            treasuryAllocation: 0,
            reservedAmount: 0,
            sourceReference: params.gameRecordId,
            possibleReason: `Unassigned deposit from ${tx.senderName} (#${params.senderGameNationId})`,
            status: 'unresolved',
            createdAt: nowIso(),
          });
        }
      }
    }

    persistStore(store);
    return { imported: true, duplicate: false, unassigned: !nation, transaction: tx };
  },
};

export const TaxService = {
  importGameTaxRecord(params: {
    gameRecordRef: string;
    gameNationId: number;
    amounts: ResourceAmounts;
    taxBracketId?: number | null;
    taxTimestamp?: string;
  }) {
    const store = getStore();
    if (store.importedSourceIds.includes(params.gameRecordRef)) {
      return { imported: false, duplicate: true, record: null };
    }
    const nation = store.nations.find((n) => n.gameNationId === params.gameNationId);
    if (!nation) {
      throw new BankingError(
        `Nation #${params.gameNationId} is not in the alliance roster`,
        'NATION_NOT_FOUND',
        404
      );
    }

    const policy = getActiveTaxPolicy(store);
    const allocation = calculateTaxAllocation(params.amounts, policy);
    const classified = classifyTransactionTags({
      category: 'tax',
      amounts: params.amounts,
      originalGameNote: `Game tax record · Bracket #${params.taxBracketId ?? nation.taxBracketId ?? 'N/A'}`,
      customTagDefs: store.tags,
    });

    const ts = params.taxTimestamp ?? nowIso();
    const ref = `TX-${1100 + store.transactions.length + 1}`;
    const treasury = getTreasuryAccount(store);
    const memberAcc = getMemberAccount(store, nation.id);

    for (const k of ALL_RESOURCE_KEYS) {
      const amt = roundDecimal(params.amounts[k] ?? 0, 2);
      if (amt > 0) {
        store.confirmedBankHoldings[k] = addExact(store.confirmedBankHoldings[k], amt, 2);
      }
    }

    const taxRecord = {
      id: makeId('tax'),
      gameRecordRef: params.gameRecordRef,
      nationId: nation.id,
      gameNationId: nation.gameNationId,
      nationName: nation.name,
      allianceId: store.alliance.gameAllianceId,
      taxBracketId: params.taxBracketId ?? nation.taxBracketId,
      amounts: params.amounts,
      memberCredited: allocation.memberCredited,
      treasuryAllocated: allocation.treasuryAllocated,
      policyVersion: policy.version,
      autoTags: classified.autoTags,
      taxTimestamp: ts,
      importedAt: nowIso(),
    };
    store.taxRecords.unshift(taxRecord);
    store.importedSourceIds.push(params.gameRecordRef);

    for (const k of ALL_RESOURCE_KEYS) {
      const tAmt = allocation.treasuryAllocated[k] ?? 0;
      if (tAmt > 0) {
        store.ledgerEntries.push({
          id: makeId('led'),
          transactionRef: ref,
          accountId: treasury.id,
          resource: k,
          amount: tAmt,
          entryType: 'tax_allocation',
          note: `Tax treasury allocation (non-withdrawable, Policy v${policy.version})`,
          createdAt: ts,
          createdBy: 'sync-worker',
        });
      }
    }

    const tx: BankTransaction = {
      id: makeId('tx'),
      transactionRef: ref,
      gameRecordId: params.gameRecordRef,
      category: 'tax',
      status: 'completed',
      senderType: 'nation',
      senderId: nation.id,
      senderName: nation.name,
      senderGameId: nation.gameNationId,
      receiverType: 'alliance',
      receiverId: store.alliance.id,
      receiverName: store.alliance.name,
      receiverGameId: store.alliance.gameAllianceId,
      amounts: params.amounts,
      originalGameNote: `Game tax record · Bracket #${taxRecord.taxBracketId ?? 'N/A'}`,
      autoTags: classified.autoTags,
      customTags: [],
      associatedRequestId: null,
      sourceFeed: 'taxrecs',
      policyVersion: policy.version,
      gameTimestamp: ts,
      importedAt: nowIso(),
    };
    store.transactions.unshift(tx);

    persistStore(store);
    return { imported: true, duplicate: false, record: taxRecord, transaction: tx };
  },

  updateTaxPolicy(
    actorId: string,
    payload: {
      name: string;
      memberCreditEnabled: boolean;
      cashCreditPercent: number;
      resourceCreditPercent: number;
    }
  ): TaxPolicy {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!hasCapability(store, actor.role, 'manage_settings')) {
      throw new BankingError('Only administrators can update tax policies', 'FORBIDDEN', 403);
    }
    if (payload.memberCreditEnabled || Number(payload.cashCreditPercent) > 0 || Number(payload.resourceCreditPercent) > 0) {
      throw new BankingError(
        'Taxes must remain strictly separate from withdrawable member deposits (100% allocated to treasury).',
        'TAX_SEPARATION_ENFORCED',
        400
      );
    }
    const prev = getActiveTaxPolicy(store);
    const next: TaxPolicy = {
      id: makeId('taxpol'),
      version: prev.version + 1,
      name: payload.name.trim() || `Policy v${prev.version + 1}`,
      memberCreditEnabled: false,
      cashCreditPercent: 0,
      resourceCreditPercent: 0,
      effectiveAt: nowIso(),
      updatedBy: actor.displayName,
    };
    store.taxPolicies.push(next);
    logActivity(
      store,
      actor,
      'tax_policy.updated',
      'tax_policy',
      `v${next.version}`,
      'Updated tax policy label (100% treasury, non-withdrawable)',
      `${prev.name}`,
      `${next.name}`
    );
    persistStore(store);
    return next;
  },
};

export const TransferService = {
  createRequest(params: {
    actorId: string;
    transferType: TransferRequest['transferType'];
    recipientType: 'nation' | 'alliance';
    recipientGameId: number;
    amounts: ResourceAmounts;
    reason: string;
    gameNote?: string;
    customTags?: string[];
    fundingSource?: 'member' | 'treasury';
    idempotencyKey?: string;
    sourceChannel?: 'website' | 'discord';
  }): TransferRequest {
    const store = getStore();
    const actor = requireUser(store, params.actorId);

    // Duplicate protection via idempotency key
    if (params.idempotencyKey) {
      const existing = store.transferRequests.find(
        (r) => r.idempotencyKey === params.idempotencyKey
      );
      if (existing) return existing;
    }

    const isMemberWithdrawal = params.transferType === 'member_withdrawal';
    const canPrepareTransfer = hasCapability(store, actor.role, 'prepare_transfer');
    const isMemberGrantRequest = params.transferType === 'grant_payment' && !canPrepareTransfer;
    if (isMemberWithdrawal || isMemberGrantRequest) {
      if (!hasCapability(store, actor.role, 'request_withdrawal')) {
        throw new BankingError('You do not have permission to request withdrawals or grants', 'FORBIDDEN', 403);
      }
    } else if (!canPrepareTransfer) {
      throw new BankingError('Only bankers or administrators can initiate this transfer type', 'FORBIDDEN', 403);
    }

    // Resolve recipient
    let recipientId = '';
    let recipientName = '';
    if (params.recipientType === 'nation') {
      const nation = store.nations.find((n) => n.gameNationId === params.recipientGameId);
      if (!nation) {
        throw new BankingError(`Recipient nation #${params.recipientGameId} not found`, 'RECIPIENT_NOT_FOUND', 404);
      }
      recipientId = nation.id;
      recipientName = nation.name;
    } else {
      const ally =
        store.externalAlliances.find((a) => a.gameAllianceId === params.recipientGameId) ??
        (store.alliance.gameAllianceId === params.recipientGameId ? store.alliance : undefined);
      if (!ally) {
        throw new BankingError(`Recipient alliance #${params.recipientGameId} not found`, 'RECIPIENT_NOT_FOUND', 404);
      }
      recipientId = ally.id;
      recipientName = ally.name;
    }

    // Clean positive amounts
    const cleanAmounts: ResourceAmounts = {};
    for (const k of ALL_RESOURCE_KEYS) {
      const raw = Number(params.amounts[k] ?? 0);
      if (raw < 0) {
        throw new BankingError(`Negative amount is not permitted for ${RESOURCE_MAP[k].displayName}`, 'INVALID_AMOUNT', 400);
      }
      if (raw > 0) cleanAmounts[k] = roundDecimal(raw, 2);
    }

    // Balance check is performed strictly against the funding account below
    // so sync/reconciliation variances never silently block valid member withdrawals.

    // Resolve funding account
    let fundingAccountId = '';
    let fundingAccountLabel = '';
    const useMemberAccount =
      !isMemberGrantRequest &&
      (params.fundingSource === 'member' ||
        (isMemberWithdrawal && params.fundingSource !== 'treasury'));

    if (useMemberAccount) {
      const ownerNationId =
        params.recipientType === 'nation' && !hasCapability(store, actor.role, 'prepare_transfer')
          ? actor.nationId
          : params.recipientType === 'nation'
          ? recipientId
          : actor.nationId;

      if (!ownerNationId) {
        throw new BankingError('Nation not linked to an active member deposit account', 'NATION_NOT_LINKED', 400);
      }
      const acc = getMemberAccount(store, ownerNationId);
      if (!acc) {
        throw new BankingError('Member deposit account not found', 'ACCOUNT_NOT_FOUND', 404);
      }
      if (acc.status === 'frozen') {
        throw new BankingError('This member account is frozen for review', 'ACCOUNT_FROZEN', 403);
      }
      fundingAccountId = acc.id;
      fundingAccountLabel = `${acc.ownerName} Deposit Account`;
    } else {
      const trsy = getTreasuryAccount(store);
      fundingAccountId = trsy.id;
      fundingAccountLabel = `${store.alliance.name} Treasury`;
    }

    // Security audit check: standard members may ONLY withdraw to their own linked nation
    if (!canPrepareTransfer) {
      if (params.recipientType !== 'nation' || recipientId !== actor.nationId) {
        throw new BankingError(
          'You may only request a withdrawal or grant for your own verified nation.',
          'FORBIDDEN_RECIPIENT',
          403
        );
      }
    }

    // Check available (non-reserved) balance independently per resource (taxes strictly excluded)
    const fundingAccObj = store.accounts.find((a) => a.id === fundingAccountId);
    const summary = computeAccountBalances(
      fundingAccountId,
      store.ledgerEntries,
      store.transferRequests,
      fundingAccObj?.category
    );
    const check = validateTransferFunds(cleanAmounts, summary.available);
    if (!check.hasPositiveAmount) {
      throw new BankingError('Specify at least one positive cash or resource amount', 'EMPTY_TRANSFER', 400);
    }
    if (!check.valid) {
      const first = check.shortfalls[0];
      const msg = isMemberGrantRequest
        ? `The alliance grant pool does not have enough available ${first.displayName.toLowerCase()} for this request.`
        : first.resource === 'money'
          ? `Insufficient withdrawable deposit cash (taxes excluded). Required ${formatMoney(first.required)}, available ${formatMoney(first.available)} (shortfall ${formatMoney(first.shortfall)}).`
          : `Insufficient withdrawable ${first.displayName.toLowerCase()} deposit balance (taxes excluded). Required ${formatResourceQty(first.required)}, available ${formatResourceQty(first.available)} (shortfall ${formatResourceQty(first.shortfall)}).`;
      throw new BankingError(msg, 'INSUFFICIENT_FUNDS', 400, { shortfalls: check.shortfalls });
    }

    const categoryMap: Record<TransferRequest['transferType'], TransactionCategory> = {
      member_withdrawal: 'withdrawal',
      treasury_payment: 'treasury',
      grant_payment: 'grant',
      loan_disbursement: 'loan',
      refund: 'refund',
      alliance_transfer: 'alliance_transfer',
    };

    const classified = classifyTransactionTags({
      category: categoryMap[params.transferType],
      amounts: cleanAmounts,
      originalGameNote: `${params.reason} ${params.gameNote ?? ''}`,
      customTagDefs: store.tags,
    });

    const combinedTags = Array.from(
      new Set([
        ...classified.autoTags,
        ...classified.matchedCustomTags,
        ...(params.customTags ?? []).map(normalizeTagSlug).filter(Boolean),
      ])
    );

    const maxExistingReq = store.transferRequests.reduce((max, r) => {
      const n = Number(r.requestRef.replace(/\D/g, ''));
      return Number.isFinite(n) && n > max ? n : max;
    }, 1000);
    const reqRef = `REQ-${maxExistingReq + 1}`;
    const requiredApprovals = determineRequiredApprovals(
      params.transferType,
      cleanAmounts,
      store.policies
    );

    const autoCheck = evaluateAutoApproval({
      transferType: params.transferType,
      fundingSource: useMemberAccount ? 'member' : 'treasury',
      recipientType: params.recipientType,
      amounts: cleanAmounts,
      available: summary.available,
      policies: store.policies,
    });

    const locutusAction =
      params.transferType === 'member_withdrawal'
        ? 'withdrawal'
        : params.transferType === 'grant_payment'
        ? 'grant'
        : params.transferType === 'loan_disbursement'
        ? 'loan'
        : params.transferType === 'refund'
        ? 'refund'
        : params.transferType === 'alliance_transfer'
        ? 'alliance_transfer'
        : 'treasury';

    const cleanReason =
      params.reason.trim() ||
      (isMemberGrantRequest
        ? 'Member grant request'
        : isMemberWithdrawal
          ? 'Member withdrawal'
          : 'Authorized alliance transfer');
    const formattedGameNote =
      params.gameNote?.trim() ||
      formatLocutusNote({
        action: locutusAction,
        prefix: store.policies.locutusNotePrefix,
        requestRef: reqRef,
        nationName: recipientName,
        gameNationId: params.recipientGameId,
        detail: cleanReason,
      });

    const tsNow = nowIso();
    const req: TransferRequest = {
      id: makeId('req'),
      requestRef: reqRef,
      idempotencyKey: params.idempotencyKey ?? makeId('idem'),
      transferType: params.transferType,
      requesterId: actor.id,
      requesterName: actor.displayName,
      requesterNationId: actor.nationId,
      recipientType: params.recipientType,
      recipientId,
      recipientGameId: params.recipientGameId,
      recipientName,
      fundingAccountId,
      fundingAccountLabel,
      amounts: cleanAmounts,
      reason: cleanReason,
      gameNote: formattedGameNote.slice(0, 120),
      tags: combinedTags,
      status: autoCheck.eligible ? 'approved' : 'pending_approval',
      routeStage: autoCheck.eligible ? 'awaiting_offshore' : 'awaiting_leader',
      requiredApprovals: autoCheck.eligible ? 0 : requiredApprovals,
      autoApproved: autoCheck.eligible,
      approvals: autoCheck.eligible
        ? [
            {
              id: makeId('appr'),
              requestId: reqRef,
              reviewerId: 'system-auto-approve',
              reviewerName: 'Auto-Approval Policy',
              reviewerRole: 'administrator',
              decision: 'approved',
              reason: autoCheck.reason,
              timestamp: tsNow,
            },
          ]
        : [],
      gameRecordRef: null,
      sourceChannel: params.sourceChannel ?? 'website',
      createdAt: tsNow,
      updatedAt: tsNow,
      completedAt: null,
    };

    store.transferRequests.unshift(req);

    logActivity(
      store,
      actor,
      autoCheck.eligible ? 'transfer.auto_approved' : 'transfer.requested',
      'transfer_request',
      req.requestRef,
      autoCheck.eligible ? autoCheck.reason : req.reason,
      undefined,
      `${recipientName} (${params.sourceChannel ?? 'website'})`
    );

    if (autoCheck.eligible) {
      pushNotification(
        store,
        actor.id,
        'withdrawal_approved',
        `${req.requestRef} auto-approved`,
        `Your withdrawal met leader-configured limits and is immediately ready for payout.`,
        req.requestRef
      );
    } else {
      // Notify bankers & admins for manual review
      for (const staff of store.users.filter((u) => canApproveTransfers(store, u))) {
        pushNotification(
          store,
          staff.id,
          isMemberGrantRequest ? 'grant_requested' : 'withdrawal_requested',
          `New ${isMemberGrantRequest ? 'grant' : 'transfer'} request ${req.requestRef}`,
          `${actor.displayName} requested a ${isMemberGrantRequest ? 'grant' : params.transferType.replace('_', ' ')} to ${recipientName} via ${req.sourceChannel}.`,
          req.requestRef
        );
      }
    }

    persistStore(store);
    return req;
  },

  approveRequest(actorId: string, requestIdOrRef: string, reason = 'Approved after balance verification'): TransferRequest {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!canApproveTransfers(store, actor)) {
      throw new BankingError('You do not have approval permissions', 'FORBIDDEN', 403);
    }
    const req = store.transferRequests.find(
      (r) => r.id === requestIdOrRef || r.requestRef.toUpperCase() === requestIdOrRef.toUpperCase()
    );
    if (!req) throw new BankingError(`Request ${requestIdOrRef} not found`, 'NOT_FOUND', 404);
    if (req.status !== 'pending_approval') {
      throw new BankingError(`Request ${req.requestRef} is already ${req.status.replace('_', ' ')}`, 'INVALID_STATE', 409);
    }
    const hasAlreadyApproved = req.approvals.some(
      (approval) => approval.reviewerId === actor.id && approval.decision === 'approved'
    );
    const isOwnerOverride = isOwnerSecondApprovalOverride(actor, hasAlreadyApproved);
    if (hasAlreadyApproved && !isOwnerOverride) {
      throw new BankingError(
        'A different authorized reviewer must approve this request.',
        'DUPLICATE_APPROVAL',
        409
      );
    }

    const roleDef = store.roles.find((r) => r.id === actor.role);
    const cashAmt = req.amounts.money ?? 0;
    if (roleDef && cashAmt > roleDef.cashApprovalLimit) {
      throw new BankingError(
        `Amount ${formatMoney(cashAmt)} exceeds your role approval limit (${formatMoney(roleDef.cashApprovalLimit)}).`,
        'LIMIT_EXCEEDED',
        403
      );
    }

    const approvalReason = isOwnerOverride
      ? `Owner override: ${reason.trim() || 'Approved after balance verification'}`
      : reason.trim() || 'Approved';
    req.approvals.push({
      id: makeId('appr'),
      requestId: req.id,
      reviewerId: actor.id,
      reviewerName: actor.displayName,
      reviewerRole: actor.role,
      decision: 'approved',
      reason: approvalReason,
      timestamp: nowIso(),
    });

    const approvedCount = req.approvals.filter((a) => a.decision === 'approved').length;
    if (approvedCount >= req.requiredApprovals) {
      req.status = 'approved';
      req.routeStage = 'awaiting_offshore';
    }
    req.updatedAt = nowIso();

    logActivity(
      store,
      actor,
      isOwnerOverride ? 'transfer.owner_override_approved' : 'transfer.approved',
      'transfer_request',
      req.requestRef,
      approvalReason,
      'pending_approval',
      req.status === 'approved' ? 'approved' : `pending_approval (${approvedCount}/${req.requiredApprovals})`
    );

    pushNotification(
      store,
      req.requesterId,
      req.transferType === 'grant_payment' ? 'grant_approved' : 'withdrawal_approved',
      `${req.transferType === 'grant_payment' ? 'Grant' : 'Withdrawal'} ${req.requestRef} approved (${approvedCount}/${req.requiredApprovals})`,
      req.status === 'approved'
        ? `Ready for game-side submission or manual bank payout.`
        : `Waiting for one additional senior approval.`,
      req.requestRef
    );

    persistStore(store);
    return req;
  },

  rejectRequest(actorId: string, requestIdOrRef: string, reason: string): TransferRequest {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!canApproveTransfers(store, actor)) {
      throw new BankingError('You do not have permission to reject requests', 'FORBIDDEN', 403);
    }
    const req = store.transferRequests.find(
      (r) => r.id === requestIdOrRef || r.requestRef.toUpperCase() === requestIdOrRef.toUpperCase()
    );
    if (!req) throw new BankingError(`Request ${requestIdOrRef} not found`, 'NOT_FOUND', 404);
    if (!['pending_approval', 'approved', 'needs_review'].includes(req.status)) {
      throw new BankingError(`Request ${req.requestRef} cannot be rejected in state ${req.status}`, 'INVALID_STATE', 409);
    }

    const prevStatus = req.status;
    req.status = 'rejected';
    req.routeStage = 'rejected';
    req.failureReason = reason.trim() || 'Rejected by banker';
    req.updatedAt = nowIso();
    req.approvals.push({
      id: makeId('appr'),
      requestId: req.id,
      reviewerId: actor.id,
      reviewerName: actor.displayName,
      reviewerRole: actor.role,
      decision: 'rejected',
      reason: req.failureReason,
      timestamp: nowIso(),
    });

    logActivity(store, actor, 'transfer.rejected', 'transfer_request', req.requestRef, req.failureReason, prevStatus, 'rejected');
    pushNotification(
      store,
      req.requesterId,
      req.transferType === 'grant_payment' ? 'grant_rejected' : 'withdrawal_rejected',
      `${req.transferType === 'grant_payment' ? 'Grant' : 'Withdrawal'} ${req.requestRef} rejected`,
      `Reservation released. Reason: ${req.failureReason}`,
      req.requestRef
    );

    persistStore(store);
    return req;
  },

  cancelRequest(actorId: string, requestIdOrRef: string): TransferRequest {
    const store = getStore();
    const actor = requireUser(store, actorId);
    const req = store.transferRequests.find(
      (r) => r.id === requestIdOrRef || r.requestRef.toUpperCase() === requestIdOrRef.toUpperCase()
    );
    if (!req) throw new BankingError(`Request ${requestIdOrRef} not found`, 'NOT_FOUND', 404);
    if (req.requesterId !== actor.id && !hasCapability(store, actor.role, 'approve_transfer_standard')) {
      throw new BankingError('Only the requester or a banker can cancel this request', 'FORBIDDEN', 403);
    }
    if (!['draft', 'pending_approval', 'approved', 'queued'].includes(req.status)) {
      throw new BankingError(`Cannot cancel transfer after submission (${req.status})`, 'INVALID_STATE', 409);
    }
    const prev = req.status;
    req.status = 'cancelled';
    req.routeStage = 'cancelled';
    req.updatedAt = nowIso();
    logActivity(store, actor, 'transfer.cancelled', 'transfer_request', req.requestRef, 'Cancelled prior to game submission', prev, 'cancelled');
    persistStore(store);
    return req;
  },

  /**
   * Mark an approved request as confirmed in-game (via manual game ref matching in demo/manual mode).
   * In live mode without PNW_BOT_KEY, automated game mutations are refused rather than simulated.
   */
  confirmGameRecord(actorId: string, requestIdOrRef: string, gameRecordRef: string): { request: TransferRequest; transaction: BankTransaction } {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!canApproveTransfers(store, actor)) {
      throw new BankingError('Only bankers or administrators can confirm game transfers', 'FORBIDDEN', 403);
    }
    const req = store.transferRequests.find(
      (r) => r.id === requestIdOrRef || r.requestRef.toUpperCase() === requestIdOrRef.toUpperCase()
    );
    if (!req) throw new BankingError(`Request ${requestIdOrRef} not found`, 'NOT_FOUND', 404);
    if (req.status === 'completed') {
      throw new BankingError(`Transfer ${req.requestRef} is already completed`, 'ALREADY_COMPLETED', 409);
    }
    if (!['approved', 'awaiting_confirmation', 'submitted_to_game'].includes(req.status)) {
      throw new BankingError(
        `Request ${req.requestRef} must be approved before confirming a game record (current status: ${req.status}).`,
        'NOT_APPROVED',
        409
      );
    }

    const cleanGameRef = gameRecordRef.trim();
    if (!cleanGameRef) {
      throw new BankingError('A game transaction reference is required to finalize accounting', 'MISSING_GAME_REF', 400);
    }

    const canonicalRef = normalizeBankRecRef(cleanGameRef);
    const alreadyMatched = store.importedSourceIds.some(
      (id) => id === cleanGameRef || normalizeBankRecRef(id) === canonicalRef
    );
    if (alreadyMatched) {
      throw new BankingError(`Game record ${cleanGameRef} has already been matched to another transaction`, 'DUPLICATE_REF', 409);
    }

    const ts = nowIso();
    const txRef = `TX-${1100 + store.transactions.length + 1}`;

    const categoryMap: Record<TransferRequest['transferType'], TransactionCategory> = {
      member_withdrawal: 'withdrawal',
      treasury_payment: 'treasury',
      grant_payment: 'grant',
      loan_disbursement: 'loan',
      refund: 'refund',
      alliance_transfer: 'alliance_transfer',
    };
    const entryTypeMap: Record<TransferRequest['transferType'], LedgerEntry['entryType']> = {
      member_withdrawal: 'withdrawal',
      treasury_payment: 'transfer',
      grant_payment: 'grant',
      loan_disbursement: 'loan_disbursement',
      refund: 'refund',
      alliance_transfer: 'transfer',
    };

    // Finalize ledger debit & reduce confirmed bank holdings
    for (const k of ALL_RESOURCE_KEYS) {
      const amt = req.amounts[k] ?? 0;
      if (amt > 0) {
        store.ledgerEntries.push({
          id: makeId('led'),
          transactionRef: txRef,
          accountId: req.fundingAccountId,
          resource: k,
          amount: -amt,
          entryType: entryTypeMap[req.transferType],
          note: `${req.requestRef} confirmed (${cleanGameRef})`,
          createdAt: ts,
          createdBy: actor.displayName,
        });
        store.confirmedBankHoldings[k] = roundDecimal(
          Math.max(0, store.confirmedBankHoldings[k] - amt),
          2
        );
      }
    }

    const tx: BankTransaction = {
      id: makeId('tx'),
      transactionRef: txRef,
      gameRecordId: cleanGameRef,
      category: categoryMap[req.transferType],
      status: 'completed',
      senderType: 'alliance',
      senderId: store.alliance.id,
      senderName: store.alliance.name,
      senderGameId: store.alliance.gameAllianceId,
      receiverType: req.recipientType,
      receiverId: req.recipientId,
      receiverName: req.recipientName,
      receiverGameId: req.recipientGameId,
      amounts: { ...req.amounts },
      originalGameNote: req.gameNote,
      autoTags: req.tags.filter((t) => ['withdrawals', 'grants', 'loans', 'refunds', 'transfers', 'alliance-transfer', 'treasury', 'cash', ...ALL_RESOURCE_KEYS].includes(t)),
      customTags: req.tags.filter((t) => !['withdrawals', 'grants', 'loans', 'refunds', 'transfers', 'alliance-transfer', 'treasury', 'cash', ...ALL_RESOURCE_KEYS].includes(t)),
      associatedRequestId: req.requestRef,
      sourceFeed: 'platform',
      gameTimestamp: ts,
      importedAt: ts,
    };

    store.importedSourceIds.push(cleanGameRef);
    store.transactions.unshift(tx);

    req.status = 'completed';
    req.routeStage = 'completed';
    req.gameRecordRef = cleanGameRef;
    req.completedAt = ts;
    req.updatedAt = ts;

    logActivity(
      store,
      actor,
      'transfer.completed',
      'transfer_request',
      req.requestRef,
      `Matched confirmed game record ${cleanGameRef}`,
      'approved',
      'completed'
    );
    pushNotification(
      store,
      req.requesterId,
      req.transferType === 'grant_payment' ? 'grant_completed' : 'withdrawal_completed',
      `${req.transferType === 'grant_payment' ? 'Grant' : 'Withdrawal'} ${req.requestRef} completed`,
      `Confirmed in-game (${cleanGameRef}). Ledger updated and reservation released.`,
      req.requestRef
    );

    persistStore(store);
    return { request: req, transaction: tx };
  },

  async executeWithBotKey(actorId: string, requestIdOrRef: string): Promise<{ request: TransferRequest; transaction: BankTransaction }> {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (
      !hasCapability(store, actor.role, 'approve_transfer_standard') &&
      !hasCapability(store, actor.role, 'execute_offshore_payout')
    ) {
      throw new BankingError('Only authorized staff can execute automated bank payouts.', 'FORBIDDEN', 403);
    }

    const req = store.transferRequests.find(
      (r) => r.id === requestIdOrRef || r.requestRef.toUpperCase() === requestIdOrRef.toUpperCase()
    );
    if (!req) throw new BankingError(`Request ${requestIdOrRef} not found`, 'NOT_FOUND', 404);
    if (req.status === 'completed') {
      throw new BankingError(`Transfer ${req.requestRef} is already completed`, 'ALREADY_COMPLETED', 409);
    }
    if (req.status !== 'approved') {
      throw new BankingError(
        `Request ${req.requestRef} must be approved before executing payout (current status: ${req.status}).`,
        'NOT_APPROVED',
        409
      );
    }

    const apiKey = KeyVault.getMainApiKey() || process.env.PNW_API_KEY?.trim() || '';
    const botKey = KeyVault.getMainBotKey() || process.env.PNW_BOT_KEY?.trim() || '';
    if (!apiKey || !botKey) {
      throw new BankingError(
        'Both Alliance API Key and Bot Key are required for automated payouts. Use the prefilled Politics & War link to pay manually, then enter the bankrec ID.',
        'BOT_KEY_REQUIRED',
        400
      );
    }

    const vars: Record<string, unknown> = {
      receiver: String(req.recipientGameId),
      receiver_type: req.recipientType === 'alliance' ? 2 : 1,
      note: req.gameNote || `${req.requestRef} payout`,
    };
    for (const k of ALL_RESOURCE_KEYS) {
      vars[k] = Number(req.amounts[k] ?? 0);
    }

    const mutRes = await executePnwQuery<{ bankWithdraw?: { id?: string | number; date?: string } }>(
      PNW_QUERIES.bankWithdrawMutation,
      vars,
      {
        requiresBotKey: true,
        overrideApiKey: apiKey,
        overrideBotKey: botKey,
      }
    );

    if (!mutRes.ok || !mutRes.data?.bankWithdraw?.id) {
      throw new BankingError(
        mutRes.error || 'Politics & War rejected the bankWithdraw mutation.',
        'MUTATION_FAILED',
        502
      );
    }

    const bankrecRef = `bankrec-${mutRes.data.bankWithdraw.id}`;
    return TransferService.confirmGameRecord(actorId, req.id, bankrecRef);
  },

  markNeedsReview(actorId: string, requestIdOrRef: string, note: string): TransferRequest {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!canApproveTransfers(store, actor)) {
      throw new BankingError('Insufficient permissions', 'FORBIDDEN', 403);
    }
    const req = store.transferRequests.find(
      (r) => r.id === requestIdOrRef || r.requestRef.toUpperCase() === requestIdOrRef.toUpperCase()
    );
    if (!req) throw new BankingError(`Request ${requestIdOrRef} not found`, 'NOT_FOUND', 404);
    const prev = req.status;
    req.status = 'needs_review';
    req.failureReason = note.trim() || 'Uncertain game response — check bank records before retry';
    req.updatedAt = nowIso();
    logActivity(store, actor, 'transfer.needs_review', 'transfer_request', req.requestRef, req.failureReason, prev, 'needs_review');
    persistStore(store);
    return req;
  },
};

export const ReconciliationService = {
  resolveItem(
    actorId: string,
    itemId: string,
    action: 'assign_member' | 'allocate_treasury' | 'mark_reviewed',
    params: { nationId?: string; note: string }
  ): ReconciliationItem {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!hasCapability(store, actor.role, 'reconcile_records')) {
      throw new BankingError('You do not have reconciliation permissions', 'FORBIDDEN', 403);
    }
    const item = store.reconciliationItems.find((i) => i.id === itemId);
    if (!item) throw new BankingError('Reconciliation item not found', 'NOT_FOUND', 404);

    if (action === 'assign_member') {
      if (!params.nationId) {
        throw new BankingError('Select a member nation to assign this deposit', 'MISSING_NATION', 400);
      }
      const acc = getMemberAccount(store, params.nationId);
      const nation = store.nations.find((n) => n.id === params.nationId);
      if (!acc || !nation) throw new BankingError('Member account not found', 'NOT_FOUND', 404);

      const ref = `TX-REC-${Date.now().toString(36).slice(-5).toUpperCase()}`;
      store.ledgerEntries.push({
        id: makeId('led'),
        transactionRef: ref,
        accountId: acc.id,
        resource: item.resource,
        amount: item.difference,
        entryType: 'adjustment',
        note: `Reconciliation assignment (${item.sourceReference}): ${params.note}`,
        createdAt: nowIso(),
        createdBy: actor.displayName,
      });

      const tx = store.transactions.find((t) => t.gameRecordId === item.sourceReference);
      if (tx) {
        tx.category = 'deposit';
        tx.status = 'completed';
        tx.unassigned = false;
        tx.senderId = nation.id;
        tx.senderName = nation.name;
        tx.senderGameId = nation.gameNationId;
        tx.autoTags = tx.autoTags.filter((t) => t !== 'unclassified').concat('deposits');
      }
      item.status = 'resolved';
    } else if (action === 'allocate_treasury') {
      const trsy = getTreasuryAccount(store);
      const ref = `TX-REC-${Date.now().toString(36).slice(-5).toUpperCase()}`;
      store.ledgerEntries.push({
        id: makeId('led'),
        transactionRef: ref,
        accountId: trsy.id,
        resource: item.resource,
        amount: item.difference,
        entryType: 'adjustment',
        note: `Allocated to treasury (${item.sourceReference}): ${params.note}`,
        createdAt: nowIso(),
        createdBy: actor.displayName,
      });
      const tx = store.transactions.find((t) => t.gameRecordId === item.sourceReference);
      if (tx) {
        tx.category = 'treasury';
        tx.status = 'completed';
        tx.unassigned = false;
        tx.autoTags = tx.autoTags.filter((t) => t !== 'unclassified').concat('treasury');
      }
      item.status = 'resolved';
    } else {
      item.status = 'reviewed';
    }

    item.resolutionNote = params.note.trim() || `Marked ${item.status}`;
    item.resolvedBy = actor.displayName;
    item.resolvedAt = nowIso();

    logActivity(
      store,
      actor,
      `reconciliation.${action}`,
      'reconciliation',
      item.sourceReference,
      item.resolutionNote,
      'unresolved',
      item.status
    );

    persistStore(store);
    return item;
  },

  createManualAdjustment(
    actorId: string,
    payload: {
      accountId: string;
      resource: ResourceKey;
      amount: number;
      reason: string;
    }
  ) {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!hasCapability(store, actor.role, 'create_adjustment')) {
      throw new BankingError('Only Senior Bankers or Administrators can create ledger adjustments', 'FORBIDDEN', 403);
    }
    const account = store.accounts.find((a) => a.id === payload.accountId);
    if (!account) throw new BankingError('Account not found', 'NOT_FOUND', 404);
    if (!payload.amount || payload.amount === 0) {
      throw new BankingError('Adjustment amount must be non-zero', 'INVALID_AMOUNT', 400);
    }
    if (!payload.reason.trim()) {
      throw new BankingError('A documented reason is required for every adjustment', 'REASON_REQUIRED', 400);
    }

    const ref = `TX-ADJ-${100 + store.transactions.length + 1}`;
    const ts = nowIso();
    store.ledgerEntries.push({
      id: makeId('led'),
      transactionRef: ref,
      accountId: account.id,
      resource: payload.resource,
      amount: roundDecimal(payload.amount, 2),
      entryType: 'adjustment',
      note: payload.reason.trim(),
      createdAt: ts,
      createdBy: actor.displayName,
    });

    const tx: BankTransaction = {
      id: makeId('tx'),
      transactionRef: ref,
      gameRecordId: null,
      category: 'adjustment',
      status: 'completed',
      senderType: payload.amount >= 0 ? 'system' : account.ownerType === 'alliance' ? 'alliance' : 'nation',
      senderId: payload.amount >= 0 ? 'system' : account.ownerId,
      senderName: payload.amount >= 0 ? 'Ledger Adjustment' : account.ownerName,
      senderGameId: null,
      receiverType: payload.amount >= 0 ? (account.ownerType === 'alliance' ? 'alliance' : 'nation') : 'system',
      receiverId: payload.amount >= 0 ? account.ownerId : 'system',
      receiverName: payload.amount >= 0 ? account.ownerName : 'Ledger Adjustment',
      receiverGameId: null,
      amounts: { [payload.resource]: Math.abs(roundDecimal(payload.amount, 2)) },
      originalGameNote: payload.reason.trim(),
      autoTags: ['adjustments', payload.resource === 'money' ? 'cash' : payload.resource],
      customTags: [],
      associatedRequestId: null,
      sourceFeed: 'manual',
      gameTimestamp: ts,
      importedAt: ts,
    };
    store.transactions.unshift(tx);

    logActivity(
      store,
      actor,
      'ledger.adjustment',
      'bank_account',
      account.accountCode,
      payload.reason.trim(),
      undefined,
      `${payload.amount > 0 ? '+' : ''}${payload.amount} ${RESOURCE_MAP[payload.resource].displayName}`
    );

    persistStore(store);
    return tx;
  },
};

function ensureMemberAccount(store: BankStore, nationId: string, nationName: string, gameNationId: number) {
  let acc = store.accounts.find((a) => a.category === 'member_deposit' && a.ownerId === nationId);
  if (!acc) {
    acc = {
      id: `acc-${nationId}`,
      accountCode: `MBR-${gameNationId}`,
      ownerType: 'nation',
      ownerId: nationId,
      ownerName: nationName,
      category: 'member_deposit',
      status: 'active',
      createdAt: nowIso(),
    };
    store.accounts.push(acc);
  } else {
    acc.ownerName = nationName;
  }
  return acc;
}

function appendRealBalanceSnapshot(store: BankStore, holdings: Record<ResourceKey, number>) {
  const now = new Date();
  const dateKey = now.toISOString().slice(0, 10);
  const label = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const totals = computeAllianceTotals(store);

  const depositsFlow = store.transactions
    .filter((t) => t.category === 'deposit' && t.gameTimestamp.startsWith(dateKey))
    .reduce((acc, t) => addExact(acc, t.amounts.money ?? 0, 2), 0);
  const taxesFlow = store.taxRecords
    .filter((t) => t.taxTimestamp.startsWith(dateKey))
    .reduce((acc, t) => addExact(acc, t.amounts.money ?? 0, 2), 0);
  const withdrawalsFlow = store.transactions
    .filter((t) => t.category === 'withdrawal' && t.gameTimestamp.startsWith(dateKey))
    .reduce((acc, t) => addExact(acc, t.amounts.money ?? 0, 2), 0);

  const snap = {
    date: now.toISOString(),
    label,
    money: roundDecimal(holdings.money ?? 0, 2),
    treasuryMoney: roundDecimal(totals.treasuryTotal.money ?? 0, 2),
    gasoline: roundDecimal(holdings.gasoline ?? 0, 2),
    food: roundDecimal(holdings.food ?? 0, 2),
    steel: roundDecimal(holdings.steel ?? 0, 2),
    aluminum: roundDecimal(holdings.aluminum ?? 0, 2),
    munitions: roundDecimal(holdings.munitions ?? 0, 2),
    uranium: roundDecimal(holdings.uranium ?? 0, 2),
    depositsFlow,
    taxesFlow,
    withdrawalsFlow,
  };

  store.historySnapshots.push(snap);
  if (store.historySnapshots.length > 90) {
    store.historySnapshots = store.historySnapshots.slice(-90);
  }
}

export const GameSyncService = {
  async runSync(
    actorId: string | 'system',
    jobType: 'bankrecs' | 'taxrecs' | 'members' | 'prices' | 'all' = 'all'
  ) {
    const store = getStore();
    if (actorId !== 'system') {
      const actor = requireUser(store, actorId);
      if (!hasCapability(store, actor.role, 'trigger_sync')) {
        throw new BankingError('Only administrators can trigger manual synchronization', 'FORBIDDEN', 403);
      }
    }

    const startedAt = nowIso();
    store.syncCounter += 1;
    let importedCount = 0;
    let skippedDuplicates = 0;
    const notes: string[] = [];

    const pnwStatus = getPnwIntegrationStatus();
    const overrideMainKey = KeyVault.getMainApiKey() ?? undefined;
    const overrideMainAllianceId = KeyVault.getMainAllianceId();
    const hasAnyKey = Boolean(overrideMainKey || pnwStatus.apiKeyConfigured);
    if (!hasAnyKey) {
      const errorMsg = 'PNW_API_KEY is not configured in server environment secrets or Game Integration.';
      store.bankAccessMode = 'unconfigured';
      store.lastSyncError = errorMsg;
      const job = {
        id: makeId('sync'),
        jobType: jobType === 'all' ? ('bankrecs' as const) : jobType,
        status: 'failed' as const,
        startedAt,
        finishedAt: nowIso(),
        importedCount: 0,
        skippedDuplicates: 0,
        needsReviewCount: 0,
        note: errorMsg,
      };
      store.syncJobs.unshift(job);
      persistStore(store);
      return job;
    }

    const qOpts = overrideMainKey ? { overrideApiKey: overrideMainKey } : undefined;

    try {
      // 1. Always fetch rolling average live trade prices (last 7 daily P&W averages)
      const pricesRes = await executePnwQuery<{ tradeprices?: { data?: PnwRawTradePrices[] } }>(
        PNW_QUERIES.tradePrices,
        {},
        qOpts
      );
      const priceRows = pricesRes.data?.tradeprices?.data;
      if (pricesRes.ok && Array.isArray(priceRows) && priceRows.length > 0) {
        store.marketPrices = mapAveragePnwTradePrices(priceRows, nowIso());
        notes.push(
          store.marketPrices.pricingBasis === '7d_avg'
            ? `Synced ${store.marketPrices.sampleCount}-day average Politics & War trade prices.`
            : 'Synced live average Politics & War trade prices.'
        );
      } else if (store.marketPrices.source === 'pnw_live') {
        store.marketPrices = { ...store.marketPrices, stale: true };
      }

      if (jobType === 'prices') {
        if (!pricesRes.ok) {
          throw new Error(pricesRes.error || 'Failed to fetch live trade prices.');
        }
        const job = {
          id: makeId('sync'),
          jobType: 'prices' as const,
          status: 'completed' as const,
          startedAt,
          finishedAt: nowIso(),
          importedCount: 1,
          skippedDuplicates: 0,
          needsReviewCount: store.transactions.filter((t) => t.category === 'unclassified' && t.status === 'needs_review').length,
          note: notes.join(' '),
        };
        store.syncJobs.unshift(job);
        store.lastFullSyncAt = nowIso();
        store.lastSyncError = null;
        persistStore(store);
        return job;
      }

      // 2. Discover authenticated nation via `me` query (with PNW_NATION_ID fallback)
      let myRawNation: PnwRawNation | null = null;
      const meRes = await executePnwQuery<{ me?: { nation?: PnwRawNation | null } }>(
        PNW_QUERIES.me,
        {},
        qOpts
      );
      if (meRes.ok && meRes.data?.me?.nation) {
        myRawNation = meRes.data.me.nation;
      } else if (pnwStatus.nationIdConfigured) {
        const nid = Number(pnwStatus.nationIdConfigured);
        if (Number.isInteger(nid) && nid > 0) {
          const nRes = await executePnwQuery<{ nations?: { data?: PnwRawNation[] } }>(
            PNW_QUERIES.nationById,
            { id: [nid] },
            qOpts
          );
          if (nRes.ok && nRes.data?.nations?.data?.[0]) {
            myRawNation = nRes.data.nations.data[0];
          }
        }
      }

      // 3. Determine alliance ID (admin UI override takes highest precedence, then env var, then nation alliance)
      const envAllianceId = pnwStatus.allianceIdConfigured ? Number(pnwStatus.allianceIdConfigured) : 0;
      const nationAllianceId = myRawNation?.alliance_id ? Number(myRawNation.alliance_id) : 0;
      const targetAllianceId =
        overrideMainAllianceId && overrideMainAllianceId > 0
          ? overrideMainAllianceId
          : Number.isInteger(envAllianceId) && envAllianceId > 0
          ? envAllianceId
          : Number.isInteger(nationAllianceId) && nationAllianceId > 0
          ? nationAllianceId
          : 0;

      const syncedAt = nowIso();
      let rawAlliance: PnwRawAlliance | null = null;
      let allianceQueryError: string | null = null;

      if (targetAllianceId > 0) {
        const allyRes = await executePnwQuery<{ alliances?: { data?: PnwRawAlliance[] } }>(
          PNW_QUERIES.allianceDetails,
          { id: [targetAllianceId] },
          qOpts
        );
        if (allyRes.ok && allyRes.data?.alliances?.data?.[0]) {
          rawAlliance = allyRes.data.alliances.data[0];
        } else {
          allianceQueryError = allyRes.error || `Alliance #${targetAllianceId} not returned by Politics & War API.`;
          // Fall back to public alliance metadata if bank fields errored
          const pubRes = await executePnwQuery<{ alliances?: { data?: PnwRawAlliance[] } }>(
            PNW_QUERIES.alliancePublic,
            { id: [targetAllianceId] },
            qOpts
          );
          if (pubRes.ok && pubRes.data?.alliances?.data?.[0]) {
            rawAlliance = pubRes.data.alliances.data[0];
          }
        }
      }

      // 4. Update authenticated nation record & operator link
      if (myRawNation) {
        const mappedMe = mapPnwNation(myRawNation, rawAlliance?.name ?? '', syncedAt);
        store.authenticatedNationId = mappedMe.id;
        const idx = store.nations.findIndex((n) => n.id === mappedMe.id);
        if (idx >= 0) store.nations[idx] = mappedMe;
        else store.nations.unshift(mappedMe);

        const operator = store.users.find((u) => u.id === 'usr-operator');
        if (operator && !operator.nationId) {
          operator.nationId = mappedMe.id;
          operator.gameNationId = mappedMe.gameNationId;
          operator.linkStatus = 'verified';
          operator.displayName = mappedMe.leaderName || mappedMe.name;
          operator.avatarInitials = mappedMe.name
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0]?.toUpperCase() || '')
            .join('') || 'OP';
        }
        ensureMemberAccount(store, mappedMe.id, mappedMe.name, mappedMe.gameNationId);

        if (hasVisibleNationResources(myRawNation)) {
          store.personalHoldings = parseAllResourceHoldings(myRawNation);
        }
      }

      // 5. Handle Alliance Bank Mode vs Nation-Only Mode honestly
      if (rawAlliance && !hasNullBankFields(rawAlliance)) {
        const allyId = Number(rawAlliance.id);
        const allyName = String(rawAlliance.name ?? `Alliance #${allyId}`);
        const allyAcronym = String(rawAlliance.acronym ?? allyName.slice(0, 3).toUpperCase());

        // Map alliance roster
        const mappedNations = (rawAlliance.nations ?? []).map((n) =>
          mapPnwNation(n, allyName, syncedAt)
        );
        // Preserve authenticated nation if absent
        if (myRawNation && !mappedNations.some((n) => n.gameNationId === Number(myRawNation!.id))) {
          mappedNations.unshift(mapPnwNation(myRawNation, allyName, syncedAt));
        }

        store.alliance = {
          id: 'ally-live',
          gameAllianceId: allyId,
          name: allyName,
          abbreviation: allyAcronym,
          flagColorPrimary: store.alliance.flagColorPrimary || '#21190B',
          flagColorSecondary: store.alliance.flagColorSecondary || '#C9971F',
          memberCount: mappedNations.length,
          lastSyncedAt: syncedAt,
        };
        store.branding.allianceName = allyName;
        store.branding.allianceId = allyId;
        store.branding.abbreviation = allyAcronym;

        // Keep Main Admin nation (#640402) in roster even when switching Main Alliance ID
        const existingAdminNation = store.nations.find((n) => n.gameNationId === 640402);
        if (existingAdminNation && !mappedNations.some((n) => n.gameNationId === 640402)) {
          mappedNations.push(existingAdminNation);
        }
        store.nations = mappedNations;
        for (const nat of mappedNations) {
          ensureMemberAccount(store, nat.id, nat.name, nat.gameNationId);
        }
        const treasury = getTreasuryAccount(store);
        treasury.ownerName = `${allyName} Treasury`;

        store.taxBrackets = mapPnwTaxBrackets(rawAlliance.tax_brackets, mappedNations, syncedAt);

        // Store EXACT real alliance bank holdings from P&W GraphQL response
        const prevMode = store.bankAccessMode;
        const liveHoldings = parseAllResourceHoldings(rawAlliance);
        store.confirmedBankHoldings = liveHoldings;
        store.bankAccessMode = 'alliance_bank';
        store.lastSyncError = null;
        if (prevMode !== 'alliance_bank') {
          store.historySnapshots = [];
        }

        const nationsByGameId = new Map<number, (typeof mappedNations)[number]>();
        for (const n of mappedNations) nationsByGameId.set(n.gameNationId, n);

        // Import new bankrecs (deduped via importedSourceIds)
        if ((jobType === 'all' || jobType === 'bankrecs') && Array.isArray(rawAlliance.bankrecs)) {
          const orderedBankRecs = [...rawAlliance.bankrecs].sort(
            (a, b) => new Date(a.date ?? 0).getTime() - new Date(b.date ?? 0).getTime()
          );
          for (const rec of orderedBankRecs) {
            const sourceId = `pnw-bankrec-${rec.id}`;
            const mappedTx = mapPnwBankRec({
              rec,
              allianceGameId: allyId,
              allianceName: allyName,
              nationsByGameId,
              customTags: store.tags,
              importedAt: syncedAt,
            });
            if (!mappedTx) continue;

            const manualPayout = matchManuallyConfirmedPayout(store, mappedTx, allyId);
            if (manualPayout) {
              manualPayout.transaction.gameRecordId = sourceId;
              manualPayout.request.gameRecordRef = sourceId;
              manualPayout.request.updatedAt = syncedAt;
              for (const entry of store.ledgerEntries) {
                if (entry.transactionRef === manualPayout.transaction.transactionRef) {
                  entry.note = `${manualPayout.request.requestRef} confirmed (Politics & War transfer record #${rec.id})`;
                }
              }
              const duplicateTransactions = store.transactions.filter(
                (transaction) =>
                  transaction.sourceFeed === 'bankrecs' &&
                  transaction.gameRecordId === sourceId
              );
              if (duplicateTransactions.length > 0) {
                const duplicateRefs = new Set(
                  duplicateTransactions.map((transaction) => transaction.transactionRef)
                );
                store.transactions = store.transactions.filter(
                  (transaction) => !duplicateRefs.has(transaction.transactionRef)
                );
                store.ledgerEntries = store.ledgerEntries.filter(
                  (entry) => !duplicateRefs.has(entry.transactionRef)
                );
                notes.push(
                  `Matched bank record #${rec.id} to ${manualPayout.request.requestRef} and removed duplicate ledger posting.`
                );
              } else {
                notes.push(`Matched bank record #${rec.id} to ${manualPayout.request.requestRef}.`);
              }
              if (!store.importedSourceIds.includes(sourceId)) {
                store.importedSourceIds.push(sourceId);
              }
              skippedDuplicates += 1;
              continue;
            }
            if (store.importedSourceIds.includes(sourceId)) {
              skippedDuplicates += 1;
              continue;
            }

            store.importedSourceIds.push(sourceId);
            store.transactions.unshift(mappedTx);
            importedCount += 1;

            // Record ledger entries for known member deposits/withdrawals
            if (mappedTx.category === 'deposit' && mappedTx.senderType === 'nation' && !mappedTx.unassigned) {
              const acc = getMemberAccount(store, mappedTx.senderId);
              if (acc) {
                for (const k of ALL_RESOURCE_KEYS) {
                  const amt = mappedTx.amounts[k] ?? 0;
                  if (amt > 0) {
                    store.ledgerEntries.push({
                      id: makeId('led'),
                      transactionRef: mappedTx.transactionRef,
                      accountId: acc.id,
                      resource: k,
                      amount: amt,
                      entryType: 'deposit',
                      note: `Politics & War transfer record #${rec.id}`,
                      createdAt: mappedTx.gameTimestamp,
                      createdBy: 'pnw-sync',
                    });
                  }
                }
              }
            } else if (mappedTx.category === 'withdrawal' && mappedTx.receiverType === 'nation') {
              const acc = getMemberAccount(store, mappedTx.receiverId);
              const targetAccId = acc ? acc.id : treasury.id;
              for (const k of ALL_RESOURCE_KEYS) {
                const amt = mappedTx.amounts[k] ?? 0;
                if (amt > 0) {
                  store.ledgerEntries.push({
                    id: makeId('led'),
                    transactionRef: mappedTx.transactionRef,
                    accountId: targetAccId,
                    resource: k,
                    amount: -amt,
                    entryType: 'withdrawal',
                    note: `Politics & War transfer record #${rec.id}`,
                    createdAt: mappedTx.gameTimestamp,
                    createdBy: 'pnw-sync',
                  });
                }
              }
            } else if (mappedTx.category === 'alliance_transfer') {
              const sign = mappedTx.receiverGameId === allyId ? 1 : -1;
              for (const k of ALL_RESOURCE_KEYS) {
                const amt = mappedTx.amounts[k] ?? 0;
                if (amt > 0) {
                  store.ledgerEntries.push({
                    id: makeId('led'),
                    transactionRef: mappedTx.transactionRef,
                    accountId: treasury.id,
                    resource: k,
                    amount: sign * amt,
                    entryType: 'transfer',
                    note: `Politics & War alliance transfer record #${rec.id}`,
                    createdAt: mappedTx.gameTimestamp,
                    createdBy: 'pnw-sync',
                  });
                }
              }
            }
          }
          notes.push(`Synced ${allyName} alliance bank (${rawAlliance.bankrecs.length} bankrecs inspected).`);
        }

        // Import new taxrecs (deduped via importedSourceIds)
        if ((jobType === 'all' || jobType === 'taxrecs') && Array.isArray(rawAlliance.taxrecs)) {
          const activePolicy = getActiveTaxPolicy(store);
          const orderedTaxRecs = [...rawAlliance.taxrecs].sort(
            (a, b) => new Date(a.date ?? 0).getTime() - new Date(b.date ?? 0).getTime()
          );
          for (const rec of orderedTaxRecs) {
            const sourceId = `pnw-taxrec-${rec.id}`;
            if (store.importedSourceIds.includes(sourceId)) {
              skippedDuplicates += 1;
              continue;
            }
            const mapped = mapPnwTaxRec({
              rec,
              allianceGameId: allyId,
              allianceName: allyName,
              nationsByGameId,
              policy: activePolicy,
              customTags: store.tags,
              importedAt: syncedAt,
            });
            if (!mapped) continue;

            store.importedSourceIds.push(sourceId);
            store.taxRecords.unshift(mapped.taxRecord);
            store.transactions.unshift(mapped.transaction);
            importedCount += 1;

            for (const k of ALL_RESOURCE_KEYS) {
              const tAmt = mapped.taxRecord.treasuryAllocated[k] ?? 0;
              if (tAmt > 0) {
                store.ledgerEntries.push({
                  id: makeId('led'),
                  transactionRef: mapped.transaction.transactionRef,
                  accountId: treasury.id,
                  resource: k,
                  amount: tAmt,
                  entryType: 'tax_allocation',
                  note: `P&W taxrec #${rec.id} (non-withdrawable treasury, Policy v${activePolicy.version})`,
                  createdAt: mapped.taxRecord.taxTimestamp,
                  createdBy: 'pnw-sync',
                });
              }
            }
          }
          notes.push(`Inspected ${rawAlliance.taxrecs.length} taxrecs.`);
        }

        // Recompute real reconciliation records against confirmed holdings
        store.lastFullSyncAt = syncedAt;
        appendRealBalanceSnapshot(store, liveHoldings);
      } else if (myRawNation || rawAlliance) {
        // Honest Nation-Only fallback when alliance bank `view_bank` permission is unavailable or no alliance
        if (rawAlliance) {
          const allyId = Number(rawAlliance.id);
          const allyName = String(rawAlliance.name ?? `Alliance #${allyId}`);
          const allyAcronym = String(rawAlliance.acronym ?? allyName.slice(0, 3).toUpperCase());
          const mappedNations = (rawAlliance.nations ?? []).map((n) =>
            mapPnwNation(n, allyName, syncedAt)
          );
          if (myRawNation && !mappedNations.some((n) => n.gameNationId === Number(myRawNation!.id))) {
            mappedNations.unshift(mapPnwNation(myRawNation, allyName, syncedAt));
          }
          store.alliance = {
            id: 'ally-live',
            gameAllianceId: allyId,
            name: allyName,
            abbreviation: allyAcronym,
            flagColorPrimary: store.alliance.flagColorPrimary || '#21190B',
            flagColorSecondary: store.alliance.flagColorSecondary || '#C9971F',
            memberCount: mappedNations.length,
            lastSyncedAt: syncedAt,
          };
          store.branding.allianceName = allyName;
          store.branding.allianceId = allyId;
          store.branding.abbreviation = allyAcronym;
          store.nations = mappedNations;
          store.taxBrackets = mapPnwTaxBrackets(rawAlliance.tax_brackets, mappedNations, syncedAt);
        }

        if (store.bankAccessMode !== 'nation_only') {
          store.historySnapshots = [];
        }
        store.bankAccessMode = 'nation_only';
        store.lastSyncError = allianceQueryError
          ? `${allianceQueryError} Showing personal nation holdings only.`
          : rawAlliance
          ? 'Your API key does not have in-game view_bank permission for this alliance. Showing your real personal nation holdings only.'
          : 'Your nation is not currently in an alliance. Showing your real personal nation holdings only.';

        const personal = store.personalHoldings ?? parseAllResourceHoldings(myRawNation);
        store.confirmedBankHoldings = { ...personal };
        store.lastFullSyncAt = syncedAt;
        appendRealBalanceSnapshot(store, personal);
        notes.push(store.lastSyncError);
      } else {
        const msg =
          meRes.error ||
          allianceQueryError ||
          'Could not identify your nation or alliance from PNW_API_KEY. Optionally set PNW_ALLIANCE_ID or PNW_NATION_ID in server Secrets.';
        store.bankAccessMode = 'error';
        store.lastSyncError = msg;
        throw new Error(msg);
      }

      const job = {
        id: makeId('sync'),
        jobType: jobType === 'all' ? ('bankrecs' as const) : jobType,
        status: 'completed' as const,
        startedAt,
        finishedAt: nowIso(),
        importedCount,
        skippedDuplicates,
        needsReviewCount: store.transactions.filter(
          (t) => t.category === 'unclassified' && t.status === 'needs_review'
        ).length,
        note: notes.join(' ') || 'Live sync completed.',
      };

      store.syncJobs.unshift(job);
      persistStore(store);
      return job;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Unexpected error syncing from Politics & War API.';
      store.bankAccessMode = store.lastFullSyncAt ? store.bankAccessMode : 'error';
      store.lastSyncError = errorMsg;
      const job = {
        id: makeId('sync'),
        jobType: jobType === 'all' ? ('bankrecs' as const) : jobType,
        status: 'failed' as const,
        startedAt,
        finishedAt: nowIso(),
        importedCount,
        skippedDuplicates,
        needsReviewCount: store.transactions.filter(
          (t) => t.category === 'unclassified' && t.status === 'needs_review'
        ).length,
        note: errorMsg,
      };
      store.syncJobs.unshift(job);
      persistStore(store);
      return job;
    }
  },
};

export const AdminConfigService = {
  updateBranding(actorId: string, patch: Partial<BrandingConfig>) {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!hasCapability(store, actor.role, 'manage_settings')) {
      throw new BankingError('Only administrators can update branding', 'FORBIDDEN', 403);
    }
    store.branding = { ...store.branding, ...patch };
    if (patch.allianceName) store.alliance.name = patch.allianceName;
    if (patch.allianceId) store.alliance.gameAllianceId = Number(patch.allianceId);
    logActivity(store, actor, 'branding.updated', 'branding', 'global', 'Updated bank branding settings');
    persistStore(store);
    return store.branding;
  },

  updatePolicies(actorId: string, patch: Partial<BankingPolicyConfig>) {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!hasCapability(store, actor.role, 'manage_settings')) {
      throw new BankingError('Only administrators can update banking policies', 'FORBIDDEN', 403);
    }
    const sanitized: Partial<BankingPolicyConfig> = { ...patch };
    if (sanitized.secondApprovalThresholdCash !== undefined) {
      const n = Number(sanitized.secondApprovalThresholdCash);
      sanitized.secondApprovalThresholdCash = Number.isFinite(n) && n >= 0 ? roundDecimal(n, 2) : store.policies.secondApprovalThresholdCash;
    }
    if (sanitized.autoApproveEnabled !== undefined) {
      sanitized.autoApproveEnabled = Boolean(sanitized.autoApproveEnabled);
    }
    if (sanitized.autoApproveMaxCash !== undefined) {
      const n = Number(sanitized.autoApproveMaxCash);
      if (!Number.isFinite(n) || n < 0) {
        throw new BankingError('Auto-approval max cash must be 0 or greater.', 'INVALID_LIMIT', 400);
      }
      sanitized.autoApproveMaxCash = roundDecimal(n, 2);
    }
    if (sanitized.autoApproveMaxResources && typeof sanitized.autoApproveMaxResources === 'object') {
      const cleaned: ResourceAmounts = {};
      for (const k of ALL_RESOURCE_KEYS) {
        if (k === 'money') continue;
        const val = Number(sanitized.autoApproveMaxResources[k] ?? 0);
        if (Number.isFinite(val) && val > 0) {
          cleaned[k] = roundDecimal(val, 2);
        }
      }
      sanitized.autoApproveMaxResources = cleaned;
    }
    if (sanitized.locutusNotePrefix !== undefined) {
      sanitized.locutusNotePrefix = sanitizeLocutusPrefix(String(sanitized.locutusNotePrefix));
    }
    store.policies = { ...store.policies, ...sanitized };
    logActivity(store, actor, 'policies.updated', 'policies', 'global', 'Updated banking policy configuration');
    persistStore(store);
    return store.policies;
  },

  updateDiscordConfig(actorId: string, patch: Partial<DiscordConfig>) {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!hasCapability(store, actor.role, 'manage_integrations')) {
      throw new BankingError('Only administrators can update Discord integration settings', 'FORBIDDEN', 403);
    }
    store.discordConfig = {
      ...store.discordConfig,
      ...patch,
      channels: patch.channels ? { ...store.discordConfig.channels, ...patch.channels } : store.discordConfig.channels,
      events: patch.events ? { ...store.discordConfig.events, ...patch.events } : store.discordConfig.events,
      commandsEnabled: patch.commandsEnabled ? { ...store.discordConfig.commandsEnabled, ...patch.commandsEnabled } : store.discordConfig.commandsEnabled,
    };
    logActivity(store, actor, 'discord.updated', 'discord_config', store.branding.discordGuildId, 'Updated Discord bot settings');
    persistStore(store);
    return store.discordConfig;
  },

  upsertTag(actorId: string, payload: Omit<TagDefinition, 'id' | 'kind'> & { id?: string }) {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!hasCapability(store, actor.role, 'manage_tags')) {
      throw new BankingError('Only administrators can manage hashtags', 'FORBIDDEN', 403);
    }
    const slug = normalizeTagSlug(payload.slug || payload.label);
    if (!slug) throw new BankingError('Tag name cannot be empty', 'INVALID_TAG', 400);

    if (payload.id) {
      const existing = store.tags.find((t) => t.id === payload.id);
      if (!existing) throw new BankingError('Tag not found', 'NOT_FOUND', 404);
      existing.label = `#${slug}`;
      existing.description = payload.description;
      existing.color = payload.color;
      existing.enabled = payload.enabled;
      existing.applicableCategories = payload.applicableCategories;
      existing.autoRuleHint = payload.autoRuleHint;
      persistStore(store);
      return existing;
    }

    if (store.tags.some((t) => t.slug === slug)) {
      throw new BankingError(`Tag #${slug} already exists`, 'DUPLICATE_TAG', 409);
    }
    const tag: TagDefinition = {
      id: makeId('tag'),
      slug,
      label: `#${slug}`,
      description: payload.description,
      color: payload.color,
      kind: 'custom',
      applicableCategories: payload.applicableCategories,
      enabled: payload.enabled,
      autoRuleHint: payload.autoRuleHint,
    };
    store.tags.push(tag);
    logActivity(store, actor, 'tag.created', 'tag', tag.label, `Created custom hashtag ${tag.label}`);
    persistStore(store);
    return tag;
  },

  updateMemberRole(actorId: string, targetUserId: string, newRole: RoleName) {
    const store = getStore();
    const actor = requireUser(store, actorId);
    const actorNationId =
      actor.gameNationId ??
      (typeof actor.nationId === 'string' && actor.nationId.startsWith('nat-')
        ? Number(actor.nationId.slice(4))
        : 0);
    if (actorNationId !== 640402 || actor.role !== 'administrator') {
      throw new BankingError(
        'Only the Main Administrator (Nation #640402) can grant or revoke government access.',
        'FORBIDDEN',
        403
      );
    }
    const target = store.users.find((u) => u.id === targetUserId);
    if (!target) throw new BankingError('User not found', 'NOT_FOUND', 404);
    const targetNationId =
      target.gameNationId ??
      (typeof target.nationId === 'string' && target.nationId.startsWith('nat-')
        ? Number(target.nationId.slice(4))
        : 0);
    if (targetNationId === 640402 && newRole !== 'administrator') {
      throw new BankingError('Owner Nation #640402 cannot be demoted from Admin.', 'MAIN_ADMIN_LOCKED', 403);
    }
    const validRoles: RoleName[] = [
      'member',
      'banker',
      'senior_banker',
      'econ',
      'leader',
      'offshore_holder',
      'auditor',
      'administrator',
    ];
    if (!validRoles.includes(newRole)) {
      throw new BankingError(`Unknown role: ${newRole}`, 'INVALID_ROLE', 400);
    }
    const prev = target.role;
    target.role = newRole;
    target.side =
      newRole === 'offshore_holder'
        ? 'offshore'
        : newRole === 'member'
        ? 'member'
        : 'main_alliance';
    logActivity(store, actor, 'member.role_updated', 'user', target.displayName, 'Updated banking & admin role', prev, newRole);
    persistStore(store);
    return target;
  },

  linkNationRequest(userId: string, nationInput: string) {
    const store = getStore();
    const user = requireUser(store, userId);
    const idMatch = nationInput.match(/(\d{3,8})/);
    const gameId = idMatch ? Number(idMatch[1]) : 0;
    const nation = store.nations.find((n) => n.gameNationId === gameId);
    if (!nation) {
      throw new BankingError('Nation not found in synced alliance roster. Sync with Politics & War first or verify the nation ID.', 'NATION_NOT_FOUND', 404);
    }
    const alreadyLinked = store.users.find(
      (u) => u.nationId === nation.id && u.id !== user.id && u.linkStatus === 'verified'
    );
    if (alreadyLinked) {
      throw new BankingError(
        `Nation ${nation.name} (#${nation.gameNationId}) is already linked to another active member account.`,
        'NATION_ALREADY_LINKED',
        409
      );
    }
    const code = `ORBIS-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    user.nationId = nation.id;
    user.linkStatus = 'verification_pending';
    user.verificationCode = code;
    logActivity(store, user, 'nation.link_started', 'user', user.displayName, `Started linking ${nation.name} (#${nation.gameNationId})`);
    persistStore(store);
    return { user, nation, verificationCode: code };
  },

  approveNationLink(actorId: string, targetUserId: string) {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!hasCapability(store, actor.role, 'manage_members')) {
      throw new BankingError('Only administrators can approve nation links', 'FORBIDDEN', 403);
    }
    const target = store.users.find((u) => u.id === targetUserId);
    if (!target || !target.nationId) throw new BankingError('No pending nation link found', 'NOT_FOUND', 404);
    target.linkStatus = 'verified';
    target.verificationCode = undefined;
    logActivity(store, actor, 'nation.link_verified', 'user', target.displayName, 'Approved nation ownership verification', 'verification_pending', 'verified');
    pushNotification(store, target.id, 'link_reviewed', 'Nation link verified', 'Your nation ownership verification is approved. Full banking access is enabled.');
    persistStore(store);
    return target;
  },

  createLoan(actorId: string, payload: { borrowerNationId: string; principalCash: number; dueDate: string }) {
    const store = getStore();
    const actor = requireUser(store, actorId);
    if (!hasCapability(store, actor.role, 'prepare_transfer')) {
      throw new BankingError('Insufficient permissions to issue loans', 'FORBIDDEN', 403);
    }
    const nation = store.nations.find((n) => n.id === payload.borrowerNationId);
    if (!nation) throw new BankingError('Borrower nation not found', 'NOT_FOUND', 404);
    if (!Number.isFinite(payload.principalCash) || payload.principalCash <= 0) {
      throw new BankingError('Loan principal must be greater than zero', 'INVALID_AMOUNT', 400);
    }
    if (!payload.dueDate || !String(payload.dueDate).trim()) {
      throw new BankingError('A due date is required for every loan', 'INVALID_DUE_DATE', 400);
    }
    const loan: LoanRecord = {
      id: makeId('loan'),
      loanRef: `LN-2026-${String(20 + store.loans.length).padStart(3, '0')}`,
      borrowerNationId: nation.id,
      borrowerName: nation.name,
      principalCash: roundDecimal(payload.principalCash, 2),
      resourceAmounts: {},
      interestRatePercent: 0,
      repaidCash: 0,
      dueDate: payload.dueDate,
      status: 'active',
      createdAt: nowIso(),
    };
    store.loans.unshift(loan);
    logActivity(store, actor, 'loan.created', 'loan', loan.loanRef, `Created loan for ${nation.name} (${formatMoney(loan.principalCash)})`);
    persistStore(store);
    return loan;
  },

  markNotificationRead(userId: string, notificationId?: string) {
    const store = getStore();
    for (const n of store.notifications) {
      if (n.userId !== userId) continue;
      if (!notificationId || n.id === notificationId) {
        n.read = true;
      }
    }
    persistStore(store);
    return true;
  },
};
