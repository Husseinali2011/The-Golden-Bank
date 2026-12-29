export type ResourceKey =
  | 'money'
  | 'coal'
  | 'oil'
  | 'uranium'
  | 'iron'
  | 'bauxite'
  | 'lead'
  | 'gasoline'
  | 'munitions'
  | 'steel'
  | 'aluminum'
  | 'food';

export type ResourceAmounts = Partial<Record<ResourceKey, number>>;

export interface ResourceDefinition {
  id: ResourceKey;
  gameField: ResourceKey;
  displayName: string;
  shortName: string;
  unitLabel: string;
  precision: number;
  transferSupported: boolean;
  displayOrder: number;
  color: string;
  isCash?: boolean;
}

export type BankSide = 'member' | 'main_alliance' | 'offshore';

export type RoleName =
  | 'member'
  | 'leader'
  | 'econ'
  | 'offshore_holder'
  | 'banker'
  | 'senior_banker'
  | 'administrator'
  | 'auditor';

export type Capability =
  | 'view_own_account'
  | 'view_own_transactions'
  | 'view_own_taxes'
  | 'request_withdrawal'
  | 'view_alliance_bank'
  | 'view_member_accounts'
  | 'prepare_transfer'
  | 'approve_transfer_standard'
  | 'approve_transfer_large'
  | 'reconcile_records'
  | 'create_adjustment'
  | 'view_reports'
  | 'export_csv'
  | 'manage_members'
  | 'manage_roles'
  | 'manage_settings'
  | 'manage_tags'
  | 'manage_integrations'
  | 'trigger_sync'
  | 'view_offshore_bank'
  | 'manage_offshore'
  | 'send_offshore'
  | 'execute_offshore_payout'
  | 'manage_support';

export interface RoleDefinition {
  id: RoleName;
  name: string;
  description: string;
  capabilities: Capability[];
  cashApprovalLimit: number;
}

export type LinkStatus =
  | 'unlinked'
  | 'verification_pending'
  | 'verified'
  | 'not_in_alliance'
  | 'membership_changed'
  | 'suspended';

export type TransactionCategory =
  | 'deposit'
  | 'tax'
  | 'withdrawal'
  | 'transfer'
  | 'treasury'
  | 'grant'
  | 'loan'
  | 'repayment'
  | 'adjustment'
  | 'refund'
  | 'alliance_transfer'
  | 'unclassified';

export type TransferStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'queued'
  | 'submitted_to_game'
  | 'awaiting_confirmation'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'needs_review'
  | 'rejected';

export interface Nation {
  id: string;
  gameNationId: number;
  name: string;
  leaderName: string;
  allianceId: number | null;
  allianceName: string;
  flagCode: string;
  cities: number;
  score: number;
  membershipStatus: 'active' | 'applicant' | 'departed' | 'external';
  taxBracketId: number | null;
  lastSyncedAt: string;
}

export interface Alliance {
  id: string;
  gameAllianceId: number;
  name: string;
  abbreviation: string;
  flagColorPrimary: string;
  flagColorSecondary: string;
  memberCount: number;
  lastSyncedAt: string;
}

export interface User {
  id: string;
  discordId: string;
  discordUsername: string;
  displayName: string;
  avatarInitials: string;
  role: RoleName;
  side?: BankSide;
  nationId: string | null;
  gameNationId?: number | null;
  hasPersonalApiKey?: boolean;
  adminEmail?: string;
  linkStatus: LinkStatus;
  accountStatus: 'active' | 'suspended';
  verificationCode?: string;
  createdAt: string;
  lastActiveAt: string;
}

export type AccountCategory =
  | 'member_deposit'
  | 'alliance_treasury'
  | 'pending_reservation'
  | 'loan_receivable'
  | 'reconciliation_suspense';

export interface BankAccount {
  id: string;
  accountCode: string;
  ownerType: 'nation' | 'alliance' | 'system';
  ownerId: string;
  ownerName: string;
  category: AccountCategory;
  status: 'active' | 'frozen' | 'closed';
  createdAt: string;
}

export interface LedgerEntry {
  id: string;
  transactionRef: string;
  accountId: string;
  resource: ResourceKey;
  amount: number; // signed: +credit, -debit
  entryType:
    | 'deposit'
    | 'tax_allocation'
    | 'tax_member_credit'
    | 'withdrawal'
    | 'reservation_hold'
    | 'reservation_release'
    | 'transfer'
    | 'grant'
    | 'loan_disbursement'
    | 'loan_repayment'
    | 'adjustment'
    | 'refund'
    | 'opening_balance';
  note: string;
  createdAt: string;
  createdBy: string;
}

export interface BankTransaction {
  id: string;
  transactionRef: string;
  gameRecordId: string | null;
  category: TransactionCategory;
  status: TransferStatus;
  senderType: 'nation' | 'alliance' | 'system';
  senderId: string;
  senderName: string;
  senderGameId: number | null;
  receiverType: 'nation' | 'alliance' | 'system';
  receiverId: string;
  receiverName: string;
  receiverGameId: number | null;
  amounts: ResourceAmounts;
  originalGameNote: string;
  autoTags: string[];
  customTags: string[];
  associatedRequestId: string | null;
  sourceFeed: 'bankrecs' | 'taxrecs' | 'platform' | 'opening' | 'manual';
  policyVersion?: number;
  unassigned?: boolean;
  gameTimestamp: string;
  importedAt: string;
}

export interface TaxBracket {
  id: number;
  name: string;
  moneyRate: number;
  resourceRate: number;
  memberCount: number;
  lastSyncedAt: string;
}

export interface TaxPolicy {
  id: string;
  version: number;
  name: string;
  memberCreditEnabled: boolean;
  cashCreditPercent: number;
  resourceCreditPercent: number;
  effectiveAt: string;
  updatedBy: string;
}

export interface TaxRecord {
  id: string;
  gameRecordRef: string;
  nationId: string;
  gameNationId: number;
  nationName: string;
  allianceId: number;
  taxBracketId: number | null;
  amounts: ResourceAmounts;
  memberCredited: ResourceAmounts;
  treasuryAllocated: ResourceAmounts;
  policyVersion: number;
  autoTags: string[];
  taxTimestamp: string;
  importedAt: string;
}

export interface TransferApproval {
  id: string;
  requestId: string;
  reviewerId: string;
  reviewerName: string;
  reviewerRole: RoleName;
  decision: 'approved' | 'rejected';
  reason: string;
  timestamp: string;
}

export interface TransferRequest {
  id: string;
  requestRef: string;
  idempotencyKey: string;
  transferType:
    | 'member_withdrawal'
    | 'treasury_payment'
    | 'grant_payment'
    | 'loan_disbursement'
    | 'refund'
    | 'alliance_transfer';
  requesterId: string;
  requesterName: string;
  requesterNationId: string | null;
  recipientType: 'nation' | 'alliance';
  recipientId: string;
  recipientGameId: number;
  recipientName: string;
  fundingAccountId: string;
  fundingAccountLabel: string;
  amounts: ResourceAmounts;
  reason: string;
  gameNote: string;
  tags: string[];
  status: TransferStatus;
  requiredApprovals: number;
  autoApproved?: boolean;
  approvals: TransferApproval[];
  gameRecordRef: string | null;
  routeStage?: 'awaiting_leader' | 'awaiting_offshore' | 'completed' | 'rejected' | 'cancelled';
  offshoreGameRecordRef?: string | null;
  offshoreSentAt?: string | null;
  sourceChannel: 'website' | 'discord';
  failureReason?: string;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface OffshoreBankState {
  allianceId: number;
  allianceName: string;
  abbreviation: string;
  flagUrl: string;
  holderNationId: number | null;
  holderNationName: string;
  apiKeyConfigured: boolean;
  botKeyConfigured: boolean;
  bankAccessMode: 'unconfigured' | 'connected' | 'nation_only' | 'error';
  confirmedHoldings: Record<ResourceKey, number>;
  recentTransactions: BankTransaction[];
  lastSyncAt: string;
  lastSyncError: string | null;
}

export interface OffshoreTransfer {
  id: string;
  transferRef: string;
  fromAllianceId: number;
  fromAllianceName: string;
  toAllianceId: number;
  toAllianceName: string;
  amounts: ResourceAmounts;
  note: string;
  mode: 'api_bot' | 'manual';
  status: 'completed' | 'awaiting_confirmation' | 'failed';
  gameRecordRef: string | null;
  errorMessage?: string | null;
  initiatedById: string;
  initiatedByName: string;
  initiatedByRole: RoleName;
  createdAt: string;
  completedAt: string | null;
}

export interface SupportReply {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: RoleName;
  message: string;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  ticketRef: string;
  userId: string;
  nationId: string | null;
  gameNationId: number | null;
  nationName: string;
  category: 'withdrawal' | 'taxes' | 'verification' | 'offshore' | 'general';
  subject: string;
  message: string;
  status: 'open' | 'in_review' | 'resolved';
  replies: SupportReply[];
  createdAt: string;
  updatedAt: string;
}

export interface TagDefinition {
  id: string;
  slug: string;
  label: string;
  description: string;
  color:
    | 'emerald'
    | 'blue'
    | 'amber'
    | 'purple'
    | 'teal'
    | 'indigo'
    | 'green'
    | 'slate'
    | 'red';
  kind: 'system_category' | 'system_status' | 'resource' | 'custom';
  applicableCategories: TransactionCategory[];
  enabled: boolean;
  autoRuleHint?: string;
}

export interface ReconciliationItem {
  id: string;
  resource: ResourceKey;
  difference: number;
  confirmedHoldings: number;
  memberAllocations: number;
  treasuryAllocation: number;
  reservedAmount: number;
  sourceReference: string;
  possibleReason: string;
  status: 'unresolved' | 'reviewed' | 'resolved';
  resolutionNote?: string;
  resolvedBy?: string;
  resolvedAt?: string;
  createdAt: string;
}

export interface GrantProgram {
  id: string;
  name: string;
  description: string;
  eligibleCriteria: string;
  cashLimit: number;
  resourceLimits: ResourceAmounts;
  budgetCash: number;
  spentCash: number;
  requiresSecondApproval: boolean;
  status: 'active' | 'paused' | 'closed';
  startDate: string;
  endDate: string;
}

export interface LoanRecord {
  id: string;
  loanRef: string;
  borrowerNationId: string;
  borrowerName: string;
  principalCash: number;
  resourceAmounts: ResourceAmounts;
  interestRatePercent: number;
  repaidCash: number;
  dueDate: string;
  status:
    | 'requested'
    | 'approved'
    | 'active'
    | 'partially_repaid'
    | 'repaid'
    | 'overdue'
    | 'cancelled';
  createdAt: string;
}

export interface ActivityEvent {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: RoleName | 'system';
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  previousValue?: string;
  newValue?: string;
  timestamp: string;
}

export interface SyncJob {
  id: string;
  jobType: 'bankrecs' | 'taxrecs' | 'members' | 'alliance' | 'prices' | 'reconciliation';
  status: 'running' | 'completed' | 'failed' | 'skipped_demo';
  startedAt: string;
  finishedAt: string;
  importedCount: number;
  skippedDuplicates: number;
  needsReviewCount: number;
  note: string;
}

export interface MarketPrices {
  prices: Record<ResourceKey, number>;
  source: 'demo_reference' | 'pnw_live' | 'unconfigured';
  updatedAt: string;
  stale: boolean;
  pricingBasis?: '7d_avg' | 'latest_avg';
  sampleCount?: number;
}

export interface NotificationItem {
  id: string;
  userId: string;
  type:
    | 'deposit'
    | 'tax'
    | 'withdrawal_requested'
    | 'withdrawal_approved'
    | 'withdrawal_completed'
    | 'withdrawal_rejected'
    | 'grant_requested'
    | 'grant_approved'
    | 'grant_completed'
    | 'grant_rejected'
    | 'link_reviewed'
    | 'loan_due'
    | 'adjustment'
    | 'reconciliation';
  title: string;
  message: string;
  relatedId?: string;
  read: boolean;
  createdAt: string;
}

export interface BrandingConfig {
  bankName: string;
  abbreviation: string;
  logoText: string;
  allianceName: string;
  allianceId: number;
  allianceFlagColorPrimary: string;
  allianceFlagColorSecondary: string;
  primaryColor: string;
  secondaryColor: string;
  defaultTheme: 'light' | 'dark' | 'system';
  discordGuildName: string;
  discordGuildId: string;
  landingHeadline: string;
  showAllianceFlag: boolean;
}

export interface BankingPolicyConfig {
  demoMode: boolean;
  departurePolicy: 'freeze_for_review' | 'allow_final_withdrawal' | 'transfer_to_treasury';
  standardApprovalThresholdCash: number;
  secondApprovalThresholdCash: number;
  secondApprovalThresholds: ResourceAmounts;
  minWithdrawalCash: number;
  maxWithdrawalCash: number;
  autoApproveEnabled?: boolean;
  autoApproveMaxCash?: number;
  autoApproveMaxResources?: ResourceAmounts;
  locutusNotePrefix?: string;
  reconciliationIntervalMinutes: number;
  taxSyncEnabled: boolean;
  taxSyncIntervalMinutes: number;
  taxReportingTimezone: string;
  grantsEnabled: boolean;
  loansEnabled: boolean;
  autoTransfersEnabled: boolean;
  historyGapWarning: string | null;
}

export interface DiscordConfig {
  botDisplayName: string;
  embedColor: string;
  websiteUrl: string;
  channels: {
    activity: string;
    deposits: string;
    taxes: string;
    transferRequests: string;
    transferResults: string;
    administration: string;
  };
  events: {
    newDeposit: boolean;
    taxImported: boolean;
    withdrawalRequested: boolean;
    transferApproved: boolean;
    transferCompleted: boolean;
    transferFailed: boolean;
    reconciliationDiscrepancy: boolean;
    memberLinked: boolean;
  };
  dailySummaryEnabled: boolean;
  dailySummaryTimeUtc: string;
  commandsEnabled: Record<string, boolean>;
}

export interface BalanceSnapshot {
  date: string;
  label: string;
  money: number;
  treasuryMoney: number;
  gasoline: number;
  food: number;
  steel: number;
  aluminum: number;
  munitions: number;
  uranium: number;
  depositsFlow: number;
  taxesFlow: number;
  withdrawalsFlow: number;
}

export interface BankStore {
  branding: BrandingConfig;
  policies: BankingPolicyConfig;
  discordConfig: DiscordConfig;
  alliance: Alliance;
  externalAlliances: Alliance[];
  nations: Nation[];
  users: User[];
  roles: RoleDefinition[];
  accounts: BankAccount[];
  confirmedBankHoldings: Record<ResourceKey, number>;
  personalHoldings?: Record<ResourceKey, number>;
  bankAccessMode?: 'unconfigured' | 'alliance_bank' | 'nation_only' | 'error';
  lastSyncError?: string | null;
  authenticatedNationId?: string | null;
  ledgerEntries: LedgerEntry[];
  transactions: BankTransaction[];
  taxBrackets: TaxBracket[];
  taxPolicies: TaxPolicy[];
  taxRecords: TaxRecord[];
  transferRequests: TransferRequest[];
  tags: TagDefinition[];
  reconciliationItems: ReconciliationItem[];
  grantPrograms: GrantProgram[];
  loans: LoanRecord[];
  activityLog: ActivityEvent[];
  syncJobs: SyncJob[];
  marketPrices: MarketPrices;
  notifications: NotificationItem[];
  historySnapshots: BalanceSnapshot[];
  offshore?: OffshoreBankState;
  offshoreTransfers?: OffshoreTransfer[];
  supportTickets?: SupportTicket[];
  importedSourceIds: string[];
  lastFullSyncAt: string;
  syncCounter: number;
}
