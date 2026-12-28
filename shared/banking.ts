import {
  ALL_RESOURCE_KEYS,
  RESOURCE_MAP,
  addExact,
  createZeroBalances,
  roundDecimal,
  subtractExact,
} from './resources';
import type {
  BankAccount,
  BankStore,
  Capability,
  LedgerEntry,
  ReconciliationItem,
  ResourceAmounts,
  ResourceKey,
  RoleName,
  TagDefinition,
  TaxPolicy,
  TransactionCategory,
  TransferRequest,
} from './types';

export interface AccountBalanceSummary {
  accountId: string;
  available: Record<ResourceKey, number>;
  reserved: Record<ResourceKey, number>;
  total: Record<ResourceKey, number>;
}

export interface ShortfallItem {
  resource: ResourceKey;
  displayName: string;
  required: number;
  available: number;
  shortfall: number;
}

const CATEGORY_TO_TAG: Record<TransactionCategory, string> = {
  deposit: 'deposits',
  tax: 'taxes',
  withdrawal: 'withdrawals',
  transfer: 'transfers',
  treasury: 'treasury',
  grant: 'grants',
  loan: 'loans',
  repayment: 'repayments',
  adjustment: 'adjustments',
  refund: 'refunds',
  alliance_transfer: 'alliance-transfer',
  unclassified: 'unclassified',
};

const ACTIVE_RESERVATION_STATUSES = new Set([
  'pending_approval',
  'approved',
  'queued',
  'submitted_to_game',
  'awaiting_confirmation',
  'needs_review',
]);

export function normalizeTagSlug(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Extract normalized hashtags from a free-text game note.
 * Notes only supply secondary hints — they never override structured game types.
 */
export function extractNoteHashtags(note: string): string[] {
  if (!note) return [];
  const matches = note.match(/#[a-zA-Z0-9_-]+/g) ?? [];
  const unique = new Set<string>();
  for (const m of matches) {
    const slug = normalizeTagSlug(m);
    if (slug) unique.add(slug);
  }
  return Array.from(unique);
}

/**
 * Automatic hashtag classifier.
 * Precedence:
 * 1. Structured category from confirmed game feed / platform action
 * 2. Present resource quantities (#cash, #gasoline, #food, etc.)
 * 3. Custom enabled tags whose autoRuleHint or applicableCategories match
 * Never allows a user-written `#taxes` note to turn a normal deposit into a tax record.
 */
export function classifyTransactionTags(params: {
  category: TransactionCategory;
  amounts: ResourceAmounts;
  originalGameNote?: string;
  customTagDefs?: TagDefinition[];
  includeSecondaryResourceGroup?: boolean;
}): { autoTags: string[]; matchedCustomTags: string[] } {
  const auto = new Set<string>();
  const primaryTag = CATEGORY_TO_TAG[params.category] ?? 'unclassified';
  auto.add(primaryTag);

  let hasCash = false;
  let hasResource = false;

  for (const key of ALL_RESOURCE_KEYS) {
    const amt = Math.abs(params.amounts[key] ?? 0);
    if (amt > 0) {
      if (key === 'money') {
        auto.add('cash');
        hasCash = true;
      } else {
        auto.add(key);
        hasResource = true;
      }
    }
  }

  if (params.includeSecondaryResourceGroup && hasResource && !hasCash) {
    auto.add('resources');
  }

  const noteTags = extractNoteHashtags(params.originalGameNote ?? '');
  const matchedCustom = new Set<string>();

  if (params.customTagDefs) {
    const enabledCustom = params.customTagDefs.filter(
      (t) => t.kind === 'custom' && t.enabled
    );
    const noteLower = (params.originalGameNote ?? '').toLowerCase();

    for (const def of enabledCustom) {
      const catMatches =
        def.applicableCategories.length === 0 ||
        def.applicableCategories.includes(params.category);
      const tagMentioned = noteTags.includes(def.slug);
      const hintMatches =
        def.autoRuleHint &&
        def.autoRuleHint.trim().length > 0 &&
        noteLower.includes(def.autoRuleHint.trim().toLowerCase());

      if (catMatches && (tagMentioned || hintMatches)) {
        matchedCustom.add(def.slug);
      }
    }
  }

  return {
    autoTags: Array.from(auto),
    matchedCustomTags: Array.from(matchedCustom),
  };
}

/**
 * Compute per-account balances strictly separating each resource
 * and deducting active pending/approved/awaiting_confirmation reservations.
 */
export function computeAccountBalances(
  accountId: string,
  ledgerEntries: LedgerEntry[],
  transferRequests: TransferRequest[],
  accountCategory?: BankAccount['category']
): AccountBalanceSummary {
  const total = createZeroBalances();
  const reserved = createZeroBalances();
  const isMemberDeposit =
    accountCategory === 'member_deposit' ||
    (accountCategory === undefined && accountId.startsWith('acc-nat-'));

  for (const entry of ledgerEntries) {
    if (entry.accountId !== accountId) continue;
    // Strict invariant: collected taxes are NEVER part of a withdrawable member deposit balance.
    if (
      isMemberDeposit &&
      (entry.entryType === 'tax_allocation' || entry.entryType === 'tax_member_credit')
    ) {
      continue;
    }
    total[entry.resource] = addExact(total[entry.resource], entry.amount, 2);
  }

  for (const req of transferRequests) {
    if (req.fundingAccountId !== accountId) continue;
    if (!ACTIVE_RESERVATION_STATUSES.has(req.status)) continue;
    for (const key of ALL_RESOURCE_KEYS) {
      const amt = req.amounts[key] ?? 0;
      if (amt > 0) {
        reserved[key] = addExact(reserved[key], amt, 2);
      }
    }
  }

  const available = createZeroBalances();
  for (const key of ALL_RESOURCE_KEYS) {
    available[key] = subtractExact(total[key], reserved[key], 2);
  }

  return { accountId, available, reserved, total };
}

/**
 * Compute aggregate member obligations, treasury totals, and reserved amounts.
 */
export function computeAllianceTotals(store: BankStore): {
  memberObligations: Record<ResourceKey, number>;
  treasuryTotal: Record<ResourceKey, number>;
  treasuryAvailable: Record<ResourceKey, number>;
  totalReserved: Record<ResourceKey, number>;
  confirmedHoldings: Record<ResourceKey, number>;
} {
  const memberObligations = createZeroBalances();
  const treasuryTotal = createZeroBalances();
  const treasuryAvailable = createZeroBalances();
  const totalReserved = createZeroBalances();

  const memberIds = new Set(
    store.accounts.filter((a) => a.category === 'member_deposit').map((a) => a.id)
  );
  const treasuryIds = new Set(
    store.accounts.filter((a) => a.category === 'alliance_treasury').map((a) => a.id)
  );

  for (const entry of store.ledgerEntries) {
    // Route any tax entry strictly into treasuryTotal, never memberObligations.
    if (entry.entryType === 'tax_allocation' || entry.entryType === 'tax_member_credit') {
      treasuryTotal[entry.resource] = addExact(
        treasuryTotal[entry.resource],
        entry.amount,
        2
      );
      continue;
    }
    if (memberIds.has(entry.accountId)) {
      memberObligations[entry.resource] = addExact(
        memberObligations[entry.resource],
        entry.amount,
        2
      );
    } else if (treasuryIds.has(entry.accountId)) {
      treasuryTotal[entry.resource] = addExact(
        treasuryTotal[entry.resource],
        entry.amount,
        2
      );
    }
  }

  for (const req of store.transferRequests) {
    if (!ACTIVE_RESERVATION_STATUSES.has(req.status)) continue;
    for (const key of ALL_RESOURCE_KEYS) {
      const amt = req.amounts[key] ?? 0;
      if (amt > 0) {
        totalReserved[key] = addExact(totalReserved[key], amt, 2);
      }
    }
  }

  const treasuryReserved = createZeroBalances();
  for (const req of store.transferRequests) {
    if (!ACTIVE_RESERVATION_STATUSES.has(req.status)) continue;
    if (!treasuryIds.has(req.fundingAccountId)) continue;
    for (const key of ALL_RESOURCE_KEYS) {
      const amt = req.amounts[key] ?? 0;
      if (amt > 0) {
        treasuryReserved[key] = addExact(treasuryReserved[key], amt, 2);
      }
    }
  }

  for (const key of ALL_RESOURCE_KEYS) {
    treasuryAvailable[key] = subtractExact(treasuryTotal[key], treasuryReserved[key], 2);
  }

  return {
    memberObligations,
    treasuryTotal,
    treasuryAvailable,
    totalReserved,
    confirmedHoldings: { ...store.confirmedBankHoldings },
  };
}

/**
 * Validate whether an account has enough available (non-reserved) balance
 * for every requested resource independently.
 */
export function validateTransferFunds(
  amounts: ResourceAmounts,
  available: Record<ResourceKey, number>
): { valid: boolean; shortfalls: ShortfallItem[]; hasPositiveAmount: boolean } {
  const shortfalls: ShortfallItem[] = [];
  let hasPositiveAmount = false;

  for (const key of ALL_RESOURCE_KEYS) {
    const req = amounts[key] ?? 0;
    if (req <= 0) continue;
    hasPositiveAmount = true;
    const avail = available[key] ?? 0;
    if (req > avail) {
      shortfalls.push({
        resource: key,
        displayName: RESOURCE_MAP[key].displayName,
        required: roundDecimal(req, 2),
        available: roundDecimal(avail, 2),
        shortfall: roundDecimal(subtractExact(req, avail, 2), 2),
      });
    }
  }

  return {
    valid: hasPositiveAmount && shortfalls.length === 0,
    shortfalls,
    hasPositiveAmount,
  };
}

/**
 * Determine required number of approvals based on platform policies.
 */
export function determineRequiredApprovals(
  transferType: TransferRequest['transferType'],
  amounts: ResourceAmounts,
  policies: BankStore['policies']
): number {
  const cash = amounts.money ?? 0;
  if (cash >= policies.secondApprovalThresholdCash) return 2;

  for (const key of ALL_RESOURCE_KEYS) {
    if (key === 'money') continue;
    const threshold = policies.secondApprovalThresholds[key];
    if (threshold && (amounts[key] ?? 0) >= threshold) {
      return 2;
    }
  }

  if (transferType === 'alliance_transfer' || transferType === 'treasury_payment') {
    return cash >= policies.secondApprovalThresholdCash / 2 ? 2 : 1;
  }

  return 1;
}

/**
 * Determine whether a withdrawal request qualifies for instant auto-approval
 * without manual leader review. Only applies to a member's OWN withdrawable
 * deposit balance (taxes strictly excluded) when every requested resource is
 * within leader-configured limits.
 */
export function evaluateAutoApproval(params: {
  transferType: TransferRequest['transferType'];
  fundingSource: 'member' | 'treasury';
  recipientType: 'nation' | 'alliance';
  amounts: ResourceAmounts;
  available: Record<ResourceKey, number>;
  policies: BankStore['policies'];
}): { eligible: boolean; reason: string } {
  if (!params.policies.autoApproveEnabled) {
    return { eligible: false, reason: 'Auto-approval is disabled by alliance leader.' };
  }
  if (params.transferType !== 'member_withdrawal' || params.fundingSource !== 'member') {
    return { eligible: false, reason: 'Auto-approval applies only to member deposit withdrawals.' };
  }
  if (params.recipientType !== 'nation') {
    return { eligible: false, reason: 'Alliance-to-alliance transfers require manual review.' };
  }

  const fundCheck = validateTransferFunds(params.amounts, params.available);
  if (!fundCheck.valid) {
    return { eligible: false, reason: 'Insufficient withdrawable deposit balance (taxes excluded).' };
  }

  const maxCash = Math.max(0, Number(params.policies.autoApproveMaxCash ?? 0));
  const reqCash = Math.max(0, Number(params.amounts.money ?? 0));
  if (reqCash > maxCash) {
    return { eligible: false, reason: `Cash exceeds auto-approval limit.` };
  }

  const resLimits = params.policies.autoApproveMaxResources ?? {};
  for (const key of ALL_RESOURCE_KEYS) {
    if (key === 'money') continue;
    const reqQty = Math.max(0, Number(params.amounts[key] ?? 0));
    if (reqQty <= 0) continue;
    const limit = Math.max(0, Number(resLimits[key] ?? 0));
    if (reqQty > limit) {
      return {
        eligible: false,
        reason: `${RESOURCE_MAP[key].displayName} exceeds auto-approval limit.`,
      };
    }
  }

  return {
    eligible: true,
    reason: 'Auto-approved within leader-configured withdrawal limits (deposit funds only, taxes excluded).',
  };
}

/**
 * Allocate a confirmed game tax record strictly to the Alliance Treasury.
 * Taxes are NEVER added to withdrawable member deposit balances.
 */
export function calculateTaxAllocation(
  taxAmounts: ResourceAmounts,
  _policy: TaxPolicy
): {
  memberCredited: ResourceAmounts;
  treasuryAllocated: ResourceAmounts;
} {
  const memberCredited: ResourceAmounts = {};
  const treasuryAllocated: ResourceAmounts = {};

  for (const key of ALL_RESOURCE_KEYS) {
    const gross = roundDecimal(Math.max(0, taxAmounts[key] ?? 0), 2);
    if (gross === 0) continue;
    treasuryAllocated[key] = gross;
  }

  return { memberCredited, treasuryAllocated };
}

/**
 * Compare confirmed game bank holdings vs. platform recorded allocations (members + treasury).
 * Performed independently for cash and every resource.
 */
export function computeReconciliationRows(store: BankStore): Array<{
  resource: ResourceKey;
  displayName: string;
  confirmedHoldings: number;
  memberAllocations: number;
  treasuryAllocation: number;
  reservedAmount: number;
  totalAllocated: number;
  difference: number;
  status: 'balanced' | 'surplus' | 'deficit';
}> {
  const totals = computeAllianceTotals(store);
  return ALL_RESOURCE_KEYS.map((key) => {
    const confirmed = roundDecimal(totals.confirmedHoldings[key] ?? 0, 2);
    const members = roundDecimal(totals.memberObligations[key] ?? 0, 2);
    const treasury = roundDecimal(totals.treasuryTotal[key] ?? 0, 2);
    const reserved = roundDecimal(totals.totalReserved[key] ?? 0, 2);
    const totalAllocated = addExact(members, treasury, 2);
    const difference = subtractExact(confirmed, totalAllocated, 2);

    let status: 'balanced' | 'surplus' | 'deficit' = 'balanced';
    if (difference > 0.01) status = 'surplus';
    else if (difference < -0.01) status = 'deficit';

    return {
      resource: key,
      displayName: RESOURCE_MAP[key].displayName,
      confirmedHoldings: confirmed,
      memberAllocations: members,
      treasuryAllocation: treasury,
      reservedAmount: reserved,
      totalAllocated,
      difference,
      status,
    };
  });
}

export function hasDiscrepancyDeficit(
  store: BankStore,
  amounts: ResourceAmounts
): { blocked: boolean; resources: ResourceKey[] } {
  const rows = computeReconciliationRows(store);
  const blocked: ResourceKey[] = [];
  for (const key of ALL_RESOURCE_KEYS) {
    if ((amounts[key] ?? 0) <= 0) continue;
    const row = rows.find((r) => r.resource === key);
    if (row && row.status === 'deficit') {
      blocked.push(key);
    }
  }
  return { blocked: blocked.length > 0, resources: blocked };
}

export function hasCapability(
  store: BankStore,
  roleName: RoleName,
  capability: Capability
): boolean {
  const role = store.roles.find((r) => r.id === roleName);
  if (!role) return false;
  return role.capabilities.includes(capability);
}

export function getMemberAccount(
  store: BankStore,
  nationId: string
): BankAccount | undefined {
  return store.accounts.find(
    (a) => a.category === 'member_deposit' && a.ownerId === nationId
  );
}

export function getTreasuryAccount(store: BankStore): BankAccount {
  const existing = store.accounts.find((a) => a.category === 'alliance_treasury');
  if (!existing) {
    throw new Error('Alliance treasury account is not configured');
  }
  return existing;
}

export function calculateEstimatedValue(
  amounts: ResourceAmounts,
  prices: Record<ResourceKey, number>
): number {
  let total = 0;
  for (const key of ALL_RESOURCE_KEYS) {
    const qty = Math.max(0, amounts[key] ?? 0);
    if (qty === 0) continue;
    const unitPrice = key === 'money' ? 1 : prices[key] ?? 0;
    total = addExact(total, qty * unitPrice, 2);
  }
  return total;
}

export function sumAmountsList(list: ResourceAmounts[]): Record<ResourceKey, number> {
  const acc = createZeroBalances();
  for (const item of list) {
    for (const key of ALL_RESOURCE_KEYS) {
      const val = item[key] ?? 0;
      if (val !== 0) acc[key] = addExact(acc[key], val, 2);
    }
  }
  return acc;
}

export function filterTransactionsByScope(
  store: BankStore,
  userId: string
) {
  const user = store.users.find((u) => u.id === userId);
  if (!user) return [];
  const canViewAll =
    hasCapability(store, user.role, 'view_alliance_bank') ||
    hasCapability(store, user.role, 'view_member_accounts');
  if (canViewAll) return store.transactions;
  if (!user.nationId) return [];
  return store.transactions.filter(
    (tx) => tx.senderId === user.nationId || tx.receiverId === user.nationId
  );
}

export function getOpenReconciliationDeficits(
  items: ReconciliationItem[]
): ReconciliationItem[] {
  return items.filter((i) => i.status === 'unresolved');
}
