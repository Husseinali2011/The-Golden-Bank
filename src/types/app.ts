import type {
  BankStore,
  Capability,
  ResourceKey,
  RoleName,
  TaxRecord,
  BankTransaction,
} from '../../shared/types';
import type { AccountBalanceSummary } from '../../shared/banking';

export type PageKey =
  | 'landing'
  | 'overview'
  | 'my_accounts'
  | 'transactions'
  | 'deposits'
  | 'taxes'
  | 'transfers'
  | 'grant_request'
  | 'staff_transfers'
  | 'resources'
  | 'requests'
  | 'grants_loans'
  | 'alliance_bank'
  | 'offshore_bank'
  | 'support'
  | 'member_accounts'
  | 'transfer_queue'
  | 'reconciliation'
  | 'reports'
  | 'admin_dashboard'
  | 'members'
  | 'roles'
  | 'banking_settings'
  | 'tax_settings'
  | 'hashtag_settings'
  | 'discord_integration'
  | 'game_integration'
  | 'activity_log'
  | 'branding'
  | 'system_status'
  | 'profile'
  | 'linked_nation'
  | 'discord_account'
  | 'preferences'
  | 'notification_settings';

export interface ReconciliationRow {
  resource: ResourceKey;
  displayName: string;
  confirmedHoldings: number;
  memberAllocations: number;
  treasuryAllocation: number;
  reservedAmount: number;
  totalAllocated: number;
  difference: number;
  status: 'balanced' | 'surplus' | 'deficit';
}

export interface DiscordCommandDoc {
  name: string;
  category: 'Member' | 'Transfers' | 'Staff' | 'System';
  usage: string;
  description: string;
  ephemeralDefault: boolean;
}

export interface PnwApiStatus {
  endpoint: string;
  apiKeyConfigured: boolean;
  botKeyConfigured: boolean;
  allianceIdConfigured: string | null;
  nationIdConfigured: string | null;
  offshoreAllianceIdConfigured: string | null;
  mainAllianceIdOverride?: number | null;
  mainApiKeyOverrideConfigured?: boolean;
  mainBotKeyOverrideConfigured?: boolean;
  senderApiKeyConfigured?: boolean;
  automatedTransfersAvailable: boolean;
  note: string;
}

export interface AuthStatusResponse {
  bankName: string;
  allianceName: string;
  allianceId: number;
  offshoreName: string;
  offshoreConfigured: boolean;
  serverApiKeyConfigured: boolean;
  hasRegisteredLeader: boolean;
}

export interface BootstrapResponse {
  store: BankStore;
  derived: {
    accountBalances: Record<string, AccountBalanceSummary>;
    allianceTotals: {
      memberObligations: Record<ResourceKey, number>;
      treasuryTotal: Record<ResourceKey, number>;
      treasuryAvailable: Record<ResourceKey, number>;
      totalReserved: Record<ResourceKey, number>;
      confirmedHoldings: Record<ResourceKey, number>;
    };
    reconciliationRows: ReconciliationRow[];
    pnwStatus: PnwApiStatus;
    discordConfigured: boolean;
    discordCommands: DiscordCommandDoc[];
  };
}

export interface DiscordEmbedField {
  name: string;
  value: string;
  inline?: boolean;
}

export interface DiscordButton {
  customId: string;
  label: string;
  style: 'primary' | 'secondary' | 'success' | 'danger';
  payload?: Record<string, unknown>;
}

export interface DiscordResponse {
  ephemeral: boolean;
  color: 'navy' | 'emerald' | 'blue' | 'amber' | 'red' | 'slate';
  title: string;
  description?: string;
  fields: DiscordEmbedField[];
  footer: string;
  timestamp: string;
  buttons?: DiscordButton[];
  command: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

export interface NavItemConfig {
  key: PageKey;
  label: string;
  section: 'main' | 'alliance' | 'admin';
  requiredCap?: Capability;
  roles?: RoleName[];
}

export type SelectedTx = BankTransaction | null;
export type SelectedTax = TaxRecord | null;
