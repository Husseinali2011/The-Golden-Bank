import {
  ALL_RESOURCE_KEYS,
  addExact,
  createZeroBalances,
  roundDecimal,
} from './resources';
import { calculateTaxAllocation, classifyTransactionTags } from './banking';
import type {
  ActivityEvent,
  Alliance,
  BalanceSnapshot,
  BankAccount,
  BankStore,
  BankTransaction,
  GrantProgram,
  LedgerEntry,
  LoanRecord,
  Nation,
  NotificationItem,
  ReconciliationItem,
  ResourceAmounts,
  ResourceKey,
  RoleDefinition,
  SyncJob,
  TagDefinition,
  TaxBracket,
  TaxPolicy,
  TaxRecord,
  TransferRequest,
  User,
} from './types';

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function isoDaysAgo(daysAgo: number, hourOffset = 12): string {
  const base = new Date('2026-12-27T20:00:00.000Z').getTime();
  const ms = base - daysAgo * 86_400_000 - hourOffset * 3_600_000;
  return new Date(ms).toISOString();
}

export function buildDefaultTags(): TagDefinition[] {
  return [
    {
      id: 'tag-deposits',
      slug: 'deposits',
      label: '#deposits',
      description: 'Confirmed member deposits sent into the alliance bank.',
      color: 'emerald',
      kind: 'system_category',
      applicableCategories: ['deposit'],
      enabled: true,
    },
    {
      id: 'tag-taxes',
      slug: 'taxes',
      label: '#taxes',
      description: 'Automated tax records imported from Politics & War.',
      color: 'blue',
      kind: 'system_category',
      applicableCategories: ['tax'],
      enabled: true,
    },
    {
      id: 'tag-withdrawals',
      slug: 'withdrawals',
      label: '#withdrawals',
      description: 'Confirmed withdrawals funded from member deposit accounts.',
      color: 'amber',
      kind: 'system_category',
      applicableCategories: ['withdrawal'],
      enabled: true,
    },
    {
      id: 'tag-transfers',
      slug: 'transfers',
      label: '#transfers',
      description: 'Authorized transfers initiated via website or Discord.',
      color: 'purple',
      kind: 'system_category',
      applicableCategories: ['transfer', 'alliance_transfer'],
      enabled: true,
    },
    {
      id: 'tag-treasury',
      slug: 'treasury',
      label: '#treasury',
      description: 'Movements impacting the shared alliance treasury.',
      color: 'slate',
      kind: 'system_category',
      applicableCategories: ['treasury'],
      enabled: true,
    },
    {
      id: 'tag-grants',
      slug: 'grants',
      label: '#grants',
      description: 'Approved alliance grant disbursements.',
      color: 'teal',
      kind: 'system_category',
      applicableCategories: ['grant'],
      enabled: true,
    },
    {
      id: 'tag-loans',
      slug: 'loans',
      label: '#loans',
      description: 'Loan principal disbursements issued to members.',
      color: 'indigo',
      kind: 'system_category',
      applicableCategories: ['loan'],
      enabled: true,
    },
    {
      id: 'tag-repayments',
      slug: 'repayments',
      label: '#repayments',
      description: 'Confirmed repayments matched against active loans.',
      color: 'green',
      kind: 'system_category',
      applicableCategories: ['repayment'],
      enabled: true,
    },
    {
      id: 'tag-adjustments',
      slug: 'adjustments',
      label: '#adjustments',
      description: 'Documented administrative ledger adjustments.',
      color: 'slate',
      kind: 'system_category',
      applicableCategories: ['adjustment'],
      enabled: true,
    },
    {
      id: 'tag-refunds',
      slug: 'refunds',
      label: '#refunds',
      description: 'Refund credits returned to member accounts.',
      color: 'emerald',
      kind: 'system_category',
      applicableCategories: ['refund'],
      enabled: true,
    },
    {
      id: 'tag-alliance-transfer',
      slug: 'alliance-transfer',
      label: '#alliance-transfer',
      description: 'Inter-alliance bank transfers.',
      color: 'purple',
      kind: 'system_category',
      applicableCategories: ['alliance_transfer'],
      enabled: true,
    },
    {
      id: 'tag-unclassified',
      slug: 'unclassified',
      label: '#unclassified',
      description: 'Records awaiting staff review and classification.',
      color: 'red',
      kind: 'system_category',
      applicableCategories: ['unclassified'],
      enabled: true,
    },
    // Custom admin-configurable tags
    {
      id: 'tag-city-grant',
      slug: 'city-grant',
      label: '#city-grant',
      description: 'City expansion funding grants.',
      color: 'teal',
      kind: 'custom',
      applicableCategories: ['grant', 'transfer'],
      enabled: true,
      autoRuleHint: 'city grant',
    },
    {
      id: 'tag-recruitment',
      slug: 'recruitment',
      label: '#recruitment',
      description: 'New member onboarding and signup stipends.',
      color: 'blue',
      kind: 'custom',
      applicableCategories: ['grant', 'transfer'],
      enabled: true,
      autoRuleHint: 'recruit',
    },
    {
      id: 'tag-infrastructure',
      slug: 'infrastructure',
      label: '#infrastructure',
      description: 'Post-war rebuild and infrastructure support.',
      color: 'amber',
      kind: 'custom',
      applicableCategories: ['grant', 'withdrawal', 'transfer'],
      enabled: true,
      autoRuleHint: 'infra',
    },
    {
      id: 'tag-member-support',
      slug: 'member-support',
      label: '#member-support',
      description: 'General economic assistance disbursements.',
      color: 'indigo',
      kind: 'custom',
      applicableCategories: ['grant', 'loan', 'transfer'],
      enabled: true,
      autoRuleHint: 'support',
    },
    {
      id: 'tag-reserve',
      slug: 'reserve',
      label: '#reserve',
      description: 'Strategic warchest reserve allocations.',
      color: 'slate',
      kind: 'custom',
      applicableCategories: ['deposit', 'treasury', 'transfer'],
      enabled: true,
      autoRuleHint: 'warchest',
    },
  ];
}

export function buildDefaultRoles(): RoleDefinition[] {
  return [
    {
      id: 'member',
      name: 'Member',
      description: 'View personal balances, transactions, taxes, and request withdrawals.',
      capabilities: [
        'view_own_account',
        'view_own_transactions',
        'view_own_taxes',
        'request_withdrawal',
      ],
      cashApprovalLimit: 0,
    },
    {
      id: 'banker',
      name: 'Banker',
      description: 'Review requests, prepare transfers, approve standard withdrawals, and reconcile records.',
      capabilities: [
        'view_own_account',
        'view_own_transactions',
        'view_own_taxes',
        'request_withdrawal',
        'view_alliance_bank',
        'view_member_accounts',
        'prepare_transfer',
        'approve_transfer_standard',
        'reconcile_records',
        'view_reports',
        'export_csv',
      ],
      cashApprovalLimit: 50_000_000,
    },
    {
      id: 'senior_banker',
      name: 'Senior Banker',
      description: 'All banker functions plus second-tier approvals for large transfers and adjustments.',
      capabilities: [
        'view_own_account',
        'view_own_transactions',
        'view_own_taxes',
        'request_withdrawal',
        'view_alliance_bank',
        'view_member_accounts',
        'prepare_transfer',
        'approve_transfer_standard',
        'approve_transfer_large',
        'reconcile_records',
        'create_adjustment',
        'view_reports',
        'export_csv',
      ],
      cashApprovalLimit: 250_000_000,
    },
    {
      id: 'administrator',
      name: 'Administrator',
      description: 'Full platform configuration, role assignments, tax policies, integrations, and approvals.',
      capabilities: [
        'view_own_account',
        'view_own_transactions',
        'view_own_taxes',
        'request_withdrawal',
        'view_alliance_bank',
        'view_member_accounts',
        'prepare_transfer',
        'approve_transfer_standard',
        'approve_transfer_large',
        'reconcile_records',
        'create_adjustment',
        'view_reports',
        'export_csv',
        'manage_members',
        'manage_roles',
        'manage_settings',
        'manage_tags',
        'manage_integrations',
        'trigger_sync',
      ],
      cashApprovalLimit: 9_999_999_999,
    },
    {
      id: 'auditor',
      name: 'Auditor',
      description: 'Read-only access to alliance financial reports, ledgers, and reconciliation exports.',
      capabilities: [
        'view_own_account',
        'view_own_transactions',
        'view_own_taxes',
        'view_alliance_bank',
        'view_member_accounts',
        'view_reports',
        'export_csv',
      ],
      cashApprovalLimit: 0,
    },
  ];
}

export function createSeedStore(): BankStore {
  const rand = seededRand(20261227);

  const alliance: Alliance = {
    id: 'ally-9421',
    gameAllianceId: 9421,
    name: 'Meridian Commonwealth',
    abbreviation: 'MCW',
    flagColorPrimary: '#10243A',
    flagColorSecondary: '#087F5B',
    memberCount: 20,
    lastSyncedAt: isoDaysAgo(0, 0),
  };

  const externalAlliances: Alliance[] = [
    {
      id: 'ally-8104',
      gameAllianceId: 8104,
      name: 'Northern Maritime League',
      abbreviation: 'NML',
      flagColorPrimary: '#1E3A5F',
      flagColorSecondary: '#C5A46D',
      memberCount: 38,
      lastSyncedAt: isoDaysAgo(0, 1),
    },
    {
      id: 'ally-7720',
      gameAllianceId: 7720,
      name: 'Solstice Accord',
      abbreviation: 'SOL',
      flagColorPrimary: '#0D4A3A',
      flagColorSecondary: '#E2E8F0',
      memberCount: 44,
      lastSyncedAt: isoDaysAgo(0, 1),
    },
  ];

  const nationSeeds: Array<[number, string, string, string, number, number, number]> = [
    [104821, 'Northvale', 'Hannah Mercer', 'NV', 18, 2840, 101],
    [109342, 'Aster Republic', 'Julian Brooks', 'AR', 21, 3420, 101],
    [112904, 'Silver Coast', 'Claire Donovan', 'SC', 15, 2290, 102],
    [115610, 'Meridian Isles', 'David Chen', 'MI', 24, 4110, 103],
    [118203, 'Westhaven', 'Rachel Lin', 'WH', 14, 1980, 102],
    [120519, 'Evermont', 'Thomas Ward', 'EV', 19, 3050, 101],
    [123884, 'Harborlight', 'Sofia Morales', 'HL', 12, 1650, 102],
    [126410, 'Ashford Reach', 'Owen Patel', 'AF', 22, 3780, 103],
    [129112, 'Valengrad', 'Nadia Petrov', 'VG', 17, 2610, 101],
    [131775, 'Solis Dominion', 'Marcus Vance', 'SD', 16, 2410, 102],
    [134290, 'Redwater Pact', 'Liam OConnor', 'RW', 11, 1480, 104],
    [137041, 'Timberline', 'Maya Takahashi', 'TL', 20, 3260, 101],
    [139828, 'Oakridge Federation', 'Noah Alvarez', 'OR', 13, 1840, 102],
    [142516, 'Coastal Crown', 'Amara Okafor', 'CC', 25, 4390, 103],
    [145109, 'Highspire', 'Ethan Foster', 'HS', 15, 2190, 102],
    [147832, 'Greyhaven', 'Chloe Bennett', 'GH', 18, 2790, 101],
    [150441, 'Suncrest', 'Daniel Kim', 'SU', 10, 1290, 104],
    [153118, 'Riverbend', 'Grace Holloway', 'RB', 16, 2510, 101],
    [155902, 'Briarhold', 'Lucas Meyer', 'BH', 14, 2060, 102],
    [158470, 'Eastport', 'Iris Novak', 'EP', 12, 1730, 104],
  ];

  const nations: Nation[] = nationSeeds.map(
    ([gameNationId, name, leaderName, flagCode, cities, score, taxBracketId]) => ({
      id: `nat-${gameNationId}`,
      gameNationId,
      name,
      leaderName,
      allianceId: alliance.gameAllianceId,
      allianceName: alliance.name,
      flagCode,
      cities,
      score,
      membershipStatus: 'active',
      taxBracketId,
      lastSyncedAt: isoDaysAgo(0, 0),
    })
  );

  const roles = buildDefaultRoles();
  const tags = buildDefaultTags();

  const taxBrackets: TaxBracket[] = [
    {
      id: 101,
      name: 'Standard Member',
      moneyRate: 10,
      resourceRate: 10,
      memberCount: 7,
      lastSyncedAt: isoDaysAgo(0, 0),
    },
    {
      id: 102,
      name: 'Growth Program',
      moneyRate: 5,
      resourceRate: 5,
      memberCount: 7,
      lastSyncedAt: isoDaysAgo(0, 0),
    },
    {
      id: 103,
      name: 'Senior Council',
      moneyRate: 15,
      resourceRate: 12,
      memberCount: 3,
      lastSyncedAt: isoDaysAgo(0, 0),
    },
    {
      id: 104,
      name: 'Applicant / New Nation',
      moneyRate: 0,
      resourceRate: 0,
      memberCount: 3,
      lastSyncedAt: isoDaysAgo(0, 0),
    },
  ];

  const taxPolicies: TaxPolicy[] = [
    {
      id: 'taxpol-1',
      version: 1,
      name: 'Default Treasury Allocation',
      memberCreditEnabled: false,
      cashCreditPercent: 0,
      resourceCreditPercent: 0,
      effectiveAt: isoDaysAgo(90),
      updatedBy: 'David Chen',
    },
    {
      id: 'taxpol-2',
      version: 2,
      name: 'Member Tax Rebate 25% / 15%',
      memberCreditEnabled: true,
      cashCreditPercent: 25,
      resourceCreditPercent: 15,
      effectiveAt: isoDaysAgo(30),
      updatedBy: 'David Chen',
    },
  ];

  const users: User[] = [
    {
      id: 'usr-admin',
      discordId: '281940112203948032',
      discordUsername: 'davidchen.mcw',
      displayName: 'David Chen',
      avatarInitials: 'DC',
      role: 'administrator',
      nationId: 'nat-115610',
      linkStatus: 'verified',
      accountStatus: 'active',
      createdAt: isoDaysAgo(120),
      lastActiveAt: isoDaysAgo(0, 0),
    },
    {
      id: 'usr-senior',
      discordId: '310482910039481201',
      discordUsername: 'amara.okafor',
      displayName: 'Amara Okafor',
      avatarInitials: 'AO',
      role: 'senior_banker',
      nationId: 'nat-142516',
      linkStatus: 'verified',
      accountStatus: 'active',
      createdAt: isoDaysAgo(108),
      lastActiveAt: isoDaysAgo(0, 1),
    },
    {
      id: 'usr-banker',
      discordId: '419203847192038471',
      discordUsername: 'jbrooks.aster',
      displayName: 'Julian Brooks',
      avatarInitials: 'JB',
      role: 'banker',
      nationId: 'nat-109342',
      linkStatus: 'verified',
      accountStatus: 'active',
      createdAt: isoDaysAgo(95),
      lastActiveAt: isoDaysAgo(0, 2),
    },
    {
      id: 'usr-member',
      discordId: '592837461029384756',
      discordUsername: 'hannah.northvale',
      displayName: 'Hannah Mercer',
      avatarInitials: 'HM',
      role: 'member',
      nationId: 'nat-104821',
      linkStatus: 'verified',
      accountStatus: 'active',
      createdAt: isoDaysAgo(84),
      lastActiveAt: isoDaysAgo(0, 0),
    },
    {
      id: 'usr-auditor',
      discordId: '681239481029384111',
      discordUsername: 'claire.silver',
      displayName: 'Claire Donovan',
      avatarInitials: 'CD',
      role: 'auditor',
      nationId: 'nat-112904',
      linkStatus: 'verified',
      accountStatus: 'active',
      createdAt: isoDaysAgo(70),
      lastActiveAt: isoDaysAgo(0, 3),
    },
    {
      id: 'usr-unlinked',
      discordId: '771920384756102938',
      discordUsername: 'newcomer.orbis',
      displayName: 'Lucas Meyer',
      avatarInitials: 'LM',
      role: 'member',
      nationId: null,
      linkStatus: 'unlinked',
      accountStatus: 'active',
      createdAt: isoDaysAgo(2),
      lastActiveAt: isoDaysAgo(0, 4),
    },
  ];

  // Accounts: Treasury + 20 member deposit accounts
  const treasuryAccount: BankAccount = {
    id: 'acc-treasury',
    accountCode: 'MCW-TRSY-0001',
    ownerType: 'alliance',
    ownerId: alliance.id,
    ownerName: `${alliance.name} Treasury`,
    category: 'alliance_treasury',
    status: 'active',
    createdAt: isoDaysAgo(180),
  };

  const accounts: BankAccount[] = [
    treasuryAccount,
    ...nations.map((n, idx) => ({
      id: `acc-${n.id}`,
      accountCode: `MCW-DEP-${String(1001 + idx).padStart(4, '0')}`,
      ownerType: 'nation' as const,
      ownerId: n.id,
      ownerName: n.name,
      category: 'member_deposit' as const,
      status: 'active' as const,
      createdAt: isoDaysAgo(120 - idx * 2),
    })),
  ];

  const ledgerEntries: LedgerEntry[] = [];
  const transactions: BankTransaction[] = [];
  const taxRecords: TaxRecord[] = [];
  const importedSourceIds: string[] = [];

  let entrySeq = 1;
  let txSeq = 1000;

  // Opening treasury balance
  const openingTreasury: ResourceAmounts = {
    money: 195_000_000,
    coal: 18_500,
    oil: 14_200,
    uranium: 6_400,
    iron: 16_000,
    bauxite: 15_400,
    lead: 12_800,
    gasoline: 24_500,
    munitions: 22_000,
    steel: 29_500,
    aluminum: 26_200,
    food: 145_000,
  };

  for (const key of ALL_RESOURCE_KEYS) {
    ledgerEntries.push({
      id: `led-${entrySeq++}`,
      transactionRef: 'TX-OPEN-TRSY',
      accountId: treasuryAccount.id,
      resource: key,
      amount: openingTreasury[key] ?? 0,
      entryType: 'opening_balance',
      note: 'Verified opening alliance treasury reserve',
      createdAt: isoDaysAgo(90, 8),
      createdBy: 'system',
    });
  }

  // Opening member balances for first 20 nations
  nations.forEach((nation, i) => {
    const accId = `acc-${nation.id}`;
    const isHero = nation.gameNationId === 104821;
    const baseMoney = isHero
      ? 110_450_000
      : Math.round((14 + rand() * 38) * 1_000_000);

    const openAmounts: ResourceAmounts = {
      money: baseMoney,
      coal: isHero ? 1_200 : Math.round(200 + rand() * 800),
      oil: isHero ? 950 : Math.round(150 + rand() * 650),
      uranium: isHero ? 420 : Math.round(80 + rand() * 250),
      iron: isHero ? 1_100 : Math.round(200 + rand() * 700),
      bauxite: isHero ? 900 : Math.round(160 + rand() * 600),
      lead: isHero ? 850 : Math.round(140 + rand() * 550),
      gasoline: isHero ? 2_900 : Math.round(350 + rand() * 1_500),
      munitions: isHero ? 2_400 : Math.round(300 + rand() * 1_400),
      steel: isHero ? 3_200 : Math.round(400 + rand() * 1_800),
      aluminum: isHero ? 2_750 : Math.round(350 + rand() * 1_600),
      food: isHero ? 18_500 : Math.round(2_500 + rand() * 12_000),
    };

    for (const key of ALL_RESOURCE_KEYS) {
      ledgerEntries.push({
        id: `led-${entrySeq++}`,
        transactionRef: `TX-OPEN-${nation.gameNationId}`,
        accountId: accId,
        resource: key,
        amount: openAmounts[key] ?? 0,
        entryType: 'opening_balance',
        note: `Verified opening member deposit balance (${nation.name})`,
        createdAt: isoDaysAgo(90, 9 + (i % 6)),
        createdBy: 'system',
      });
    }
  });

  // Helper to push ledger + tx
  const pushTx = (tx: BankTransaction, accountMovements: Array<{ accountId: string; amounts: ResourceAmounts; entryType: LedgerEntry['entryType']; note: string }>) => {
    transactions.push(tx);
    if (tx.gameRecordId) importedSourceIds.push(tx.gameRecordId);
    for (const mov of accountMovements) {
      for (const key of ALL_RESOURCE_KEYS) {
        const amt = mov.amounts[key];
        if (!amt || amt === 0) continue;
        ledgerEntries.push({
          id: `led-${entrySeq++}`,
          transactionRef: tx.transactionRef,
          accountId: mov.accountId,
          resource: key,
          amount: roundDecimal(amt, 2),
          entryType: mov.entryType,
          note: mov.note,
          createdAt: tx.gameTimestamp,
          createdBy: 'sync-worker',
        });
      }
    }
  };

  // Generate 42 Deposits across 85 days (including guaranteed recent Northvale deposits)
  for (let i = 0; i < 42; i++) {
    const nation = i < 6 ? nations[0] : nations[Math.floor(rand() * nations.length)];
    const daysAgo = i < 6 ? i * 4 + 1 : Math.floor(rand() * 82) + 1;
    const ts = isoDaysAgo(daysAgo, Math.floor(rand() * 16));
    const amounts: ResourceAmounts = {};
    if (i === 0) {
      amounts.money = 15_000_000;
      amounts.gasoline = 1_000;
      amounts.food = 4_500;
    } else if (i % 4 === 0) {
      amounts.money = Math.round((2 + rand() * 9) * 1_000_000);
      amounts.gasoline = Math.round(400 + rand() * 1_200);
      amounts.food = Math.round(1_500 + rand() * 5_000);
    } else if (i % 3 === 0) {
      amounts.money = Math.round((1 + rand() * 8) * 1_000_000);
      amounts.steel = Math.round(300 + rand() * 900);
      amounts.aluminum = Math.round(250 + rand() * 750);
    } else {
      amounts.money = Math.round((3 + rand() * 12) * 1_000_000);
    }

    const note =
      i === 1
        ? 'Weekly safekeeping #warchest deposit'
        : i === 2
        ? 'Saving for next city #taxes ignored' // Demonstrates note does NOT convert deposit to tax!
        : 'Safekeeping deposit to alliance bank';

    const classified = classifyTransactionTags({
      category: 'deposit',
      amounts,
      originalGameNote: note,
      customTagDefs: tags,
    });

    const ref = `TX-${++txSeq}`;
    const gameId = `pnw-bank-${910000 + i}`;

    pushTx(
      {
        id: `tx-${txSeq}`,
        transactionRef: ref,
        gameRecordId: gameId,
        category: 'deposit',
        status: 'completed',
        senderType: 'nation',
        senderId: nation.id,
        senderName: nation.name,
        senderGameId: nation.gameNationId,
        receiverType: 'alliance',
        receiverId: alliance.id,
        receiverName: alliance.name,
        receiverGameId: alliance.gameAllianceId,
        amounts,
        originalGameNote: note,
        autoTags: classified.autoTags,
        customTags: classified.matchedCustomTags,
        associatedRequestId: null,
        sourceFeed: 'bankrecs',
        gameTimestamp: ts,
        importedAt: ts,
      },
      [
        {
          accountId: `acc-${nation.id}`,
          amounts,
          entryType: 'deposit',
          note: `Member deposit (${gameId})`,
        },
      ]
    );
  }

  // Generate 38 Tax Records (older 20 use Policy v1 = 0% credit, newer 18 use Policy v2 = 25% cash / 15% resource rebate)
  for (let i = 0; i < 38; i++) {
    const nation = i < 5 ? nations[0] : nations[Math.floor(rand() * 17)];
    const daysAgo = i < 18 ? Math.floor(i * 1.5) + 1 : 31 + Math.floor(rand() * 52);
    const ts = isoDaysAgo(daysAgo, 4 + (i % 10));
    const policy = daysAgo <= 30 ? taxPolicies[1] : taxPolicies[0];

    const amounts: ResourceAmounts = {
      money: Math.round((450_000 + rand() * 2_400_000)),
      food: Math.round(250 + rand() * 900),
      gasoline: i % 2 === 0 ? Math.round(80 + rand() * 280) : undefined,
      oil: i % 3 === 0 ? Math.round(120 + rand() * 350) : undefined,
      steel: i % 4 === 0 ? Math.round(90 + rand() * 240) : undefined,
    };

    const alloc = calculateTaxAllocation(amounts, policy);
    const classified = classifyTransactionTags({
      category: 'tax',
      amounts,
      originalGameNote: `Automated alliance tax collection (Bracket #${nation.taxBracketId})`,
      customTagDefs: tags,
    });

    const ref = `TX-${++txSeq}`;
    const gameId = `pnw-tax-${820000 + i}`;

    taxRecords.push({
      id: `tax-${i + 1}`,
      gameRecordRef: gameId,
      nationId: nation.id,
      gameNationId: nation.gameNationId,
      nationName: nation.name,
      allianceId: alliance.gameAllianceId,
      taxBracketId: nation.taxBracketId,
      amounts,
      memberCredited: alloc.memberCredited,
      treasuryAllocated: alloc.treasuryAllocated,
      policyVersion: policy.version,
      autoTags: classified.autoTags,
      taxTimestamp: ts,
      importedAt: ts,
    });

    const movements: Array<{ accountId: string; amounts: ResourceAmounts; entryType: LedgerEntry['entryType']; note: string }> = [
      {
        accountId: treasuryAccount.id,
        amounts: alloc.treasuryAllocated,
        entryType: 'tax_allocation',
        note: `Tax treasury share (Policy v${policy.version})`,
      },
    ];
    if (Object.keys(alloc.memberCredited).length > 0) {
      movements.push({
        accountId: `acc-${nation.id}`,
        amounts: alloc.memberCredited,
        entryType: 'tax_member_credit',
        note: `Member tax rebate credit (Policy v${policy.version})`,
      });
    }

    pushTx(
      {
        id: `tx-${txSeq}`,
        transactionRef: ref,
        gameRecordId: gameId,
        category: 'tax',
        status: 'completed',
        senderType: 'nation',
        senderId: nation.id,
        senderName: nation.name,
        senderGameId: nation.gameNationId,
        receiverType: 'alliance',
        receiverId: alliance.id,
        receiverName: alliance.name,
        receiverGameId: alliance.gameAllianceId,
        amounts,
        originalGameNote: `Game tax record · Bracket #${nation.taxBracketId}`,
        autoTags: classified.autoTags,
        customTags: [],
        associatedRequestId: null,
        sourceFeed: 'taxrecs',
        policyVersion: policy.version,
        gameTimestamp: ts,
        importedAt: ts,
      },
      movements
    );
  }

  // Generate 16 Completed Withdrawals
  for (let i = 0; i < 16; i++) {
    const nation = i < 3 ? nations[0] : nations[Math.floor(rand() * 14)];
    const daysAgo = Math.floor(rand() * 75) + 2;
    const ts = isoDaysAgo(daysAgo, 10);
    const amounts: ResourceAmounts =
      i === 0
        ? { money: 5_000_000, gasoline: 300 }
        : {
            money: Math.round((1 + rand() * 4.5) * 1_000_000),
            gasoline: i % 2 === 0 ? Math.round(150 + rand() * 500) : undefined,
            munitions: i % 3 === 0 ? Math.round(120 + rand() * 350) : undefined,
          };

    const note = i % 3 === 0 ? 'Approved member withdrawal · infra rebuild' : 'Approved member withdrawal';
    const classified = classifyTransactionTags({
      category: 'withdrawal',
      amounts,
      originalGameNote: note,
      customTagDefs: tags,
    });
    const ref = `TX-${++txSeq}`;
    const gameId = `pnw-bank-${930000 + i}`;

    const negAmounts: ResourceAmounts = {};
    for (const k of ALL_RESOURCE_KEYS) {
      if (amounts[k]) negAmounts[k] = -(amounts[k] as number);
    }

    pushTx(
      {
        id: `tx-${txSeq}`,
        transactionRef: ref,
        gameRecordId: gameId,
        category: 'withdrawal',
        status: 'completed',
        senderType: 'alliance',
        senderId: alliance.id,
        senderName: alliance.name,
        senderGameId: alliance.gameAllianceId,
        receiverType: 'nation',
        receiverId: nation.id,
        receiverName: nation.name,
        receiverGameId: nation.gameNationId,
        amounts,
        originalGameNote: note,
        autoTags: classified.autoTags,
        customTags: classified.matchedCustomTags,
        associatedRequestId: null,
        sourceFeed: 'bankrecs',
        gameTimestamp: ts,
        importedAt: ts,
      },
      [
        {
          accountId: `acc-${nation.id}`,
          amounts: negAmounts,
          entryType: 'withdrawal',
          note: `Confirmed withdrawal (${gameId})`,
        },
      ]
    );
  }

  // Generate 7 Grants, 5 Loans, 4 Repayments, 3 Alliance Transfers, 2 Adjustments, 2 Failed, 2 Unclassified
  for (let i = 0; i < 7; i++) {
    const nation = nations[(i * 2 + 3) % nations.length];
    const ts = isoDaysAgo(6 + i * 9, 14);
    const amounts: ResourceAmounts = {
      money: i % 2 === 0 ? 12_000_000 : 8_000_000,
      steel: i % 2 === 0 ? 400 : undefined,
      aluminum: i % 2 === 0 ? 350 : undefined,
    };
    const note = i % 2 === 0 ? 'Approved city grant #city-grant' : 'New nation onboarding recruit stipend';
    const classified = classifyTransactionTags({ category: 'grant', amounts, originalGameNote: note, customTagDefs: tags });
    const neg: ResourceAmounts = {};
    for (const k of ALL_RESOURCE_KEYS) if (amounts[k]) neg[k] = -(amounts[k] as number);
    const ref = `TX-${++txSeq}`;
    pushTx(
      {
        id: `tx-${txSeq}`,
        transactionRef: ref,
        gameRecordId: `pnw-bank-${940000 + i}`,
        category: 'grant',
        status: 'completed',
        senderType: 'alliance',
        senderId: alliance.id,
        senderName: alliance.name,
        senderGameId: alliance.gameAllianceId,
        receiverType: 'nation',
        receiverId: nation.id,
        receiverName: nation.name,
        receiverGameId: nation.gameNationId,
        amounts,
        originalGameNote: note,
        autoTags: classified.autoTags,
        customTags: classified.matchedCustomTags,
        associatedRequestId: null,
        sourceFeed: 'platform',
        gameTimestamp: ts,
        importedAt: ts,
      },
      [{ accountId: treasuryAccount.id, amounts: neg, entryType: 'grant', note }]
    );
  }

  for (let i = 0; i < 4; i++) {
    const nation = nations[(i + 5) % nations.length];
    const ts = isoDaysAgo(14 + i * 15, 11);
    const amounts: ResourceAmounts = { money: 15_000_000 };
    const note = 'Approved 0% economic loan disbursement';
    const classified = classifyTransactionTags({ category: 'loan', amounts, originalGameNote: note, customTagDefs: tags });
    const ref = `TX-${++txSeq}`;
    pushTx(
      {
        id: `tx-${txSeq}`,
        transactionRef: ref,
        gameRecordId: `pnw-bank-${950000 + i}`,
        category: 'loan',
        status: 'completed',
        senderType: 'alliance',
        senderId: alliance.id,
        senderName: alliance.name,
        senderGameId: alliance.gameAllianceId,
        receiverType: 'nation',
        receiverId: nation.id,
        receiverName: nation.name,
        receiverGameId: nation.gameNationId,
        amounts,
        originalGameNote: note,
        autoTags: classified.autoTags,
        customTags: ['member-support'],
        associatedRequestId: null,
        sourceFeed: 'platform',
        gameTimestamp: ts,
        importedAt: ts,
      },
      [{ accountId: treasuryAccount.id, amounts: { money: -15_000_000 }, entryType: 'loan_disbursement', note }]
    );
  }

  // Repayments
  for (let i = 0; i < 3; i++) {
    const nation = nations[(i + 5) % nations.length];
    const ts = isoDaysAgo(5 + i * 8, 16);
    const amounts: ResourceAmounts = { money: 5_000_000 };
    const note = `Loan installment repayment (${nation.name})`;
    const classified = classifyTransactionTags({ category: 'repayment', amounts, originalGameNote: note, customTagDefs: tags });
    const ref = `TX-${++txSeq}`;
    pushTx(
      {
        id: `tx-${txSeq}`,
        transactionRef: ref,
        gameRecordId: `pnw-bank-${960000 + i}`,
        category: 'repayment',
        status: 'completed',
        senderType: 'nation',
        senderId: nation.id,
        senderName: nation.name,
        senderGameId: nation.gameNationId,
        receiverType: 'alliance',
        receiverId: alliance.id,
        receiverName: alliance.name,
        receiverGameId: alliance.gameAllianceId,
        amounts,
        originalGameNote: note,
        autoTags: classified.autoTags,
        customTags: [],
        associatedRequestId: null,
        sourceFeed: 'bankrecs',
        gameTimestamp: ts,
        importedAt: ts,
      },
      [{ accountId: treasuryAccount.id, amounts, entryType: 'loan_repayment', note }]
    );
  }

  // Alliance-to-alliance transfer
  pushTx(
    {
      id: `tx-${++txSeq}`,
      transactionRef: `TX-${txSeq}`,
      gameRecordId: 'pnw-bank-970001',
      category: 'alliance_transfer',
      status: 'completed',
      senderType: 'alliance',
      senderId: alliance.id,
      senderName: alliance.name,
      senderGameId: alliance.gameAllianceId,
      receiverType: 'alliance',
      receiverId: externalAlliances[0].id,
      receiverName: externalAlliances[0].name,
      receiverGameId: externalAlliances[0].gameAllianceId,
      amounts: { money: 20_000_000, gasoline: 1_500 },
      originalGameNote: 'Treaty resource settlement Q4',
      autoTags: ['alliance-transfer', 'cash', 'gasoline'],
      customTags: ['reserve'],
      associatedRequestId: null,
      sourceFeed: 'platform',
      gameTimestamp: isoDaysAgo(12, 9),
      importedAt: isoDaysAgo(12, 9),
    },
    [
      {
        accountId: treasuryAccount.id,
        amounts: { money: -20_000_000, gasoline: -1_500 },
        entryType: 'transfer',
        note: 'Inter-alliance treaty settlement',
      },
    ]
  );

  // Two Failed / Cancelled transfer records (no ledger movement)
  transactions.push({
    id: `tx-${++txSeq}`,
    transactionRef: `TX-${txSeq}`,
    gameRecordId: null,
    category: 'withdrawal',
    status: 'failed',
    senderType: 'alliance',
    senderId: alliance.id,
    senderName: alliance.name,
    senderGameId: alliance.gameAllianceId,
    receiverType: 'nation',
    receiverId: nations[2].id,
    receiverName: nations[2].name,
    receiverGameId: nations[2].gameNationId,
    amounts: { gasoline: 4_200 },
    originalGameNote: 'Insufficient game-side bank API key permission during retry window',
    autoTags: ['withdrawals', 'gasoline'],
    customTags: [],
    associatedRequestId: null,
    sourceFeed: 'platform',
    gameTimestamp: isoDaysAgo(4, 15),
    importedAt: isoDaysAgo(4, 15),
  });

  // Two Unclassified review items (intentionally no member credit yet)
  transactions.push(
    {
      id: `tx-${++txSeq}`,
      transactionRef: `TX-${txSeq}`,
      gameRecordId: 'pnw-bank-988112',
      category: 'unclassified',
      status: 'needs_review',
      senderType: 'nation',
      senderId: 'external-909112',
      senderName: 'Port Vespera (External)',
      senderGameId: 909112,
      receiverType: 'alliance',
      receiverId: alliance.id,
      receiverName: alliance.name,
      receiverGameId: alliance.gameAllianceId,
      amounts: { money: 2_000_000, food: 1_200 },
      originalGameNote: 'Settlement batch #14',
      autoTags: ['unclassified', 'cash', 'food'],
      customTags: [],
      associatedRequestId: null,
      sourceFeed: 'bankrecs',
      unassigned: true,
      gameTimestamp: isoDaysAgo(2, 6),
      importedAt: isoDaysAgo(2, 6),
    },
    {
      id: `tx-${++txSeq}`,
      transactionRef: `TX-${txSeq}`,
      gameRecordId: 'pnw-bank-988219',
      category: 'unclassified',
      status: 'needs_review',
      senderType: 'nation',
      senderId: nations[18].id,
      senderName: nations[18].name,
      senderGameId: nations[18].gameNationId,
      receiverType: 'alliance',
      receiverId: alliance.id,
      receiverName: alliance.name,
      receiverGameId: alliance.gameAllianceId,
      amounts: { steel: 650 },
      originalGameNote: 'Sending per Discord',
      autoTags: ['unclassified', 'steel'],
      customTags: [],
      associatedRequestId: null,
      sourceFeed: 'bankrecs',
      unassigned: false,
      gameTimestamp: isoDaysAgo(1, 3),
      importedAt: isoDaysAgo(1, 3),
    }
  );
  importedSourceIds.push('pnw-bank-988112', 'pnw-bank-988219');

  // Sort newest first
  transactions.sort((a, b) => b.gameTimestamp.localeCompare(a.gameTimestamp));
  taxRecords.sort((a, b) => b.taxTimestamp.localeCompare(a.taxTimestamp));

  // Pending / Approved Transfer Requests (which reserve funds automatically in computeAccountBalances!)
  const transferRequests: TransferRequest[] = [
    {
      id: 'req-1001',
      requestRef: 'REQ-1001',
      idempotencyKey: 'idem-seed-1001',
      transferType: 'member_withdrawal',
      requesterId: 'usr-member',
      requesterName: 'Hannah Mercer',
      requesterNationId: nations[0].id,
      recipientType: 'nation',
      recipientId: nations[0].id,
      recipientGameId: nations[0].gameNationId,
      recipientName: nations[0].name,
      fundingAccountId: `acc-${nations[0].id}`,
      fundingAccountLabel: `${nations[0].name} Deposit Account`,
      amounts: { money: 5_000_000, gasoline: 400 },
      reason: 'Military upkeep replenishment before alliance exercise',
      gameNote: 'REQ-1001 approved withdrawal',
      tags: ['withdrawals', 'cash', 'gasoline'],
      status: 'pending_approval',
      requiredApprovals: 1,
      approvals: [],
      gameRecordRef: null,
      sourceChannel: 'website',
      createdAt: isoDaysAgo(0, 5),
      updatedAt: isoDaysAgo(0, 5),
      completedAt: null,
    },
    {
      id: 'req-1002',
      requestRef: 'REQ-1002',
      idempotencyKey: 'idem-seed-1002',
      transferType: 'grant_payment',
      requesterId: 'usr-banker',
      requesterName: 'Julian Brooks',
      requesterNationId: nations[1].id,
      recipientType: 'nation',
      recipientId: nations[16].id,
      recipientGameId: nations[16].gameNationId,
      recipientName: nations[16].name,
      fundingAccountId: treasuryAccount.id,
      fundingAccountLabel: `${alliance.name} Treasury`,
      amounts: { money: 18_000_000, steel: 500 },
      reason: 'City 11 expansion grant payout',
      gameNote: 'REQ-1002 #city-grant',
      tags: ['grants', 'transfers', 'cash', 'steel', 'city-grant'],
      status: 'approved',
      requiredApprovals: 1,
      approvals: [
        {
          id: 'appr-seed-1',
          requestId: 'req-1002',
          reviewerId: 'usr-senior',
          reviewerName: 'Amara Okafor',
          reviewerRole: 'senior_banker',
          decision: 'approved',
          reason: 'City slot verified in alliance tracker.',
          timestamp: isoDaysAgo(0, 3),
        },
      ],
      gameRecordRef: null,
      sourceChannel: 'discord',
      createdAt: isoDaysAgo(0, 7),
      updatedAt: isoDaysAgo(0, 3),
      completedAt: null,
    },
    {
      id: 'req-1003',
      requestRef: 'REQ-1003',
      idempotencyKey: 'idem-seed-1003',
      transferType: 'alliance_transfer',
      requesterId: 'usr-admin',
      requesterName: 'David Chen',
      requesterNationId: nations[3].id,
      recipientType: 'alliance',
      recipientId: externalAlliances[1].id,
      recipientGameId: externalAlliances[1].gameAllianceId,
      recipientName: externalAlliances[1].name,
      fundingAccountId: treasuryAccount.id,
      fundingAccountLabel: `${alliance.name} Treasury`,
      amounts: { money: 60_000_000, munitions: 2_000 },
      reason: 'Joint defense stockpile commitment (requires 2 approvals)',
      gameNote: 'REQ-1003 treaty reserve',
      tags: ['alliance-transfer', 'transfers', 'cash', 'munitions', 'reserve'],
      status: 'pending_approval',
      requiredApprovals: 2,
      approvals: [
        {
          id: 'appr-seed-2',
          requestId: 'req-1003',
          reviewerId: 'usr-admin',
          reviewerName: 'David Chen',
          reviewerRole: 'administrator',
          decision: 'approved',
          reason: 'First council sign-off complete.',
          timestamp: isoDaysAgo(0, 2),
        },
      ],
      gameRecordRef: null,
      sourceChannel: 'website',
      createdAt: isoDaysAgo(0, 8),
      updatedAt: isoDaysAgo(0, 2),
      completedAt: null,
    },
  ];

  // Calculate exact ledger totals so confirmed holdings reconcile cleanly EXCEPT +$2,000,000 / +1,200 food from unclassified item!
  const confirmedBankHoldings = createZeroBalances();
  for (const e of ledgerEntries) {
    confirmedBankHoldings[e.resource] = addExact(confirmedBankHoldings[e.resource], e.amount, 2);
  }
  // Reflect the unclassified external arrival inside actual game bank holdings
  confirmedBankHoldings.money = addExact(confirmedBankHoldings.money, 2_000_000, 2);
  confirmedBankHoldings.food = addExact(confirmedBankHoldings.food, 1_200, 2);
  confirmedBankHoldings.steel = addExact(confirmedBankHoldings.steel, 650, 2);

  const reconciliationItems: ReconciliationItem[] = [
    {
      id: 'recon-1',
      resource: 'money',
      difference: 2_000_000,
      confirmedHoldings: confirmedBankHoldings.money,
      memberAllocations: 0,
      treasuryAllocation: 0,
      reservedAmount: 0,
      sourceReference: 'pnw-bank-988112',
      possibleReason: 'Unassigned external deposit from Port Vespera (#909112) awaiting review',
      status: 'unresolved',
      createdAt: isoDaysAgo(2, 6),
    },
    {
      id: 'recon-2',
      resource: 'food',
      difference: 1_200,
      confirmedHoldings: confirmedBankHoldings.food,
      memberAllocations: 0,
      treasuryAllocation: 0,
      reservedAmount: 0,
      sourceReference: 'pnw-bank-988112',
      possibleReason: 'Included in unclassified settlement batch #14',
      status: 'unresolved',
      createdAt: isoDaysAgo(2, 6),
    },
    {
      id: 'recon-3',
      resource: 'steel',
      difference: 650,
      confirmedHoldings: confirmedBankHoldings.steel,
      memberAllocations: 0,
      treasuryAllocation: 0,
      reservedAmount: 0,
      sourceReference: 'pnw-bank-988219',
      possibleReason: 'Unclassified transfer from Briarhold ("Sending per Discord")',
      status: 'unresolved',
      createdAt: isoDaysAgo(1, 3),
    },
  ];

  const grantPrograms: GrantProgram[] = [
    {
      id: 'grant-city',
      name: 'City Expansion Grant',
      description: 'Supports members expanding between cities 10 and 20 with partial cash and steel funding.',
      eligibleCriteria: 'Verified members with 30+ days tenure and < 20 cities.',
      cashLimit: 25_000_000,
      resourceLimits: { steel: 600, aluminum: 400 },
      budgetCash: 250_000_000,
      spentCash: 92_000_000,
      requiresSecondApproval: false,
      status: 'active',
      startDate: '2026-10-01',
      endDate: '2027-03-31',
    },
    {
      id: 'grant-recruit',
      name: 'Applicant Onboarding Stipend',
      description: 'Startup resources for newly verified nations finishing academy orientation.',
      eligibleCriteria: 'Applicants in bracket #104 completing nation link verification.',
      cashLimit: 8_000_000,
      resourceLimits: { food: 3_000, gasoline: 250 },
      budgetCash: 80_000_000,
      spentCash: 32_000_000,
      requiresSecondApproval: false,
      status: 'active',
      startDate: '2026-09-01',
      endDate: '2027-08-31',
    },
    {
      id: 'grant-infra',
      name: 'Post-Conflict Infrastructure Rebuild',
      description: 'Emergency recovery grants distributed after defensive engagements.',
      eligibleCriteria: 'Requires Senior Banker sign-off and battle report reference.',
      cashLimit: 50_000_000,
      resourceLimits: { steel: 1_200, munitions: 800, gasoline: 800 },
      budgetCash: 180_000_000,
      spentCash: 44_000_000,
      requiresSecondApproval: true,
      status: 'active',
      startDate: '2026-10-15',
      endDate: '2027-04-15',
    },
  ];

  const loans: LoanRecord[] = [
    {
      id: 'loan-1',
      loanRef: 'LN-2026-014',
      borrowerNationId: nations[5].id,
      borrowerName: nations[5].name,
      principalCash: 15_000_000,
      resourceAmounts: {},
      interestRatePercent: 0,
      repaidCash: 5_000_000,
      dueDate: '2027-02-15',
      status: 'partially_repaid',
      createdAt: isoDaysAgo(29),
    },
    {
      id: 'loan-2',
      loanRef: 'LN-2026-015',
      borrowerNationId: nations[6].id,
      borrowerName: nations[6].name,
      principalCash: 15_000_000,
      resourceAmounts: {},
      interestRatePercent: 0,
      repaidCash: 0,
      dueDate: '2027-01-20',
      status: 'active',
      createdAt: isoDaysAgo(22),
    },
    {
      id: 'loan-3',
      loanRef: 'LN-2026-011',
      borrowerNationId: nations[8].id,
      borrowerName: nations[8].name,
      principalCash: 12_000_000,
      resourceAmounts: {},
      interestRatePercent: 0,
      repaidCash: 0,
      dueDate: '2026-12-18',
      status: 'overdue',
      createdAt: isoDaysAgo(58),
    },
    {
      id: 'loan-4',
      loanRef: 'LN-2026-009',
      borrowerNationId: nations[7].id,
      borrowerName: nations[7].name,
      principalCash: 10_000_000,
      resourceAmounts: {},
      interestRatePercent: 0,
      repaidCash: 10_000_000,
      dueDate: '2026-12-01',
      status: 'repaid',
      createdAt: isoDaysAgo(70),
    },
  ];

  // Build 90 daily balance snapshots for smooth realistic charts
  const historySnapshots: BalanceSnapshot[] = [];
  let runningMoney = 92_000_000;
  let runningTreasury = 148_000_000;
  let runningGas = 2_100;
  let runningFood = 14_200;
  let runningSteel = 2_450;
  let runningAlum = 2_100;
  let runningMuni = 1_900;
  let runningUra = 310;

  for (let d = 89; d >= 0; d--) {
    const dt = new Date(isoDaysAgo(d, 0));
    const depositsFlow = Math.round((4 + rand() * 14) * 1_000_000);
    const taxesFlow = Math.round((2 + rand() * 6.5) * 1_000_000);
    const withdrawalsFlow = Math.round((1 + rand() * 8) * 1_000_000);

    runningMoney = Math.max(85_000_000, runningMoney + (rand() - 0.42) * 3_800_000);
    runningTreasury = Math.max(135_000_000, runningTreasury + (taxesFlow - withdrawalsFlow * 0.45) * 0.35);
    runningGas = Math.max(1_400, runningGas + (rand() - 0.44) * 140);
    runningFood = Math.max(10_000, runningFood + (rand() - 0.43) * 620);
    runningSteel = Math.max(1_600, runningSteel + (rand() - 0.45) * 120);
    runningAlum = Math.max(1_500, runningAlum + (rand() - 0.45) * 95);
    runningMuni = Math.max(1_200, runningMuni + (rand() - 0.46) * 105);
    runningUra = Math.max(220, runningUra + (rand() - 0.44) * 18);

    historySnapshots.push({
      date: dt.toISOString().slice(0, 10),
      label: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      money: Math.round(d === 0 ? 125_450_000 : runningMoney),
      treasuryMoney: Math.round(d === 0 ? 214_500_000 : runningTreasury),
      gasoline: Math.round(runningGas),
      food: Math.round(runningFood),
      steel: Math.round(runningSteel),
      aluminum: Math.round(runningAlum),
      munitions: Math.round(runningMuni),
      uranium: Math.round(runningUra),
      depositsFlow,
      taxesFlow,
      withdrawalsFlow,
    });
  }

  const syncJobs: SyncJob[] = [
    {
      id: 'sync-105',
      jobType: 'bankrecs',
      status: 'completed',
      startedAt: isoDaysAgo(0, 0),
      finishedAt: isoDaysAgo(0, 0),
      importedCount: 3,
      skippedDuplicates: 14,
      needsReviewCount: 2,
      note: 'Demo synchronization completed cleanly.',
    },
    {
      id: 'sync-104',
      jobType: 'taxrecs',
      status: 'completed',
      startedAt: isoDaysAgo(0, 1),
      finishedAt: isoDaysAgo(0, 1),
      importedCount: 5,
      skippedDuplicates: 22,
      needsReviewCount: 0,
      note: 'Imported tax records under Policy v2 (25% / 15% member credit).',
    },
    {
      id: 'sync-103',
      jobType: 'members',
      status: 'completed',
      startedAt: isoDaysAgo(0, 2),
      finishedAt: isoDaysAgo(0, 2),
      importedCount: 0,
      skippedDuplicates: 20,
      needsReviewCount: 0,
      note: 'All 20 Meridian Commonwealth nations verified active.',
    },
    {
      id: 'sync-102',
      jobType: 'prices',
      status: 'completed',
      startedAt: isoDaysAgo(0, 3),
      finishedAt: isoDaysAgo(0, 3),
      importedCount: 11,
      skippedDuplicates: 0,
      needsReviewCount: 0,
      note: 'Updated reference market prices (labeled as estimates).',
    },
  ];

  const activityLog: ActivityEvent[] = [
    {
      id: 'act-1',
      actorId: 'usr-senior',
      actorName: 'Amara Okafor',
      actorRole: 'senior_banker',
      action: 'transfer.approved',
      entityType: 'transfer_request',
      entityId: 'REQ-1002',
      reason: 'City slot verified in alliance tracker.',
      previousValue: 'pending_approval',
      newValue: 'approved',
      timestamp: isoDaysAgo(0, 3),
    },
    {
      id: 'act-2',
      actorId: 'usr-admin',
      actorName: 'David Chen',
      actorRole: 'administrator',
      action: 'tax_policy.updated',
      entityType: 'tax_policy',
      entityId: 'v2',
      reason: 'Enabled Member Tax Rebate (25% cash / 15% resources) for future imports.',
      previousValue: '0% / 0%',
      newValue: '25% / 15%',
      timestamp: isoDaysAgo(30),
    },
    {
      id: 'act-3',
      actorId: 'usr-admin',
      actorName: 'David Chen',
      actorRole: 'administrator',
      action: 'transfer.approved',
      entityType: 'transfer_request',
      entityId: 'REQ-1003',
      reason: 'First council sign-off complete.',
      previousValue: 'pending_approval',
      newValue: 'pending_approval (1/2)',
      timestamp: isoDaysAgo(0, 2),
    },
    {
      id: 'act-4',
      actorId: 'system',
      actorName: 'Sync Worker',
      actorRole: 'system',
      action: 'reconciliation.flagged',
      entityType: 'reconciliation',
      entityId: 'pnw-bank-988112',
      reason: 'External deposit could not be matched to a verified member account.',
      timestamp: isoDaysAgo(2, 6),
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'notif-1',
      userId: 'usr-member',
      type: 'deposit',
      title: 'Deposit received',
      message: 'Your deposit of $15,000,000, 1,000 Gasoline, and 4,500 Food has been credited (#deposits).',
      relatedId: transactions.find((t) => t.category === 'deposit')?.transactionRef,
      read: false,
      createdAt: isoDaysAgo(1, 2),
    },
    {
      id: 'notif-2',
      userId: 'usr-member',
      type: 'withdrawal_requested',
      title: 'Withdrawal request submitted',
      message: 'REQ-1001 ($5,000,000, 400 Gasoline) is pending banker approval.',
      relatedId: 'REQ-1001',
      read: false,
      createdAt: isoDaysAgo(0, 5),
    },
    {
      id: 'notif-3',
      userId: 'usr-admin',
      type: 'reconciliation',
      title: 'Reconciliation discrepancy flagged',
      message: '3 unresolved items ($2,000,000 cash, 1,200 food, 650 steel) require review.',
      read: false,
      createdAt: isoDaysAgo(2, 6),
    },
    {
      id: 'notif-4',
      userId: 'usr-banker',
      type: 'withdrawal_requested',
      title: 'Transfer queue updated',
      message: 'REQ-1001 is waiting for banker review in Transfer Queue.',
      relatedId: 'REQ-1001',
      read: false,
      createdAt: isoDaysAgo(0, 5),
    },
  ];

  return {
    branding: {
      bankName: 'Orbis Bank',
      abbreviation: 'ORB',
      logoText: 'OB',
      allianceName: alliance.name,
      allianceId: alliance.gameAllianceId,
      allianceFlagColorPrimary: '#10243A',
      allianceFlagColorSecondary: '#087F5B',
      primaryColor: '#10243A',
      secondaryColor: '#087F5B',
      defaultTheme: 'light',
      discordGuildName: 'Meridian Commonwealth HQ',
      discordGuildId: '984210394812039481',
      landingHeadline: 'Your alliance banking, organized.',
      showAllianceFlag: true,
    },
    policies: {
      demoMode: true,
      departurePolicy: 'freeze_for_review',
      standardApprovalThresholdCash: 10_000_000,
      secondApprovalThresholdCash: 50_000_000,
      secondApprovalThresholds: {
        gasoline: 5_000,
        steel: 4_000,
        uranium: 1_500,
        munitions: 5_000,
      },
      minWithdrawalCash: 100_000,
      maxWithdrawalCash: 150_000_000,
      reconciliationIntervalMinutes: 60,
      taxSyncEnabled: true,
      taxSyncIntervalMinutes: 5,
      taxReportingTimezone: 'UTC',
      grantsEnabled: true,
      loansEnabled: true,
      autoTransfersEnabled: false,
      historyGapWarning: null,
    },
    discordConfig: {
      botDisplayName: 'Orbis Bank',
      embedColor: '#087F5B',
      websiteUrl: 'https://orbis-bank.local',
      channels: {
        activity: '#bank-activity',
        deposits: '#bank-deposits',
        taxes: '#bank-taxes',
        transferRequests: '#transfer-requests',
        transferResults: '#transfer-results',
        administration: '#bank-admin',
      },
      events: {
        newDeposit: true,
        taxImported: false,
        withdrawalRequested: true,
        transferApproved: true,
        transferCompleted: true,
        transferFailed: true,
        reconciliationDiscrepancy: true,
        memberLinked: true,
      },
      dailySummaryEnabled: true,
      dailySummaryTimeUtc: '00:00',
      commandsEnabled: {
        balance: true,
        deposit: true,
        deposits: true,
        taxes: true,
        transfer: true,
        withdraw: true,
        requests: true,
        approve: true,
        reject: true,
        transactions: true,
        resources: true,
        bank: true,
        tags: true,
        nation: true,
        link: true,
        help: true,
        status: true,
        report: true,
        sync: true,
      },
    },
    alliance,
    externalAlliances,
    nations,
    users,
    roles,
    accounts,
    confirmedBankHoldings,
    ledgerEntries,
    transactions,
    taxBrackets,
    taxPolicies,
    taxRecords,
    transferRequests,
    tags,
    reconciliationItems,
    grantPrograms,
    loans,
    activityLog,
    syncJobs,
    marketPrices: {
      prices: {
        money: 1,
        coal: 2_850,
        oil: 3_120,
        uranium: 5_840,
        iron: 2_690,
        bauxite: 2_740,
        lead: 2_510,
        gasoline: 4_180,
        munitions: 3_420,
        steel: 4_890,
        aluminum: 3_210,
        food: 132,
      },
      source: 'demo_reference',
      updatedAt: isoDaysAgo(0, 3),
      stale: false,
    },
    notifications,
    historySnapshots,
    importedSourceIds,
    lastFullSyncAt: isoDaysAgo(0, 0),
    syncCounter: 0,
  };
}
