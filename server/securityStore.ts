import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import {
  buildTotpOtpAuthUri,
  generateBase32Secret,
  generateRecoveryCodes,
  verifyTotpCodeWithStep,
} from './totp.ts';

const SECURITY_DIR = path.resolve(process.cwd(), '.security');
const CREDENTIALS_FILE = path.join(SECURITY_DIR, 'admin-credentials.json');
const SECURITY_STATE_FILE = path.join(SECURITY_DIR, 'security-state.json');
const MASTER_KEY_FILE = path.join(SECURITY_DIR, 'master.key');
const BACKUPS_DIR = path.join(SECURITY_DIR, 'backups');

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes per-IP lockout
const GLOBAL_LOCKOUT_THRESHOLD = 25; // higher global threshold prevents trivial lockout DoS
const GLOBAL_LOCKOUT_WINDOW_MS = 10 * 60 * 1000; // 10-minute rolling window
const GLOBAL_LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5-minute global cooldown
const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes inactivity auto-logout
const MAX_SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000; // 8 hours absolute session cap
const CHALLENGE_LIFETIME_MS = 5 * 60 * 1000; // 5 minutes for 2FA step
const MAX_LOG_ENTRIES = 300;
const MAX_ALERT_ENTRIES = 100;
const MAX_BACKUP_FILES = 5;

export type SecuritySeverity = 'info' | 'warning' | 'critical';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  category:
    | 'auth'
    | 'admin_action'
    | 'waf_block'
    | 'rate_limit'
    | 'upload_guard'
    | 'cart_guard'
    | 'backup';
  action: string;
  actor: string;
  ip: string;
  severity: SecuritySeverity;
  targetId?: string;
  details: string;
}

export interface SecurityAlert {
  id: string;
  timestamp: string;
  severity: 'warning' | 'critical';
  title: string;
  message: string;
  category: string;
  ip: string;
  acknowledged: boolean;
}

export interface BackupSummary {
  id: string;
  createdAt: string;
  trigger: 'auto' | 'manual' | 'pre-restore';
  productCount: number;
  categoryCount: number;
  flyerCount: number;
  hasAnalytics?: boolean;
  integrityVerified?: boolean;
  sizeBytes: number;
  sha256: string;
}

interface StoredCredentials {
  version: 1;
  passwordHash: string;
  twoFactorEnabled: boolean;
  twoFactorSecretEnc?: string;
  pendingTwoFactorSecretEnc?: string;
  lastUsedTotpStep?: number;
  recoveryCodeHashes: string[];
  updatedAt: string;
}

interface StoredSecurityState {
  failedAttemptsByIp: Record<string, { count: number; lastFailedAt: number; lockedUntil: number }>;
  globalLockout: { count: number; lastFailedAt: number; lockedUntil: number };
  logs: AuditLogEntry[];
  alerts: SecurityAlert[];
}

export interface ActiveSession {
  id: string;
  actor: string;
  ip: string;
  userAgentHash: string;
  createdAt: number;
  lastActivityAt: number;
  expiresAt: number;
  twoFactorVerified: boolean;
}

interface PendingChallenge {
  id: string;
  ip: string;
  userAgentHash: string;
  createdAt: number;
  expiresAt: number;
  attempts: number;
}

function ensureSecurityDirectories(): void {
  if (!fs.existsSync(SECURITY_DIR)) {
    fs.mkdirSync(SECURITY_DIR, { recursive: true, mode: 0o700 });
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true, mode: 0o700 });
  }
  try {
    fs.chmodSync(SECURITY_DIR, 0o700);
    fs.chmodSync(BACKUPS_DIR, 0o700);
    for (const f of [CREDENTIALS_FILE, SECURITY_STATE_FILE, MASTER_KEY_FILE]) {
      if (fs.existsSync(f)) fs.chmodSync(f, 0o600);
    }
  } catch {
    // ignore chmod errors on filesystems without POSIX permissions
  }
}

function atomicWriteJson(filePath: string, data: unknown): void {
  ensureSecurityDirectories();
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function isWeakSecretValue(secret: string): boolean {
  if (secret.length < 32) return true;
  if (/^(.)\1+$/.test(secret)) return true;
  const lower = secret.toLowerCase();
  if (lower.includes('changeme') || lower.includes('example') || lower.startsWith('my_')) return true;
  const uniqueChars = new Set(secret).size;
  return uniqueChars < 8;
}

export function validateProductionSecurityConfig(): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) return { ok: true, errors };

  const sessionSecret = process.env.ADMIN_SESSION_SECRET?.trim() || '';
  if (!sessionSecret || isWeakSecretValue(sessionSecret)) {
    errors.push(
      'ADMIN_SESSION_SECRET مفقود أو ضعيف في بيئة الإنتاج (يجب أن يكون ثابتاً وعشوائياً بطول 32 حرفاً على الأقل).'
    );
  }

  const envPlain = process.env.ADMIN_PASSWORD?.trim();
  if (envPlain) {
    errors.push(
      'لا يُسمح باستخدام ADMIN_PASSWORD النصي في بيئة الإنتاج. استخدم ADMIN_PASSWORD_HASH بصيغة scrypt بدلاً منه.'
    );
  }

  const envHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (envHash && !SCRYPT_HASH_REGEX.test(envHash)) {
    errors.push(
      'قيمة ADMIN_PASSWORD_HASH في بيئة الإنتاج لا تطابق الصيغة المطلوبة scrypt:<64hex>:<128hex>.'
    );
  }

  return { ok: errors.length === 0, errors };
}

function getEffectiveEnvSessionSecret(): string | null {
  const envSecret = process.env.ADMIN_SESSION_SECRET?.trim() || '';
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    if (!envSecret || isWeakSecretValue(envSecret)) return null;
    return envSecret;
  }
  return envSecret && envSecret.length >= 16 ? envSecret : null;
}

function hasEnvMasterSecret(): boolean {
  return getEffectiveEnvSessionSecret() !== null;
}

export function isAdminSessionSecretReady(): boolean {
  if (process.env.NODE_ENV !== 'production') return true;
  return getEffectiveEnvSessionSecret() !== null;
}

export function getVaultKeyMode(): 'env' | 'vault' {
  return hasEnvMasterSecret() ? 'env' : 'vault';
}

function getMasterKey(): Buffer {
  const envSecret = getEffectiveEnvSessionSecret();
  if (envSecret) {
    return crypto.createHash('sha256').update(`emran-master:${envSecret}`).digest();
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('ADMIN_SESSION_SECRET مفقود أو ضعيف في بيئة الإنتاج — تم إيقاف استخدام مفتاح ملف محلي مؤقت.');
  }
  ensureSecurityDirectories();
  if (fs.existsSync(MASTER_KEY_FILE)) {
    const hex = fs.readFileSync(MASTER_KEY_FILE, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(MASTER_KEY_FILE, generated.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  return generated;
}

function saveVaultMasterKeyHex(hex: string): void {
  if (hasEnvMasterSecret() || process.env.NODE_ENV === 'production') return;
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) return;
  ensureSecurityDirectories();
  const tmpPath = `${MASTER_KEY_FILE}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, hex.toLowerCase(), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, MASTER_KEY_FILE);
}

const EPHEMERAL_DEV_SIGNING_KEY = crypto.randomBytes(32);

function getSessionSigningKey(): Buffer {
  const envSecret = getEffectiveEnvSessionSecret();
  if (envSecret) {
    return crypto.createHash('sha256').update(`emran-session:${envSecret}`).digest();
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('ADMIN_SESSION_SECRET مفقود أو ضعيف في بيئة الإنتاج — لا يُسمح بمفتاح جلسات عشوائي مؤقت.');
  }
  return EPHEMERAL_DEV_SIGNING_KEY;
}

function encryptAtRest(plaintext: string): string {
  const key = getMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptAtRest(payload: string): string | null {
  const parts = payload.split(':');
  if (parts.length !== 3) return null;
  try {
    const key = getMasterKey();
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const encrypted = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function hashSecretScrypt(secret: string): string {
  const salt = crypto.randomBytes(32).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export function verifySecretScrypt(candidate: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const expectedBuf = Buffer.from(hexDigest, 'hex');
    const actualBuf = crypto.scryptSync(candidate, salt, expectedBuf.length, { N: 16384, r: 8, p: 1 });
    return expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

export function validateStrongPassword(password: string): { valid: boolean; reason?: string } {
  if (typeof password !== 'string') {
    return { valid: false, reason: 'كلمة المرور غير صالحة.' };
  }
  const trimmed = password.trim();
  if (trimmed.length < 14) {
    return { valid: false, reason: 'يجب أن تتكون كلمة المرور من 14 خانة على الأقل.' };
  }
  if (trimmed.length > 256) {
    return { valid: false, reason: 'كلمة المرور طويلة جداً.' };
  }
  if (!/[a-z]/.test(trimmed) || !/[A-Z]/.test(trimmed) || !/[0-9]/.test(trimmed) || !/[^a-zA-Z0-9\s]/.test(trimmed)) {
    return {
      valid: false,
      reason: 'يجب أن تحتوي كلمة المرور على حروف كبيرة وصغيرة وأرقام ورموز خاصة.',
    };
  }
  return { valid: true };
}

function readCredentials(): StoredCredentials | null {
  try {
    if (!fs.existsSync(CREDENTIALS_FILE)) return null;
    const raw = fs.readFileSync(CREDENTIALS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredCredentials>;
    if (typeof parsed.passwordHash !== 'string' || !parsed.passwordHash.startsWith('scrypt:')) {
      return null;
    }
    return {
      version: 1,
      passwordHash: parsed.passwordHash,
      twoFactorEnabled: Boolean(parsed.twoFactorEnabled),
      twoFactorSecretEnc: parsed.twoFactorSecretEnc,
      pendingTwoFactorSecretEnc: parsed.pendingTwoFactorSecretEnc,
      lastUsedTotpStep:
        typeof parsed.lastUsedTotpStep === 'number' && Number.isInteger(parsed.lastUsedTotpStep)
          ? parsed.lastUsedTotpStep
          : undefined,
      recoveryCodeHashes: Array.isArray(parsed.recoveryCodeHashes) ? parsed.recoveryCodeHashes : [],
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

function writeCredentials(creds: StoredCredentials): void {
  atomicWriteJson(CREDENTIALS_FILE, creds);
}

function readSecurityState(): StoredSecurityState {
  try {
    if (!fs.existsSync(SECURITY_STATE_FILE)) {
      return {
        failedAttemptsByIp: {},
        globalLockout: { count: 0, lastFailedAt: 0, lockedUntil: 0 },
        logs: [],
        alerts: [],
      };
    }
    const raw = fs.readFileSync(SECURITY_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredSecurityState>;
    return {
      failedAttemptsByIp: parsed.failedAttemptsByIp ?? {},
      globalLockout: parsed.globalLockout ?? { count: 0, lastFailedAt: 0, lockedUntil: 0 },
      logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, MAX_LOG_ENTRIES) : [],
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts.slice(0, MAX_ALERT_ENTRIES) : [],
    };
  } catch {
    return {
      failedAttemptsByIp: {},
      globalLockout: { count: 0, lastFailedAt: 0, lockedUntil: 0 },
      logs: [],
      alerts: [],
    };
  }
}

function writeSecurityState(state: StoredSecurityState): void {
  state.logs = state.logs.slice(0, MAX_LOG_ENTRIES);
  state.alerts = state.alerts.slice(0, MAX_ALERT_ENTRIES);
  atomicWriteJson(SECURITY_STATE_FILE, state);
}

export function maskIp(ip: string): string {
  const clean = ip.trim();
  if (clean.includes('.')) {
    const parts = clean.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
  }
  if (clean.includes(':')) {
    const parts = clean.split(':');
    return `${parts.slice(0, 3).join(':')}::`;
  }
  return clean.slice(0, 16) || 'unknown';
}

export function hashUserAgent(ua: string | undefined): string {
  return crypto
    .createHash('sha256')
    .update(ua || 'unknown')
    .digest('hex')
    .slice(0, 16);
}

export function appendSecurityLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
  const state = readSecurityState();
  const item: AuditLogEntry = {
    id: `sec_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
    ip: maskIp(entry.ip),
  };
  state.logs.unshift(item);
  writeSecurityState(state);
  return item;
}

export function pushSecurityAlert(alert: Omit<SecurityAlert, 'id' | 'timestamp' | 'acknowledged'>): SecurityAlert {
  const state = readSecurityState();
  const item: SecurityAlert = {
    id: `alt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    timestamp: new Date().toISOString(),
    acknowledged: false,
    ...alert,
    ip: maskIp(alert.ip),
  };
  state.alerts.unshift(item);
  writeSecurityState(state);
  return item;
}

// Pluggable session & revocation store (in-memory for single-node; replaceable with Redis in multi-instance setups)
export interface SessionStoreAdapter {
  getSession(id: string): ActiveSession | undefined;
  setSession(id: string, session: ActiveSession): void;
  deleteSession(id: string): boolean;
  revokeSession(id: string, expiresAt: number): void;
  isRevoked(id: string, now: number): boolean;
  entries(): IterableIterator<[string, ActiveSession]>;
  clear(): void;
}

class InMemorySessionStore implements SessionStoreAdapter {
  private readonly sessions = new Map<string, ActiveSession>();
  private readonly revoked = new Map<string, number>();

  getSession(id: string) {
    return this.sessions.get(id);
  }
  setSession(id: string, session: ActiveSession) {
    this.sessions.set(id, session);
  }
  deleteSession(id: string) {
    return this.sessions.delete(id);
  }
  revokeSession(id: string, expiresAt: number) {
    this.sessions.delete(id);
    this.revoked.set(id, expiresAt);
    if (this.revoked.size > 2000) {
      const now = Date.now();
      for (const [k, exp] of this.revoked.entries()) {
        if (now > exp) this.revoked.delete(k);
      }
    }
  }
  isRevoked(id: string, now: number) {
    const exp = this.revoked.get(id);
    if (!exp) return false;
    if (now > exp) {
      this.revoked.delete(id);
      return false;
    }
    return true;
  }
  entries() {
    return this.sessions.entries();
  }
  clear() {
    const exp = Date.now() + MAX_SESSION_LIFETIME_MS;
    for (const [id, sess] of this.sessions.entries()) {
      this.revoked.set(id, Math.max(exp, sess.expiresAt));
    }
    this.sessions.clear();
  }
}

const sessionStore: SessionStoreAdapter = new InMemorySessionStore();
const pendingChallenges = new Map<string, PendingChallenge>();
const totpReplayGuard = new Map<string, number>(); // key -> lastAcceptedStep

function signTokenPayload(payloadB64: string): string {
  return crypto.createHmac('sha256', getSessionSigningKey()).update(payloadB64).digest('base64url');
}

function issueSignedToken(kind: 'session' | 'challenge', id: string): string {
  const payloadB64 = Buffer.from(JSON.stringify({ k: kind, id }), 'utf8').toString('base64url');
  const sig = signTokenPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

function parseAndVerifySignedToken(token: string, expectedKind: 'session' | 'challenge'): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;
  let expectedSig: string;
  try {
    expectedSig = signTokenPayload(payloadB64);
  } catch {
    return null;
  }
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      k?: string;
      id?: string;
    };
    if (parsed.k !== expectedKind || typeof parsed.id !== 'string') return null;
    return parsed.id;
  } catch {
    return null;
  }
}

export function isAdminAuthConfigured(): boolean {
  if (getEnvPasswordSource() !== null) return true;
  return readCredentials() !== null;
}

export function getEnvPasswordSource(): 'ADMIN_PASSWORD' | 'ADMIN_PASSWORD_HASH' | null {
  // Strictly disable plaintext ADMIN_PASSWORD in production mode
  if (process.env.NODE_ENV !== 'production' && process.env.ADMIN_PASSWORD?.trim()) {
    return 'ADMIN_PASSWORD';
  }
  if (SCRYPT_HASH_REGEX.test(process.env.ADMIN_PASSWORD_HASH?.trim() || '')) {
    return 'ADMIN_PASSWORD_HASH';
  }
  return null;
}

export function getAdminAuthStatus(): {
  needsBootstrap: boolean;
  ownerLockedBootstrap: true;
  twoFactorEnabled: boolean;
  envPasswordOverride: boolean;
  envPasswordSource: 'ADMIN_PASSWORD' | 'ADMIN_PASSWORD_HASH' | null;
  keyMode: 'env' | 'vault';
} {
  const creds = readCredentials();
  const envSource = getEnvPasswordSource();
  return {
    needsBootstrap: !envSource && !creds,
    ownerLockedBootstrap: true,
    twoFactorEnabled: Boolean(creds?.twoFactorEnabled),
    envPasswordOverride: Boolean(envSource),
    envPasswordSource: envSource,
    keyMode: getVaultKeyMode(),
  };
}

export interface AdminVaultPayload {
  version: 1;
  passwordHash: string;
  twoFactorEnabled: boolean;
  twoFactorSecretEnc?: string;
  recoveryCodeHashes: string[];
  keyMode: 'env' | 'vault';
  vaultKeyHex?: string;
  updatedAtIso: string;
}

const SCRYPT_HASH_REGEX = /^scrypt:[0-9a-fA-F]{64}:[0-9a-fA-F]{128}$/;
const ENC_ENVELOPE_REGEX = /^[0-9a-fA-F]{24}:[0-9a-fA-F]{32}:[0-9a-fA-F]+$/;

export function exportAdminVaultPayload(): AdminVaultPayload | null {
  const creds = readCredentials();
  if (!creds || !SCRYPT_HASH_REGEX.test(creds.passwordHash)) return null;
  const rawHashes = creds.recoveryCodeHashes ?? [];
  if (
    !Array.isArray(rawHashes) ||
    rawHashes.length > 12 ||
    !rawHashes.every((h) => typeof h === 'string' && SCRYPT_HASH_REGEX.test(h)) ||
    new Set(rawHashes).size !== rawHashes.length
  ) {
    // Do not silently strip corrupted or duplicate recovery codes when exporting the vault.
    return null;
  }
  const keyMode = getVaultKeyMode();
  const payload: AdminVaultPayload = {
    version: 1,
    passwordHash: creds.passwordHash,
    twoFactorEnabled: Boolean(creds.twoFactorEnabled),
    recoveryCodeHashes: [...rawHashes],
    keyMode,
    updatedAtIso: creds.updatedAt || new Date().toISOString(),
  };
  if (
    typeof creds.twoFactorSecretEnc === 'string' &&
    creds.twoFactorSecretEnc.length <= 1024 &&
    ENC_ENVELOPE_REGEX.test(creds.twoFactorSecretEnc)
  ) {
    payload.twoFactorSecretEnc = creds.twoFactorSecretEnc;
  }
  // Never export raw vaultKeyHex alongside twoFactorSecretEnc (key separation / defense-in-depth).
  // Keys stay exclusively in Secret Manager / ADMIN_SESSION_SECRET or local 0o600 .security/master.key.
  return payload;
}

export function restoreAdminVaultFromOwner(
  rawVault: unknown,
  ip: string,
  actorEmail: string
): {
  ok: boolean;
  action?: 'restored' | 'kept_local';
  twoFactorEnabled?: boolean;
  code?: string;
  error?: string;
} {
  if (!rawVault || typeof rawVault !== 'object') {
    return { ok: false, error: 'بيانات الخزنة السحابية غير صالحة.' };
  }
  const v = rawVault as Record<string, unknown>;
  const passwordHash = typeof v.passwordHash === 'string' ? v.passwordHash.trim() : '';
  if (!SCRYPT_HASH_REGEX.test(passwordHash)) {
    return { ok: false, error: 'بصمة كلمة المرور في الخزنة غير صالحة.' };
  }
  const twoFactorEnabled = Boolean(v.twoFactorEnabled);
  const rawEnc =
    typeof v.twoFactorSecretEnc === 'string' ? v.twoFactorSecretEnc.trim() : '';
  if (rawEnc && (rawEnc.length > 1024 || !ENC_ENVELOPE_REGEX.test(rawEnc))) {
    return {
      ok: false,
      error: 'صيغة سر المصادقة الثنائية المشفّر في الخزنة غير صالحة.',
    };
  }
  const twoFactorSecretEnc = rawEnc || undefined;
  const keyMode: 'env' | 'vault' = v.keyMode === 'env' ? 'env' : 'vault';
  const rawVaultKey =
    typeof v.vaultKeyHex === 'string' ? v.vaultKeyHex.trim() : '';
  if (rawVaultKey && twoFactorSecretEnc) {
    return {
      ok: false,
      code: 'LEGACY_VAULT_KEY_COLOCATED',
      error: 'مرفوض أمنياً: لا يُسمح بتخزين vaultKeyHex بجانب twoFactorSecretEnc في نفس الخزنة.',
    };
  }
  const vaultKeyHex =
    rawVaultKey && /^[0-9a-fA-F]{64}$/.test(rawVaultKey) ? rawVaultKey : undefined;

  // Strictly validate recoveryCodeHashes: reject missing, non-array, >12, malformed, or duplicate entries
  // instead of silently stripping them. Empty array [] remains valid for legacy/non-2FA/exhausted vaults.
  if (!('recoveryCodeHashes' in v) || !Array.isArray(v.recoveryCodeHashes)) {
    return {
      ok: false,
      error: 'مرفوض: حقل رموز الاسترداد (recoveryCodeHashes) مفقود أو غير صالح في الخزنة.',
    };
  }
  if (v.recoveryCodeHashes.length > 12) {
    return {
      ok: false,
      error: 'مرفوض: عدد رموز الاسترداد (recoveryCodeHashes) يتجاوز الحد الأقصى المسموح (12).',
    };
  }
  const recoveryCodeHashes: string[] = [];
  const seenRecoveryHashes = new Set<string>();
  for (let i = 0; i < v.recoveryCodeHashes.length; i += 1) {
    const entry = v.recoveryCodeHashes[i];
    if (typeof entry !== 'string' || !SCRYPT_HASH_REGEX.test(entry)) {
      return {
        ok: false,
        error: `مرفوض: رمز الاسترداد رقم ${i + 1} في الخزنة غير صالح أو تالف.`,
      };
    }
    if (seenRecoveryHashes.has(entry)) {
      return {
        ok: false,
        error: 'مرفوض: تحتوي الخزنة على رموز استرداد مكررة (recoveryCodeHashes).',
      };
    }
    seenRecoveryHashes.add(entry);
    recoveryCodeHashes.push(entry);
  }

  const updatedAtIso =
    typeof v.updatedAtIso === 'string' && v.updatedAtIso.length >= 10 && v.updatedAtIso.length <= 64
      ? v.updatedAtIso
      : new Date().toISOString();

  if (twoFactorEnabled && !twoFactorSecretEnc) {
    return {
      ok: false,
      error: 'بيانات الخزنة غير مكتملة: تم تفعيل 2FA بدون سر تشفير صالح.',
    };
  }

  const existing = readCredentials();
  if (existing) {
    const existingMs = Date.parse(existing.updatedAt || '');
    const incomingMs = Date.parse(updatedAtIso);
    if (Number.isFinite(existingMs) && Number.isFinite(incomingMs) && existingMs >= incomingMs) {
      return {
        ok: true,
        action: 'kept_local',
        twoFactorEnabled: Boolean(existing.twoFactorEnabled),
      };
    }
  }

  if (keyMode === 'vault' && vaultKeyHex && !hasEnvMasterSecret()) {
    saveVaultMasterKeyHex(vaultKeyHex);
  }

  // Only mark 2FA active if the stored encrypted secret can actually be decrypted with the active key
  let finalTwoFactorEnabled = twoFactorEnabled;
  let finalTwoFactorSecretEnc = twoFactorSecretEnc;
  if (twoFactorEnabled && twoFactorSecretEnc) {
    const checkDecrypt = decryptAtRest(twoFactorSecretEnc);
    if (!checkDecrypt) {
      return {
        ok: false,
        error: 'تعذّر فك تشفير مفتاح المصادقة الثنائية 2FA. تأكد من تطابق ADMIN_SESSION_SECRET إن كان مفعلاً.',
      };
    }
  } else {
    finalTwoFactorEnabled = false;
    finalTwoFactorSecretEnc = undefined;
  }

  const nextCreds: StoredCredentials = {
    version: 1,
    passwordHash,
    twoFactorEnabled: finalTwoFactorEnabled,
    ...(finalTwoFactorSecretEnc ? { twoFactorSecretEnc: finalTwoFactorSecretEnc } : {}),
    recoveryCodeHashes,
    updatedAt: updatedAtIso,
  };
  writeCredentials(nextCreds);

  appendSecurityLog({
    category: 'auth',
    action: 'admin_vault_restored_from_cloud',
    actor: actorEmail,
    ip,
    severity: 'info',
    details: `تمت استعادة كلمة المرور المشفّرة${finalTwoFactorEnabled ? ' والمصادقة الثنائية 2FA' : ''} من الخزنة السحابية الموثقة للمالك.`,
  });

  return {
    ok: true,
    action: 'restored',
    twoFactorEnabled: finalTwoFactorEnabled,
  };
}

function decryptWithRawKeyHex(payload: string, keyHex: string): string | null {
  const parts = payload.split(':');
  if (parts.length !== 3 || !/^[0-9a-fA-F]{64}$/.test(keyHex)) return null;
  try {
    const key = Buffer.from(keyHex, 'hex');
    const iv = Buffer.from(parts[0], 'hex');
    const tag = Buffer.from(parts[1], 'hex');
    const encrypted = Buffer.from(parts[2], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function migrateLegacyAdminVaultFromOwner(
  rawVault: unknown,
  ip: string,
  actorEmail: string
): {
  ok: boolean;
  twoFactorEnabled?: boolean;
  cleanedVault?: AdminVaultPayload | null;
  code?: string;
  error?: string;
} {
  if (!rawVault || typeof rawVault !== 'object') {
    return { ok: false, error: 'بيانات الخزنة السحابية غير صالحة.' };
  }
  const v = rawVault as Record<string, unknown>;
  const passwordHash = typeof v.passwordHash === 'string' ? v.passwordHash.trim() : '';
  if (!SCRYPT_HASH_REGEX.test(passwordHash)) {
    return { ok: false, error: 'بصمة كلمة المرور في الخزنة غير صالحة.' };
  }
  const twoFactorEnabled = Boolean(v.twoFactorEnabled);
  const rawEnc =
    typeof v.twoFactorSecretEnc === 'string' ? v.twoFactorSecretEnc.trim() : '';
  if (rawEnc && (rawEnc.length > 1024 || !ENC_ENVELOPE_REGEX.test(rawEnc))) {
    return {
      ok: false,
      error: 'صيغة سر المصادقة الثنائية المشفّر في الخزنة غير صالحة.',
    };
  }
  const twoFactorSecretEnc = rawEnc || undefined;
  const rawVaultKey =
    typeof v.vaultKeyHex === 'string' ? v.vaultKeyHex.trim() : '';
  if (rawVaultKey && !/^[0-9a-fA-F]{64}$/.test(rawVaultKey)) {
    return { ok: false, error: 'صيغة مفتاح الخزنة القديم (vaultKeyHex) غير صالحة.' };
  }
  const vaultKeyHex = rawVaultKey || undefined;
  if (!vaultKeyHex) {
    return {
      ok: false,
      code: 'NOT_LEGACY_COLOCATED',
      error: 'الخزنة الحالية لا تحتوي على مفتاح قديم يحتاج إلى ترقية.',
    };
  }

  // Strictly validate recoveryCodeHashes — never silently strip malformed or duplicate items.
  if (!('recoveryCodeHashes' in v) || !Array.isArray(v.recoveryCodeHashes)) {
    return {
      ok: false,
      error: 'مرفوض: حقل رموز الاسترداد (recoveryCodeHashes) مفقود أو غير صالح في الخزنة.',
    };
  }
  if (v.recoveryCodeHashes.length > 12) {
    return {
      ok: false,
      error: 'مرفوض: عدد رموز الاسترداد (recoveryCodeHashes) يتجاوز الحد الأقصى المسموح (12).',
    };
  }
  const recoveryCodeHashes: string[] = [];
  const seenRecoveryHashes = new Set<string>();
  for (let i = 0; i < v.recoveryCodeHashes.length; i += 1) {
    const entry = v.recoveryCodeHashes[i];
    if (typeof entry !== 'string' || !SCRYPT_HASH_REGEX.test(entry)) {
      return {
        ok: false,
        error: `مرفوض: رمز الاسترداد رقم ${i + 1} في الخزنة غير صالح أو تالف.`,
      };
    }
    if (seenRecoveryHashes.has(entry)) {
      return {
        ok: false,
        error: 'مرفوض: تحتوي الخزنة على رموز استرداد مكررة (recoveryCodeHashes).',
      };
    }
    seenRecoveryHashes.add(entry);
    recoveryCodeHashes.push(entry);
  }

  const incomingUpdatedAtIso =
    typeof v.updatedAtIso === 'string' && v.updatedAtIso.length >= 10 && v.updatedAtIso.length <= 64
      ? v.updatedAtIso
      : new Date().toISOString();

  if (twoFactorEnabled && !twoFactorSecretEnc) {
    return {
      ok: false,
      error: 'بيانات الخزنة غير مكتملة: تم تفعيل 2FA بدون سر تشفير صالح.',
    };
  }

  const existing = readCredentials();
  if (existing) {
    const existingMs = Date.parse(existing.updatedAt || '');
    const incomingMs = Date.parse(incomingUpdatedAtIso);
    if (Number.isFinite(existingMs) && Number.isFinite(incomingMs) && existingMs > incomingMs) {
      return {
        ok: false,
        code: 'LOCAL_CREDENTIALS_NEWER',
        error: 'توجد بيانات إدارة محلية أحدث من الخزنة السحابية القديمة؛ تم إيقاف الترحيل لحماية البيانات.',
      };
    }
  }

  let finalTwoFactorEnabled = twoFactorEnabled;
  let finalTwoFactorSecretEnc = twoFactorSecretEnc;
  let finalUpdatedAtIso = incomingUpdatedAtIso;

  if (twoFactorEnabled && twoFactorSecretEnc) {
    const decryptedWithActive = (() => {
      try {
        return decryptAtRest(twoFactorSecretEnc);
      } catch {
        return null;
      }
    })();

    if (!decryptedWithActive) {
      // Verify legacy key decrypts the envelope in memory BEFORE persisting anything
      const decryptedWithLegacy = decryptWithRawKeyHex(twoFactorSecretEnc, vaultKeyHex);
      if (!decryptedWithLegacy) {
        return {
          ok: false,
          code: 'TWO_FACTOR_DECRYPT_FAILED',
          error: 'تعذّر فك تشفير سر المصادقة الثنائية (2FA) باستخدام مفتاح الخزنة القديم.',
        };
      }

      if (hasEnvMasterSecret()) {
        // Re-encrypt under ADMIN_SESSION_SECRET in memory without ever writing vaultKeyHex to disk
        finalTwoFactorSecretEnc = encryptAtRest(decryptedWithLegacy);
        finalUpdatedAtIso = new Date().toISOString();
      } else if (process.env.NODE_ENV !== 'production') {
        // Move legacy key to local 0o600 .security/master.key (separate from Firestore)
        saveVaultMasterKeyHex(vaultKeyHex);
        if (!decryptAtRest(twoFactorSecretEnc)) {
          return {
            ok: false,
            code: 'TWO_FACTOR_DECRYPT_FAILED',
            error: 'تعذّر التحقق من فك تشفير سر المصادقة الثنائية (2FA) بعد فصل المفتاح محلياً.',
          };
        }
      } else {
        return {
          ok: false,
          code: 'TWO_FACTOR_DECRYPT_FAILED',
          error: 'يرجى ضبط المتغير السري ADMIN_SESSION_SECRET في إعدادات البيئة قبل ترقية الخزنة القديمة في وضع الإنتاج.',
        };
      }
    }
  } else {
    finalTwoFactorEnabled = false;
    finalTwoFactorSecretEnc = undefined;
  }

  const nextCreds: StoredCredentials = {
    version: 1,
    passwordHash,
    twoFactorEnabled: finalTwoFactorEnabled,
    ...(finalTwoFactorSecretEnc ? { twoFactorSecretEnc: finalTwoFactorSecretEnc } : {}),
    recoveryCodeHashes,
    updatedAt: finalUpdatedAtIso,
  };
  writeCredentials(nextCreds);

  const cleanedVault = exportAdminVaultPayload();
  appendSecurityLog({
    category: 'auth',
    action: 'admin_vault_legacy_migrated',
    actor: actorEmail,
    ip,
    severity: 'critical',
    details: hasEnvMasterSecret()
      ? 'تمت ترقية الخزنة القديمة وإعادة تشفير 2FA باستخدام ADMIN_SESSION_SECRET تمهيداً لحذف vaultKeyHex من السحابة.'
      : 'تمت ترقية الخزنة القديمة وفصل مفتاح التشفير إلى .security/master.key تمهيداً لحذف vaultKeyHex من السحابة.',
  });

  return {
    ok: true,
    twoFactorEnabled: finalTwoFactorEnabled,
    cleanedVault,
  };
}

export function bootstrapFirstAdminPassword(password: string, ip: string): { ok: boolean; error?: string } {
  if (isAdminAuthConfigured()) {
    return { ok: false, error: 'تم إعداد كلمة مرور المدير مسبقاً.' };
  }
  const check = validateStrongPassword(password);
  if (!check.valid) {
    return { ok: false, error: check.reason };
  }
  const creds: StoredCredentials = {
    version: 1,
    passwordHash: hashSecretScrypt(password.trim()),
    twoFactorEnabled: false,
    recoveryCodeHashes: [],
    updatedAt: new Date().toISOString(),
  };
  writeCredentials(creds);
  appendSecurityLog({
    category: 'auth',
    action: 'admin_password_bootstrapped',
    actor: 'admin',
    ip,
    severity: 'info',
    details: 'تم إعداد وتشفير كلمة مرور المدير الأولية باستخدام scrypt.',
  });
  return { ok: true };
}

function verifyConfiguredAdminPassword(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed) return false;

  // Never accept plaintext ADMIN_PASSWORD in production
  if (process.env.NODE_ENV !== 'production') {
    const envPlain = process.env.ADMIN_PASSWORD?.trim();
    if (envPlain) {
      const a = crypto.createHash('sha256').update(trimmed).digest();
      const b = crypto.createHash('sha256').update(envPlain).digest();
      return crypto.timingSafeEqual(a, b);
    }
  }

  const envHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (envHash && SCRYPT_HASH_REGEX.test(envHash)) {
    return verifySecretScrypt(trimmed, envHash);
  }

  const creds = readCredentials();
  if (!creds) return false;
  return verifySecretScrypt(trimmed, creds.passwordHash);
}

export function checkLoginLockout(ip: string): { locked: boolean; retryAfterSec: number } {
  const state = readSecurityState();
  const now = Date.now();
  const ipEntry = state.failedAttemptsByIp[ip];
  const ipRemaining = ipEntry && ipEntry.lockedUntil > now ? ipEntry.lockedUntil - now : 0;
  const globalRemaining =
    state.globalLockout && state.globalLockout.lockedUntil > now
      ? state.globalLockout.lockedUntil - now
      : 0;
  const maxRemaining = Math.max(ipRemaining, globalRemaining);
  if (maxRemaining > 0) {
    return { locked: true, retryAfterSec: Math.ceil(maxRemaining / 1000) };
  }
  return { locked: false, retryAfterSec: 0 };
}

function recordFailedLoginAttempt(ip: string, reason: string): { lockedNow: boolean; remainingAttempts: number } {
  const state = readSecurityState();
  const now = Date.now();

  // Reset counter if last failure was > 30 minutes ago
  const prevIp = state.failedAttemptsByIp[ip];
  const nextIpCount = prevIp && now - prevIp.lastFailedAt < 30 * 60 * 1000 ? prevIp.count + 1 : 1;
  const ipLockedUntil = nextIpCount >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_DURATION_MS : 0;
  state.failedAttemptsByIp[ip] = {
    count: nextIpCount,
    lastFailedAt: now,
    lockedUntil: ipLockedUntil,
  };

  const prevGlobal = state.globalLockout;
  const nextGlobalCount =
    now - prevGlobal.lastFailedAt < GLOBAL_LOCKOUT_WINDOW_MS ? prevGlobal.count + 1 : 1;
  // Higher global threshold prevents a single attacker from easily locking out the real owner (DoS),
  // while keeping strict per-IP lockout at 5 attempts for 15 minutes.
  const globalLockedUntil =
    nextGlobalCount >= GLOBAL_LOCKOUT_THRESHOLD ? now + GLOBAL_LOCKOUT_DURATION_MS : 0;
  state.globalLockout = {
    count: nextGlobalCount,
    lastFailedAt: now,
    lockedUntil: globalLockedUntil,
  };

  // Prune old IPs
  const entries = Object.entries(state.failedAttemptsByIp);
  if (entries.length > 200) {
    for (const [k, v] of entries) {
      if (now - v.lastFailedAt > 60 * 60 * 1000) delete state.failedAttemptsByIp[k];
    }
  }

  writeSecurityState(state);

  const lockedNow = ipLockedUntil > now || globalLockedUntil > now;
  appendSecurityLog({
    category: 'auth',
    action: lockedNow ? 'admin_account_locked' : 'admin_login_failed',
    actor: 'anonymous',
    ip,
    severity: lockedNow ? 'critical' : 'warning',
    details: `${reason} (محاولة رقم ${nextIpCount} من ${MAX_FAILED_ATTEMPTS}).`,
  });

  if (nextIpCount >= 3 || lockedNow) {
    pushSecurityAlert({
      severity: lockedNow ? 'critical' : 'warning',
      category: 'auth_bruteforce',
      ip,
      title: lockedNow ? 'قفل مؤقت لحساب الإدارة' : 'محاولات دخول فاشلة متكررة',
      message: lockedNow
        ? `تم قفل تسجيل الدخول مؤقتاً لمدة 15 دقيقة بعد ${nextIpCount} محاولات فاشلة.`
        : `رُصدت ${nextIpCount} محاولات دخول فاشلة متتالية على لوحة الإدارة.`,
    });
  }

  return {
    lockedNow,
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - nextIpCount),
  };
}

function clearFailedAttempts(ip: string): void {
  const state = readSecurityState();
  delete state.failedAttemptsByIp[ip];
  state.globalLockout = { count: 0, lastFailedAt: 0, lockedUntil: 0 };
  writeSecurityState(state);
}

export function createAdminSession(ip: string, userAgent: string | undefined, twoFactorVerified: boolean): {
  token: string;
  session: ActiveSession;
} {
  const now = Date.now();
  const id = crypto.randomBytes(24).toString('hex');
  const session: ActiveSession = {
    id,
    actor: 'admin',
    ip,
    userAgentHash: hashUserAgent(userAgent),
    createdAt: now,
    lastActivityAt: now,
    expiresAt: now + MAX_SESSION_LIFETIME_MS,
    twoFactorVerified,
  };
  sessionStore.setSession(id, session);
  return {
    token: issueSignedToken('session', id),
    session,
  };
}

export function loginAdminStep1(params: {
  password: string;
  ip: string;
  userAgent?: string;
}):
  | { ok: true; requires2FA: true; challengeToken: string }
  | { ok: true; requires2FA: false; sessionToken: string; expiresInSec: number; idleTimeoutSec: number }
  | { ok: false; status: number; code: string; error: string; retryAfterSec?: number } {
  const { password, ip, userAgent } = params;
  const lock = checkLoginLockout(ip);
  if (lock.locked) {
    return {
      ok: false,
      status: 423,
      code: 'ACCOUNT_LOCKED',
      error: `تم قفل تسجيل الدخول مؤقتاً بسبب محاولات فاشلة متكررة. حاول مجدداً بعد ${Math.ceil(lock.retryAfterSec / 60)} دقيقة.`,
      retryAfterSec: lock.retryAfterSec,
    };
  }

  if (!isAdminAuthConfigured()) {
    return {
      ok: false,
      status: 428,
      code: 'NEEDS_BOOTSTRAP',
      error: 'يجب تعيين كلمة مرور المدير الأولية أولاً.',
    };
  }

  const valid = verifyConfiguredAdminPassword(password);
  if (!valid) {
    const fail = recordFailedLoginAttempt(ip, 'كلمة مرور غير صحيحة');
    return {
      ok: false,
      status: fail.lockedNow ? 423 : 401,
      code: fail.lockedNow ? 'ACCOUNT_LOCKED' : 'INVALID_CREDENTIALS',
      error: fail.lockedNow
        ? 'تم قفل تسجيل الدخول مؤقتاً لمدة 15 دقيقة بعد تجاوز عدد المحاولات المسموح به.'
        : `كلمة المرور غير صحيحة. المتبقي قبل القفل المؤقت: ${fail.remainingAttempts} محاولة.`,
      retryAfterSec: fail.lockedNow ? Math.ceil(LOCKOUT_DURATION_MS / 1000) : undefined,
    };
  }

  const creds = readCredentials();
  if (creds?.twoFactorEnabled && creds.twoFactorSecretEnc) {
    const challengeId = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    pendingChallenges.set(challengeId, {
      id: challengeId,
      ip,
      userAgentHash: hashUserAgent(userAgent),
      createdAt: now,
      expiresAt: now + CHALLENGE_LIFETIME_MS,
      attempts: 0,
    });
    return {
      ok: true,
      requires2FA: true,
      challengeToken: issueSignedToken('challenge', challengeId),
    };
  }

  clearFailedAttempts(ip);
  // Honestly mark twoFactorVerified=false when 2FA is not yet enabled (never falsely claim 2FA verified).
  const { token } = createAdminSession(ip, userAgent, false);
  appendSecurityLog({
    category: 'auth',
    action: 'admin_login_success',
    actor: 'admin',
    ip,
    severity: 'warning',
    details: 'تم تسجيل دخول المدير بنجاح (يوصى بتفعيل المصادقة الثنائية 2FA فوراً لحماية العمليات الحساسة).',
  });

  return {
    ok: true,
    requires2FA: false,
    sessionToken: token,
    expiresInSec: Math.floor(MAX_SESSION_LIFETIME_MS / 1000),
    idleTimeoutSec: Math.floor(IDLE_TIMEOUT_MS / 1000),
  };
}

export function verifyAdminTwoFactorStep(params: {
  challengeToken: string;
  code: string;
  ip: string;
  userAgent?: string;
}):
  | { ok: true; sessionToken: string; usedRecoveryCode: boolean; remainingRecoveryCodes: number; idleTimeoutSec: number }
  | { ok: false; status: number; code: string; error: string } {
  const { challengeToken, code, ip, userAgent } = params;
  const lock = checkLoginLockout(ip);
  if (lock.locked) {
    return {
      ok: false,
      status: 423,
      code: 'ACCOUNT_LOCKED',
      error: `تم قفل محاولات التحقق مؤقتاً. حاول مجدداً بعد ${Math.ceil(lock.retryAfterSec / 60)} دقيقة.`,
    };
  }
  const challengeId = parseAndVerifySignedToken(challengeToken, 'challenge');
  if (!challengeId) {
    return { ok: false, status: 401, code: 'INVALID_CHALLENGE', error: 'انتهت صلاحية جلسة التحقق. أعد إدخال كلمة المرور.' };
  }
  const challenge = pendingChallenges.get(challengeId);
  const now = Date.now();
  if (!challenge || now > challenge.expiresAt) {
    pendingChallenges.delete(challengeId);
    return { ok: false, status: 401, code: 'CHALLENGE_EXPIRED', error: 'انتهت مهلة رمز التحقق الثنائي. يرجى تسجيل الدخول مجدداً.' };
  }
  if (challenge.userAgentHash !== hashUserAgent(userAgent)) {
    pendingChallenges.delete(challengeId);
    return { ok: false, status: 401, code: 'SESSION_MISMATCH', error: 'تغيّر المتصفح أثناء التحقق. يرجى إعادة تسجيل الدخول.' };
  }
  if (challenge.ip && maskIp(challenge.ip) !== maskIp(ip)) {
    appendSecurityLog({
      category: 'auth',
      action: '2fa_ip_subnet_changed',
      actor: 'admin',
      ip,
      severity: 'info',
      details: 'تغيّر عنوان IP أثناء خطوة التحقق الثنائي (تم السماح مع تطابق بصمة المتصفح وقفل المحاولات).',
    });
  }

  const creds = readCredentials();
  if (!creds || !creds.twoFactorEnabled || !creds.twoFactorSecretEnc) {
    return { ok: false, status: 400, code: 'TWO_FACTOR_NOT_ENABLED', error: 'المصادقة الثنائية غير مفعّلة.' };
  }

  const secret = decryptAtRest(creds.twoFactorSecretEnc);
  if (!secret) {
    return { ok: false, status: 500, code: 'TWO_FACTOR_KEY_ERROR', error: 'تعذر فك تشفير مفتاح 2FA.' };
  }

  const cleanCode = code.trim().toUpperCase();
  let verified = false;
  let usedRecoveryCode = false;
  const lastStep = Math.max(creds.lastUsedTotpStep ?? -1, totpReplayGuard.get('admin_totp') ?? -1);

  if (/^\d{6}$/.test(cleanCode)) {
    const check = verifyTotpCodeWithStep(secret, cleanCode, now, 1, lastStep >= 0 ? lastStep : undefined);
    if (check.valid && typeof check.step === 'number') {
      verified = true;
      creds.lastUsedTotpStep = check.step;
      totpReplayGuard.set('admin_totp', check.step);
      creds.updatedAt = new Date().toISOString();
      writeCredentials(creds);
    }
  } else if (cleanCode.length >= 8) {
    const matchIdx = creds.recoveryCodeHashes.findIndex((h) => verifySecretScrypt(cleanCode, h));
    if (matchIdx !== -1) {
      verified = true;
      usedRecoveryCode = true;
      creds.recoveryCodeHashes.splice(matchIdx, 1);
      creds.updatedAt = new Date().toISOString();
      writeCredentials(creds);
    }
  }

  if (!verified) {
    challenge.attempts += 1;
    const fail = recordFailedLoginAttempt(ip, 'رمز المصادقة الثنائية 2FA غير صحيح');
    if (challenge.attempts >= 5 || fail.lockedNow) {
      pendingChallenges.delete(challengeId);
    }
    return {
      ok: false,
      status: fail.lockedNow ? 423 : 401,
      code: fail.lockedNow ? 'ACCOUNT_LOCKED' : 'INVALID_2FA',
      error: fail.lockedNow
        ? 'تم قفل الحساب مؤقتاً بسبب تكرار رموز تحقق خاطئة.'
        : 'رمز التحقق الثنائي غير صحيح.',
    };
  }

  pendingChallenges.delete(challengeId);
  clearFailedAttempts(ip);
  const { token } = createAdminSession(ip, userAgent, true);
  appendSecurityLog({
    category: 'auth',
    action: usedRecoveryCode ? 'admin_login_recovery_code' : 'admin_login_2fa_success',
    actor: 'admin',
    ip,
    severity: usedRecoveryCode ? 'warning' : 'info',
    details: usedRecoveryCode
      ? `تم الدخول باستخدام رمز استرداد أحادي الاستخدام (المتبقي: ${creds.recoveryCodeHashes.length}).`
      : 'تم تسجيل دخول المدير بنجاح مع التحقق الثنائي 2FA.',
  });

  if (usedRecoveryCode) {
    pushSecurityAlert({
      severity: 'warning',
      category: 'recovery_code_used',
      ip,
      title: 'تم استخدام رمز استرداد للدخول',
      message: `تم الدخول إلى لوحة الإدارة باستخدام رمز استرداد الطوارئ. الرموز المتبقية: ${creds.recoveryCodeHashes.length}.`,
    });
  }

  return {
    ok: true,
    sessionToken: token,
    usedRecoveryCode,
    remainingRecoveryCodes: creds.recoveryCodeHashes.length,
    idleTimeoutSec: Math.floor(IDLE_TIMEOUT_MS / 1000),
  };
}

export function verifySessionBearerToken(authHeader: string | undefined, userAgent: string | undefined): {
  valid: boolean;
  session?: ActiveSession;
  reason?: string;
} {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { valid: false, reason: 'missing_token' };
  }
  const token = authHeader.slice(7).trim();
  const sessionId = parseAndVerifySignedToken(token, 'session');
  if (!sessionId) {
    return { valid: false, reason: 'invalid_signature' };
  }
  const now = Date.now();
  if (sessionStore.isRevoked(sessionId, now)) {
    return { valid: false, reason: 'revoked_or_unknown' };
  }
  const session = sessionStore.getSession(sessionId);
  if (!session) {
    return { valid: false, reason: 'revoked_or_unknown' };
  }
  if (now > session.expiresAt) {
    sessionStore.revokeSession(sessionId, now + 60_000);
    return { valid: false, reason: 'session_expired' };
  }
  if (now - session.lastActivityAt > IDLE_TIMEOUT_MS) {
    sessionStore.revokeSession(sessionId, now + 60_000);
    return { valid: false, reason: 'idle_timeout' };
  }
  if (session.userAgentHash !== hashUserAgent(userAgent)) {
    return { valid: false, reason: 'client_mismatch' };
  }
  // If 2FA is currently enabled on the account, strictly reject any session that did not pass 2FA
  const creds = readCredentials();
  if (creds?.twoFactorEnabled && !session.twoFactorVerified) {
    return { valid: false, reason: 'two_factor_required' };
  }
  session.lastActivityAt = now;
  return { valid: true, session };
}

export function revokeSessionByToken(authHeader: string | undefined, ip: string): void {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return;
  const sessionId = parseAndVerifySignedToken(authHeader.slice(7).trim(), 'session');
  if (!sessionId) return;
  const existing = sessionStore.getSession(sessionId);
  if (existing) {
    sessionStore.revokeSession(sessionId, Math.max(Date.now() + MAX_SESSION_LIFETIME_MS, existing.expiresAt));
    appendSecurityLog({
      category: 'auth',
      action: 'admin_logout',
      actor: 'admin',
      ip,
      severity: 'info',
      details: 'تم تسجيل خروج المدير وإبطال رمز الجلسة على الخادم.',
    });
  }
}

export function revokeAllSessions(): void {
  sessionStore.clear();
  pendingChallenges.clear();
}

export async function beginTwoFactorSetup(ip: string): Promise<{
  ok: boolean;
  qrDataUrl?: string;
  manualKey?: string;
  error?: string;
}> {
  const creds = readCredentials();
  if (!creds) {
    return { ok: false, error: 'يجب وجود حساب مدير مهيأ لتفعيل 2FA.' };
  }
  const secret = generateBase32Secret(20);
  const otpAuthUri = buildTotpOtpAuthUri(secret, 'EmranMallAdmin', 'عمران مول');
  const qrDataUrl = await QRCode.toDataURL(otpAuthUri, { width: 220, margin: 1 });
  creds.pendingTwoFactorSecretEnc = encryptAtRest(secret);
  creds.updatedAt = new Date().toISOString();
  writeCredentials(creds);
  appendSecurityLog({
    category: 'auth',
    action: '2fa_setup_initiated',
    actor: 'admin',
    ip,
    severity: 'info',
    details: 'بدأ المدير عملية تهيئة المصادقة الثنائية 2FA.',
  });
  return { ok: true, qrDataUrl, manualKey: secret };
}

export function confirmTwoFactorSetup(code: string, ip: string, currentSessionId?: string): {
  ok: boolean;
  recoveryCodes?: string[];
  error?: string;
} {
  const lock = checkLoginLockout(ip);
  if (lock.locked) {
    return { ok: false, error: 'تم قفل المحاولات مؤقتاً بسبب تكرار الأخطاء.' };
  }
  const creds = readCredentials();
  if (!creds || !creds.pendingTwoFactorSecretEnc) {
    return { ok: false, error: 'لم تبدأ عملية تهيئة المصادقة الثنائية بعد.' };
  }
  const secret = decryptAtRest(creds.pendingTwoFactorSecretEnc);
  if (!secret) {
    return { ok: false, error: 'تعذر قراءة سر التحقق المؤقت.' };
  }
  const check = verifyTotpCodeWithStep(secret, code.trim(), Date.now(), 1);
  if (!check.valid || typeof check.step !== 'number') {
    recordFailedLoginAttempt(ip, 'رمز تأكيد تفعيل 2FA غير صحيح');
    return { ok: false, error: 'الرمز المكوّن من 6 أرقام غير صحيح. تأكد من توقيت الهاتف وأعد المحاولة.' };
  }
  const recoveryCodes = generateRecoveryCodes(8);
  creds.twoFactorEnabled = true;
  creds.twoFactorSecretEnc = creds.pendingTwoFactorSecretEnc;
  creds.lastUsedTotpStep = check.step;
  totpReplayGuard.set('admin_totp', check.step);
  delete creds.pendingTwoFactorSecretEnc;
  creds.recoveryCodeHashes = recoveryCodes.map((rc) => hashSecretScrypt(rc));
  creds.updatedAt = new Date().toISOString();
  writeCredentials(creds);

  // Mark current session verified and revoke any other stale unverified sessions
  for (const [sid, sess] of sessionStore.entries()) {
    if (currentSessionId && sid === currentSessionId) {
      sess.twoFactorVerified = true;
    } else {
      sessionStore.revokeSession(sid, sess.expiresAt);
    }
  }

  appendSecurityLog({
    category: 'auth',
    action: '2fa_enabled',
    actor: 'admin',
    ip,
    severity: 'info',
    details: 'تم تفعيل المصادقة الثنائية 2FA وتوليد 8 رموز استرداد مشفرة وإبطال الجلسات الأخرى.',
  });
  pushSecurityAlert({
    severity: 'warning',
    category: '2fa_changed',
    ip,
    title: 'تم تفعيل المصادقة الثنائية 2FA',
    message: 'تم ربط تطبيق المصادقة الثنائية وتفعيل الحماية المزدوجة على لوحة الإدارة.',
  });

  return { ok: true, recoveryCodes };
}

export function disableTwoFactor(password: string, code: string, ip: string): { ok: boolean; error?: string } {
  const lock = checkLoginLockout(ip);
  if (lock.locked) {
    return { ok: false, error: 'تم قفل المحاولات مؤقتاً بسبب تكرار الأخطاء.' };
  }
  if (!verifyConfiguredAdminPassword(password)) {
    recordFailedLoginAttempt(ip, 'محاولة إيقاف 2FA بكلمة مرور خاطئة');
    return { ok: false, error: 'كلمة المرور الحالية غير صحيحة.' };
  }
  const creds = readCredentials();
  if (!creds || !creds.twoFactorEnabled || !creds.twoFactorSecretEnc) {
    return { ok: false, error: 'المصادقة الثنائية غير مفعّلة حالياً.' };
  }
  const secret = decryptAtRest(creds.twoFactorSecretEnc);
  const lastStep = Math.max(creds.lastUsedTotpStep ?? -1, totpReplayGuard.get('admin_totp') ?? -1);
  const check = secret
    ? verifyTotpCodeWithStep(secret, code.trim(), Date.now(), 1, lastStep >= 0 ? lastStep : undefined)
    : { valid: false };
  if (!check.valid || typeof check.step !== 'number') {
    recordFailedLoginAttempt(ip, 'محاولة إيقاف 2FA برمز تحقق خاطئ أو مكرر');
    return { ok: false, error: 'رمز التحقق الثنائي غير صحيح أو مستخدم مسبقاً.' };
  }
  creds.twoFactorEnabled = false;
  creds.lastUsedTotpStep = check.step;
  totpReplayGuard.set('admin_totp', check.step);
  delete creds.twoFactorSecretEnc;
  delete creds.pendingTwoFactorSecretEnc;
  creds.recoveryCodeHashes = [];
  creds.updatedAt = new Date().toISOString();
  writeCredentials(creds);
  revokeAllSessions();

  appendSecurityLog({
    category: 'auth',
    action: '2fa_disabled',
    actor: 'admin',
    ip,
    severity: 'warning',
    details: 'تم إيقاف المصادقة الثنائية 2FA وإبطال جميع الجلسات النشطة.',
  });
  pushSecurityAlert({
    severity: 'critical',
    category: '2fa_changed',
    ip,
    title: 'تم إيقاف المصادقة الثنائية 2FA',
    message: 'تم تعطيل المصادقة الثنائية لحساب الإدارة وإغلاق الجلسات السابقة. تأكد من أن هذا الإجراء تم بواسطتك.',
  });
  return { ok: true };
}

export function changeAdminPassword(params: {
  currentPassword: string;
  newPassword: string;
  totpCode?: string;
  currentSessionId: string;
  userAgent?: string;
  ip: string;
}): { ok: boolean; sessionToken?: string; error?: string } {
  const { currentPassword, newPassword, totpCode, currentSessionId, userAgent, ip } = params;
  const lock = checkLoginLockout(ip);
  if (lock.locked) {
    return { ok: false, error: 'تم قفل المحاولات مؤقتاً بسبب تكرار الأخطاء.' };
  }
  const envSource = getEnvPasswordSource();
  if (envSource) {
    return {
      ok: false,
      error: `كلمة المرور مُدارة حالياً عبر متغير بيئة الخادم (${envSource}). لتغييرها بأمان، حدّث القيمة من إعدادات Secrets في لوحة المنصة ثم أعد التشغيل.`,
    };
  }
  if (!verifyConfiguredAdminPassword(currentPassword)) {
    recordFailedLoginAttempt(ip, 'محاولة تغيير كلمة المرور بكلمة مرور حالية خاطئة');
    return { ok: false, error: 'كلمة المرور الحالية غير صحيحة.' };
  }
  const creds = readCredentials();
  if (!creds) {
    return { ok: false, error: 'ملف بيانات المدير غير مهيأ.' };
  }
  // Validate new password strength BEFORE consuming a TOTP replay window step.
  const strength = validateStrongPassword(newPassword);
  if (!strength.valid) {
    return { ok: false, error: strength.reason };
  }
  if (creds.twoFactorEnabled && creds.twoFactorSecretEnc) {
    const secret = decryptAtRest(creds.twoFactorSecretEnc);
    const lastStep = Math.max(creds.lastUsedTotpStep ?? -1, totpReplayGuard.get('admin_totp') ?? -1);
    const check =
      secret && totpCode
        ? verifyTotpCodeWithStep(secret, totpCode.trim(), Date.now(), 1, lastStep >= 0 ? lastStep : undefined)
        : { valid: false };
    if (!check.valid || typeof check.step !== 'number') {
      recordFailedLoginAttempt(ip, 'محاولة تغيير كلمة المرور برمز 2FA خاطئ أو مكرر');
      return { ok: false, error: 'يرجى إدخال رمز المصادقة الثنائية 2FA الصحيح لتأكيد تغيير كلمة المرور.' };
    }
    creds.lastUsedTotpStep = check.step;
    totpReplayGuard.set('admin_totp', check.step);
  }

  creds.passwordHash = hashSecretScrypt(newPassword.trim());
  creds.updatedAt = new Date().toISOString();
  writeCredentials(creds);

  // Revoke ALL prior sessions (including old currentSessionId) and issue a fresh rotated session token
  const prevSess = sessionStore.getSession(currentSessionId);
  const was2faVerified = Boolean(prevSess?.twoFactorVerified);
  revokeAllSessions();
  const { token: rotatedToken } = createAdminSession(ip, userAgent, was2faVerified);

  appendSecurityLog({
    category: 'auth',
    action: 'admin_password_changed',
    actor: 'admin',
    ip,
    severity: 'warning',
    details: 'تم تغيير كلمة مرور المدير وإبطال جميع الجلسات القديمة وتدوير رمز الجلسة.',
  });
  pushSecurityAlert({
    severity: 'critical',
    category: 'password_changed',
    ip,
    title: 'تم تغيير كلمة مرور المدير',
    message: 'تم تحديث كلمة مرور الإدارة بنجاح وإغلاق جميع الجلسات السابقة.',
  });

  return { ok: true, sessionToken: rotatedToken };
}

export function recoverAdminWithRecoveryCode(params: {
  recoveryCode: string;
  newPassword: string;
  ip: string;
}): { ok: boolean; remainingRecoveryCodes?: number; error?: string } {
  const { recoveryCode, newPassword, ip } = params;
  const lock = checkLoginLockout(ip);
  if (lock.locked) {
    return { ok: false, error: 'تم قفل المحاولات مؤقتاً. انتظر انتهاء فترة القفل.' };
  }
  const creds = readCredentials();
  if (!creds || creds.recoveryCodeHashes.length === 0) {
    return { ok: false, error: 'لا توجد رموز استرداد فعّالة. يمكنك استعادة الحساب عبر توثيق بريد المالك في Google.' };
  }
  const cleanCode = recoveryCode.trim().toUpperCase();
  const idx = creds.recoveryCodeHashes.findIndex((h) => verifySecretScrypt(cleanCode, h));
  if (idx === -1) {
    recordFailedLoginAttempt(ip, 'محاولة استعادة حساب برمز استرداد غير صحيح');
    return { ok: false, error: 'رمز الاسترداد غير صحيح.' };
  }
  const strength = validateStrongPassword(newPassword);
  if (!strength.valid) {
    return { ok: false, error: strength.reason };
  }

  creds.recoveryCodeHashes.splice(idx, 1);
  creds.passwordHash = hashSecretScrypt(newPassword.trim());
  creds.updatedAt = new Date().toISOString();
  writeCredentials(creds);
  clearFailedAttempts(ip);
  revokeAllSessions();

  appendSecurityLog({
    category: 'auth',
    action: 'admin_account_recovered_via_code',
    actor: 'admin',
    ip,
    severity: 'critical',
    details: 'تمت استعادة حساب المدير وإعادة تعيين كلمة المرور عبر رمز الاسترداد.',
  });
  pushSecurityAlert({
    severity: 'critical',
    category: 'account_recovery',
    ip,
    title: 'تمت استعادة حساب الإدارة',
    message: 'تم استخدام رمز الاسترداد لتعيين كلمة مرور جديدة وإبطال الجلسات السابقة.',
  });

  return { ok: true, remainingRecoveryCodes: creds.recoveryCodeHashes.length };
}

export async function verifyFirebaseOwnerIdToken(params: {
  idToken: string;
  firebaseApiKey: string;
  ownerEmail: string;
  ip: string;
  failureContext?: string;
}): Promise<{ ok: boolean; email?: string; error?: string }> {
  const { idToken, firebaseApiKey, ownerEmail, ip, failureContext } = params;
  if (!idToken || !firebaseApiKey) {
    return { ok: false, error: 'يتطلب هذا الإجراء التحقق بحساب Google المعتمد للمالك.' };
  }

  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) {
      return { ok: false, error: 'تعذّر التحقق من جلسة Google لدى Firebase.' };
    }
    const json = (await resp.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean }>;
    };
    const user = json.users?.[0];
    if (!user || !user.emailVerified || user.email?.toLowerCase() !== ownerEmail.toLowerCase()) {
      recordFailedLoginAttempt(ip, failureContext || 'محاولة تحقق إداري ببريد Google غير مخول');
      return { ok: false, error: 'حساب Google المستخدم ليس هو البريد الموثق للمالك.' };
    }
    return { ok: true, email: user.email };
  } catch {
    return { ok: false, error: 'تعذّر الاتصال بخدمة التحقق من هوية Google.' };
  }
}

export async function recoverAdminWithFirebaseOwnerIdToken(params: {
  idToken: string;
  firebaseApiKey: string;
  ownerEmail: string;
  newPassword: string;
  ip: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { idToken, firebaseApiKey, ownerEmail, newPassword, ip } = params;
  const strength = validateStrongPassword(newPassword);
  if (!strength.valid) {
    return { ok: false, error: strength.reason };
  }

  const verify = await verifyFirebaseOwnerIdToken({
    idToken,
    firebaseApiKey,
    ownerEmail,
    ip,
    failureContext: 'محاولة استعادة حساب ببريد Google غير مخول',
  });
  if (!verify.ok) {
    return { ok: false, error: verify.error };
  }

  const existingCreds = readCredentials();
  const nextCreds: StoredCredentials = {
    version: 1,
    passwordHash: hashSecretScrypt(newPassword.trim()),
    twoFactorEnabled: existingCreds?.twoFactorEnabled ?? false,
    twoFactorSecretEnc: existingCreds?.twoFactorSecretEnc,
    lastUsedTotpStep: existingCreds?.lastUsedTotpStep,
    recoveryCodeHashes: existingCreds?.recoveryCodeHashes ?? [],
    updatedAt: new Date().toISOString(),
  };
  writeCredentials(nextCreds);
  clearFailedAttempts(ip);
  revokeAllSessions();

  appendSecurityLog({
    category: 'auth',
    action: 'admin_account_recovered_via_google_owner',
    actor: ownerEmail,
    ip,
    severity: 'critical',
    details: 'تمت استعادة كلمة مرور المدير وتوثيق الهوية عبر حساب Google الرسمي للمالك.',
  });
  pushSecurityAlert({
    severity: 'critical',
    category: 'account_recovery',
    ip,
    title: 'استعادة كلمة مرور المدير عبر Google',
    message: 'تمت إعادة تعيين كلمة مرور لوحة الإدارة بعد التحقق من حساب المالك الموثّق.',
  });

  return { ok: true };
}

export function getSecurityOverview(): {
  twoFactorEnabled: boolean;
  recoveryCodesRemaining: number;
  activeSessionCount: number;
  idleTimeoutMinutes: number;
  envPasswordOverride: boolean;
  envPasswordSource: 'ADMIN_PASSWORD' | 'ADMIN_PASSWORD_HASH' | null;
  logs: AuditLogEntry[];
  alerts: SecurityAlert[];
  backups: BackupSummary[];
} {
  const creds = readCredentials();
  const state = readSecurityState();
  const envSource = getEnvPasswordSource();
  const now = Date.now();
  let activeCount = 0;
  for (const [id, sess] of sessionStore.entries()) {
    if (now > sess.expiresAt || now - sess.lastActivityAt > IDLE_TIMEOUT_MS) {
      sessionStore.deleteSession(id);
    } else {
      activeCount += 1;
    }
  }
  return {
    twoFactorEnabled: Boolean(creds?.twoFactorEnabled),
    recoveryCodesRemaining: creds?.recoveryCodeHashes.length ?? 0,
    activeSessionCount: activeCount,
    idleTimeoutMinutes: Math.floor(IDLE_TIMEOUT_MS / 60_000),
    envPasswordOverride: Boolean(envSource),
    envPasswordSource: envSource,
    logs: state.logs.slice(0, 120),
    alerts: state.alerts.slice(0, 50),
    backups: listBackupSummaries(),
  };
}

export function acknowledgeSecurityAlert(alertId: string): boolean {
  const state = readSecurityState();
  const target = state.alerts.find((a) => a.id === alertId);
  if (!target) return false;
  target.acknowledged = true;
  writeSecurityState(state);
  return true;
}

export function acknowledgeAllSecurityAlerts(): void {
  const state = readSecurityState();
  for (const a of state.alerts) a.acknowledged = true;
  writeSecurityState(state);
}

// ==================== AUTOMATIC BACKUPS & RESTORE ====================

export interface BackupAnalyticsSnapshot {
  dailyVisits?: unknown[];
  searchStats?: unknown[];
  searchQueries?: unknown[];
  productSearches?: unknown[];
  securityLogs?: unknown[];
}

function computeBackupSha256(payloadWithoutHash: Record<string, unknown>): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(payloadWithoutHash, null, 2))
    .digest('hex');
}

function verifyBackupChecksum(fullData: Record<string, unknown>): boolean {
  const storedHash = typeof fullData.sha256 === 'string' ? fullData.sha256.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{64}$/.test(storedHash)) return false;
  const { sha256: _ignored, ...payloadWithoutHash } = fullData;
  const expectedHash = computeBackupSha256(payloadWithoutHash).toLowerCase();
  const a = Buffer.from(storedHash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const SECRET_BACKUP_KEYS = new Set([
  'password',
  'passwordHash',
  'twoFactorSecretEnc',
  'pendingTwoFactorSecretEnc',
  'recoveryCodeHashes',
  'vaultKeyHex',
  'sessionToken',
  'apiKey',
  'secret',
]);

function stripSecretsForBackup(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => stripSecretsForBackup(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_BACKUP_KEYS.has(k)) continue;
    out[k] = stripSecretsForBackup(v, depth + 1);
  }
  return out;
}

export function saveBackupSnapshot(params: {
  trigger: 'auto' | 'manual' | 'pre-restore';
  categories: unknown[];
  products: unknown[];
  flyers: unknown[];
  settings: Record<string, unknown>;
  analytics?: BackupAnalyticsSnapshot;
  ip?: string;
}): BackupSummary {
  ensureSecurityDirectories();
  const id = `bkp_${new Date().toISOString().replace(/[:.]/g, '-')}_${crypto.randomBytes(3).toString('hex')}`;
  const cleanAnalytics = params.analytics
    ? (stripSecretsForBackup(params.analytics) as BackupAnalyticsSnapshot)
    : undefined;
  const hasAnalytics = Boolean(
    cleanAnalytics &&
      Object.values(cleanAnalytics).some((arr) => Array.isArray(arr) && arr.length > 0)
  );
  const payload: Record<string, unknown> = {
    version: hasAnalytics ? 3 : 2,
    id,
    createdAt: new Date().toISOString(),
    trigger: params.trigger,
    categories: stripSecretsForBackup(params.categories),
    products: stripSecretsForBackup(params.products),
    flyers: stripSecretsForBackup(params.flyers),
    settings: stripSecretsForBackup(params.settings),
    ...(hasAnalytics ? { analytics: cleanAnalytics } : {}),
  };
  const sha256 = computeBackupSha256(payload);
  const fullJson = JSON.stringify({ ...payload, sha256 }, null, 2);
  const filePath = path.join(BACKUPS_DIR, `${id}.json`);
  fs.writeFileSync(filePath, fullJson, {
    encoding: 'utf8',
    mode: 0o600,
  });

  // Rotate older backups
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();
  for (const oldFile of files.slice(MAX_BACKUP_FILES)) {
    try {
      fs.unlinkSync(path.join(BACKUPS_DIR, oldFile));
    } catch {
      // ignore cleanup failure
    }
  }

  appendSecurityLog({
    category: 'backup',
    action: params.trigger === 'auto' ? 'auto_backup_created' : 'manual_backup_created',
    actor: params.trigger === 'auto' ? 'system' : 'admin',
    ip: params.ip ?? '127.0.0.1',
    severity: 'info',
    targetId: id,
    details: `نسخة احتياطية (${params.trigger}): ${params.products.length} منتج، ${params.categories.length} قسم، ${params.flyers.length} صفحة مجلة${hasAnalytics ? ' + لقطة الإحصاءات وسجلات الأمان' : ''}.`,
  });

  return {
    id,
    createdAt: String(payload.createdAt),
    trigger: params.trigger,
    productCount: params.products.length,
    categoryCount: params.categories.length,
    flyerCount: params.flyers.length,
    hasAnalytics,
    integrityVerified: true,
    sizeBytes: Buffer.byteLength(fullJson, 'utf8'),
    sha256,
  };
}

export function listBackupSummaries(): BackupSummary[] {
  ensureSecurityDirectories();
  const files = fs
    .readdirSync(BACKUPS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse();

  const out: BackupSummary[] = [];
  for (const file of files) {
    try {
      const fullPath = path.join(BACKUPS_DIR, file);
      const raw = fs.readFileSync(fullPath, 'utf8');
      const data = JSON.parse(raw) as Record<string, unknown>;
      const integrityVerified = verifyBackupChecksum(data);
      const analyticsObj =
        data.analytics && typeof data.analytics === 'object'
          ? (data.analytics as Record<string, unknown>)
          : null;
      const hasAnalytics = Boolean(
        analyticsObj &&
          Object.values(analyticsObj).some((arr) => Array.isArray(arr) && arr.length > 0)
      );
      out.push({
        id: typeof data.id === 'string' ? data.id : file.replace(/\.json$/, ''),
        createdAt: typeof data.createdAt === 'string' ? data.createdAt : new Date().toISOString(),
        trigger:
          data.trigger === 'manual' || data.trigger === 'pre-restore' ? data.trigger : 'auto',
        productCount: Array.isArray(data.products) ? data.products.length : 0,
        categoryCount: Array.isArray(data.categories) ? data.categories.length : 0,
        flyerCount: Array.isArray(data.flyers) ? data.flyers.length : 0,
        hasAnalytics,
        integrityVerified,
        sizeBytes: Buffer.byteLength(raw, 'utf8'),
        sha256: typeof data.sha256 === 'string' ? data.sha256 : '',
      });
    } catch {
      // skip corrupt backup file
    }
  }
  return out;
}

export function readBackupById(
  backupId: string,
  options?: { ip?: string; logOnTamper?: boolean }
): {
  id: string;
  createdAt: string;
  categories: unknown[];
  products: unknown[];
  flyers: unknown[];
  settings: Record<string, unknown>;
  analytics?: BackupAnalyticsSnapshot;
  sha256: string;
  integrityVerified: true;
} | null {
  if (!/^[a-zA-Z0-9_:\-]+$/.test(backupId)) return null;
  ensureSecurityDirectories();
  const targetPath = path.resolve(BACKUPS_DIR, `${backupId}.json`);
  if (!targetPath.startsWith(BACKUPS_DIR + path.sep)) return null;
  if (!fs.existsSync(targetPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as Record<string, unknown>;
    if (!Array.isArray(raw.categories) || !Array.isArray(raw.products)) return null;

    // Strictly verify SHA-256 checksum before allowing download or restore
    if (!verifyBackupChecksum(raw)) {
      if (options?.logOnTamper !== false) {
        appendSecurityLog({
          category: 'backup',
          action: 'backup_integrity_failed',
          actor: 'system',
          ip: options?.ip ?? '127.0.0.1',
          severity: 'critical',
          targetId: backupId,
          details: `فشل التحقق من بصمة SHA-256 للنسخة الاحتياطية (${backupId}) — تم منع استخدامها أو استعادتها.`,
        });
        pushSecurityAlert({
          severity: 'critical',
          category: 'backup_integrity',
          ip: options?.ip ?? '127.0.0.1',
          title: 'تلف أو تعديل في ملف نسخة احتياطية',
          message: `رفض الخادم استعادة النسخة ${backupId} لعدم تطابق البصمة الرقمية SHA-256.`,
        });
      }
      return null;
    }

    return {
      id: typeof raw.id === 'string' ? raw.id : backupId,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
      categories: raw.categories,
      products: raw.products,
      flyers: Array.isArray(raw.flyers) ? raw.flyers : [],
      settings: raw.settings && typeof raw.settings === 'object' ? (raw.settings as Record<string, unknown>) : {},
      ...(raw.analytics && typeof raw.analytics === 'object'
        ? { analytics: raw.analytics as BackupAnalyticsSnapshot }
        : {}),
      sha256: String(raw.sha256),
      integrityVerified: true,
    };
  } catch {
    return null;
  }
}
