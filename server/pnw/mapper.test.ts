import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasNullBankFields,
  hasVisibleNationResources,
  mapPnwBankRec,
  mapPnwNation,
  mapPnwTaxBrackets,
  mapPnwTaxRec,
  mapAveragePnwTradePrices,
  mapPnwTradePrices,
  parseAllResourceHoldings,
  parseResourceValue,
} from './mapper';
import { createEmptyLiveStore } from '../../shared/emptyStore';
import type { Nation } from '../../shared/types';

test('parseResourceValue sanitizes null, undefined, NaN, and masked -1 values', () => {
  assert.equal(parseResourceValue(null), 0);
  assert.equal(parseResourceValue(undefined), 0);
  assert.equal(parseResourceValue(-1), 0);
  assert.equal(parseResourceValue('-1'), 0);
  assert.equal(parseResourceValue('not-a-number'), 0);
  assert.equal(parseResourceValue('123456.789'), 123456.79);
  assert.equal(parseResourceValue(500), 500);
});

test('hasNullBankFields detects missing view_bank permission accurately', () => {
  assert.equal(hasNullBankFields(null), true);
  assert.equal(hasNullBankFields({ id: 100, money: null, bankrecs: null }), true);
  assert.equal(hasNullBankFields({ id: 100, money: 5000, bankrecs: null }), true);
  assert.equal(hasNullBankFields({ id: 100, money: 0, bankrecs: [] }), false);
});

test('hasVisibleNationResources detects masked -1 and null nation holdings', () => {
  assert.equal(hasVisibleNationResources({ id: 1, money: null }), false);
  assert.equal(hasVisibleNationResources({ id: 1, money: -1 }), false);
  assert.equal(hasVisibleNationResources({ id: 1, money: 0 }), true);
  assert.equal(hasVisibleNationResources({ id: 1, money: 250000 }), true);
});

test('parseAllResourceHoldings captures all 12 official Politics & War resource fields', () => {
  const holdings = parseAllResourceHoldings({
    money: 1500000.25,
    coal: 100,
    oil: 200,
    uranium: 50,
    iron: 300,
    bauxite: 400,
    lead: 150,
    gasoline: 600,
    munitions: 700,
    steel: 800,
    aluminum: 900,
    food: 12000,
  });
  assert.equal(holdings.money, 1500000.25);
  assert.equal(holdings.coal, 100);
  assert.equal(holdings.munitions, 700);
  assert.equal(holdings.food, 12000);
  assert.equal(Object.keys(holdings).length, 12);
});

test('mapPnwBankRec classifies deposits, withdrawals, alliance transfers, and blocks #taxes spoofing', () => {
  const store = createEmptyLiveStore();
  const member: Nation = mapPnwNation({
    id: 5001,
    nation_name: 'Avalon',
    leader_name: 'Leader A',
    alliance_id: 900,
    num_cities: 20,
    score: 2400.5,
  });
  const nationsByGameId = new Map<number, Nation>([[5001, member]]);

  // Inbound deposit from member attempting to spoof #taxes in note
  const deposit = mapPnwBankRec({
    rec: {
      id: 77,
      date: '2026-12-27T10:00:00Z',
      sid: 5001,
      stype: 1,
      rid: 900,
      rtype: 2,
      note: 'totally #taxes payment',
      money: 2000000,
      gasoline: 50,
    },
    allianceGameId: 900,
    allianceName: 'Test Alliance',
    nationsByGameId,
    customTags: store.tags,
  });
  assert.ok(deposit);
  assert.equal(deposit.category, 'deposit');
  assert.equal(deposit.unassigned, false);
  assert.ok(deposit.autoTags.includes('deposits'));
  assert.ok(deposit.autoTags.includes('cash'));
  assert.ok(deposit.autoTags.includes('gasoline'));
  assert.ok(!deposit.autoTags.includes('taxes'));

  // Outbound withdrawal to member
  const withdrawal = mapPnwBankRec({
    rec: {
      id: 78,
      date: '2026-12-27T11:00:00Z',
      sid: 900,
      stype: 2,
      rid: 5001,
      rtype: 1,
      note: 'Approved payout',
      money: 500000,
    },
    allianceGameId: 900,
    allianceName: 'Test Alliance',
    nationsByGameId,
    customTags: store.tags,
  });
  assert.ok(withdrawal);
  assert.equal(withdrawal.category, 'withdrawal');
  assert.ok(withdrawal.autoTags.includes('withdrawals'));

  // Alliance-to-alliance transfer
  const allyTx = mapPnwBankRec({
    rec: {
      id: 79,
      date: '2026-12-27T12:00:00Z',
      sid: 900,
      stype: 2,
      rid: 901,
      rtype: 2,
      note: 'Treaty payment',
      steel: 1000,
    },
    allianceGameId: 900,
    allianceName: 'Test Alliance',
    nationsByGameId,
    customTags: store.tags,
  });
  assert.ok(allyTx);
  assert.equal(allyTx.category, 'alliance_transfer');
  assert.ok(allyTx.autoTags.includes('alliance-transfer'));
});

test('mapPnwTaxRec splits taxes accurately according to active policy', () => {
  const store = createEmptyLiveStore();
  const member = mapPnwNation({ id: 5001, nation_name: 'Avalon', alliance_id: 900, tax_id: 12 });
  const nationsByGameId = new Map<number, Nation>([[5001, member]]);
  const policy = {
    id: 'pol-1',
    version: 2,
    name: '25% Cash Rebate',
    memberCreditEnabled: true,
    cashCreditPercent: 25,
    resourceCreditPercent: 0,
    effectiveAt: '2026-12-01T00:00:00Z',
    updatedBy: 'Admin',
  };

  const mapped = mapPnwTaxRec({
    rec: {
      id: 88,
      date: '2026-12-27T13:00:00Z',
      sender_id: 5001,
      receiver_id: 900,
      tax_id: 12,
      money: 1000,
      food: 500,
    },
    allianceGameId: 900,
    allianceName: 'Test Alliance',
    nationsByGameId,
    policy,
    customTags: store.tags,
  });

  assert.ok(mapped);
  assert.equal(mapped.taxRecord.memberCredited.money, undefined);
  assert.equal(mapped.taxRecord.treasuryAllocated.money, 1000);
  assert.equal(mapped.taxRecord.treasuryAllocated.food, 500);
  assert.equal(mapped.transaction.category, 'tax');
  assert.ok(mapped.transaction.autoTags.includes('taxes'));
});

test('mapPnwTaxBrackets and mapPnwTradePrices return live data without fake defaults', () => {
  const nations = [
    mapPnwNation({ id: 1, nation_name: 'A', alliance_id: 9, tax_id: 5 }),
    mapPnwNation({ id: 2, nation_name: 'B', alliance_id: 9, tax_id: 5 }),
  ];
  const brackets = mapPnwTaxBrackets(
    [{ id: 5, bracket_name: 'Standard', tax_rate: 10, resource_tax_rate: 5 }],
    nations
  );
  assert.equal(brackets.length, 1);
  assert.equal(brackets[0].memberCount, 2);

  const prices = mapPnwTradePrices({
    date: '2026-12-27',
    coal: 2100,
    oil: 2300,
    food: 120,
    steel: 3200,
  });
  assert.equal(prices.source, 'pnw_live');
  assert.equal(prices.prices.money, 1);
  assert.equal(prices.prices.steel, 3200);
  assert.equal(prices.stale, false);

  const emptyPrices = mapPnwTradePrices(null);
  assert.equal(emptyPrices.source, 'unconfigured');
  assert.equal(emptyPrices.stale, true);

  const avgPrices = mapAveragePnwTradePrices(
    [
      { date: '2026-12-27', coal: 2000, steel: 3000, food: 100 },
      { date: '2026-12-26', coal: 2400, steel: 3600, food: 0 },
      { date: '2026-12-25', coal: 2200, steel: 3300, food: 150 },
    ],
    '2026-12-28T12:00:00.000Z'
  );
  assert.equal(avgPrices.source, 'pnw_live');
  assert.equal(avgPrices.pricingBasis, '7d_avg');
  assert.equal(avgPrices.sampleCount, 3);
  assert.equal(avgPrices.prices.coal, 2200);
  assert.equal(avgPrices.prices.steel, 3300);
  assert.equal(avgPrices.prices.food, 125); // ignores 0 sample
  assert.equal(avgPrices.prices.money, 1);
  assert.equal(avgPrices.updatedAt, '2026-12-28T12:00:00.000Z');
});
