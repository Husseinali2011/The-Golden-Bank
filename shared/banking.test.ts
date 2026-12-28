import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTaxAllocation,
  classifyTransactionTags,
  computeAccountBalances,
  computeReconciliationRows,
  determineRequiredApprovals,
  evaluateAutoApproval,
  normalizeTagSlug,
  validateTransferFunds,
} from './banking';
import { resolveResourceAlias, roundDecimal, addExact, subtractExact } from './resources';
import { createSeedStore } from './seed';

test('resource alias resolver maps official P&W names without duplicate balances', () => {
  assert.equal(resolveResourceAlias('cash'), 'money');
  assert.equal(resolveResourceAlias('Money'), 'money');
  assert.equal(resolveResourceAlias('gas'), 'gasoline');
  assert.equal(resolveResourceAlias('aluminium'), 'aluminum');
  assert.equal(resolveResourceAlias('aluminum'), 'aluminum');
  assert.equal(resolveResourceAlias('unknown_item'), null);
});

test('exact decimal helpers prevent floating point rounding errors', () => {
  assert.equal(addExact(0.1, 0.2), 0.3);
  assert.equal(subtractExact(1000000.05, 0.05), 1000000);
  assert.equal(roundDecimal(125450000.129), 125450000.13);
});

test('automatic hashtag classifier assigns #deposits and resource tags, and prevents note spoofing of #taxes', () => {
  const result = classifyTransactionTags({
    category: 'deposit',
    amounts: { money: 10_000_000, gasoline: 1_500, food: 2_000 },
    originalGameNote: 'weekly save #TAXES #Deposits',
  });
  assert.ok(result.autoTags.includes('deposits'));
  assert.ok(result.autoTags.includes('cash'));
  assert.ok(result.autoTags.includes('gasoline'));
  assert.ok(result.autoTags.includes('food'));
  assert.equal(result.autoTags.includes('taxes'), false, 'Note #taxes must not convert deposit into game tax record');
  assert.equal(normalizeTagSlug('#City_Grant!'), 'city-grant');
});

test('tax allocation strictly keeps 100% in treasury and never credits withdrawable member deposits', () => {
  const alloc = calculateTaxAllocation(
    { money: 1_000_000, food: 500, oil: 100 },
    {
      id: 'p1',
      version: 2,
      name: 'Legacy rebate attempt',
      memberCreditEnabled: true,
      cashCreditPercent: 30,
      resourceCreditPercent: 10,
      effectiveAt: new Date().toISOString(),
      updatedBy: 'Admin',
    }
  );
  assert.equal(alloc.memberCredited.money, undefined);
  assert.equal(alloc.memberCredited.food, undefined);
  assert.equal(alloc.memberCredited.oil, undefined);
  assert.equal(alloc.treasuryAllocated.money, 1_000_000);
  assert.equal(alloc.treasuryAllocated.food, 500);
  assert.equal(alloc.treasuryAllocated.oil, 100);
});

test('computeAccountBalances excludes legacy tax entries from member withdrawable balances', () => {
  const accId = 'acc-nat-5001';
  const bal = computeAccountBalances(
    accId,
    [
      {
        id: 'l1',
        transactionRef: 'DEP-1',
        accountId: accId,
        resource: 'money',
        amount: 2_000_000,
        entryType: 'deposit',
        note: 'Member deposit',
        createdAt: new Date().toISOString(),
        createdBy: 'system',
      },
      {
        id: 'l2',
        transactionRef: 'TAX-1',
        accountId: accId,
        resource: 'money',
        amount: 500_000,
        entryType: 'tax_member_credit',
        note: 'Legacy tax credit',
        createdAt: new Date().toISOString(),
        createdBy: 'system',
      },
    ],
    [],
    'member_deposit'
  );
  assert.equal(bal.available.money, 2_000_000);
  assert.equal(bal.total.money, 2_000_000);
});

test('evaluateAutoApproval approves only member withdrawals within both deposit balance and leader limits', () => {
  const baseStore = createSeedStore();
  const policies = {
    ...baseStore.policies,
    autoApproveEnabled: true,
    autoApproveMaxCash: 5_000_000,
    autoApproveMaxResources: { gasoline: 200 },
  };
  const available = {
    money: 10_000_000,
    coal: 0,
    oil: 0,
    uranium: 0,
    iron: 0,
    bauxite: 0,
    lead: 0,
    gasoline: 500,
    munitions: 0,
    steel: 0,
    aluminum: 0,
    food: 500,
  };

  assert.equal(
    evaluateAutoApproval({
      transferType: 'member_withdrawal',
      fundingSource: 'member',
      recipientType: 'nation',
      amounts: { money: 2_500_000, gasoline: 150 },
      available,
      policies,
    }).eligible,
    true
  );

  // Exceeds cash limit
  assert.equal(
    evaluateAutoApproval({
      transferType: 'member_withdrawal',
      fundingSource: 'member',
      recipientType: 'nation',
      amounts: { money: 6_000_000 },
      available,
      policies,
    }).eligible,
    false
  );

  // Unlisted resource defaults to 0 limit -> manual review
  assert.equal(
    evaluateAutoApproval({
      transferType: 'member_withdrawal',
      fundingSource: 'member',
      recipientType: 'nation',
      amounts: { food: 100 },
      available,
      policies,
    }).eligible,
    false
  );

  // Treasury payout never auto-approves
  assert.equal(
    evaluateAutoApproval({
      transferType: 'grant_payment',
      fundingSource: 'treasury',
      recipientType: 'nation',
      amounts: { money: 100_000 },
      available,
      policies,
    }).eligible,
    false
  );
});

test('pending transfer reservations reduce available balance and block double-spending', () => {
  const store = createSeedStore();
  const northvaleAccId = 'acc-nat-104821';
  const summary = computeAccountBalances(northvaleAccId, store.ledgerEntries, store.transferRequests);
  // Seed includes REQ-1001 pending withdrawal for Northvale ($5,000,000 cash, 400 gas)
  assert.equal(summary.reserved.money, 5_000_000);
  assert.equal(summary.reserved.gasoline, 400);
  assert.equal(summary.available.money, subtractExact(summary.total.money, 5_000_000));
  assert.equal(summary.available.gasoline, subtractExact(summary.total.gasoline, 400));

  const insufficient = validateTransferFunds({ money: 1000, gasoline: summary.available.gasoline + 500 }, summary.available);
  assert.equal(insufficient.valid, false);
  assert.equal(insufficient.shortfalls.length, 1);
  assert.equal(insufficient.shortfalls[0].resource, 'gasoline');
  assert.equal(insufficient.shortfalls[0].shortfall, 500);
});

test('approval policy triggers second approval above configured thresholds', () => {
  const store = createSeedStore();
  assert.equal(determineRequiredApprovals('member_withdrawal', { money: 10_000_000 }, store.policies), 1);
  assert.equal(determineRequiredApprovals('member_withdrawal', { money: 60_000_000 }, store.policies), 2);
  assert.equal(determineRequiredApprovals('treasury_payment', { gasoline: 6_000 }, store.policies), 2);
});

test('reconciliation detects the intentional unclassified deposit surplus independently per resource', () => {
  const store = createSeedStore();
  const rows = computeReconciliationRows(store);
  const moneyRow = rows.find((r) => r.resource === 'money')!;
  const foodRow = rows.find((r) => r.resource === 'food')!;
  const coalRow = rows.find((r) => r.resource === 'coal')!;
  assert.equal(moneyRow.difference, 2_000_000);
  assert.equal(moneyRow.status, 'surplus');
  assert.equal(foodRow.difference, 1_200);
  assert.equal(coalRow.difference, 0);
  assert.equal(coalRow.status, 'balanced');
});
