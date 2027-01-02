import {
  computeAccountBalances,
  computeAllianceTotals,
  computeReconciliationRows,
  getTreasuryAccount,
  hasCapability,
} from '../../shared/banking';
import { createEmptyLiveStore } from '../../shared/emptyStore';
import { ALL_RESOURCE_KEYS, createZeroBalances, roundDecimal } from '../../shared/resources';
import type {
  BankSide,
  BankStore,
  OffshoreBankState,
  OffshoreTransfer,
  ResourceAmounts,
  RoleName,
  SupportTicket,
  TransferRequest,
  User,
} from '../../shared/types';
import {
  PNW_QUERIES,
  executePnwQuery,
  getPnwIntegrationStatus,
  sendPnwMessage,
} from '../pnw/client';
import {
  hasNullBankFields,
  hasVisibleNationResources,
  mapPnwBankRec,
  mapPnwNation,
  parseAllResourceHoldings,
  type PnwRawAlliance,
  type PnwRawNation,
} from '../pnw/mapper';
import {
  ChallengeStore,
  KeyVault,
  createSessionToken,
  decryptSecret,
  encryptSecret,
  generateSixDigitCode,
} from '../security/auth';
import { BankingError, GameSyncService, getStore, persistStore } from './bankingService';

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export const MAIN_ADMIN_NATION_ID = 640402;

export function isMainAdminNation(gameNationId: number | null | undefined): boolean {
  return Number(gameNationId) === MAIN_ADMIN_NATION_ID;
}

/**
 * Ensure newly added three-sided roles & fields exist even on previously saved stores.
 * Also enforces the single Main Administrator invariant (only Nation #640402).
 */
export function ensureStoreSchema(store: BankStore): BankStore {
  const fresh = createEmptyLiveStore();
  for (const roleDef of fresh.roles) {
    if (!store.roles.some((r) => r.id === roleDef.id)) {
      store.roles.push(roleDef);
    } else {
      const existing = store.roles.find((r) => r.id === roleDef.id)!;
      existing.name = roleDef.name;
      for (const cap of roleDef.capabilities) {
        if (!existing.capabilities.includes(cap)) {
          existing.capabilities.push(cap);
        }
      }
      // Strictly enforce: ONLY Main Administrator role holds manage_roles (and Owner #640402 enforces edits server-side)
      if (existing.id !== 'administrator') {
        existing.capabilities = existing.capabilities.filter((c) => c !== 'manage_roles');
      }
      // Remove deprecated Main → Offshore sweep capability (this bank IS the offshore)
      existing.capabilities = existing.capabilities.filter((c) => c !== 'send_offshore');
      if (!['senior_banker', 'econ', 'leader', 'administrator'].includes(existing.id)) {
        existing.capabilities = existing.capabilities.filter(
          (capability) =>
            capability !== 'approve_transfer_standard' && capability !== 'approve_transfer_large'
        );
      }
      if (['senior_banker', 'econ', 'leader', 'administrator'].includes(existing.id)) {
        existing.cashApprovalLimit = roleDef.cashApprovalLimit;
      }
    }
  }
  if (!store.offshore) {
    store.offshore = fresh.offshore;
  }
  if (!Array.isArray(store.offshoreTransfers)) {
    store.offshoreTransfers = [];
  }
  if (!Array.isArray(store.supportTickets)) {
    store.supportTickets = [];
  }
  // Ensure new auto-approval & Locutus note defaults exist on persisted stores
  if (typeof store.policies.autoApproveEnabled !== 'boolean') {
    store.policies.autoApproveEnabled = false;
  }
  if (!Number.isFinite(store.policies.autoApproveMaxCash) || (store.policies.autoApproveMaxCash ?? 0) < 0) {
    store.policies.autoApproveMaxCash = 0;
  }
  if (!store.policies.autoApproveMaxResources || typeof store.policies.autoApproveMaxResources !== 'object') {
    store.policies.autoApproveMaxResources = {};
  }
  if (!store.policies.locutusNotePrefix || typeof store.policies.locutusNotePrefix !== 'string') {
    store.policies.locutusNotePrefix = 'OrbisBank';
  }
  // Seamlessly migrate exact legacy defaults to The Golden Bank branding & golden palette
  if (store.branding.bankName === 'Orbis Bank') {
    store.branding.bankName = 'The Golden Bank';
  }
  if (store.branding.logoText === 'OB') {
    store.branding.logoText = 'GB';
  }
  if (store.branding.abbreviation === 'ORB' || store.branding.abbreviation === 'OB') {
    store.branding.abbreviation = 'TGB';
  }
  if (store.branding.primaryColor === '#10243A' || store.branding.primaryColor === '#0F1F38') {
    store.branding.primaryColor = '#21190B';
  }
  if (store.branding.secondaryColor === '#087F5B' || store.branding.secondaryColor === '#059669') {
    store.branding.secondaryColor = '#C9971F';
  }
  if (
    store.discordConfig.botDisplayName === 'Orbis Bank' ||
    store.discordConfig.botDisplayName === 'Orbis Bank Bot'
  ) {
    store.discordConfig.botDisplayName = 'The Golden Bank Bot';
  }
  if (store.discordConfig.embedColor === '#087F5B' || store.discordConfig.embedColor === '#0F1F38') {
    store.discordConfig.embedColor = '#C9971F';
  }
  // Strict invariant: collected taxes are NEVER credited into withdrawable member deposit balances.
  for (const pol of store.taxPolicies) {
    pol.memberCreditEnabled = false;
    pol.cashCreditPercent = 0;
    pol.resourceCreditPercent = 0;
  }
  const treasuryAcc = store.accounts.find((a) => a.category === 'alliance_treasury');
  if (treasuryAcc) {
    for (const entry of store.ledgerEntries) {
      if (entry.entryType === 'tax_member_credit' && entry.accountId !== treasuryAcc.id) {
        entry.accountId = treasuryAcc.id;
        entry.entryType = 'tax_allocation';
        entry.note = `${entry.note} (separated from withdrawable deposits)`;
      }
    }
  }
  for (const rec of store.taxRecords) {
    if (Object.keys(rec.memberCredited ?? {}).length > 0) {
      rec.memberCredited = {};
      rec.treasuryAllocated = { ...rec.amounts };
    }
  }
  // Sync vault booleans onto offshore metadata (never exposing key values)
  store.offshore!.apiKeyConfigured = KeyVault.hasOffshoreApiKey();
  store.offshore!.botKeyConfigured = KeyVault.hasOffshoreBotKey();
  for (const u of store.users) {
    // Backfill numeric gameNationId from nationId ("nat-640402") if missing
    if (!u.gameNationId && typeof u.nationId === 'string') {
      const match = u.nationId.match(/^nat-(\d+)$/);
      if (match) u.gameNationId = Number(match[1]);
    }
    // Always keep Owner Nation #640402 as Administrator; preserve any co-admins promoted by Owner #640402
    if (isMainAdminNation(u.gameNationId)) {
      u.role = 'administrator';
      u.side = 'main_alliance';
    }
    u.hasPersonalApiKey = KeyVault.hasMemberApiKey(u.id);
  }
  return store;
}

export function getRoleSide(role: RoleName): BankSide {
  if (role === 'offshore_holder') return 'offshore';
  if (role === 'member') return 'member';
  return 'main_alliance';
}

function upsertNationAndAccount(store: BankStore, raw: PnwRawNation, fallbackAllianceName = '') {
  const mapped = mapPnwNation(raw, fallbackAllianceName, nowIso());
  const idx = store.nations.findIndex((n) => n.gameNationId === mapped.gameNationId);
  if (idx >= 0) {
    store.nations[idx] = { ...store.nations[idx], ...mapped };
  } else {
    store.nations.unshift(mapped);
  }

  let acc = store.accounts.find((a) => a.category === 'member_deposit' && a.ownerId === mapped.id);
  if (!acc) {
    acc = {
      id: `acc-${mapped.id}`,
      accountCode: `MBR-${mapped.gameNationId}`,
      ownerType: 'nation',
      ownerId: mapped.id,
      ownerName: mapped.name,
      category: 'member_deposit',
      status: 'active',
      createdAt: nowIso(),
    };
    store.accounts.push(acc);
  } else {
    acc.ownerName = mapped.name;
  }
  return mapped;
}

function determineInitialRole(_store: BankStore, gameNationId: number, _rawNation?: PnwRawNation | null): RoleName {
  // ONLY verified Nation #640402 is the Main Administrator with full access.
  // All other nations start as 'member' until the Main Administrator explicitly grants government or offshore access.
  if (isMainAdminNation(gameNationId)) {
    return 'administrator';
  }
  return 'member';
}

function upsertVerifiedUser(
  store: BankStore,
  info: {
    gameNationId: number;
    nationName: string;
    leaderName: string;
    allianceId: number | null;
    allianceName: string;
    flagUrl: string;
    rawNation?: PnwRawNation | null;
    hasPersonalApiKey?: boolean;
  }
): User {
  const nationId = `nat-${info.gameNationId}`;
  const existingNation = store.nations.find((n) => n.gameNationId === info.gameNationId);
  if (!existingNation) {
    store.nations.unshift({
      id: nationId,
      gameNationId: info.gameNationId,
      name: info.nationName,
      leaderName: info.leaderName,
      allianceId: info.allianceId,
      allianceName: info.allianceName,
      flagCode: info.flagUrl,
      cities: Math.max(0, Number(info.rawNation?.num_cities ?? 0) || 0),
      score: roundDecimal(Math.max(0, Number(info.rawNation?.score ?? 0) || 0), 2),
      membershipStatus:
        info.allianceId && store.alliance.gameAllianceId > 0 && info.allianceId === store.alliance.gameAllianceId
          ? 'active'
          : 'external',
      taxBracketId: info.rawNation?.tax_id ? Number(info.rawNation.tax_id) : null,
      lastSyncedAt: nowIso(),
    });
  }

  let acc = store.accounts.find((a) => a.category === 'member_deposit' && a.ownerId === nationId);
  if (!acc) {
    acc = {
      id: `acc-${nationId}`,
      accountCode: `MBR-${info.gameNationId}`,
      ownerType: 'nation',
      ownerId: nationId,
      ownerName: info.nationName,
      category: 'member_deposit',
      status: 'active',
      createdAt: nowIso(),
    };
    store.accounts.push(acc);
  }

  let user = store.users.find(
    (u) => u.gameNationId === info.gameNationId || u.nationId === nationId
  );
  const initials =
    info.nationName
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'N';

  if (!user) {
    const role = determineInitialRole(store, info.gameNationId, info.rawNation);
    user = {
      id: `usr-nat-${info.gameNationId}`,
      discordId: '',
      discordUsername: `nation-${info.gameNationId}`,
      displayName: info.leaderName || info.nationName,
      avatarInitials: initials,
      role,
      side: getRoleSide(role),
      nationId,
      gameNationId: info.gameNationId,
      hasPersonalApiKey: Boolean(info.hasPersonalApiKey),
      linkStatus: 'verified',
      accountStatus: 'active',
      createdAt: nowIso(),
      lastActiveAt: nowIso(),
    };
    store.users.push(user);
  } else {
    user.nationId = nationId;
    user.gameNationId = info.gameNationId;
    user.displayName = info.leaderName || info.nationName;
    user.avatarInitials = initials;
    user.linkStatus = 'verified';
    user.lastActiveAt = nowIso();
    // Always keep Owner Nation #640402 as Administrator; preserve any role granted by Owner
    if (isMainAdminNation(info.gameNationId)) {
      user.role = 'administrator';
    }
    user.side = getRoleSide(user.role);
    if (info.hasPersonalApiKey !== undefined) {
      user.hasPersonalApiKey = info.hasPersonalApiKey;
    }
  }

  return user;
}

export const AuthService = {
  getPublicStatus() {
    const store = ensureStoreSchema(getStore());
    const pnw = getPnwIntegrationStatus();
    return {
      bankName: store.branding.bankName,
      allianceName: store.alliance.gameAllianceId > 0 ? store.alliance.name : 'Main Alliance',
      allianceId: store.alliance.gameAllianceId,
      offshoreName: store.offshore?.allianceId ? store.offshore.allianceName : 'Offshore Bank',
      offshoreConfigured: Boolean(store.offshore?.allianceId && store.offshore.apiKeyConfigured),
      serverApiKeyConfigured: Boolean(KeyVault.getMainApiKey() || pnw.apiKeyConfigured),
      hasRegisteredLeader: store.users.some(
        (u) => ['administrator', 'leader', 'econ'].includes(u.role) && u.linkStatus === 'verified'
      ),
    };
  },

  async startNationAuth(params: {
    nationId: number;
    personalApiKey?: string;
    allowSelfFallback?: boolean;
  }) {
    const store = ensureStoreSchema(getStore());
    const gameNationId = Math.floor(Number(params.nationId));
    if (!Number.isInteger(gameNationId) || gameNationId <= 0) {
      throw new BankingError('Please enter a valid numeric Politics & War Nation ID.', 'INVALID_NATION_ID', 400);
    }

    const personalApiKey = params.personalApiKey?.trim() || '';
    const senderApiKey = KeyVault.getMainApiKey() || process.env.PNW_API_KEY?.trim() || '';
    let validatedPersonalNation: PnwRawNation | null = null;

    // Validate optional personal API key belongs to this Nation ID before sending the code
    if (personalApiKey) {
      const meRes = await executePnwQuery<{ me?: { nation?: PnwRawNation | null } }>(
        PNW_QUERIES.me,
        {},
        { overrideApiKey: personalApiKey }
      );
      const meNation = meRes.data?.me?.nation;
      if (!meRes.ok || !meNation) {
        throw new BankingError(
          meRes.error || 'Could not validate that Politics & War API key.',
          'INVALID_API_KEY',
          400
        );
      }
      if (Number(meNation.id) !== gameNationId) {
        throw new BankingError(
          `That API key belongs to Nation #${meNation.id} (${meNation.nation_name ?? 'Unknown'}), not #${gameNationId}.`,
          'API_KEY_MISMATCH',
          403
        );
      }
      validatedPersonalNation = meNation;
    }

    // If user explicitly confirms fallback after P&W blocked self-messaging, verify using their matching personal API key
    if (params.allowSelfFallback && validatedPersonalNation) {
      const mappedNation = upsertNationAndAccount(store, validatedPersonalNation);
      const user = upsertVerifiedUser(store, {
        gameNationId,
        nationName: mappedNation.name,
        leaderName: mappedNation.leaderName,
        allianceId: mappedNation.allianceId,
        allianceName: mappedNation.allianceName,
        flagUrl: mappedNation.flagCode,
        rawNation: validatedPersonalNation,
        hasPersonalApiKey: true,
      });
      KeyVault.setMemberApiKey(user.id, personalApiKey);
      user.hasPersonalApiKey = true;
      if (hasVisibleNationResources(validatedPersonalNation) && isMainAdminNation(gameNationId)) {
        store.personalHoldings = parseAllResourceHoldings(validatedPersonalNation);
      }
      persistStore(store);

      const isAdminOrOwner = user.role === 'administrator' || isMainAdminNation(gameNationId);
      const adminEmailConfirmed = !isAdminOrOwner;
      const hasAdminEmail = Boolean(user.adminEmail?.trim());
      const token = createSessionToken({
        userId: user.id,
        gameNationId,
        role: user.role,
        adminEmailConfirmed,
      });
      return {
        verifiedImmediately: true,
        challengeSent: false,
        token,
        adminEmailConfirmed,
        hasAdminEmail,
        user: {
          ...user,
          hasPersonalApiKey: true,
          adminEmail: adminEmailConfirmed ? user.adminEmail : undefined,
        },
        nation: mappedNation,
      };
    }

    // Always send a real 6-digit verification code to the nation's Politics & War inbox
    const cooldown = ChallengeStore.canRequest(gameNationId);
    if (!cooldown.allowed) {
      throw new BankingError(
        `A verification code was just sent. Please wait ${cooldown.waitSeconds}s before requesting another.`,
        'RATE_LIMITED',
        429
      );
    }

    // Collect authorized system sender keys in priority order (never using arbitrary member keys):
    // 1. Dedicated Verification Sender Key (Game Integration)
    // 2. Main Alliance API Key / env PNW_API_KEY
    // 3. Offshore Bank API Key (if it belongs to a separate nation)
    const candidateSenderKeys = Array.from(
      new Set(
        [
          KeyVault.getSenderApiKey()?.trim(),
          senderApiKey?.trim(),
          KeyVault.getOffshoreApiKey()?.trim(),
        ].filter((k): k is string => Boolean(k))
      )
    );

    if (candidateSenderKeys.length === 0) {
      throw new BankingError(
        'No Main Alliance sender API key is configured yet. Add PNW_API_KEY in server Secrets so verification codes can be sent in-game.',
        'MESSAGING_UNAVAILABLE',
        503
      );
    }

    let rawNation = validatedPersonalNation;
    if (!rawNation) {
      const lookupKey = candidateSenderKeys[0];
      const nationRes = await executePnwQuery<{ nations?: { data?: PnwRawNation[] } }>(
        PNW_QUERIES.nationById,
        { id: [gameNationId] },
        { overrideApiKey: lookupKey }
      );
      rawNation = nationRes.data?.nations?.data?.[0] ?? null;
      if (!nationRes.ok || !rawNation) {
        throw new BankingError(
          nationRes.error || `Nation #${gameNationId} was not found on Politics & War.`,
          'NATION_NOT_FOUND',
          404
        );
      }
    }

    const code = generateSixDigitCode();
    const subject = `${store.branding.bankName} Verify`.slice(0, 50);
    const body =
      `Hello ${rawNation.leader_name || 'Leader'},\n\n` +
      `Your one-time verification code for ${store.branding.bankName} (${rawNation.nation_name} #${gameNationId}) is:\n\n` +
      `${code}\n\n` +
      `This code expires in 15 minutes. If you did not request this, you can safely ignore this message.`;

    let sentOk = false;
    let onlySelfBlocked = true;
    let lastError = 'Failed to send verification message through Politics & War.';

    for (const key of candidateSenderKeys) {
      const sendRes = await sendPnwMessage({
        toNationId: gameNationId,
        subject,
        message: body,
        overrideApiKey: key,
      });
      if (sendRes.ok) {
        sentOk = true;
        break;
      }
      if (!sendRes.selfMessageBlocked) {
        onlySelfBlocked = false;
        lastError = sendRes.error || lastError;
      }
    }

    if (!sentOk) {
      if (onlySelfBlocked) {
        throw new BankingError(
          'Politics & War blocks a nation from sending an in-game message to itself. Enter your personal API key below to verify ownership, or set a separate Verification Sender API Key in Game Integration.',
          'SELF_MESSAGE_BLOCKED',
          400,
          {
            canFallbackWithApiKey: Boolean(validatedPersonalNation),
            requiresPersonalApiKey: !validatedPersonalNation,
          }
        );
      }
      throw new BankingError(lastError, 'MESSAGE_FAILED', 502);
    }

    ChallengeStore.set(
      {
        gameNationId,
        nationName: String(rawNation.nation_name ?? `Nation #${gameNationId}`),
        leaderName: String(rawNation.leader_name ?? 'Leader'),
        allianceId: rawNation.alliance_id ? Number(rawNation.alliance_id) : null,
        allianceName: String(rawNation.alliance?.name ?? ''),
        flagUrl: String(rawNation.flag ?? ''),
        pendingEncryptedApiKey: personalApiKey ? encryptSecret(personalApiKey) : undefined,
      },
      code
    );

    return {
      verifiedImmediately: false,
      challengeSent: true,
      nationName: String(rawNation.nation_name ?? `Nation #${gameNationId}`),
      leaderName: String(rawNation.leader_name ?? 'Leader'),
      expiresInMinutes: 15,
    };
  },

  verifyChallenge(params: { nationId: number; code: string; personalApiKey?: string }) {
    const store = ensureStoreSchema(getStore());
    const gameNationId = Math.floor(Number(params.nationId));
    if (!Number.isInteger(gameNationId) || gameNationId <= 0) {
      throw new BankingError('Invalid Nation ID.', 'INVALID_NATION_ID', 400);
    }
    const result = ChallengeStore.verify(gameNationId, String(params.code ?? ''));
    if (!result.ok || !result.challenge) {
      throw new BankingError(result.error || 'Verification failed.', 'INVALID_CODE', 401);
    }

    const ch = result.challenge;
    const pendingKey = ch.pendingEncryptedApiKey ? decryptSecret(ch.pendingEncryptedApiKey) : null;
    const finalPersonalKey = params.personalApiKey?.trim() || pendingKey || '';

    const user = upsertVerifiedUser(store, {
      gameNationId: ch.gameNationId,
      nationName: ch.nationName,
      leaderName: ch.leaderName,
      allianceId: ch.allianceId,
      allianceName: ch.allianceName,
      flagUrl: ch.flagUrl,
      hasPersonalApiKey: Boolean(finalPersonalKey) || KeyVault.hasMemberApiKey(`usr-nat-${ch.gameNationId}`),
    });

    if (finalPersonalKey) {
      KeyVault.setMemberApiKey(user.id, finalPersonalKey);
      user.hasPersonalApiKey = true;
    }

    persistStore(store);

    const isAdminOrOwner = user.role === 'administrator' || isMainAdminNation(ch.gameNationId);
    const adminEmailConfirmed = !isAdminOrOwner;
    const hasAdminEmail = Boolean(user.adminEmail?.trim());
    const token = createSessionToken({
      userId: user.id,
      gameNationId: ch.gameNationId,
      role: user.role,
      adminEmailConfirmed,
    });

    return {
      token,
      adminEmailConfirmed,
      hasAdminEmail,
      user: {
        ...user,
        hasPersonalApiKey: KeyVault.hasMemberApiKey(user.id),
        adminEmail: adminEmailConfirmed ? user.adminEmail : undefined,
      },
    };
  },

  async savePersonalApiKey(userId: string, apiKey: string) {
    const store = ensureStoreSchema(getStore());
    const user = store.users.find((u) => u.id === userId);
    if (!user) throw new BankingError('Account not found', 'NOT_FOUND', 404);
    const clean = apiKey.trim();
    if (!clean) throw new BankingError('Enter a valid Politics & War API key.', 'INVALID_API_KEY', 400);

    const meRes = await executePnwQuery<{ me?: { nation?: PnwRawNation | null } }>(
      PNW_QUERIES.me,
      {},
      { overrideApiKey: clean }
    );
    const meNation = meRes.data?.me?.nation;
    if (!meRes.ok || !meNation) {
      throw new BankingError(meRes.error || 'Could not validate API key.', 'INVALID_API_KEY', 400);
    }
    if (user.gameNationId && Number(meNation.id) !== user.gameNationId) {
      throw new BankingError(
        `API key belongs to Nation #${meNation.id}, not your verified Nation #${user.gameNationId}.`,
        'API_KEY_MISMATCH',
        403
      );
    }

    KeyVault.setMemberApiKey(user.id, clean);
    user.hasPersonalApiKey = true;
    persistStore(store);
    return { ok: true, hasPersonalApiKey: true };
  },

  revokePersonalApiKey(userId: string) {
    const store = ensureStoreSchema(getStore());
    const user = store.users.find((u) => u.id === userId);
    if (!user) throw new BankingError('Account not found', 'NOT_FOUND', 404);
    KeyVault.deleteMemberApiKey(user.id);
    user.hasPersonalApiKey = false;
    persistStore(store);
    return { ok: true, hasPersonalApiKey: false };
  },
};

export const OffshoreService = {
  async configureOffshore(
    actorId: string,
    payload: {
      allianceId: number;
      holderNationId?: number | null;
      apiKey?: string;
      botKey?: string;
    }
  ): Promise<OffshoreBankState> {
    const store = ensureStoreSchema(getStore());
    const actor = store.users.find((u) => u.id === actorId);
    if (!actor || !hasCapability(store, actor.role, 'manage_offshore')) {
      throw new BankingError('Only Alliance Leaders, Admins, or Offshore Bank Holders can configure the offshore bank.', 'FORBIDDEN', 403);
    }

    const allianceId = Math.floor(Number(payload.allianceId));
    if (!Number.isInteger(allianceId) || allianceId <= 0) {
      throw new BankingError('Enter a valid numeric Offshore Alliance ID.', 'INVALID_ALLIANCE_ID', 400);
    }

    if (payload.apiKey?.trim()) {
      KeyVault.setOffshoreApiKey(payload.apiKey.trim());
    }
    if (payload.botKey?.trim()) {
      KeyVault.setOffshoreBotKey(payload.botKey.trim());
    }

    const off = store.offshore!;
    off.allianceId = allianceId;
    if (payload.holderNationId && Number(payload.holderNationId) > 0) {
      off.holderNationId = Math.floor(Number(payload.holderNationId));
      // Only Main Administrator (#640402) may grant/change a user's access role
      if (isMainAdminNation(actor.gameNationId) && actor.role === 'administrator') {
        const matchedUser = store.users.find((u) => u.gameNationId === off.holderNationId);
        if (matchedUser && matchedUser.role === 'member') {
          matchedUser.role = 'offshore_holder';
          matchedUser.side = 'offshore';
        }
      }
      const matchedNation = store.nations.find((n) => n.gameNationId === off.holderNationId);
      if (matchedNation) {
        off.holderNationName = matchedNation.name;
      }
    }
    off.apiKeyConfigured = KeyVault.hasOffshoreApiKey();
    off.botKeyConfigured = KeyVault.hasOffshoreBotKey();
    persistStore(store);

    return OffshoreService.syncOffshore(actorId);
  },

  clearOffshoreKeys(actorId: string) {
    const store = ensureStoreSchema(getStore());
    const actor = store.users.find((u) => u.id === actorId);
    if (!actor || !hasCapability(store, actor.role, 'manage_offshore')) {
      throw new BankingError('Insufficient permissions.', 'FORBIDDEN', 403);
    }
    KeyVault.clearOffshoreKeys();
    if (store.offshore) {
      store.offshore.apiKeyConfigured = false;
      store.offshore.botKeyConfigured = false;
      store.offshore.bankAccessMode = 'unconfigured';
      store.offshore.lastSyncError = 'Offshore API keys removed.';
    }
    persistStore(store);
    return store.offshore!;
  },

  async syncOffshore(actorId: string | 'system'): Promise<OffshoreBankState> {
    const store = ensureStoreSchema(getStore());
    if (actorId !== 'system') {
      const actor = store.users.find((u) => u.id === actorId);
      if (!actor || !hasCapability(store, actor.role, 'view_offshore_bank')) {
        throw new BankingError('Insufficient permissions to sync offshore bank.', 'FORBIDDEN', 403);
      }
    }

    const off = store.offshore!;
    const envOffId = Number(process.env.OFFSHORE_ALLIANCE_ID?.trim() || 0);
    if (!off.allianceId && envOffId > 0) {
      off.allianceId = envOffId;
    }

    const overrideApiKey = KeyVault.getOffshoreApiKey() ?? undefined;
    const hasAnyKey = Boolean(overrideApiKey || process.env.PNW_API_KEY?.trim());
    off.apiKeyConfigured = Boolean(overrideApiKey);
    off.botKeyConfigured = KeyVault.hasOffshoreBotKey();

    if (!off.allianceId || !hasAnyKey) {
      off.bankAccessMode = 'unconfigured';
      off.lastSyncError = !off.allianceId
        ? 'Enter your Offshore Alliance ID to connect the offshore bank.'
        : 'Add the Offshore Holder API key to sync real offshore bank holdings.';
      persistStore(store);
      return off;
    }

    const res = await executePnwQuery<{ alliances?: { data?: PnwRawAlliance[] } }>(
      PNW_QUERIES.allianceDetails,
      { id: [off.allianceId] },
      { overrideApiKey }
    );

    const raw = res.data?.alliances?.data?.[0];
    if (!res.ok || !raw) {
      off.bankAccessMode = 'error';
      off.lastSyncError = res.error || `Offshore alliance #${off.allianceId} not returned by Politics & War API.`;
      persistStore(store);
      return off;
    }

    const syncedAt = nowIso();
    off.allianceName = String(raw.name ?? `Alliance #${off.allianceId}`);
    off.abbreviation = String(raw.acronym ?? off.allianceName.slice(0, 3).toUpperCase());
    off.flagUrl = String(raw.flag ?? '');

    if (hasNullBankFields(raw)) {
      off.bankAccessMode = 'nation_only';
      off.lastSyncError =
        'The configured offshore API key does not have in-game view_bank permission for this offshore alliance.';
      off.lastSyncAt = syncedAt;
      persistStore(store);
      return off;
    }

    off.confirmedHoldings = parseAllResourceHoldings(raw);
    off.bankAccessMode = 'connected';
    off.lastSyncError = null;
    off.lastSyncAt = syncedAt;

    const nationsMap = new Map(store.nations.map((n) => [n.gameNationId, n]));
    const mappedTxs = (raw.bankrecs ?? [])
      .map((rec) =>
        mapPnwBankRec({
          rec,
          allianceGameId: off.allianceId,
          allianceName: off.allianceName,
          nationsByGameId: nationsMap,
          customTags: store.tags,
          importedAt: syncedAt,
        })
      )
      .filter((t): t is NonNullable<typeof t> => t !== null)
      .sort((a, b) => Date.parse(b.gameTimestamp) - Date.parse(a.gameTimestamp));

    off.recentTransactions = mappedTxs.slice(0, 50);
    persistStore(store);
    return off;
  },

  /**
   * Execute an approved withdrawal directly from the Offshore Bank using the encrypted
   * offshore API key + Bot Key (automated bankWithdraw mutation).
   */
  async executeApprovedPayout(actorId: string, requestIdOrRef: string): Promise<TransferRequest> {
    const store = ensureStoreSchema(getStore());
    const actor = store.users.find((u) => u.id === actorId);
    if (!actor || !hasCapability(store, actor.role, 'execute_offshore_payout')) {
      throw new BankingError('Only the Offshore Bank Holder or Administrator can execute offshore payouts.', 'FORBIDDEN', 403);
    }

    const req = store.transferRequests.find(
      (r) => r.id === requestIdOrRef || r.requestRef.toUpperCase() === requestIdOrRef.toUpperCase()
    );
    if (!req) throw new BankingError(`Request ${requestIdOrRef} not found.`, 'NOT_FOUND', 404);
    if (req.status !== 'approved') {
      throw new BankingError(`Request ${req.requestRef} must be approved by a Leader or Econ before offshore payout.`, 'NOT_APPROVED', 409);
    }

    const offApiKey = KeyVault.getOffshoreApiKey();
    const offBotKey = KeyVault.getOffshoreBotKey();
    if (!offApiKey || !offBotKey) {
      throw new BankingError(
        'Offshore API Key and Bot Key are both required for automated payouts. Send manually in-game and confirm the bankrec ID instead.',
        'BOT_KEY_REQUIRED',
        400
      );
    }

    const vars: Record<string, unknown> = {
      receiver: String(req.recipientGameId),
      receiver_type: req.recipientType === 'alliance' ? 2 : 1,
      note: req.gameNote || `${req.requestRef} Offshore payout`,
    };
    for (const k of ALL_RESOURCE_KEYS) {
      vars[k] = Number(req.amounts[k] ?? 0);
    }

    const mutRes = await executePnwQuery<{ bankWithdraw?: { id?: string | number; date?: string } }>(
      PNW_QUERIES.bankWithdrawMutation,
      vars,
      {
        requiresBotKey: true,
        overrideApiKey: offApiKey,
        overrideBotKey: offBotKey,
      }
    );

    if (!mutRes.ok || !mutRes.data?.bankWithdraw?.id) {
      throw new BankingError(
        mutRes.error || 'Politics & War rejected the offshore bankWithdraw mutation.',
        'OFFSHORE_MUTATION_FAILED',
        502
      );
    }

    const bankrecRef = `offshore-bankrec-${mutRes.data.bankWithdraw.id}`;
    const ts = nowIso();
    req.status = 'completed';
    req.routeStage = 'completed';
    req.offshoreGameRecordRef = bankrecRef;
    req.gameRecordRef = bankrecRef;
    req.offshoreSentAt = ts;
    req.completedAt = ts;
    req.updatedAt = ts;

    // Debit funding account ledger
    for (const k of ALL_RESOURCE_KEYS) {
      const amt = req.amounts[k] ?? 0;
      if (amt > 0) {
        store.ledgerEntries.push({
          id: makeId('led'),
          transactionRef: `TX-${req.requestRef}`,
          accountId: req.fundingAccountId,
          resource: k,
          amount: -amt,
          entryType: 'withdrawal',
          note: `Offshore payout ${bankrecRef}`,
          createdAt: ts,
          createdBy: actor.displayName,
        });
      }
    }

    persistStore(store);
    await OffshoreService.syncOffshore('system').catch(() => {});
    return req;
  },

  /**
   * Send funds from the Main Alliance Bank to the Offshore Bank (offshoring sweep).
   * Strictly restricted to Alliance Government roles (administrator, leader, econ).
   */
  async sendToOffshore(
    actorId: string,
    payload: { amounts: ResourceAmounts; note?: string }
  ): Promise<OffshoreTransfer> {
    const store = ensureStoreSchema(getStore());
    const actor = store.users.find((u) => u.id === actorId);
    if (!actor || !hasCapability(store, actor.role, 'send_offshore')) {
      throw new BankingError(
        'Only Alliance Government members can initiate offshoring transfers.',
        'FORBIDDEN',
        403
      );
    }

    const off = store.offshore!;
    if (!off.allianceId || off.allianceId <= 0) {
      throw new BankingError(
        'Configure an Offshore Alliance ID before sending funds to the offshore.',
        'OFFSHORE_NOT_CONFIGURED',
        400
      );
    }

    const cleanedAmounts: ResourceAmounts = {};
    let hasPositive = false;
    for (const k of ALL_RESOURCE_KEYS) {
      const raw = Number(payload.amounts?.[k] ?? 0);
      if (!Number.isFinite(raw) || raw < 0) {
        throw new BankingError(`Invalid amount for ${k}.`, 'INVALID_AMOUNT', 400);
      }
      const rounded = roundDecimal(raw, k === 'money' ? 2 : 2);
      if (rounded > 0) {
        cleanedAmounts[k] = rounded;
        hasPositive = true;
      }
    }
    if (!hasPositive) {
      throw new BankingError('Enter at least one positive cash or resource amount to offshore.', 'EMPTY_AMOUNT', 400);
    }

    const ts = nowIso();
    const seq = (store.offshoreTransfers?.length ?? 0) + 1;
    const transferRef = `OFF-${1000 + seq}`;
    const cleanNote = String(payload.note ?? '').trim().slice(0, 120) || `${transferRef} Offshore sweep`;

    const mainApiKey = KeyVault.getMainApiKey() || process.env.PNW_API_KEY?.trim() || '';
    const mainBotKey = KeyVault.getMainBotKey() || process.env.PNW_BOT_KEY?.trim() || '';

    const record: OffshoreTransfer = {
      id: makeId('offtx'),
      transferRef,
      fromAllianceId: store.alliance.gameAllianceId,
      fromAllianceName: store.alliance.name || 'Main Alliance',
      toAllianceId: off.allianceId,
      toAllianceName: off.allianceName || `Alliance #${off.allianceId}`,
      amounts: cleanedAmounts,
      note: cleanNote,
      mode: mainApiKey && mainBotKey ? 'api_bot' : 'manual',
      status: 'awaiting_confirmation',
      gameRecordRef: null,
      errorMessage: null,
      initiatedById: actor.id,
      initiatedByName: actor.displayName,
      initiatedByRole: actor.role,
      createdAt: ts,
      completedAt: null,
    };

    if (mainApiKey && mainBotKey) {
      const vars: Record<string, unknown> = {
        receiver: String(off.allianceId),
        receiver_type: 2, // 2 = alliance bank
        note: cleanNote,
      };
      for (const k of ALL_RESOURCE_KEYS) {
        vars[k] = Number(cleanedAmounts[k] ?? 0);
      }

      const mutRes = await executePnwQuery<{ bankWithdraw?: { id?: string | number; date?: string } }>(
        PNW_QUERIES.bankWithdrawMutation,
        vars,
        {
          requiresBotKey: true,
          overrideApiKey: mainApiKey,
          overrideBotKey: mainBotKey,
        }
      );

      if (!mutRes.ok || !mutRes.data?.bankWithdraw?.id) {
        record.status = 'failed';
        record.errorMessage = mutRes.error || 'Politics & War rejected the main-to-offshore bankWithdraw mutation.';
        store.offshoreTransfers!.unshift(record);
        store.activityLog.unshift({
          id: makeId('act'),
          actorId: actor.id,
          actorName: actor.displayName,
          actorRole: actor.role,
          action: 'offshore.transfer_failed',
          entityType: 'offshore_transfer',
          entityId: record.transferRef,
          reason: record.errorMessage,
          timestamp: ts,
        });
        persistStore(store);
        throw new BankingError(record.errorMessage, 'OFFSHORE_TRANSFER_FAILED', 502);
      }

      record.status = 'completed';
      record.gameRecordRef = `bankrec-${mutRes.data.bankWithdraw.id}`;
      record.completedAt = ts;
      recordOffshoreCompletionAccounting(store, actor, record);
    } else {
      store.activityLog.unshift({
        id: makeId('act'),
        actorId: actor.id,
        actorName: actor.displayName,
        actorRole: actor.role,
        action: 'offshore.transfer_initiated_manual',
        entityType: 'offshore_transfer',
        entityId: record.transferRef,
        reason: `Manual offshore sweep awaiting bankrec confirmation: ${cleanNote}`,
        timestamp: ts,
      });
    }

    store.offshoreTransfers!.unshift(record);
    persistStore(store);

    if (record.status === 'completed') {
      await GameSyncService.runSync('system', 'all').catch(() => {});
      await OffshoreService.syncOffshore('system').catch(() => {});
    }

    return record;
  },

  confirmOffshoreTransfer(
    actorId: string,
    transferIdOrRef: string,
    gameRecordRef: string
  ): OffshoreTransfer {
    const store = ensureStoreSchema(getStore());
    const actor = store.users.find((u) => u.id === actorId);
    if (!actor || !hasCapability(store, actor.role, 'send_offshore')) {
      throw new BankingError(
        'Only Alliance Government members can confirm offshore transfers.',
        'FORBIDDEN',
        403
      );
    }

    const record = (store.offshoreTransfers ?? []).find(
      (r) => r.id === transferIdOrRef || r.transferRef.toUpperCase() === transferIdOrRef.toUpperCase()
    );
    if (!record) throw new BankingError('Offshore transfer record not found.', 'NOT_FOUND', 404);
    if (record.status === 'completed') {
      throw new BankingError(`Transfer ${record.transferRef} is already confirmed.`, 'ALREADY_COMPLETED', 409);
    }
    if (record.status !== 'awaiting_confirmation') {
      throw new BankingError(`Transfer ${record.transferRef} cannot be confirmed from state ${record.status}.`, 'INVALID_STATE', 409);
    }

    const cleanRef = String(gameRecordRef ?? '').trim();
    if (!cleanRef) {
      throw new BankingError('Enter the Politics & War bankrec ID to confirm this offshore sweep.', 'MISSING_GAME_REF', 400);
    }

    const ts = nowIso();
    record.status = 'completed';
    record.gameRecordRef = cleanRef;
    record.completedAt = ts;
    recordOffshoreCompletionAccounting(store, actor, record);
    persistStore(store);
    return record;
  },
};

function recordOffshoreCompletionAccounting(
  store: BankStore,
  actor: User,
  record: OffshoreTransfer
) {
  const ts = record.completedAt ?? nowIso();
  const treasury = getTreasuryAccount(store);
  const txRef = `TX-${record.transferRef}`;

  store.transactions.unshift({
    id: makeId('tx'),
    transactionRef: txRef,
    gameRecordId: record.gameRecordRef,
    category: 'alliance_transfer',
    status: 'completed',
    senderType: 'alliance',
    senderId: store.alliance.id,
    senderName: record.fromAllianceName,
    senderGameId: record.fromAllianceId || null,
    receiverType: 'alliance',
    receiverId: `offshore-${record.toAllianceId}`,
    receiverName: record.toAllianceName,
    receiverGameId: record.toAllianceId,
    amounts: record.amounts,
    originalGameNote: record.note,
    autoTags: ['offshore', 'alliance-transfer', 'completed'],
    customTags: [],
    associatedRequestId: null,
    sourceFeed: 'platform',
    gameTimestamp: ts,
    importedAt: ts,
  });

  for (const k of ALL_RESOURCE_KEYS) {
    const amt = record.amounts[k] ?? 0;
    if (amt > 0) {
      store.ledgerEntries.push({
        id: makeId('led'),
        transactionRef: txRef,
        accountId: treasury.id,
        resource: k,
        amount: -amt,
        entryType: 'transfer',
        note: `Offshore sweep ${record.transferRef} → ${record.toAllianceName} (#${record.toAllianceId})`,
        createdAt: ts,
        createdBy: actor.displayName,
      });
    }
  }

  store.activityLog.unshift({
    id: makeId('act'),
    actorId: actor.id,
    actorName: actor.displayName,
    actorRole: actor.role,
    action: 'offshore.transfer_completed',
    entityType: 'offshore_transfer',
    entityId: record.transferRef,
    reason: `${record.note} (${record.gameRecordRef ?? record.mode})`,
    timestamp: ts,
  });
}

export const SupportService = {
  createTicket(
    actorId: string,
    payload: { category: SupportTicket['category']; subject: string; message: string }
  ): SupportTicket {
    const store = ensureStoreSchema(getStore());
    const user = store.users.find((u) => u.id === actorId);
    if (!user) throw new BankingError('Sign in to submit a support request.', 'UNAUTHORIZED', 401);
    const subject = String(payload.subject ?? '').trim();
    const message = String(payload.message ?? '').trim();
    if (!subject || !message) {
      throw new BankingError('Subject and message are required.', 'INVALID_INPUT', 400);
    }
    const nation = store.nations.find((n) => n.id === user.nationId);
    const ticket: SupportTicket = {
      id: makeId('sup'),
      ticketRef: `SUP-${100 + (store.supportTickets?.length ?? 0) + 1}`,
      userId: user.id,
      nationId: user.nationId,
      gameNationId: nation?.gameNationId ?? user.gameNationId ?? null,
      nationName: nation?.name ?? user.displayName,
      category: payload.category || 'general',
      subject: subject.slice(0, 120),
      message: message.slice(0, 2000),
      status: 'open',
      replies: [],
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    store.supportTickets!.unshift(ticket);
    persistStore(store);
    return ticket;
  },

  replyTicket(actorId: string, ticketId: string, message: string): SupportTicket {
    const store = ensureStoreSchema(getStore());
    const user = store.users.find((u) => u.id === actorId);
    if (!user) throw new BankingError('Unauthorized', 'UNAUTHORIZED', 401);
    const ticket = store.supportTickets!.find((t) => t.id === ticketId || t.ticketRef === ticketId);
    if (!ticket) throw new BankingError('Support ticket not found.', 'NOT_FOUND', 404);

    const isStaff = hasCapability(store, user.role, 'manage_support');
    if (!isStaff && ticket.userId !== user.id) {
      throw new BankingError('You can only reply to your own support requests.', 'FORBIDDEN', 403);
    }
    const clean = String(message ?? '').trim();
    if (!clean) throw new BankingError('Reply cannot be empty.', 'INVALID_INPUT', 400);

    ticket.replies.push({
      id: makeId('rep'),
      authorId: user.id,
      authorName: user.displayName,
      authorRole: user.role,
      message: clean.slice(0, 2000),
      createdAt: nowIso(),
    });
    if (isStaff && ticket.status === 'open') ticket.status = 'in_review';
    ticket.updatedAt = nowIso();
    persistStore(store);
    return ticket;
  },

  updateStatus(actorId: string, ticketId: string, status: SupportTicket['status']): SupportTicket {
    const store = ensureStoreSchema(getStore());
    const user = store.users.find((u) => u.id === actorId);
    if (!user || !hasCapability(store, user.role, 'manage_support')) {
      throw new BankingError('Only Alliance Leaders and Econs can change support ticket status.', 'FORBIDDEN', 403);
    }
    const ticket = store.supportTickets!.find((t) => t.id === ticketId || t.ticketRef === ticketId);
    if (!ticket) throw new BankingError('Support ticket not found.', 'NOT_FOUND', 404);
    ticket.status = status;
    ticket.updatedAt = nowIso();
    persistStore(store);
    return ticket;
  },
};

/**
 * Build a strictly role-scoped bootstrap payload so:
 * - Members ONLY receive their own account, transactions, taxes, requests, and tickets.
 * - Leaders / Econs / Admins receive full Main Alliance + Offshore Bank visibility.
 * - Offshore Holders receive Offshore Bank + approved middle-man payout queue + their own nation profile.
 */
export function buildScopedBootstrap(userId: string) {
  const full = ensureStoreSchema(getStore());
  const user = full.users.find((u) => u.id === userId);
  if (!user) throw new BankingError('Session user not found.', 'UNAUTHORIZED', 401);

  const isLeaderOrEcon =
    hasCapability(full, user.role, 'view_alliance_bank') ||
    hasCapability(full, user.role, 'manage_settings');
  const isOffshoreHolder = user.role === 'offshore_holder';

  const accountBalances: Record<string, ReturnType<typeof computeAccountBalances>> = {};
  for (const acc of full.accounts) {
    if (isLeaderOrEcon || acc.ownerId === user.nationId || (isOffshoreHolder && acc.category === 'alliance_treasury')) {
      accountBalances[acc.id] = computeAccountBalances(
        acc.id,
        full.ledgerEntries,
        full.transferRequests,
        acc.category
      );
    }
  }

  const viewerIsOwner = isMainAdminNation(user.gameNationId) && user.role === 'administrator';
  const scopedStore: BankStore = isLeaderOrEcon
    ? {
        ...full,
        users: full.users.map((u) => {
          const canSeeEmail = viewerIsOwner || u.id === user.id;
          return {
            ...u,
            adminEmail: canSeeEmail ? u.adminEmail : undefined,
            hasPersonalApiKey: KeyVault.hasMemberApiKey(u.id),
          };
        }),
      }
    : isOffshoreHolder
    ? {
        ...full,
        users: [{ ...user, hasPersonalApiKey: KeyVault.hasMemberApiKey(user.id) }],
        nations: full.nations.filter(
          (n) => n.id === user.nationId || full.transferRequests.some((r) => r.recipientId === n.id && r.status === 'approved')
        ),
        accounts: full.accounts.filter((a) => a.ownerId === user.nationId || a.category === 'alliance_treasury'),
        ledgerEntries: full.ledgerEntries.filter((e) => {
          const ownAcc = full.accounts.find((a) => a.ownerId === user.nationId);
          return ownAcc ? e.accountId === ownAcc.id : false;
        }),
        transactions: full.transactions.filter(
          (t) => t.senderId === user.nationId || t.receiverId === user.nationId
        ),
        taxRecords: full.taxRecords.filter((t) => t.nationId === user.nationId),
        transferRequests: full.transferRequests.filter(
          (r) =>
            r.requesterId === user.id ||
            ['approved', 'awaiting_confirmation', 'submitted_to_game', 'completed'].includes(r.status)
        ),
        supportTickets: (full.supportTickets ?? []).filter((t) => t.userId === user.id),
      }
    : {
        ...full,
        users: [{ ...user, hasPersonalApiKey: KeyVault.hasMemberApiKey(user.id) }],
        nations: full.nations.filter((n) => n.id === user.nationId),
        accounts: full.accounts.filter((a) => a.ownerId === user.nationId),
        ledgerEntries: full.ledgerEntries.filter((e) => {
          const ownAcc = full.accounts.find((a) => a.ownerId === user.nationId);
          return ownAcc ? e.accountId === ownAcc.id : false;
        }),
        transactions: full.transactions.filter(
          (t) => t.senderId === user.nationId || t.receiverId === user.nationId
        ),
        taxRecords: full.taxRecords.filter((t) => t.nationId === user.nationId),
        transferRequests: full.transferRequests.filter((r) => r.requesterId === user.id),
        reconciliationItems: [],
        activityLog: [],
        syncJobs: [],
        historySnapshots: [],
        confirmedBankHoldings: createZeroBalances(),
        offshore: undefined,
        offshoreTransfers: [],
        supportTickets: (full.supportTickets ?? []).filter((t) => t.userId === user.id),
      };

  // Ensure treasury account exists before computing totals on leader view
  const safeTotals = isLeaderOrEcon
    ? (() => {
        getTreasuryAccount(full);
        return computeAllianceTotals(full);
      })()
    : {
        memberObligations: createZeroBalances(),
        treasuryTotal: createZeroBalances(),
        treasuryAvailable: createZeroBalances(),
        totalReserved: createZeroBalances(),
        confirmedHoldings: createZeroBalances(),
      };

  return {
    store: scopedStore,
    derived: {
      accountBalances,
      allianceTotals: safeTotals,
      reconciliationRows: isLeaderOrEcon ? computeReconciliationRows(full) : [],
      pnwStatus: {
        ...getPnwIntegrationStatus(),
        apiKeyConfigured: Boolean(KeyVault.getMainApiKey() || process.env.PNW_API_KEY?.trim()),
        botKeyConfigured: Boolean(KeyVault.getMainBotKey() || process.env.PNW_BOT_KEY?.trim()),
        mainAllianceIdOverride: KeyVault.getMainAllianceId(),
        mainApiKeyOverrideConfigured: KeyVault.hasMainApiKey(),
        mainBotKeyOverrideConfigured: KeyVault.hasMainBotKey(),
        senderApiKeyConfigured: KeyVault.hasSenderApiKey(),
      },
      discordConfigured: Boolean(process.env.DISCORD_BOT_TOKEN?.trim()),
    },
  };
}

export const MainAllianceService = {
  async configureMainAlliance(
    actorId: string,
    payload: { allianceId?: number | null; apiKey?: string; botKey?: string; senderApiKey?: string }
  ) {
    const store = ensureStoreSchema(getStore());
    const actor = store.users.find((u) => u.id === actorId);
    if (!actor || !hasCapability(store, actor.role, 'manage_integrations')) {
      throw new BankingError(
        'Only the Main Administrator can change the Main Alliance ID or API keys.',
        'FORBIDDEN',
        403
      );
    }

    if (payload.allianceId !== undefined && payload.allianceId !== null) {
      const aid = Math.floor(Number(payload.allianceId));
      if (!Number.isInteger(aid) || aid <= 0) {
        throw new BankingError('Enter a valid numeric Main Alliance ID.', 'INVALID_ALLIANCE_ID', 400);
      }
      KeyVault.setMainAllianceId(aid);
      store.alliance.gameAllianceId = aid;
      store.branding.allianceId = aid;
    }

    if (payload.apiKey?.trim()) {
      KeyVault.setMainApiKey(payload.apiKey.trim());
    }
    if (payload.botKey?.trim()) {
      KeyVault.setMainBotKey(payload.botKey.trim());
    }
    if (payload.senderApiKey?.trim()) {
      const cleanSender = payload.senderApiKey.trim();
      // Validate sender key works with Politics & War API before storing
      const meCheck = await executePnwQuery<{ me?: { nation?: PnwRawNation | null } }>(
        PNW_QUERIES.me,
        {},
        { overrideApiKey: cleanSender }
      );
      if (!meCheck.ok || !meCheck.data?.me?.nation) {
        throw new BankingError(
          meCheck.error || 'Could not validate the Verification Sender API key with Politics & War.',
          'INVALID_SENDER_KEY',
          400
        );
      }
      KeyVault.setSenderApiKey(cleanSender);
    }

    persistStore(store);
    const job = await GameSyncService.runSync(actorId, 'all');
    return {
      job,
      mainAllianceIdOverride: KeyVault.getMainAllianceId(),
      mainApiKeyOverrideConfigured: KeyVault.hasMainApiKey(),
      mainBotKeyOverrideConfigured: KeyVault.hasMainBotKey(),
      senderApiKeyConfigured: KeyVault.hasSenderApiKey(),
    };
  },

  clearMainKeys(actorId: string) {
    const store = ensureStoreSchema(getStore());
    const actor = store.users.find((u) => u.id === actorId);
    if (!actor || !hasCapability(store, actor.role, 'manage_integrations')) {
      throw new BankingError('Insufficient permissions.', 'FORBIDDEN', 403);
    }
    if (!process.env.PNW_API_KEY?.trim()) {
      throw new BankingError(
        'The Main Alliance API key is required. Configure PNW_API_KEY in server secrets before removing the saved key.',
        'MAIN_API_KEY_REQUIRED',
        409
      );
    }
    KeyVault.clearMainKeys();
    persistStore(store);
    return {
      ok: true,
      mainApiKeyOverrideConfigured: false,
      mainBotKeyOverrideConfigured: false,
    };
  },

  clearSenderKey(actorId: string) {
    const store = ensureStoreSchema(getStore());
    const actor = store.users.find((u) => u.id === actorId);
    if (!actor || !hasCapability(store, actor.role, 'manage_integrations')) {
      throw new BankingError('Insufficient permissions.', 'FORBIDDEN', 403);
    }
    KeyVault.clearSenderApiKey();
    persistStore(store);
    return {
      ok: true,
      senderApiKeyConfigured: false,
    };
  },
};
