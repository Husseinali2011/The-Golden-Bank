import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPnwAllianceBankUrl,
  buildPnwDepositUrl,
  buildPnwNationUrl,
  buildPnwWithdrawUrl,
  calculateNetWorthValue,
  formatLocutusNote,
  normalizeBankRecRef,
  parseLocutusNote,
  scaleBalanceAmount,
} from './pnwLinks';

test('buildPnwDepositUrl builds valid Locutus-style prefilled deposit link', () => {
  const url = buildPnwDepositUrl({
    allianceId: 15888,
    amounts: { money: 2500000, gasoline: 150, food: 0 },
    note: 'Member deposit #deposits',
  });
  assert.ok(url.startsWith('https://politicsandwar.com/alliance/id=15888&display=bank&'));
  assert.ok(url.includes('d_money=2500000'));
  assert.ok(url.includes('d_gasoline=150'));
  assert.ok(!url.includes('d_food='));
  assert.ok(url.includes('d_note=Member+deposit'));
});

test('buildPnwWithdrawUrl builds valid prefilled payout link for nation and alliance', () => {
  const nationUrl = buildPnwWithdrawUrl({
    allianceId: 15888,
    recipientType: 'nation',
    recipientName: 'Example Nation',
    recipientGameId: 640402,
    amounts: { money: 500000, steel: 100 },
    note: 'REQ-1001 payout',
  });
  assert.ok(nationUrl.includes('w_type=nation'));
  assert.ok(nationUrl.includes('w_recipient=Example+Nation'));
  assert.ok(nationUrl.includes('w_money=500000'));
  assert.ok(nationUrl.includes('w_steel=100'));
  assert.ok(nationUrl.includes('w_note=REQ-1001+payout'));

  const allyUrl = buildPnwWithdrawUrl({
    allianceId: 15888,
    recipientType: 'alliance',
    recipientGameId: 9999,
    amounts: { money: 1000 },
  });
  assert.ok(allyUrl.includes('w_type=alliance'));
  assert.ok(allyUrl.includes('w_recipient=9999'));
});

test('calculateNetWorthValue sums cash and priced resources accurately', () => {
  const net = calculateNetWorthValue(
    { money: 1_000_000, gasoline: 100, food: 500 },
    { gasoline: 3000, food: 120 }
  );
  assert.equal(net, 1_360_000);
});

test('buildPnwNationUrl and buildPnwAllianceBankUrl handle missing ids safely', () => {
  assert.equal(buildPnwNationUrl(640402), 'https://politicsandwar.com/nation/id=640402');
  assert.equal(buildPnwNationUrl(0), 'https://politicsandwar.com/');
  assert.equal(buildPnwAllianceBankUrl(15888), 'https://politicsandwar.com/alliance/id=15888&display=bank');
  assert.equal(buildPnwAllianceBankUrl(null), 'https://politicsandwar.com/alliance/');
});

test('scaleBalanceAmount rounds down to avoid accidental over-withdrawals', () => {
  assert.equal(scaleBalanceAmount(1000.99, 0.5, true), 500.49);
  assert.equal(scaleBalanceAmount(100, 1, false), 100);
  assert.equal(scaleBalanceAmount(-50, 0.5, true), 0);
});

test('formatLocutusNote and parseLocutusNote round-trip cleanly and normalize bankrec refs', () => {
  const note = formatLocutusNote({
    action: 'withdrawal',
    prefix: 'RageBank',
    requestRef: 'REQ-1042',
    nationName: 'Avalon',
    gameNationId: 640402,
    detail: 'City build',
  });
  assert.equal(note, '[RageBank] #withdraw | REQ-1042 | Avalon (#640402) | City build');

  const parsed = parseLocutusNote(note);
  assert.equal(parsed.prefix, 'RageBank');
  assert.equal(parsed.action, 'withdrawal');
  assert.equal(parsed.requestRef, 'REQ-1042');
  assert.ok(parsed.hashtags.includes('withdraw'));

  assert.equal(normalizeBankRecRef('987654'), 'pnw-bankrec-987654');
  assert.equal(normalizeBankRecRef('bankrec-987654'), 'pnw-bankrec-987654');
  assert.equal(normalizeBankRecRef('pnw-bankrec-987654'), 'pnw-bankrec-987654');
});
