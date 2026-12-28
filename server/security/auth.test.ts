import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ChallengeStore,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSessionToken,
  decryptSecret,
  encryptSecret,
  generateSixDigitCode,
  hashVerificationCode,
  isAllowedSameOriginRequest,
  parseCookieHeader,
  timingSafeEqualStrings,
  verifySessionToken,
  verifyVerificationCodeHash,
} from './auth';

test('AES-256-GCM encrypts and decrypts secrets accurately and rejects tampering', () => {
  const plaintext = 'pnw_test_api_key_9f8e7d6c5b4a';
  const blob = encryptSecret(plaintext);
  assert.notEqual(blob.ct, plaintext);
  assert.equal(decryptSecret(blob), plaintext);

  // Tamper with ciphertext
  const tampered = { ...blob, ct: blob.ct.slice(0, -2) + (blob.ct.endsWith('AA') ? 'BB' : 'AA') };
  assert.equal(decryptSecret(tampered), null);
});

test('scrypt hashes 6-digit codes and verifies via timingSafeEqual', () => {
  const code = generateSixDigitCode();
  assert.match(code, /^\d{6}$/);
  const hashed = hashVerificationCode(code);
  assert.ok(hashed.includes(':'));
  assert.equal(verifyVerificationCodeHash(code, hashed), true);
  assert.equal(verifyVerificationCodeHash('000000', hashed), code === '000000');
});

test('HMAC Bearer session tokens verify valid payloads and reject tampering', () => {
  const token = createSessionToken({ userId: 'usr-nat-123', gameNationId: 123, role: 'member' });
  const parsed = verifySessionToken(token);
  assert.ok(parsed);
  assert.equal(parsed.userId, 'usr-nat-123');
  assert.equal(parsed.gameNationId, 123);
  assert.equal(parsed.role, 'member');

  // Tamper payload
  const [body, sig] = token.split('.');
  const forgedBody = Buffer.from(JSON.stringify({ ...parsed, role: 'administrator' })).toString('base64url');
  assert.equal(verifySessionToken(`${forgedBody}.${sig}`), null);
  assert.equal(verifySessionToken(`${body}.invalid`), null);
  assert.equal(verifySessionToken(''), null);
});

test('ChallengeStore caps invalid attempts and consumes code after valid verification', () => {
  const id = 999901;
  ChallengeStore.set(
    {
      gameNationId: id,
      nationName: 'Testland',
      leaderName: 'Tester',
      allianceId: 1,
      allianceName: 'Test Alliance',
      flagUrl: '',
    },
    '424242'
  );

  // Wrong code rejected
  const bad = ChallengeStore.verify(id, '111111');
  assert.equal(bad.ok, false);

  // Correct code succeeds once and consumes challenge
  const good = ChallengeStore.verify(id, '424242');
  assert.equal(good.ok, true);
  assert.equal(good.challenge?.nationName, 'Testland');

  // Replay rejected
  const replay = ChallengeStore.verify(id, '424242');
  assert.equal(replay.ok, false);
});

test('ChallengeStore locks out after 5 wrong guesses', () => {
  const id = 999902;
  ChallengeStore.set(
    {
      gameNationId: id,
      nationName: 'Lockland',
      leaderName: 'Locker',
      allianceId: 2,
      allianceName: 'Lock Alliance',
      flagUrl: '',
    },
    '654321'
  );

  for (let i = 0; i < 5; i++) {
    const res = ChallengeStore.verify(id, '000000');
    assert.equal(res.ok, false);
  }
  // Even real code fails after lockout
  const after = ChallengeStore.verify(id, '654321');
  assert.equal(after.ok, false);
});

test('Session cookie builders and parser preserve tokens and security attributes', () => {
  const token = createSessionToken({ userId: 'usr-nat-640402', gameNationId: 640402, role: 'administrator' });
  const setCookie = buildSessionCookieHeader(token);
  assert.match(setCookie, new RegExp(`^${SESSION_COOKIE_NAME}=`));
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('Secure'));
  assert.ok(setCookie.includes('SameSite=None'));
  assert.ok(setCookie.includes('Partitioned'));
  assert.ok(setCookie.includes('Path=/'));
  assert.ok(setCookie.includes(`Max-Age=${SESSION_MAX_AGE_SECONDS}`));

  const clearCookie = buildClearSessionCookieHeader();
  assert.ok(clearCookie.includes(`${SESSION_COOKIE_NAME}=;`));
  assert.ok(clearCookie.includes('Max-Age=0'));
  assert.ok(clearCookie.includes('HttpOnly; Secure; SameSite=None; Partitioned; Path=/'));

  const pair = setCookie.split(';')[0];
  const parsedToken = parseCookieHeader(`other=abc; ${pair}; theme=dark`, SESSION_COOKIE_NAME);
  assert.equal(parsedToken, token);
  assert.equal(parseCookieHeader('other=abc; theme=dark', SESSION_COOKIE_NAME), null);
  assert.equal(parseCookieHeader(undefined, SESSION_COOKIE_NAME), null);
  assert.equal(verifySessionToken(parsedToken)?.gameNationId, 640402);
});

test('isAllowedSameOriginRequest enforces custom header or matching origin host', () => {
  assert.equal(isAllowedSameOriginRequest({ xRequestedWith: 'fetch' }), true);
  assert.equal(
    isAllowedSameOriginRequest({
      origin: 'https://bank.example.com',
      host: 'bank.example.com',
    }),
    true
  );
  assert.equal(
    isAllowedSameOriginRequest({
      origin: 'https://ais-dev.run.app',
      host: 'localhost:3000',
      forwardedHost: 'ais-dev.run.app, proxy.internal',
    }),
    true
  );
  assert.equal(
    isAllowedSameOriginRequest({
      origin: 'https://evil.example.com',
      host: 'bank.example.com',
    }),
    false
  );
  assert.equal(isAllowedSameOriginRequest({ host: 'bank.example.com' }), false);
});

test('session tokens survive simulated server restarts via persisted runtime key', async () => {
  const { execFileSync } = await import('node:child_process');
  const token = createSessionToken({ userId: 'usr-restart-test', gameNationId: 640402, role: 'administrator' });
  const verifiedRole = execFileSync(
    process.execPath,
    [
      '--import',
      'tsx',
      '-e',
      `import { verifySessionToken } from './server/security/auth.ts'; const p = verifySessionToken(${JSON.stringify(token)}); console.log(p?.role ?? 'INVALID');`,
    ],
    { encoding: 'utf8' }
  ).trim();
  assert.equal(verifiedRole, 'administrator');
});

test('timingSafeEqualStrings and adminEmailConfirmed token claim behave securely', () => {
  assert.equal(timingSafeEqualStrings('owner@example.com', 'owner@example.com'), true);
  assert.equal(timingSafeEqualStrings('owner@example.com', 'other@example.com'), false);
  assert.equal(timingSafeEqualStrings('a@b.co', 'a@b.com'), false);

  const pending = createSessionToken({
    userId: 'usr-operator',
    gameNationId: 640402,
    role: 'administrator',
    adminEmailConfirmed: false,
  });
  assert.equal(verifySessionToken(pending)?.adminEmailConfirmed, false);

  const confirmed = createSessionToken({
    userId: 'usr-operator',
    gameNationId: 640402,
    role: 'administrator',
    adminEmailConfirmed: true,
  });
  assert.equal(verifySessionToken(confirmed)?.adminEmailConfirmed, true);
});

