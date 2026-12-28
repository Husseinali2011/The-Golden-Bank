import { ALL_RESOURCE_KEYS, addExact, roundDecimal } from './resources';
import type { ResourceAmounts, ResourceKey } from './types';

export interface PnwBankLinkParams {
  allianceId: number;
  amounts: ResourceAmounts;
  note?: string;
}

export interface PnwWithdrawLinkParams extends PnwBankLinkParams {
  recipientType: 'nation' | 'alliance';
  recipientName?: string;
  recipientGameId?: number;
}

export type LocutusFlowAction =
  | 'deposit'
  | 'withdrawal'
  | 'grant'
  | 'loan'
  | 'repayment'
  | 'refund'
  | 'treasury'
  | 'alliance_transfer';

export interface LocutusNoteParams {
  action: LocutusFlowAction;
  prefix?: string;
  requestRef?: string;
  nationName?: string;
  gameNationId?: number | null;
  detail?: string;
}

export interface ParsedLocutusNote {
  prefix: string | null;
  action: LocutusFlowAction | null;
  requestRef: string | null;
  hashtags: string[];
  raw: string;
}

const ACTION_TAG: Record<LocutusFlowAction, string> = {
  deposit: '#deposit',
  withdrawal: '#withdraw',
  grant: '#grant',
  loan: '#loan',
  repayment: '#repay',
  refund: '#refund',
  treasury: '#treasury',
  alliance_transfer: '#transfer',
};

/**
 * Sanitize a user/admin prefix for safe inclusion in P&W bank notes (no brackets/newlines).
 */
export function sanitizeLocutusPrefix(raw?: string): string {
  const cleaned = (raw ?? 'OrbisBank')
    .replace(/[\[\]\r\n|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return cleaned || 'OrbisBank';
}

/**
 * Format an in-game Politics & War bank note (`d_note` / `w_note`) synced with Locutus
 * bank_flows conventions so Discord bot imports and ledger syncs share identical identifiers.
 * Example deposit:    `[OrbisBank] #deposit | Avalon (#640402) | weekly save`
 * Example withdrawal: `[OrbisBank] #withdraw | REQ-1004 | Avalon (#640402) | City build`
 */
export function formatLocutusNote(params: LocutusNoteParams): string {
  const prefix = sanitizeLocutusPrefix(params.prefix);
  const tag = ACTION_TAG[params.action] ?? '#transfer';
  const parts: string[] = [`[${prefix}] ${tag}`];

  const ref = (params.requestRef ?? '').trim().toUpperCase();
  if (ref) parts.push(ref);

  const name = (params.nationName ?? '').replace(/[\r\n|]+/g, ' ').trim();
  const nid = params.gameNationId && params.gameNationId > 0 ? Math.floor(params.gameNationId) : null;
  if (name && nid) {
    parts.push(`${name} (#${nid})`);
  } else if (name) {
    parts.push(name);
  } else if (nid) {
    parts.push(`#${nid}`);
  }

  const detail = (params.detail ?? '').replace(/[\r\n|]+/g, ' ').trim();
  if (detail) parts.push(detail);

  return parts.join(' | ').slice(0, 120);
}

/**
 * Parse a Locutus-style bankrec note to recover its flow action, request reference, and tags.
 * Never overrides structured game feed categories (e.g., never turns a bankrec into a tax record).
 */
export function parseLocutusNote(note: string | null | undefined): ParsedLocutusNote {
  const raw = String(note ?? '').trim();
  if (!raw) {
    return { prefix: null, action: null, requestRef: null, hashtags: [], raw: '' };
  }

  const prefixMatch = raw.match(/^\[([^\]]{1,24})\]/);
  const reqMatch = raw.match(/\b(REQ-\d+|OFF-\d+)\b/i);
  const hashtags = Array.from(
    new Set((raw.match(/#[a-zA-Z0-9_-]+/g) ?? []).map((h) => h.slice(1).toLowerCase()))
  );

  const lower = raw.toLowerCase();
  let action: LocutusFlowAction | null = null;
  if (hashtags.includes('deposit') || hashtags.includes('deposits') || /\bdepo(sit)?\b/.test(lower)) {
    action = 'deposit';
  } else if (hashtags.includes('withdraw') || hashtags.includes('withdrawals') || /\bwd\b|\bwithdraw/.test(lower)) {
    action = 'withdrawal';
  } else if (hashtags.includes('grant') || hashtags.includes('grants')) {
    action = 'grant';
  } else if (hashtags.includes('repay') || hashtags.includes('repayment') || hashtags.includes('repayments')) {
    action = 'repayment';
  } else if (hashtags.includes('loan') || hashtags.includes('loans')) {
    action = 'loan';
  } else if (hashtags.includes('refund') || hashtags.includes('refunds')) {
    action = 'refund';
  } else if (hashtags.includes('transfer') || hashtags.includes('alliance-transfer')) {
    action = 'alliance_transfer';
  } else if (hashtags.includes('treasury')) {
    action = 'treasury';
  }

  return {
    prefix: prefixMatch ? prefixMatch[1].trim() : null,
    action,
    requestRef: reqMatch ? reqMatch[1].toUpperCase() : null,
    hashtags,
    raw,
  };
}

/**
 * Normalize Politics & War bank record references so duplicate matching catches
 * "123456", "bankrec-123456", and "pnw-bankrec-123456" equally.
 */
export function normalizeBankRecRef(raw: string): string {
  const cleaned = String(raw ?? '').trim().toLowerCase();
  const digits = cleaned.match(/^(?:pnw-)?(?:offshore-)?(?:bankrec-)?(\d+)$/);
  if (digits) return `pnw-bankrec-${digits[1]}`;
  return cleaned;
}

/**
 * Direct Politics & War Nation page URL.
 */
export function buildPnwNationUrl(gameNationId: number | null | undefined): string {
  const id = Math.floor(Number(gameNationId ?? 0));
  if (!Number.isInteger(id) || id <= 0) return 'https://politicsandwar.com/';
  return `https://politicsandwar.com/nation/id=${id}`;
}

/**
 * Direct Politics & War Alliance Bank URL.
 */
export function buildPnwAllianceBankUrl(allianceId: number | null | undefined): string {
  const id = Math.floor(Number(allianceId ?? 0));
  if (!Number.isInteger(id) || id <= 0) return 'https://politicsandwar.com/alliance/';
  return `https://politicsandwar.com/alliance/id=${id}&display=bank`;
}

/**
 * Build a Locutus-style prefilled Politics & War Deposit URL.
 * Uses official P&W query parameters: d_money, d_food, d_coal, ..., d_note.
 */
export function buildPnwDepositUrl(params: PnwBankLinkParams): string {
  const base = buildPnwAllianceBankUrl(params.allianceId);
  if (!Number.isInteger(params.allianceId) || params.allianceId <= 0) return base;

  const search = new URLSearchParams();
  let hasAmount = false;
  for (const key of ALL_RESOURCE_KEYS) {
    const val = roundDecimal(Math.max(0, Number(params.amounts[key] ?? 0)), 2);
    if (val > 0) {
      search.set(`d_${key}`, String(val));
      hasAmount = true;
    }
  }
  const cleanNote = (params.note ?? '').trim().slice(0, 120);
  if (cleanNote) {
    search.set('d_note', cleanNote);
  }
  if (!hasAmount && !cleanNote) return base;
  return `${base}&${search.toString()}`;
}

/**
 * Build a Locutus-style prefilled Politics & War Withdrawal/Payout URL.
 * Uses official P&W query parameters: w_type, w_recipient, w_money, w_food, ..., w_note.
 * Lets bankers/admins fulfill approved withdrawals in one tap on mobile or desktop.
 */
export function buildPnwWithdrawUrl(params: PnwWithdrawLinkParams): string {
  const base = buildPnwAllianceBankUrl(params.allianceId);
  if (!Number.isInteger(params.allianceId) || params.allianceId <= 0) return base;

  const search = new URLSearchParams();
  search.set('w_type', params.recipientType === 'alliance' ? 'alliance' : 'nation');

  const recipient = (params.recipientName ?? '').trim();
  if (recipient) {
    search.set('w_recipient', recipient);
  } else if (params.recipientGameId && params.recipientGameId > 0) {
    search.set('w_recipient', String(params.recipientGameId));
  }

  for (const key of ALL_RESOURCE_KEYS) {
    const val = roundDecimal(Math.max(0, Number(params.amounts[key] ?? 0)), 2);
    if (val > 0) {
      search.set(`w_${key}`, String(val));
    }
  }

  const cleanNote = (params.note ?? '').trim().slice(0, 120);
  if (cleanNote) {
    search.set('w_note', cleanNote);
  }

  return `${base}&${search.toString()}`;
}

/**
 * Compute estimated net worth (cash + all 11 resources at live P&W trade prices).
 */
export function calculateNetWorthValue(
  amounts: ResourceAmounts,
  prices: Partial<Record<ResourceKey, number>>
): number {
  let total = roundDecimal(Math.max(0, Number(amounts.money ?? 0)), 2);
  for (const key of ALL_RESOURCE_KEYS) {
    if (key === 'money') continue;
    const qty = Math.max(0, Number(amounts[key] ?? 0));
    const unit = Math.max(0, Number(prices[key] ?? 0));
    if (qty > 0 && unit > 0) {
      total = addExact(total, qty * unit, 2);
    }
  }
  return roundDecimal(total, 2);
}

/**
 * Quick fraction helper for withdrawal buttons (25%, 50%, 75%, MAX).
 */
export function scaleBalanceAmount(available: number, fraction: number, _isCash = false): number {
  const safe = Math.max(0, Number(available) || 0);
  if (safe <= 0) return 0;
  const raw = safe * fraction;
  return Math.floor(raw * 100) / 100;
}
