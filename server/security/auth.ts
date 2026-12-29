import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), process.env.DATA_DIR?.trim() || 'data');
const VAULT_PATH = path.join(DATA_DIR, 'orbis-vault.json');

const RUNTIME_KEY_PATH = path.join(DATA_DIR, '.orbis-runtime-key');
let cachedRuntimeFallbackKey: Buffer | null = null;

// Signing & encryption keys read from process.env; if absent, persist a CSPRNG key in data/ (0600)
// so 7-day sessions and encrypted vault secrets survive server restarts (never hardcoded).
function getRuntimeFallbackKey(): Buffer {
  if (cachedRuntimeFallbackKey) return cachedRuntimeFallbackKey;
  try {
    if (fs.existsSync(RUNTIME_KEY_PATH)) {
      const hex = fs.readFileSync(RUNTIME_KEY_PATH, 'utf8').trim();
      if (/^[0-9a-f]{64}$/i.test(hex)) {
        cachedRuntimeFallbackKey = Buffer.from(hex, 'hex');
        return cachedRuntimeFallbackKey;
      }
    }
  } catch {
    // Fall through to generate a fresh key
  }
  const generated = crypto.randomBytes(32);
  try {
    ensureDir();
    const tmpPath = `${RUNTIME_KEY_PATH}.tmp`;
    fs.writeFileSync(tmpPath, generated.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, RUNTIME_KEY_PATH);
  } catch {
    // If filesystem is read-only, keep key in memory for this process
  }
  cachedRuntimeFallbackKey = generated;
  return generated;
}

function getSessionSecret(): Buffer {
  const envSecret = process.env.SESSION_SECRET?.trim() || process.env.ENCRYPTION_KEY?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return getRuntimeFallbackKey();
}

function getEncryptionKey(): Buffer {
  const envKey = process.env.ENCRYPTION_KEY?.trim() || process.env.SESSION_SECRET?.trim();
  if (envKey && envKey.length >= 16) {
    return crypto.scryptSync(envKey, 'orbis-bank-vault-v1', 32);
  }
  return crypto.scryptSync(getRuntimeFallbackKey(), 'orbis-bank-vault-v1', 32);
}

export interface EncryptedBlob {
  iv: string;
  tag: string;
  ct: string;
}

export function encryptSecret(plaintext: string): EncryptedBlob {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ct: encrypted.toString('base64'),
  };
}

export function decryptSecret(blob: EncryptedBlob | undefined | null): string | null {
  if (!blob?.iv || !blob?.tag || !blob?.ct) return null;
  try {
    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
    decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(blob.ct, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

interface SecretVault {
  mainAllianceId?: number;
  mainApiKey?: EncryptedBlob;
  mainBotKey?: EncryptedBlob;
  senderApiKey?: EncryptedBlob;
  offshoreApiKey?: EncryptedBlob;
  offshoreBotKey?: EncryptedBlob;
  memberApiKeys: Record<string, EncryptedBlob>; // keyed by userId
  updatedAt: string;
}

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadVault(): SecretVault {
  try {
    if (fs.existsSync(VAULT_PATH)) {
      const raw = fs.readFileSync(VAULT_PATH, 'utf8');
      const parsed = JSON.parse(raw) as SecretVault;
      return {
        mainAllianceId: parsed.mainAllianceId,
        mainApiKey: parsed.mainApiKey,
        mainBotKey: parsed.mainBotKey,
        senderApiKey: parsed.senderApiKey,
        offshoreApiKey: parsed.offshoreApiKey,
        offshoreBotKey: parsed.offshoreBotKey,
        memberApiKeys: parsed.memberApiKeys ?? {},
        updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      };
    }
  } catch {
    // Return empty vault if unreadable
  }
  return { memberApiKeys: {}, updatedAt: new Date().toISOString() };
}

function saveVault(vault: SecretVault): void {
  ensureDir();
  vault.updatedAt = new Date().toISOString();
  const tmpPath = `${VAULT_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(vault), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, VAULT_PATH);
}

export const KeyVault = {
  setMainAllianceId(allianceId: number | null) {
    const v = loadVault();
    if (allianceId && Number.isInteger(allianceId) && allianceId > 0) {
      v.mainAllianceId = allianceId;
    } else {
      delete v.mainAllianceId;
    }
    saveVault(v);
  },
  getMainAllianceId(): number | null {
    const id = loadVault().mainAllianceId;
    return typeof id === 'number' && id > 0 ? id : null;
  },
  setMainApiKey(apiKey: string) {
    const v = loadVault();
    v.mainApiKey = encryptSecret(apiKey.trim());
    saveVault(v);
  },
  getMainApiKey(): string | null {
    return decryptSecret(loadVault().mainApiKey);
  },
  hasMainApiKey(): boolean {
    return Boolean(loadVault().mainApiKey);
  },
  setMainBotKey(botKey: string) {
    const v = loadVault();
    v.mainBotKey = encryptSecret(botKey.trim());
    saveVault(v);
  },
  getMainBotKey(): string | null {
    return decryptSecret(loadVault().mainBotKey);
  },
  hasMainBotKey(): boolean {
    return Boolean(loadVault().mainBotKey);
  },
  clearMainKeys() {
    const v = loadVault();
    delete v.mainApiKey;
    delete v.mainBotKey;
    saveVault(v);
  },
  setSenderApiKey(apiKey: string) {
    const v = loadVault();
    v.senderApiKey = encryptSecret(apiKey.trim());
    saveVault(v);
  },
  getSenderApiKey(): string | null {
    return decryptSecret(loadVault().senderApiKey);
  },
  hasSenderApiKey(): boolean {
    return Boolean(loadVault().senderApiKey);
  },
  clearSenderApiKey() {
    const v = loadVault();
    delete v.senderApiKey;
    saveVault(v);
  },
  setOffshoreApiKey(apiKey: string) {
    const v = loadVault();
    v.offshoreApiKey = encryptSecret(apiKey.trim());
    saveVault(v);
  },
  getOffshoreApiKey(): string | null {
    return decryptSecret(loadVault().offshoreApiKey);
  },
  hasOffshoreApiKey(): boolean {
    return Boolean(loadVault().offshoreApiKey);
  },
  setOffshoreBotKey(botKey: string) {
    const v = loadVault();
    v.offshoreBotKey = encryptSecret(botKey.trim());
    saveVault(v);
  },
  getOffshoreBotKey(): string | null {
    return decryptSecret(loadVault().offshoreBotKey);
  },
  hasOffshoreBotKey(): boolean {
    return Boolean(loadVault().offshoreBotKey);
  },
  clearOffshoreKeys() {
    const v = loadVault();
    delete v.offshoreApiKey;
    delete v.offshoreBotKey;
    saveVault(v);
  },
  setMemberApiKey(userId: string, apiKey: string) {
    const v = loadVault();
    v.memberApiKeys[userId] = encryptSecret(apiKey.trim());
    saveVault(v);
  },
  getMemberApiKey(userId: string): string | null {
    return decryptSecret(loadVault().memberApiKeys[userId]);
  },
  hasMemberApiKey(userId: string): boolean {
    return Boolean(loadVault().memberApiKeys[userId]);
  },
  deleteMemberApiKey(userId: string) {
    const v = loadVault();
    delete v.memberApiKeys[userId];
    saveVault(v);
  },
};

// Scrypt hashing for one-time nation verification codes
export function hashVerificationCode(code: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(code, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyVerificationCodeHash(code: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(code, salt, 32);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 999999));
}

// HMAC-SHA256 stateless session tokens (carried via HttpOnly cookie + optional in-memory Bearer header)
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
export const SESSION_COOKIE_NAME = 'orbis_session';
export const SESSION_MAX_AGE_SECONDS = Math.floor(SESSION_TTL_MS / 1000);

export interface SessionPayload {
  userId: string;
  gameNationId: number;
  role: string;
  adminEmailConfirmed?: boolean;
  exp: number;
}

export function createSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const full: SessionPayload = {
    ...payload,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(body)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.userId || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieHeader(
  cookieHeader: string | undefined,
  name: string = SESSION_COOKIE_NAME
): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = pair.slice(0, eqIndex).trim();
    if (key !== name) continue;
    const rawValue = pair.slice(eqIndex + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

export function buildSessionCookieHeader(token: string): string {
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
}

export function buildClearSessionCookieHeader(): string {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`;
}

export function isAllowedSameOriginRequest(headers: {
  origin?: string;
  host?: string;
  forwardedHost?: string;
  xRequestedWith?: string;
}): boolean {
  if (headers.xRequestedWith && headers.xRequestedWith.trim().length > 0) {
    return true;
  }
  if (!headers.origin) return false;
  let originHost = '';
  try {
    originHost = new URL(headers.origin).host.toLowerCase();
  } catch {
    return false;
  }
  const forwardedHost = headers.forwardedHost?.split(',')[0]?.trim().toLowerCase() ?? '';
  const directHost = headers.host?.trim().toLowerCase() ?? '';
  return Boolean(
    (forwardedHost && originHost === forwardedHost) ||
    (directHost && originHost === directHost)
  );
}

// Expiring one-time verification challenges stored server-side (never returned to client)
export interface StoredChallenge {
  gameNationId: number;
  nationName: string;
  leaderName: string;
  allianceId: number | null;
  allianceName: string;
  flagUrl: string;
  codeHash: string;
  expiresAt: number;
  attempts: number;
  createdAt: number;
  pendingEncryptedApiKey?: EncryptedBlob;
}

const challenges = new Map<number, StoredChallenge>();
const CHALLENGE_TTL_MS = 1000 * 60 * 15; // 15 minutes
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 1000 * 45; // 45 seconds

export const ChallengeStore = {
  canRequest(gameNationId: number): { allowed: boolean; waitSeconds?: number } {
    const existing = challenges.get(gameNationId);
    if (!existing) return { allowed: true };
    const elapsed = Date.now() - existing.createdAt;
    if (elapsed < RESEND_COOLDOWN_MS) {
      return {
        allowed: false,
        waitSeconds: Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000),
      };
    }
    return { allowed: true };
  },
  set(data: Omit<StoredChallenge, 'codeHash' | 'expiresAt' | 'attempts' | 'createdAt'>, code: string) {
    const now = Date.now();
    challenges.set(data.gameNationId, {
      ...data,
      codeHash: hashVerificationCode(code),
      expiresAt: now + CHALLENGE_TTL_MS,
      attempts: 0,
      createdAt: now,
    });
  },
  verify(gameNationId: number, submittedCode: string): {
    ok: boolean;
    error?: string;
    challenge?: StoredChallenge;
  } {
    const ch = challenges.get(gameNationId);
    if (!ch) {
      return { ok: false, error: 'No active verification code found for this nation. Request a new code first.' };
    }
    if (Date.now() > ch.expiresAt) {
      challenges.delete(gameNationId);
      return { ok: false, error: 'Verification code has expired. Please request a new code.' };
    }
    if (ch.attempts >= MAX_ATTEMPTS) {
      challenges.delete(gameNationId);
      return { ok: false, error: 'Too many invalid attempts. Please request a new code.' };
    }
    ch.attempts += 1;
    const cleanCode = submittedCode.trim().replace(/\s+/g, '');
    if (!verifyVerificationCodeHash(cleanCode, ch.codeHash)) {
      const remaining = MAX_ATTEMPTS - ch.attempts;
      return {
        ok: false,
        error: remaining > 0
          ? `Incorrect verification code. ${remaining} attempt(s) remaining.`
          : 'Too many invalid attempts. Please request a new code.',
      };
    }
    challenges.delete(gameNationId);
    return { ok: true, challenge: ch };
  },
};
