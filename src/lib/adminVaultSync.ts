import { doc, getDocFromServer, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, isPermissionDeniedError, OWNER_EMAIL } from './firebase';
import {
  getServerAdminVaultAPI,
  hasInMemoryAdminToken,
  restoreServerAdminVaultAPI,
  type AdminVaultPayload,
} from './adminSecurityClient';

const VAULT_DOC_PATH = doc(db, 'adminVault', 'config');

export function isSignedInAsVerifiedOwner(): boolean {
  const user = auth.currentUser;
  return Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === OWNER_EMAIL.toLowerCase()
  );
}

function sanitizeVaultForFirestore(vault: AdminVaultPayload): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    version: 1,
    passwordHash: vault.passwordHash,
    twoFactorEnabled: Boolean(vault.twoFactorEnabled),
    recoveryCodeHashes: Array.isArray(vault.recoveryCodeHashes)
      ? vault.recoveryCodeHashes.slice(0, 12)
      : [],
    keyMode: vault.keyMode === 'env' ? 'env' : 'vault',
    updatedAtIso: vault.updatedAtIso || new Date().toISOString(),
    updatedAt: serverTimestamp(),
  };
  if (typeof vault.twoFactorSecretEnc === 'string' && vault.twoFactorSecretEnc.length > 0) {
    payload.twoFactorSecretEnc = vault.twoFactorSecretEnc.slice(0, 1024);
  }
  if (
    vault.keyMode === 'vault' &&
    typeof vault.vaultKeyHex === 'string' &&
    /^[0-9a-fA-F]{64}$/.test(vault.vaultKeyHex)
  ) {
    payload.vaultKeyHex = vault.vaultKeyHex.toLowerCase();
  }
  return payload;
}

export async function fetchAdminVaultFromFirestore(): Promise<AdminVaultPayload | null> {
  if (!isSignedInAsVerifiedOwner()) return null;
  try {
    const snap = await getDocFromServer(VAULT_DOC_PATH);
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<AdminVaultPayload>;
    if (typeof data.passwordHash !== 'string' || !data.passwordHash.startsWith('scrypt:')) {
      return null;
    }
    return {
      version: 1,
      passwordHash: data.passwordHash,
      twoFactorEnabled: Boolean(data.twoFactorEnabled),
      twoFactorSecretEnc:
        typeof data.twoFactorSecretEnc === 'string' ? data.twoFactorSecretEnc : undefined,
      recoveryCodeHashes: Array.isArray(data.recoveryCodeHashes)
        ? data.recoveryCodeHashes.filter((x): x is string => typeof x === 'string')
        : [],
      keyMode: data.keyMode === 'env' ? 'env' : 'vault',
      vaultKeyHex: typeof data.vaultKeyHex === 'string' ? data.vaultKeyHex : undefined,
      updatedAtIso:
        typeof data.updatedAtIso === 'string' ? data.updatedAtIso : new Date(0).toISOString(),
    };
  } catch (err) {
    if (isPermissionDeniedError(err)) return null;
    return null;
  }
}

export async function saveAdminVaultToFirestore(vault: AdminVaultPayload): Promise<boolean> {
  if (!isSignedInAsVerifiedOwner()) return false;
  try {
    await setDoc(VAULT_DOC_PATH, sanitizeVaultForFirestore(vault));
    return true;
  } catch (err) {
    console.error('Vault Firestore save error:', err);
    return false;
  }
}

export type VaultSyncOutcome =
  | { status: 'synced_to_cloud'; twoFactorEnabled: boolean }
  | { status: 'restored_from_cloud'; twoFactorEnabled: boolean }
  | { status: 'needs_owner_google' }
  | { status: 'error'; message: string };

/**
 * Bidirectional sync between the server's local credentials file and the owner-only
 * Firestore vault (/adminVault/config). Keeps the newer timestamp so password & 2FA
 * settings persist permanently across container restarts and deployments.
 */
export async function syncAdminVaultWithFirestore(): Promise<VaultSyncOutcome> {
  if (!isSignedInAsVerifiedOwner() || !auth.currentUser) {
    return { status: 'needs_owner_google' };
  }
  if (!hasInMemoryAdminToken()) {
    return { status: 'error', message: 'يلزم تسجيل دخول الإدارة أولاً.' };
  }

  try {
    const [serverRes, cloudVault] = await Promise.all([
      getServerAdminVaultAPI(),
      fetchAdminVaultFromFirestore(),
    ]);
    const localVault = serverRes.vault;

    if (!cloudVault) {
      const saved = await saveAdminVaultToFirestore(localVault);
      if (!saved) {
        return { status: 'error', message: 'تعذّر حفظ بيانات الحماية في السحابة.' };
      }
      return { status: 'synced_to_cloud', twoFactorEnabled: localVault.twoFactorEnabled };
    }

    const localMs = Date.parse(localVault.updatedAtIso || '');
    const cloudMs = Date.parse(cloudVault.updatedAtIso || '');

    // Prefer whichever record is strictly newer — and never silently drop 2FA on an accidental empty bootstrap
    const cloudHas2faAndLocalDoesNot =
      cloudVault.twoFactorEnabled && !localVault.twoFactorEnabled && localVault.recoveryCodeHashes.length === 0;

    if (
      (Number.isFinite(cloudMs) && Number.isFinite(localMs) && cloudMs > localMs) ||
      cloudHas2faAndLocalDoesNot
    ) {
      const idToken = await auth.currentUser.getIdToken();
      await restoreServerAdminVaultAPI(idToken, cloudVault);
      return { status: 'restored_from_cloud', twoFactorEnabled: cloudVault.twoFactorEnabled };
    }

    if (
      cloudVault.passwordHash === localVault.passwordHash &&
      Boolean(cloudVault.twoFactorEnabled) === Boolean(localVault.twoFactorEnabled) &&
      cloudVault.recoveryCodeHashes.length === localVault.recoveryCodeHashes.length
    ) {
      return { status: 'synced_to_cloud', twoFactorEnabled: localVault.twoFactorEnabled };
    }

    const saved = await saveAdminVaultToFirestore(localVault);
    if (!saved) {
      return { status: 'error', message: 'تعذّر تحديث الخزنة السحابية.' };
    }
    return { status: 'synced_to_cloud', twoFactorEnabled: localVault.twoFactorEnabled };
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'تعذّرت مزامنة الخزنة السحابية.',
    };
  }
}

/**
 * Forces pushing the current server vault to Firestore (e.g., immediately after the admin
 * deliberately changes password, enables/disables 2FA, or recovers the account).
 */
export async function pushServerVaultToFirestoreNow(): Promise<boolean> {
  if (!isSignedInAsVerifiedOwner() || !hasInMemoryAdminToken()) return false;
  try {
    const res = await getServerAdminVaultAPI();
    return await saveAdminVaultToFirestore(res.vault);
  } catch {
    return false;
  }
}

/**
 * Called by AdminAuthGate when the server container restarted without local credentials.
 * Requires the verified Google Owner account; restores saved password + 2FA from Firestore
 * if present, otherwise signals that true first-time owner setup can proceed.
 */
export async function tryRestoreVaultForOwner(): Promise<
  | { status: 'needs_owner_signin' }
  | { status: 'restored'; twoFactorEnabled: boolean }
  | { status: 'needs_first_setup'; ownerIdToken: string }
  | { status: 'error'; message: string }
> {
  if (!isSignedInAsVerifiedOwner() || !auth.currentUser) {
    return { status: 'needs_owner_signin' };
  }

  try {
    const idToken = await auth.currentUser.getIdToken(true);
    const cloudVault = await fetchAdminVaultFromFirestore();
    if (!cloudVault) {
      return { status: 'needs_first_setup', ownerIdToken: idToken };
    }
    const res = await restoreServerAdminVaultAPI(idToken, cloudVault);
    return { status: 'restored', twoFactorEnabled: res.twoFactorEnabled };
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'تعذّر استعادة إعدادات الحماية من السحابة.',
    };
  }
}
