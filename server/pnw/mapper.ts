import { classifyTransactionTags, calculateTaxAllocation } from '../../shared/banking';
import { parseLocutusNote } from '../../shared/pnwLinks';
import { ALL_RESOURCE_KEYS, createZeroBalances, roundDecimal } from '../../shared/resources';
import type {
  BankTransaction,
  MarketPrices,
  Nation,
  ResourceAmounts,
  ResourceKey,
  TagDefinition,
  TaxBracket,
  TaxPolicy,
  TaxRecord,
  TransactionCategory,
} from '../../shared/types';

export interface PnwResourceFields {
  money?: number | string | null;
  coal?: number | string | null;
  oil?: number | string | null;
  uranium?: number | string | null;
  iron?: number | string | null;
  bauxite?: number | string | null;
  lead?: number | string | null;
  gasoline?: number | string | null;
  munitions?: number | string | null;
  steel?: number | string | null;
  aluminum?: number | string | null;
  food?: number | string | null;
}

export interface PnwRawNation extends PnwResourceFields {
  id: number | string;
  nation_name?: string | null;
  leader_name?: string | null;
  alliance_id?: number | string | null;
  alliance_position?: string | null;
  alliance?: { id?: number | string | null; name?: string | null; acronym?: string | null } | null;
  flag?: string | null;
  color?: string | null;
  num_cities?: number | string | null;
  score?: number | string | null;
  tax_id?: number | string | null;
}

export interface PnwRawBankRec extends PnwResourceFields {
  id: number | string;
  date?: string | null;
  sid?: number | string | null;
  stype?: number | string | null; // 1 = nation, 2 = alliance
  rid?: number | string | null;
  rtype?: number | string | null; // 1 = nation, 2 = alliance
  note?: string | null;
}

export interface PnwRawTaxRec extends PnwResourceFields {
  id: number | string;
  date?: string | null;
  sender_id?: number | string | null;
  receiver_id?: number | string | null;
  tax_id?: number | string | null;
}

export interface PnwRawTaxBracket {
  id: number | string;
  bracket_name?: string | null;
  tax_rate?: number | string | null;
  resource_tax_rate?: number | string | null;
}

export interface PnwRawAlliance extends PnwResourceFields {
  id: number | string;
  name?: string | null;
  acronym?: string | null;
  flag?: string | null;
  color?: string | null;
  tax_brackets?: PnwRawTaxBracket[] | null;
  bankrecs?: PnwRawBankRec[] | null;
  taxrecs?: PnwRawTaxRec[] | null;
  nations?: PnwRawNation[] | null;
}

export interface PnwRawTradePrices extends PnwResourceFields {
  date?: string | null;
}

/**
 * Safely parse numeric resource values from Politics & War GraphQL responses.
 * Returns 0 for null, undefined, NaN, or negative masked values (-1).
 */
export function parseResourceValue(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return roundDecimal(num, 2);
}

/**
 * Parse all 12 official Politics & War bank resource fields into a full zero-filled record.
 */
export function parseAllResourceHoldings(raw: PnwResourceFields | null | undefined): Record<ResourceKey, number> {
  const result = createZeroBalances();
  if (!raw) return result;
  for (const key of ALL_RESOURCE_KEYS) {
    result[key] = parseResourceValue(raw[key]);
  }
  return result;
}

/**
 * Parse only positive resource amounts for transaction/tax records.
 */
export function parsePositiveResourceAmounts(raw: PnwResourceFields | null | undefined): ResourceAmounts {
  const result: ResourceAmounts = {};
  if (!raw) return result;
  for (const key of ALL_RESOURCE_KEYS) {
    const val = parseResourceValue(raw[key]);
    if (val > 0) result[key] = val;
  }
  return result;
}

/**
 * Returns true if Politics & War omitted/nulled alliance bank fields because the API key
 * lacks in-game `view_bank` permission for that alliance.
 */
export function hasNullBankFields(rawAlliance: PnwRawAlliance | null | undefined): boolean {
  if (!rawAlliance) return true;
  if (rawAlliance.money === null || rawAlliance.money === undefined) return true;
  if (rawAlliance.bankrecs === null || rawAlliance.bankrecs === undefined) return true;
  return false;
}

/**
 * Returns true if a nation's personal resource fields are actually visible (not null/masked -1).
 */
export function hasVisibleNationResources(rawNation: PnwRawNation | null | undefined): boolean {
  if (!rawNation) return false;
  if (rawNation.money === null || rawNation.money === undefined) return false;
  const num = Number(rawNation.money);
  return Number.isFinite(num) && num >= 0;
}

export function mapPnwNation(raw: PnwRawNation, allianceFallbackName = '', syncedAt = new Date().toISOString()): Nation {
  const gameNationId = Number(raw.id);
  const allianceIdNum = raw.alliance_id !== null && raw.alliance_id !== undefined ? Number(raw.alliance_id) : null;
  const pos = String(raw.alliance_position ?? '').toUpperCase();
  const membershipStatus: Nation['membershipStatus'] =
    pos === 'APPLICANT'
      ? 'applicant'
      : allianceIdNum && allianceIdNum > 0
      ? 'active'
      : 'external';

  return {
    id: `nat-${gameNationId}`,
    gameNationId,
    name: String(raw.nation_name ?? `Nation #${gameNationId}`),
    leaderName: String(raw.leader_name ?? 'Unknown'),
    allianceId: allianceIdNum && allianceIdNum > 0 ? allianceIdNum : null,
    allianceName: String(raw.alliance?.name ?? allianceFallbackName ?? ''),
    flagCode: String(raw.flag ?? ''),
    cities: Math.max(0, Number(raw.num_cities ?? 0) || 0),
    score: roundDecimal(Math.max(0, Number(raw.score ?? 0) || 0), 2),
    membershipStatus,
    taxBracketId: raw.tax_id !== null && raw.tax_id !== undefined ? Number(raw.tax_id) : null,
    lastSyncedAt: syncedAt,
  };
}

export function mapPnwTaxBrackets(
  rawBrackets: PnwRawTaxBracket[] | null | undefined,
  nations: Nation[],
  syncedAt = new Date().toISOString()
): TaxBracket[] {
  if (!Array.isArray(rawBrackets)) return [];
  return rawBrackets.map((b) => {
    const id = Number(b.id);
    const memberCount = nations.filter((n) => n.taxBracketId === id && n.membershipStatus !== 'departed').length;
    return {
      id,
      name: String(b.bracket_name ?? `Bracket #${id}`),
      moneyRate: roundDecimal(Math.max(0, Number(b.tax_rate ?? 0) || 0), 2),
      resourceRate: roundDecimal(Math.max(0, Number(b.resource_tax_rate ?? 0) || 0), 2),
      memberCount,
      lastSyncedAt: syncedAt,
    };
  });
}

export function mapPnwTradePrices(
  raw: PnwRawTradePrices | null | undefined,
  syncedAt = new Date().toISOString()
): MarketPrices {
  if (!raw) {
    return {
      prices: createZeroBalances(),
      source: 'unconfigured',
      updatedAt: '',
      stale: true,
    };
  }
  const prices = createZeroBalances();
  prices.money = 1;
  for (const key of ALL_RESOURCE_KEYS) {
    if (key === 'money') continue;
    prices[key] = parseResourceValue(raw[key]);
  }
  return {
    prices,
    source: 'pnw_live',
    updatedAt: raw.date ? String(raw.date) : syncedAt,
    stale: false,
    pricingBasis: 'latest_avg',
    sampleCount: 1,
  };
}

export function mapAveragePnwTradePrices(
  rawList: PnwRawTradePrices[] | null | undefined,
  syncedAt = new Date().toISOString()
): MarketPrices {
  const valid = Array.isArray(rawList) ? rawList.filter((item): item is PnwRawTradePrices => Boolean(item)) : [];
  if (valid.length === 0) {
    return mapPnwTradePrices(null, syncedAt);
  }
  if (valid.length === 1) {
    const single = mapPnwTradePrices(valid[0], syncedAt);
    return { ...single, updatedAt: syncedAt };
  }
  const prices = createZeroBalances();
  prices.money = 1;
  for (const key of ALL_RESOURCE_KEYS) {
    if (key === 'money') continue;
    const samples = valid
      .map((row) => parseResourceValue(row[key]))
      .filter((val) => Number.isFinite(val) && val > 0);
    if (samples.length === 0) {
      prices[key] = 0;
    } else {
      const avg = samples.reduce((sum, val) => sum + val, 0) / samples.length;
      prices[key] = roundDecimal(avg, 2);
    }
  }
  return {
    prices,
    source: 'pnw_live',
    updatedAt: syncedAt,
    stale: false,
    pricingBasis: '7d_avg',
    sampleCount: valid.length,
  };
}

export function mapPnwBankRec(params: {
  rec: PnwRawBankRec;
  allianceGameId: number;
  allianceName: string;
  nationsByGameId: Map<number, Nation>;
  customTags: TagDefinition[];
  importedAt?: string;
}): BankTransaction | null {
  const { rec, allianceGameId, allianceName, nationsByGameId, customTags } = params;
  const amounts = parsePositiveResourceAmounts(rec);
  if (Object.keys(amounts).length === 0) return null;

  const sid = Number(rec.sid ?? 0);
  const stype = Number(rec.stype ?? 0); // 1 = nation, 2 = alliance
  const rid = Number(rec.rid ?? 0);
  const rtype = Number(rec.rtype ?? 0); // 1 = nation, 2 = alliance

  const isInboundToAlliance = rtype === 2 && rid === allianceGameId;
  const isOutboundFromAlliance = stype === 2 && sid === allianceGameId;

  let category: TransactionCategory = 'unclassified';
  let unassigned = false;

  if (stype === 2 && rtype === 2) {
    category = 'alliance_transfer';
  } else if (isInboundToAlliance && stype === 1) {
    const knownMember = nationsByGameId.has(sid);
    category = knownMember ? 'deposit' : 'unclassified';
    unassigned = !knownMember;
  } else if (isOutboundFromAlliance && rtype === 1) {
    category = 'withdrawal';
  } else {
    category = 'unclassified';
    unassigned = true;
  }

  const senderNation = stype === 1 ? nationsByGameId.get(sid) : undefined;
  const receiverNation = rtype === 1 ? nationsByGameId.get(rid) : undefined;

  const senderType: 'nation' | 'alliance' = stype === 2 ? 'alliance' : 'nation';
  const receiverType: 'nation' | 'alliance' = rtype === 2 ? 'alliance' : 'nation';

  const senderId =
    senderType === 'alliance'
      ? sid === allianceGameId
        ? 'ally-live'
        : `ext-ally-${sid}`
      : senderNation
      ? senderNation.id
      : `ext-nat-${sid}`;

  const senderName =
    senderType === 'alliance'
      ? sid === allianceGameId
        ? allianceName
        : `Alliance #${sid}`
      : senderNation
      ? senderNation.name
      : `Nation #${sid}`;

  const receiverId =
    receiverType === 'alliance'
      ? rid === allianceGameId
        ? 'ally-live'
        : `ext-ally-${rid}`
      : receiverNation
      ? receiverNation.id
      : `ext-nat-${rid}`;

  const receiverName =
    receiverType === 'alliance'
      ? rid === allianceGameId
        ? allianceName
        : `Alliance #${rid}`
      : receiverNation
      ? receiverNation.name
      : `Nation #${rid}`;

  const note = String(rec.note ?? '');
  const parsedNote = parseLocutusNote(note);
  const classified = classifyTransactionTags({
    category,
    amounts,
    originalGameNote: note,
    customTagDefs: customTags,
  });

  // Add Locutus-aligned secondary flow hint tag if safe (never allows #taxes spoofing on bankrecs).
  const autoTags = [...classified.autoTags];
  if (
    parsedNote.action &&
    ['grant', 'loan', 'repayment', 'refund'].includes(parsedNote.action) &&
    category === 'withdrawal'
  ) {
    const mapped =
      parsedNote.action === 'grant'
        ? 'grants'
        : parsedNote.action === 'loan'
        ? 'loans'
        : parsedNote.action === 'repayment'
        ? 'repayments'
        : 'refunds';
    if (!autoTags.includes(mapped)) autoTags.push(mapped);
  }

  const gameRecordId = `pnw-bankrec-${rec.id}`;
  const ts = rec.date ? new Date(rec.date).toISOString() : params.importedAt ?? new Date().toISOString();

  return {
    id: `tx-bankrec-${rec.id}`,
    transactionRef: `BR-${rec.id}`,
    gameRecordId,
    category,
    status: unassigned ? 'needs_review' : 'completed',
    senderType,
    senderId,
    senderName,
    senderGameId: sid || null,
    receiverType,
    receiverId,
    receiverName,
    receiverGameId: rid || null,
    amounts,
    originalGameNote: note,
    autoTags,
    customTags: classified.matchedCustomTags,
    associatedRequestId: parsedNote.requestRef,
    sourceFeed: 'bankrecs',
    unassigned,
    gameTimestamp: Number.isNaN(Date.parse(ts)) ? new Date().toISOString() : ts,
    importedAt: params.importedAt ?? new Date().toISOString(),
  };
}

export function mapPnwTaxRec(params: {
  rec: PnwRawTaxRec;
  allianceGameId: number;
  allianceName: string;
  nationsByGameId: Map<number, Nation>;
  policy: TaxPolicy;
  customTags: TagDefinition[];
  importedAt?: string;
}): { taxRecord: TaxRecord; transaction: BankTransaction } | null {
  const { rec, allianceGameId, allianceName, nationsByGameId, policy, customTags } = params;
  const amounts = parsePositiveResourceAmounts(rec);
  if (Object.keys(amounts).length === 0) return null;

  const senderGameId = Number(rec.sender_id ?? 0);
  const nation = nationsByGameId.get(senderGameId);
  const nationId = nation ? nation.id : `ext-nat-${senderGameId}`;
  const nationName = nation ? nation.name : `Nation #${senderGameId}`;
  const bracketId =
    rec.tax_id !== null && rec.tax_id !== undefined
      ? Number(rec.tax_id)
      : nation?.taxBracketId ?? null;

  const allocation = calculateTaxAllocation(amounts, policy);
  const note = `Game tax record · Bracket #${bracketId ?? 'N/A'}`;
  const classified = classifyTransactionTags({
    category: 'tax',
    amounts,
    originalGameNote: note,
    customTagDefs: customTags,
  });

  const gameRecordRef = `pnw-taxrec-${rec.id}`;
  const rawTs = rec.date ? new Date(rec.date).toISOString() : params.importedAt ?? new Date().toISOString();
  const ts = Number.isNaN(Date.parse(rawTs)) ? new Date().toISOString() : rawTs;
  const importedAt = params.importedAt ?? new Date().toISOString();

  const taxRecord: TaxRecord = {
    id: `tax-${rec.id}`,
    gameRecordRef,
    nationId,
    gameNationId: senderGameId,
    nationName,
    allianceId: allianceGameId,
    taxBracketId: bracketId,
    amounts,
    memberCredited: allocation.memberCredited,
    treasuryAllocated: allocation.treasuryAllocated,
    policyVersion: policy.version,
    autoTags: classified.autoTags,
    taxTimestamp: ts,
    importedAt,
  };

  const transaction: BankTransaction = {
    id: `tx-taxrec-${rec.id}`,
    transactionRef: `TAX-${rec.id}`,
    gameRecordId: gameRecordRef,
    category: 'tax',
    status: 'completed',
    senderType: 'nation',
    senderId: nationId,
    senderName: nationName,
    senderGameId: senderGameId || null,
    receiverType: 'alliance',
    receiverId: 'ally-live',
    receiverName: allianceName,
    receiverGameId: allianceGameId,
    amounts,
    originalGameNote: note,
    autoTags: classified.autoTags,
    customTags: classified.matchedCustomTags,
    associatedRequestId: null,
    sourceFeed: 'taxrecs',
    policyVersion: policy.version,
    gameTimestamp: ts,
    importedAt,
  };

  return { taxRecord, transaction };
}
