import { deleteField, doc, getDocFromServer, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, isPermissionDeniedError, OWNER_EMAIL } from './firebase';
import {
  getServerAdminVaultAPI,
  hasInMemoryAdminToken,
  migrateLegacyServerAdminVaultAPI,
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

const SCRYPT_HASH_REGEX = /^scrypt:[0-9a-fA-F]{64}:[0-9a-fA-F]{128}$/;
const ENC_ENVELOPE_REGEX = /^[0-9a-fA-F]{24}:[0-9a-fA-F]{32}:[0-9a-fA-F]+$/;

export function isValidVaultPayloadShape(vault: AdminVaultPayload | null | undefined): boolean {
  if (!vault || typeof vault !== 'object') return false;
  if (!SCRYPT_HASH_REGEX.test(vault.passwordHash || '')) return false;
  if (!Array.isArray(vault.recoveryCodeHashes) || vault.recoveryCodeHashes.length > 12) return false;
  if (!vault.recoveryCodeHashes.every((h) => typeof h === 'string' && SCRYPT_HASH_REGEX.test(h))) {
    return false;
  }
  if (new Set(vault.recoveryCodeHashes).size !== vault.recoveryCodeHashes.length) {
    return false;
  }
  if (vault.vaultKeyHex && vault.twoFactorSecretEnc) {
    return false;
  }
  if (vault.twoFactorEnabled) {
    if (
      typeof vault.twoFactorSecretEnc !== 'string' ||
      vault.twoFactorSecretEnc.length > 1024 ||
      !ENC_ENVELOPE_REGEX.test(vault.twoFactorSecretEnc)
    ) {
      return false;
    }
  } else if (vault.twoFactorSecretEnc && !ENC_ENVELOPE_REGEX.test(vault.twoFactorSecretEnc)) {
    return false;
  }
  return true;
}

export function areVaultPayloadsEquivalent(a: AdminVaultPayload, b: AdminVaultPayload): boolean {
  if (a.passwordHash !== b.passwordHash) return false;
  if (Boolean(a.twoFactorEnabled) !== Boolean(b.twoFactorEnabled)) return false;
  if ((a.twoFactorSecretEnc || '') !== (b.twoFactorSecretEnc || '')) return false;
  if ((a.keyMode || 'vault') !== (b.keyMode || 'vault')) return false;
  if ((a.vaultKeyHex || '').toLowerCase() !== (b.vaultKeyHex || '').toLowerCase()) return false;
  const aHashes = [...(a.recoveryCodeHashes || [])].sort();
  const bHashes = [...(b.recoveryCodeHashes || [])].sort();
  if (aHashes.length !== bHashes.length) return false;
  for (let i = 0; i < aHashes.length; i += 1) {
    if (aHashes[i] !== bHashes[i]) return false;
  }
  return true;
}

function sanitizeVaultForFirestore(vault: AdminVaultPayload): Record<string, unknown> {
  if (!isValidVaultPayloadShape(vault)) {
    throw new Error('مرفوض: بيانات الخزنة (passwordHash أو recoveryCodeHashes أو twoFactorSecretEnc) غير صالحة أو تحتوي على عناصر مكررة/تالفة.');
  }
  const payload: Record<string, unknown> = {
    version: 1,
    passwordHash: vault.passwordHash,
    twoFactorEnabled: Boolean(vault.twoFactorEnabled),
    recoveryCodeHashes: [...vault.recoveryCodeHashes],
    keyMode: vault.keyMode === 'env' ? 'env' : 'vault',
    updatedAtIso: vault.updatedAtIso || new Date().toISOString(),
    updatedAt: serverTimestamp(),
  };
  if (
    typeof vault.twoFactorSecretEnc === 'string' &&
    vault.twoFactorSecretEnc.length > 0 &&
    vault.twoFactorSecretEnc.length <= 1024 &&
    ENC_ENVELOPE_REGEX.test(vault.twoFactorSecretEnc)
  ) {
    payload.twoFactorSecretEnc = vault.twoFactorSecretEnc;
  }
  // Security hardening: never store raw vaultKeyHex alongside encrypted 2FA data in Firestore.
  // Keys must reside separately in ADMIN_SESSION_SECRET / Secret Manager or local 0o600 .security/master.key.
  return payload;
}

export async function fetchAdminVaultFromFirestore(): Promise<AdminVaultPayload | null> {
  if (!isSignedInAsVerifiedOwner()) return null;
  let snap;
  try {
    snap = await getDocFromServer(VAULT_DOC_PATH);
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      throw new Error('تعذّرت قراءة خزنة المالك من Firestore بسبب صلاحيات القواعد الحالية.');
    }
    throw new Error('تعذّر الاتصال بخزنة المالك السحابية للتحقق من سلامة البيانات.');
  }
  if (!snap.exists()) return null;
  const data = snap.data() as Record<string, unknown>;
  if (typeof data.passwordHash !== 'string' || !SCRYPT_HASH_REGEX.test(data.passwordHash)) {
    throw new Error('مرفوض: بيانات خزنة المالك السحابية موجودة لكن بصمة كلمة المرور (passwordHash) تالفة أو غير صالحة.');
  }
  if (!('recoveryCodeHashes' in data) || !Array.isArray(data.recoveryCodeHashes)) {
    throw new Error('مرفوض: بيانات خزنة المالك السحابية موجودة لكن حقل رموز الاسترداد (recoveryCodeHashes) مفقود أو غير صالح.');
  }
  return {
    version: 1,
    passwordHash: data.passwordHash,
    twoFactorEnabled: Boolean(data.twoFactorEnabled),
    twoFactorSecretEnc:
      typeof data.twoFactorSecretEnc === 'string' ? data.twoFactorSecretEnc : undefined,
    // Preserve raw array entries so isValidVaultPayloadShape & restoreAdminVaultFromOwner reject corruption explicitly.
    recoveryCodeHashes: data.recoveryCodeHashes as string[],
    keyMode: data.keyMode === 'env' ? 'env' : 'vault',
    vaultKeyHex: typeof data.vaultKeyHex === 'string' ? data.vaultKeyHex : undefined,
    updatedAtIso:
      typeof data.updatedAtIso === 'string' ? data.updatedAtIso : new Date(0).toISOString(),
  };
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
      if (!isValidVaultPayloadShape(localVault)) {
        return { status: 'error', message: 'بيانات الخزنة المحلية غير مكتملة أو غير صالحة.' };
      }
      const saved = await saveAdminVaultToFirestore(localVault);
      if (!saved) {
        return { status: 'error', message: 'تعذّر حفظ بيانات الحماية في السحابة.' };
      }
      return { status: 'synced_to_cloud', twoFactorEnabled: localVault.twoFactorEnabled };
    }

    const localMs = Date.parse(localVault.updatedAtIso || '');
    const cloudMs = Date.parse(cloudVault.updatedAtIso || '');
    const localValid = isValidVaultPayloadShape(localVault);
    const cloudValid = isValidVaultPayloadShape(cloudVault);

    if (!cloudValid && !localValid) {
      return { status: 'error', message: 'فشل التحقق من سلامة بيانات الخزنة المحلية والسحابية.' };
    }

    // Never overwrite a valid cloud 2FA vault with an incomplete/older local record
    const cloudHas2faAndLocalDoesNot =
      cloudVault.twoFactorEnabled &&
      (!localVault.twoFactorEnabled || !localVault.twoFactorSecretEnc);
    const sameOrMissingTimestamps =
      !Number.isFinite(cloudMs) || !Number.isFinite(localMs) || cloudMs === localMs;
    const cloudHasMoreRecoveryCodesAtTie =
      sameOrMissingTimestamps &&
      cloudVault.recoveryCodeHashes.length > localVault.recoveryCodeHashes.length;

    const shouldRestoreCloud =
      cloudValid &&
      (!localValid ||
        (Number.isFinite(cloudMs) && Number.isFinite(localMs) && cloudMs > localMs) ||
        cloudHas2faAndLocalDoesNot ||
        cloudHasMoreRecoveryCodesAtTie);

    if (shouldRestoreCloud) {
      const idToken = await auth.currentUser.getIdToken();
      await restoreServerAdminVaultAPI(idToken, cloudVault);
      return { status: 'restored_from_cloud', twoFactorEnabled: cloudVault.twoFactorEnabled };
    }

    if (areVaultPayloadsEquivalent(cloudVault, localVault)) {
      return { status: 'synced_to_cloud', twoFactorEnabled: localVault.twoFactorEnabled };
    }

    if (!localValid) {
      return { status: 'error', message: 'تم رفض تحديث السحابة لأن الخزنة المحلية غير مكتملة.' };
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
  | { status: 'legacy_colocated'; message: string }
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
    const typed = err as Error & { code?: string };
    if (typed.code === 'LEGACY_VAULT_KEY_COLOCATED') {
      return {
        status: 'legacy_colocated',
        message:
          typed.message ||
          'الخزنة السحابية القديمة تحتوي على مفتاح التشفير بجانب بيانات المصادقة الثنائية وتحتاج إلى ترقية آمنة.',
      };
    }
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'تعذّر استعادة إعدادات الحماية من السحابة.',
    };
  }
}

/**
 * One-time owner-verified migration for legacy Firestore vaults that stored vaultKeyHex
 * alongside twoFactorSecretEnc. Moves/re-encrypts the key server-side and permanently
 * removes vaultKeyHex from Firestore without losing password, 2FA, or recovery codes.
 */
export async function migrateLegacyOwnerVaultAndRestore(): Promise<
  | { status: 'needs_owner_signin' }
  | { status: 'migrated'; twoFactorEnabled: boolean }
  | { status: 'error'; message: string }
> {
  if (!isSignedInAsVerifiedOwner() || !auth.currentUser) {
    return { status: 'needs_owner_signin' };
  }

  try {
    const idToken = await auth.currentUser.getIdToken(true);
    const cloudVault = await fetchAdminVaultFromFirestore();
    if (!cloudVault) {
      return { status: 'error', message: 'لم يتم العثور على خزنة المالك السحابية.' };
    }
    const res = await migrateLegacyServerAdminVaultAPI(idToken, cloudVault);

    try {
      if (
        res.cleanedVault &&
        res.cleanedVault.keyMode === 'env' &&
        res.cleanedVault.twoFactorSecretEnc !== cloudVault.twoFactorSecretEnc
      ) {
        await setDoc(VAULT_DOC_PATH, sanitizeVaultForFirestore(res.cleanedVault));
      } else {
        await updateDoc(VAULT_DOC_PATH, {
          vaultKeyHex: deleteField(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      return {
        status: 'error',
        message:
          'تمت استعادة الإعدادات على الخادم، لكن تعذّر حذف vaultKeyHex من السحابة. يرجى إعادة المحاولة لإكمال إزالة المفتاح من Firestore.',
      };
    }

    return { status: 'migrated', twoFactorEnabled: res.twoFactorEnabled };
  } catch (err) {
    return {
      status: 'error',
      message: err instanceof Error ? err.message : 'تعذّر ترقية الخزنة السحابية القديمة.',
    };
  }
}
