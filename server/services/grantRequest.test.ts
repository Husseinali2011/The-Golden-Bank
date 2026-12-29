import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { computeAccountBalances } from '../../shared/banking';
import type { Nation, User } from '../../shared/types';

const testDataDir = mkdtempSync(path.join(os.tmpdir(), 'orbis-grant-request-'));
const previousDataDir = process.env.DATA_DIR;
process.env.DATA_DIR = testDataDir;
const { resetDemoStore, TransferService } = await import('./bankingService');
if (previousDataDir === undefined) delete process.env.DATA_DIR;
else process.env.DATA_DIR = previousDataDir;

after(() => {
  rmSync(testDataDir, { recursive: true, force: true });
});

function addMember(store: ReturnType<typeof resetDemoStore>) {
  const now = new Date().toISOString();
  const nation: Nation = {
    id: 'nat-12345',
    gameNationId: 12345,
    name: 'Test Nation',
    leaderName: 'Test Leader',
    allianceId: store.alliance.gameAllianceId,
    allianceName: store.alliance.name,
    flagCode: '',
    cities: 1,
    score: 1,
    membershipStatus: 'active',
    taxBracketId: null,
    lastSyncedAt: now,
  };
  const user: User = {
    id: 'usr-grant-member',
    discordId: '',
    discordUsername: 'grant-member',
    displayName: 'Grant Member',
    avatarInitials: 'GM',
    role: 'member',
    nationId: nation.id,
    gameNationId: nation.gameNationId,
    linkStatus: 'verified',
    accountStatus: 'active',
    createdAt: now,
    lastActiveAt: now,
  };
  store.nations.push(nation);
  store.users.push(user);
  store.accounts.push({
    id: 'acc-nat-12345',
    accountCode: 'MBR-12345',
    ownerType: 'nation',
    ownerId: nation.id,
    ownerName: nation.name,
    category: 'member_deposit',
    status: 'active',
    createdAt: now,
  });
  store.ledgerEntries.push(
    {
      id: 'grant-test-treasury-opening',
      transactionRef: 'OPEN-TREASURY',
      accountId: 'acc-treasury',
      resource: 'money',
      amount: 5_000_000,
      entryType: 'opening_balance',
      note: 'Test treasury opening balance',
      createdAt: now,
      createdBy: 'test',
    },
    {
      id: 'grant-test-member-opening',
      transactionRef: 'OPEN-MEMBER',
      accountId: 'acc-nat-12345',
      resource: 'money',
      amount: 10_000_000,
      entryType: 'opening_balance',
      note: 'Test member opening balance',
      createdAt: now,
      createdBy: 'test',
    }
  );
  return { user, nation, store };
}

test('member grant requests reserve treasury funds, not the member deposit account', () => {
  const { user, nation, store } = addMember(resetDemoStore());
  const request = TransferService.createRequest({
    actorId: user.id,
    transferType: 'grant_payment',
    recipientType: 'nation',
    recipientGameId: nation.gameNationId,
    amounts: { money: 1_000_000 },
    reason: 'City infrastructure',
    fundingSource: 'member',
    idempotencyKey: 'grant-request-test',
  });

  assert.equal(request.fundingAccountId, 'acc-treasury');
  assert.equal(request.fundingAccountLabel, `${store.alliance.name} Treasury`);
  assert.equal(request.status, 'pending_approval');
  assert.equal(request.autoApproved, false);

  const treasuryBalance = computeAccountBalances(
    'acc-treasury',
    store.ledgerEntries,
    store.transferRequests,
    'alliance_treasury'
  );
  const memberBalance = computeAccountBalances(
    'acc-nat-12345',
    store.ledgerEntries,
    store.transferRequests,
    'member_deposit'
  );
  assert.equal(treasuryBalance.reserved.money, 1_000_000);
  assert.equal(memberBalance.reserved.money, 0);
  assert.equal(memberBalance.available.money, 10_000_000);
});

test('member grant requests cannot target another nation or exceed available treasury funds', () => {
  const { user, nation, store } = addMember(resetDemoStore());
  const otherNation: Nation = {
    ...nation,
    id: 'nat-99999',
    gameNationId: 99999,
    name: 'Other Nation',
  };
  store.nations.push(otherNation);

  assert.throws(
    () =>
      TransferService.createRequest({
        actorId: user.id,
        transferType: 'grant_payment',
        recipientType: 'nation',
        recipientGameId: otherNation.gameNationId,
        amounts: { money: 1_000_000 },
        reason: 'Unauthorized recipient',
      }),
    { code: 'FORBIDDEN_RECIPIENT' }
  );
  assert.throws(
    () =>
      TransferService.createRequest({
        actorId: user.id,
        transferType: 'grant_payment',
        recipientType: 'nation',
        recipientGameId: nation.gameNationId,
        amounts: { money: 6_000_000 },
        reason: 'More than the grant pool',
      }),
    { code: 'INSUFFICIENT_FUNDS' }
  );
});
