import type {
  Category,
  OfferFlyer,
  Product,
  SecurityOverviewData,
  ServerCartValidationResult,
  StoreSettings,
} from '../types';
import type { ShoppingListItem } from '../utils/smartSearch';

// Strictly in-memory session token (never persisted to localStorage or sessionStorage)
let adminBearerToken: string | null = null;
let unauthorizedHandler: ((reason?: string) => void) | null = null;

export function setAdminBearerToken(token: string | null): void {
  adminBearerToken = token && token.trim() ? token.trim() : null;
}

export function getAdminBearerToken(): string | null {
  return adminBearerToken;
}

export function hasInMemoryAdminToken(): boolean {
  return Boolean(adminBearerToken);
}

export function onAdminSessionInvalidated(cb: ((reason?: string) => void) | null): void {
  unauthorizedHandler = cb;
}

async function apiJson<T>(
  url: string,
  options: RequestInit & { requireAuth?: boolean } = {}
): Promise<T> {
  const { requireAuth = false, headers: customHeaders, ...rest } = options;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((customHeaders as Record<string, string>) || {}),
  };

  if (requireAuth) {
    if (!adminBearerToken) {
      throw new Error('انتهت جلسة الإدارة. يرجى تسجيل الدخول مجدداً.');
    }
    headers.Authorization = `Bearer ${adminBearerToken}`;
  }

  const res = await fetch(url, { ...rest, headers });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }

  if (res.status === 401 && requireAuth) {
    setAdminBearerToken(null);
    const code = typeof data.code === 'string' ? data.code : 'UNAUTHORIZED';
    unauthorizedHandler?.(code);
  }

  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string' && data.error
        ? data.error
        : 'تعذّر إتمام الطلب على الخادم.';
    const error = new Error(errMsg) as Error & { status?: number; code?: string; retryAfterSec?: number };
    error.status = res.status;
    error.code = typeof data.code === 'string' ? data.code : undefined;
    error.retryAfterSec =
      typeof data.retryAfterSec === 'number' ? data.retryAfterSec : undefined;
    throw error;
  }

  return data as T;
}

// ==================== AUTH & RECOVERY ====================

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

export interface AdminAuthStatusResponse {
  needsBootstrap: boolean;
  ownerLockedBootstrap?: boolean;
  twoFactorEnabled: boolean;
  envPasswordOverride: boolean;
  envPasswordSource?: 'ADMIN_PASSWORD' | 'ADMIN_PASSWORD_HASH' | null;
  keyMode?: 'env' | 'vault';
}

export function getAdminAuthStatusAPI(): Promise<AdminAuthStatusResponse> {
  return apiJson<AdminAuthStatusResponse>('/api/admin/auth/status', { method: 'GET' });
}

export function bootstrapAdminPasswordAPI(
  password: string,
  ownerIdToken: string
): Promise<{ ok: boolean; vault?: AdminVaultPayload | null }> {
  return apiJson<{ ok: boolean; vault?: AdminVaultPayload | null }>('/api/admin/auth/bootstrap', {
    method: 'POST',
    body: JSON.stringify({ password, ownerIdToken }),
  });
}

export function getServerAdminVaultAPI(): Promise<{ ok: true; vault: AdminVaultPayload }> {
  return apiJson<{ ok: true; vault: AdminVaultPayload }>('/api/admin/auth/vault', {
    method: 'GET',
    requireAuth: true,
  });
}

export function restoreServerAdminVaultAPI(
  ownerIdToken: string,
  vault: AdminVaultPayload
): Promise<{ ok: true; action: 'restored' | 'kept_local'; twoFactorEnabled: boolean }> {
  return apiJson('/api/admin/auth/vault/restore', {
    method: 'POST',
    body: JSON.stringify({ ownerIdToken, vault }),
  });
}

export function migrateLegacyServerAdminVaultAPI(
  ownerIdToken: string,
  vault: AdminVaultPayload
): Promise<{ ok: true; twoFactorEnabled: boolean; cleanedVault: AdminVaultPayload | null }> {
  return apiJson('/api/admin/auth/vault/migrate-legacy', {
    method: 'POST',
    body: JSON.stringify({ ownerIdToken, vault }),
  });
}

export type LoginStep1Response =
  | { ok: true; requires2FA: true; challengeToken: string }
  | {
      ok: true;
      requires2FA: false;
      sessionToken: string;
      expiresInSec: number;
      idleTimeoutSec: number;
    };

export async function loginAdminStep1API(password: string): Promise<LoginStep1Response> {
  const res = await apiJson<LoginStep1Response>('/api/admin/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
  if (!res.requires2FA && res.sessionToken) {
    setAdminBearerToken(res.sessionToken);
  }
  return res;
}

export interface Verify2FAResponse {
  ok: true;
  sessionToken: string;
  usedRecoveryCode: boolean;
  remainingRecoveryCodes: number;
  idleTimeoutSec: number;
}

export async function verifyAdmin2FAAPI(
  challengeToken: string,
  code: string
): Promise<Verify2FAResponse> {
  const res = await apiJson<Verify2FAResponse>('/api/admin/auth/verify-2fa', {
    method: 'POST',
    body: JSON.stringify({ challengeToken, code }),
  });
  if (res.sessionToken) {
    setAdminBearerToken(res.sessionToken);
  }
  return res;
}

export async function checkServerAdminSessionAPI(): Promise<boolean> {
  if (!adminBearerToken) return false;
  try {
    await apiJson('/api/admin/auth/session', { method: 'GET', requireAuth: true });
    return true;
  } catch {
    return false;
  }
}

export async function pingAdminSessionAPI(): Promise<boolean> {
  if (!adminBearerToken) return false;
  try {
    await apiJson('/api/admin/auth/ping', { method: 'POST', requireAuth: true, body: '{}' });
    return true;
  } catch {
    return false;
  }
}

export async function logoutServerAdminAPI(): Promise<void> {
  const token = adminBearerToken;
  setAdminBearerToken(null);
  if (!token) return;
  try {
    await fetch('/api/admin/auth/logout', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: '{}',
    });
  } catch {
    // ignore network failure during logout
  }
}

export function setupTwoFactorAPI(): Promise<{ ok: true; qrDataUrl: string; manualKey: string }> {
  return apiJson('/api/admin/auth/2fa/setup', {
    method: 'POST',
    requireAuth: true,
    body: '{}',
  });
}

export function confirmTwoFactorAPI(
  code: string
): Promise<{ ok: true; recoveryCodes: string[] }> {
  return apiJson('/api/admin/auth/2fa/confirm', {
    method: 'POST',
    requireAuth: true,
    body: JSON.stringify({ code }),
  });
}

export async function disableTwoFactorAPI(password: string, code: string): Promise<{ ok: true }> {
  const res = await apiJson<{ ok: true }>('/api/admin/auth/2fa/disable', {
    method: 'POST',
    requireAuth: true,
    body: JSON.stringify({ password, code }),
  });
  setAdminBearerToken(null);
  return res;
}

export async function changeAdminPasswordAPI(params: {
  currentPassword: string;
  newPassword: string;
  totpCode?: string;
}): Promise<{ ok: true; sessionToken?: string }> {
  const res = await apiJson<{ ok: true; sessionToken?: string }>('/api/admin/auth/change-password', {
    method: 'POST',
    requireAuth: true,
    body: JSON.stringify(params),
  });
  if (res.sessionToken) {
    setAdminBearerToken(res.sessionToken);
  }
  return res;
}

export function recoverWithRecoveryCodeAPI(
  recoveryCode: string,
  newPassword: string
): Promise<{ ok: true; remainingRecoveryCodes: number }> {
  return apiJson('/api/admin/auth/recover', {
    method: 'POST',
    body: JSON.stringify({
      method: 'recovery-code',
      recoveryCode,
      newPassword,
    }),
  });
}

export function recoverWithGoogleOwnerTokenAPI(
  idToken: string,
  newPassword: string
): Promise<{ ok: true; vault?: AdminVaultPayload | null }> {
  return apiJson('/api/admin/auth/recover', {
    method: 'POST',
    body: JSON.stringify({
      method: 'google-owner',
      idToken,
      newPassword,
    }),
  });
}

// ==================== MEDIA UPLOAD GUARD ====================

export function verifyAdminMediaUploadAPI(params: {
  dataUrl: string;
  fileName?: string;
  mimeType?: string;
  enforceCatalogLimit?: boolean;
}): Promise<{ ok: true; detectedMime: string; byteLength: number }> {
  return apiJson('/api/admin/media/verify', {
    method: 'POST',
    requireAuth: true,
    body: JSON.stringify(params),
  });
}

// ==================== AUDIT LOGGING & CATALOG GUARD ====================

export async function recordAdminAuditActionAPI(params: {
  action: string;
  targetId?: string;
  details: string;
  previousPrice?: number;
  nextPrice?: number;
}): Promise<void> {
  if (!adminBearerToken) return;
  try {
    await apiJson('/api/admin/audit-action', {
      method: 'POST',
      requireAuth: true,
      body: JSON.stringify(params),
    });
  } catch {
    // audit calls never block admin UI flow
  }
}

export async function syncCatalogToSecurityServerAPI(snapshot: {
  categories?: Category[];
  products?: Product[];
  flyers?: OfferFlyer[];
  settings?: StoreSettings;
}): Promise<void> {
  if (!adminBearerToken) return;
  try {
    await apiJson('/api/admin/catalog-sync', {
      method: 'POST',
      requireAuth: true,
      body: JSON.stringify(snapshot),
    });
  } catch {
    // ignore background sync failures
  }
}

// ==================== SECURITY DASHBOARD & BACKUPS ====================

export function getSecurityOverviewAPI(): Promise<SecurityOverviewData> {
  return apiJson<SecurityOverviewData>('/api/admin/security/overview', {
    method: 'GET',
    requireAuth: true,
  });
}

export function acknowledgeSecurityAlertAPI(alertId: string): Promise<{ ok: boolean }> {
  return apiJson<{ ok: boolean }>('/api/admin/security/alerts/ack', {
    method: 'POST',
    requireAuth: true,
    body: JSON.stringify({ alertId }),
  });
}

export function createServerBackupAPI(snapshot?: {
  categories: Category[];
  products: Product[];
  flyers: OfferFlyer[];
  settings: StoreSettings;
  analytics?: {
    dailyVisits?: unknown[];
    searchStats?: unknown[];
    searchQueries?: unknown[];
    productSearches?: unknown[];
    securityLogs?: unknown[];
  };
}): Promise<{ ok: true; backup: SecurityOverviewData['backups'][number] }> {
  return apiJson('/api/admin/backups', {
    method: 'POST',
    requireAuth: true,
    body: JSON.stringify(snapshot ?? {}),
  });
}

export async function downloadServerBackupAPI(backupId: string): Promise<void> {
  if (!adminBearerToken) {
    throw new Error('انتهت جلسة الإدارة. يرجى تسجيل الدخول مجدداً.');
  }
  const res = await fetch(`/api/admin/backups/${encodeURIComponent(backupId)}/download`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${adminBearerToken}` },
  });
  if (res.status === 401) {
    setAdminBearerToken(null);
    unauthorizedHandler?.('UNAUTHORIZED');
    throw new Error('انتهت جلسة الإدارة.');
  }
  if (!res.ok) {
    throw new Error('تعذّر تحميل النسخة الاحتياطية.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${backupId}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function restoreServerBackupAPI(backupId: string): Promise<{
  ok: true;
  snapshot: {
    categories: Category[];
    products: Product[];
    flyers: OfferFlyer[];
    settings: StoreSettings;
  };
}> {
  return apiJson(`/api/admin/backups/${encodeURIComponent(backupId)}/restore`, {
    method: 'POST',
    requireAuth: true,
    body: '{}',
  });
}

// ==================== PUBLIC CART PRICE INTEGRITY ====================

export async function validateCartOnServerAPI(
  items: ShoppingListItem[]
): Promise<ServerCartValidationResult> {
  const payload = items.map((item) => ({
    id: item.id,
    productId: item.productId,
    label: item.label,
    quantity: item.quantity,
    clientPrice: item.price,
    sellingMethod: item.sellingMethod,
    customSellingUnit: item.customSellingUnit,
    checked: Boolean(item.checked),
  }));
  return apiJson<ServerCartValidationResult>('/api/cart/validate', {
    method: 'POST',
    body: JSON.stringify({ items: payload }),
  });
}
