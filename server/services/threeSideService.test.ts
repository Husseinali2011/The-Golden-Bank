import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyLiveStore } from '../../shared/emptyStore';
import {
  MAIN_ADMIN_NATION_ID,
  ensureStoreSchema,
  isMainAdminNation,
} from './threeSideService';

test('MAIN_ADMIN_NATION_ID is locked to 640402', () => {
  assert.equal(MAIN_ADMIN_NATION_ID, 640402);
  assert.equal(isMainAdminNation(640402), true);
  assert.equal(isMainAdminNation(123456), false);
  assert.equal(isMainAdminNation(null), false);
});

test('ensureStoreSchema keeps 640402 as administrator and preserves promoted co-admins', () => {
  const store = createEmptyLiveStore();
  store.users = [
    {
      id: 'usr-operator',
      discordId: '',
      discordUsername: 'hussein',
      displayName: 'Hussein',
      avatarInitials: 'H',
      role: 'member',
      nationId: 'nat-640402',
      linkStatus: 'verified',
      accountStatus: 'active',
      createdAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
    },
    {
      id: 'usr-other',
      discordId: '',
      discordUsername: 'other',
      displayName: 'Other Admin',
      avatarInitials: 'OA',
      role: 'administrator',
      nationId: 'nat-999999',
      gameNationId: 999999,
      linkStatus: 'verified',
      accountStatus: 'active',
      createdAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
    }
  ];

  ensureStoreSchema(store);

  const mainAdmin = store.users.find((u) => u.id === 'usr-operator')!;
  const other = store.users.find((u) => u.id === 'usr-other')!;

  assert.equal(mainAdmin.gameNationId, 640402);
  assert.equal(mainAdmin.role, 'administrator');
  assert.equal(mainAdmin.side, 'main_alliance');
  assert.equal(other.role, 'administrator');
});

test('ensureStoreSchema restricts manage_roles to administrator and strips deprecated send_offshore', () => {
  const store = createEmptyLiveStore();
  // Simulate stale persisted roles missing current permissions or retaining deprecated ones.
  const admin = store.roles.find((r) => r.id === 'administrator')!;
  admin.capabilities = admin.capabilities.filter(
    (cap) => cap !== 'manage_offshore' && cap !== 'view_offshore_bank'
  );
  const leader = store.roles.find((r) => r.id === 'leader')!;
  leader.capabilities.push('manage_roles');
  const member = store.roles.find((r) => r.id === 'member')!;
  member.capabilities.push('send_offshore');
  const holder = store.roles.find((r) => r.id === 'offshore_holder')!;
  holder.capabilities.push('send_offshore');
  const banker = store.roles.find((r) => r.id === 'banker')!;
  banker.capabilities.push('approve_transfer_standard', 'approve_transfer_large');
  const senior = store.roles.find((r) => r.id === 'senior_banker')!;
  senior.cashApprovalLimit = 1;
  const econ = store.roles.find((r) => r.id === 'econ')!;
  econ.cashApprovalLimit = 1;
  leader.cashApprovalLimit = 1;
  admin.cashApprovalLimit = 1;

  ensureStoreSchema(store);

  const adminCaps = store.roles.find((r) => r.id === 'administrator')!.capabilities;
  const leaderCaps = store.roles.find((r) => r.id === 'leader')!.capabilities;
  const econCaps = store.roles.find((r) => r.id === 'econ')!.capabilities;
  const memberCaps = store.roles.find((r) => r.id === 'member')!.capabilities;
  const holderCaps = store.roles.find((r) => r.id === 'offshore_holder')!.capabilities;
  const auditorCaps = store.roles.find((r) => r.id === 'auditor')!.capabilities;
  const bankerCaps = store.roles.find((r) => r.id === 'banker')!.capabilities;

  assert.equal(adminCaps.includes('manage_roles'), true);
  assert.equal(adminCaps.includes('manage_offshore'), true);
  assert.equal(adminCaps.includes('view_offshore_bank'), true);
  assert.equal(leaderCaps.includes('manage_roles'), false);
  assert.equal(econCaps.includes('manage_roles'), false);

  assert.equal(adminCaps.includes('send_offshore'), false);
  assert.equal(leaderCaps.includes('send_offshore'), false);
  assert.equal(econCaps.includes('send_offshore'), false);
  assert.equal(memberCaps.includes('send_offshore'), false);
  assert.equal(holderCaps.includes('send_offshore'), false);
  assert.equal(auditorCaps.includes('send_offshore'), false);
  assert.equal(bankerCaps.includes('approve_transfer_standard'), false);
  assert.equal(bankerCaps.includes('approve_transfer_large'), false);
  assert.equal(store.roles.find((r) => r.id === 'senior_banker')?.name, 'High Gov');
  assert.equal(store.roles.find((r) => r.id === 'senior_banker')?.cashApprovalLimit, 10_000_000_000);
  assert.equal(store.roles.find((r) => r.id === 'econ')?.cashApprovalLimit, 20_000_000_000);
  assert.equal(store.roles.find((r) => r.id === 'leader')?.cashApprovalLimit, Number.MAX_SAFE_INTEGER);
  assert.equal(store.roles.find((r) => r.id === 'administrator')?.cashApprovalLimit, Number.MAX_SAFE_INTEGER);
  assert.equal(Array.isArray(store.offshoreTransfers), true);
});
