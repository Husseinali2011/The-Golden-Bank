import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyLiveStore } from '../../shared/emptyStore';
import type { BankTransaction, RoleName, TransferRequest, User } from '../../shared/types';
import {
  canApproveTransfers,
  isOwnerSecondApprovalOverride,
  matchManuallyConfirmedPayout,
} from './bankingService';

const completedAt = '2026-12-27T12:00:00.000Z';
const payoutAmounts = { money: 1_100_001 };

function makePayoutRequest(id = 'request-1'): TransferRequest {
  return {
    id,
    requestRef: `REQ-${id}`,
    idempotencyKey: id,
    transferType: 'member_withdrawal',
    requesterId: 'member-1',
    requesterName: 'Member',
    requesterNationId: 'nation-5001',
    recipientType: 'nation',
    recipientId: 'nation-5001',
    recipientGameId: 5001,
    recipientName: 'Member Nation',
    fundingAccountId: 'account-1',
    fundingAccountLabel: 'Member account',
    amounts: payoutAmounts,
    reason: 'Withdrawal',
    gameNote: 'OrbisBank withdrawal',
    tags: [],
    status: 'completed',
    requiredApprovals: 2,
    approvals: [],
    gameRecordRef: '3411',
    sourceChannel: 'website',
    createdAt: completedAt,
    updatedAt: completedAt,
    completedAt,
  };
}

function makeManualTransaction(request: TransferRequest): BankTransaction {
  return {
    id: `transaction-${request.id}`,
    transactionRef: `TX-${request.id}`,
    gameRecordId: request.gameRecordRef,
    category: 'withdrawal',
    status: 'completed',
    senderType: 'alliance',
    senderId: 'ally-live',
    senderName: 'Alliance',
    senderGameId: 900,
    receiverType: 'nation',
    receiverId: request.recipientId,
    receiverName: request.recipientName,
    receiverGameId: request.recipientGameId,
    amounts: request.amounts,
    originalGameNote: request.gameNote,
    autoTags: [],
    customTags: [],
    associatedRequestId: request.requestRef,
    sourceFeed: 'platform',
    gameTimestamp: completedAt,
    importedAt: completedAt,
  };
}

function makeBankRec(): BankTransaction {
  return {
    ...makeManualTransaction(makePayoutRequest()),
    id: 'tx-bankrec-142305401',
    transactionRef: 'BR-142305401',
    gameRecordId: 'pnw-bankrec-142305401',
    associatedRequestId: null,
    sourceFeed: 'bankrecs',
    gameTimestamp: completedAt,
  };
}

function makeUser(role: RoleName, gameNationId?: number): User {
  return {
    id: `user-${role}-${gameNationId ?? 0}`,
    discordId: '',
    discordUsername: 'user',
    displayName: 'User',
    avatarInitials: 'U',
    role,
    nationId: null,
    gameNationId,
    linkStatus: 'verified',
    accountStatus: 'active',
    createdAt: completedAt,
    lastActiveAt: completedAt,
  };
}

test('matches one manually confirmed payout to its exact Politics & War bank record', () => {
  const store = createEmptyLiveStore();
  const request = makePayoutRequest();
  const transaction = makeManualTransaction(request);
  store.transferRequests.push(request);
  store.transactions.push(transaction);

  assert.deepEqual(matchManuallyConfirmedPayout(store, makeBankRec(), 900), {
    request,
    transaction,
  });
  assert.equal(
    matchManuallyConfirmedPayout(
      store,
      { ...makeBankRec(), associatedRequestId: 'REQ-SOMEONE-ELSE' },
      900
    ),
    null
  );
});

test('does not match ambiguous or non-identical payouts', () => {
  const store = createEmptyLiveStore();
  const firstRequest = makePayoutRequest('request-1');
  const secondRequest = makePayoutRequest('request-2');
  store.transferRequests.push(firstRequest, secondRequest);
  store.transactions.push(
    makeManualTransaction(firstRequest),
    makeManualTransaction(secondRequest)
  );
  assert.equal(matchManuallyConfirmedPayout(store, makeBankRec(), 900), null);

  store.transferRequests.splice(1);
  store.transactions.splice(1);
  store.transactions.push({ ...makeManualTransaction(firstRequest), id: 'duplicate-platform-tx' });
  assert.equal(matchManuallyConfirmedPayout(store, makeBankRec(), 900), null);
  store.transactions.splice(1);

  const differentAmounts = { ...makeBankRec(), amounts: { money: 1_100_000 } };
  assert.equal(matchManuallyConfirmedPayout(store, differentAmounts, 900), null);
});

test('does not match payouts outside the timestamp window or from another alliance', () => {
  const store = createEmptyLiveStore();
  const request = makePayoutRequest();
  store.transferRequests.push(request);
  store.transactions.push(makeManualTransaction(request));

  const oldBankRec = { ...makeBankRec(), gameTimestamp: '2026-12-23T12:00:00.000Z' };
  assert.equal(matchManuallyConfirmedPayout(store, oldBankRec, 900), null);
  assert.equal(matchManuallyConfirmedPayout(store, makeBankRec(), 901), null);
});

test('only Econ, High Gov, Leader, and Owner can review transfers', () => {
  const store = createEmptyLiveStore();
  assert.equal(canApproveTransfers(store, makeUser('econ')), true);
  assert.equal(canApproveTransfers(store, makeUser('senior_banker')), true);
  assert.equal(canApproveTransfers(store, makeUser('leader')), true);
  assert.equal(canApproveTransfers(store, makeUser('administrator', 640402)), true);
  assert.equal(canApproveTransfers(store, makeUser('administrator', 999999)), false);
  assert.equal(canApproveTransfers(store, makeUser('banker')), false);
  assert.equal(canApproveTransfers(store, makeUser('offshore_holder')), false);
});

test('only Owner #640402 can add a second approval to their own review', () => {
  assert.equal(isOwnerSecondApprovalOverride(makeUser('administrator', 640402), true), true);
  assert.equal(isOwnerSecondApprovalOverride(makeUser('administrator', 640402), false), false);
  assert.equal(isOwnerSecondApprovalOverride(makeUser('administrator', 999999), true), false);
});
