import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';

/**
 * Additional Security Audit Tests for Emran Mall Firestore Rules.
 *
 * - Uses ONLY Firebase Emulator with a demo-prefixed project ID.
 * - Does NOT modify firestore.rules, app code, or live Firestore data.
 * - Separately classifies each executed case as:
 *     PASS         -> actual rule behavior matches desired security expectation
 *     SECURITY_GAP -> actual rule behavior is weaker than desired security expectation
 *     FAIL         -> unexpected failure (e.g., valid rule denied or test error)
 */

const DEMO_PROJECT_ID = 'demo-emran-mall-security-audit';
const RULES_FILE_PATH = path.resolve(process.cwd(), 'firestore.rules');
const RULES_TEXT = readFileSync(RULES_FILE_PATH, 'utf8');

// Derive the owner email fixture dynamically from firestore.rules to avoid
// hardcoding any real account identifier in the test suite.
const ownerEmailMatch = RULES_TEXT.match(/request\.auth\.token\.email\.lower\(\)\s*==\s*'([^']+)'/);
if (!ownerEmailMatch?.[1]) {
  throw new Error('Could not parse isOwnerEmail() fixture from firestore.rules');
}
const OWNER_EMAIL_FIXTURE = ownerEmailMatch[1];

const SECONDARY_ADMIN_UID = 'audit-admin-uid-2';
const SECONDARY_ADMIN_EMAIL = 'audit-admin2@example.test';
const REGULAR_USER_UID = 'audit-user-uid-1';
const REGULAR_USER_EMAIL = 'audit-user@example.test';

const VALID_SCRYPT_A = `scrypt:${'a'.repeat(64)}:${'1'.repeat(128)}`;
const VALID_SCRYPT_B = `scrypt:${'b'.repeat(64)}:${'2'.repeat(128)}`;
const VALID_SCRYPT_C = `scrypt:${'c'.repeat(64)}:${'3'.repeat(128)}`;
const VALID_VAULT_KEY_HEX = 'f'.repeat(64);
const VALID_BASE64_IMG = 'data:image/jpeg;base64,' + 'A'.repeat(128);
const VALID_IMAGE_HASH = 'a1b2c3d4e5f60718';

function isoDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

const TODAY_KEY = isoDateOffset(0);
const YESTERDAY_KEY = isoDateOffset(-1);
const FUTURE_KEY = '2099-01-01';
const FORGED_CALENDAR_DATE = '2026-02-31';

type AuditStatus = 'PASS' | 'RULE_BEHAVIOR_ONLY' | 'SECURITY_GAP' | 'FAIL';

interface AuditRecord {
  id: string;
  category: string;
  name: string;
  ruleLines: string;
  status: AuditStatus;
  details: string;
}

const auditResults: AuditRecord[] = [];

async function runAuditCase(
  spec: { id: string; category: string; name: string; ruleLines: string },
  fn: () => Promise<{ status: AuditStatus; details: string }>
): Promise<void> {
  try {
    const out = await fn();
    auditResults.push({ ...spec, ...out });
    console.log(`${out.status}: [${spec.id}] ${spec.name} (${spec.ruleLines}) — ${out.details}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    auditResults.push({ ...spec, status: 'FAIL', details: msg });
    console.error(`FAIL: [${spec.id}] ${spec.name} (${spec.ruleLines}) — ${msg}`);
  }
}

async function isAllowed(promise: Promise<unknown>): Promise<boolean> {
  try {
    await promise;
    return true;
  } catch {
    return false;
  }
}

function vaultPayload(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    version: 1,
    passwordHash: VALID_SCRYPT_A,
    twoFactorEnabled: false,
    recoveryCodeHashes: [VALID_SCRYPT_B],
    keyMode: 'env',
    updatedAtIso: '2026-12-25T00:00:00.000Z',
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function productPayload(id: string, categoryId: string, overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    imageUrl: '',
    imageRef: id,
    imageHash: VALID_IMAGE_HASH,
    fallbackKind: 'pantry',
    name: 'Audit Test Product',
    price: 5.5,
    oldPrice: 7.0,
    categoryId,
    sellingMethod: 'piece',
    isActive: true,
    isSpecialOffer: true,
    isNew: false,
    sortOrder: 100,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function flyerPayload(id: string, categoryId?: string, overrides?: Record<string, unknown>): Record<string, unknown> {
  const base: Record<string, unknown> = {
    id,
    imageUrl: VALID_BASE64_IMG,
    title: 'Audit Flyer',
    subtitle: 'Weekly Offer',
    sortOrder: 100,
    updatedAt: serverTimestamp(),
    ...overrides,
  };
  if (categoryId !== undefined && !('categoryId' in (overrides ?? {}))) {
    base.categoryId = categoryId;
  }
  return base;
}

function adminMemberPayload(email = 'audit-new@example.test'): Record<string, unknown> {
  return {
    email,
    role: 'admin',
    createdAt: serverTimestamp(),
  };
}

async function seedBaseline(env: RulesTestEnvironment): Promise<void> {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'settings', 'store'), {
      storeName: 'Audit Mall',
      storeSubtitle: 'Test',
      currency: 'JD',
      phone: '0700000000',
      address: 'Test City',
      openingHours: '09:00 - 23:00',
      publicUrl: 'https://audit.example.test',
      isStoreClosed: false,
      closedMessage: 'Closed for audit',
      updatedAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
    });
    await setDoc(doc(db, 'admins', SECONDARY_ADMIN_UID), {
      email: SECONDARY_ADMIN_EMAIL,
      role: 'admin',
      createdAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
    });
    await setDoc(doc(db, 'categories', 'cat-audit-1'), {
      id: 'cat-audit-1',
      name: 'Audit Category',
      isHidden: false,
      sortOrder: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
    });
    await setDoc(doc(db, 'products', 'prod-audit-1'), {
      id: 'prod-audit-1',
      imageUrl: '',
      imageRef: 'prod-audit-1',
      imageHash: VALID_IMAGE_HASH,
      fallbackKind: 'pantry',
      name: 'Existing Audit Product',
      price: 5.0,
      oldPrice: 6.0,
      categoryId: 'cat-audit-1',
      sellingMethod: 'piece',
      isActive: true,
      isSpecialOffer: true,
      isNew: false,
      sortOrder: 10,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
    });
    await setDoc(doc(db, 'flyers', 'flyer-audit-1'), {
      id: 'flyer-audit-1',
      imageUrl: VALID_BASE64_IMG,
      title: 'Seeded Flyer',
      subtitle: 'Audit',
      categoryId: 'cat-audit-1',
      sortOrder: 10,
      updatedAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
    });
  });
}

async function main(): Promise<void> {
  const [emuHost, emuPortRaw] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
  const emuPort = Number(emuPortRaw) || 8080;

  const env = await initializeTestEnvironment({
    projectId: DEMO_PROJECT_ID,
    firestore: {
      rules: RULES_TEXT,
      host: emuHost || '127.0.0.1',
      port: emuPort,
    },
  });

  try {
    await env.clearFirestore();
    await seedBaseline(env);

    const ownerDb = env
      .authenticatedContext('audit-owner-uid', { email: OWNER_EMAIL_FIXTURE, email_verified: true })
      .firestore();
    const secondaryAdminDb = env
      .authenticatedContext(SECONDARY_ADMIN_UID, { email: SECONDARY_ADMIN_EMAIL, email_verified: true })
      .firestore();
    const regularUserDb = env
      .authenticatedContext(REGULAR_USER_UID, { email: REGULAR_USER_EMAIL, email_verified: true })
      .firestore();
    const unverifiedOwnerDb = env
      .authenticatedContext('audit-unverified-owner', { email: OWNER_EMAIL_FIXTURE, email_verified: false })
      .firestore();
    const anonDb = env.unauthenticatedContext().firestore();

    // =========================================================================
    // 1. Admin Management Permissions (/admins/{uid})
    // =========================================================================
    await runAuditCase(
      {
        id: 'admins-1',
        category: 'admins',
        name: 'Owner can add a new admin',
        ruleLines: 'L40-45, L420-425',
      },
      async () => {
        await assertSucceeds(setDoc(doc(ownerDb, 'admins', 'audit-added-by-owner'), adminMemberPayload('by-owner@example.test')));
        return { status: 'PASS', details: 'Owner created /admins/audit-added-by-owner as expected.' };
      }
    );

    await runAuditCase(
      {
        id: 'admins-2',
        category: 'admins',
        name: 'Secondary admin must NOT be able to add another admin',
        ruleLines: 'L40-45, L420-425',
      },
      async () => {
        const allowed = await isAllowed(
          setDoc(doc(secondaryAdminDb, 'admins', 'audit-added-by-helper'), adminMemberPayload('by-helper@example.test'))
        );
        return allowed
          ? {
              status: 'SECURITY_GAP',
              details: 'Actual: ALLOWED. allow create checks isAdmin() instead of isOwnerAdmin().',
            }
          : { status: 'PASS', details: 'Actual: DENIED as desired.' };
      }
    );

    await runAuditCase(
      {
        id: 'admins-3',
        category: 'admins',
        name: 'Secondary admin must NOT be able to delete an admin',
        ruleLines: 'L40-45, L428',
      },
      async () => {
        const allowed = await isAllowed(deleteDoc(doc(secondaryAdminDb, 'admins', 'audit-added-by-owner')));
        return allowed
          ? {
              status: 'SECURITY_GAP',
              details: 'Actual: ALLOWED. allow delete checks isAdmin() instead of isOwnerAdmin().',
            }
          : { status: 'PASS', details: 'Actual: DENIED as desired.' };
      }
    );

    await runAuditCase(
      {
        id: 'admins-4',
        category: 'admins',
        name: 'Unauthenticated user cannot read/list/create/update/delete admins',
        ruleLines: 'L416-429',
      },
      async () => {
        await assertFails(getDoc(doc(anonDb, 'admins', SECONDARY_ADMIN_UID)));
        await assertFails(getDocs(collection(anonDb, 'admins')));
        await assertFails(setDoc(doc(anonDb, 'admins', 'audit-anon'), adminMemberPayload('anon@example.test')));
        await assertFails(updateDoc(doc(anonDb, 'admins', SECONDARY_ADMIN_UID), { role: 'admin' }));
        await assertFails(deleteDoc(doc(anonDb, 'admins', SECONDARY_ADMIN_UID)));
        return { status: 'PASS', details: 'All 5 operations DENIED for unauthenticated user.' };
      }
    );

    // =========================================================================
    // 2. Recovery Codes (adminVault.recoveryCodeHashes)
    // =========================================================================
    await runAuditCase(
      {
        id: 'recovery-1',
        category: 'recoveryCodes',
        name: 'All elements valid scrypt hashes are allowed',
        ruleLines: 'L596-600, L610',
      },
      async () => {
        await assertSucceeds(
          setDoc(doc(ownerDb, 'adminVault', 'config'), vaultPayload({ recoveryCodeHashes: [VALID_SCRYPT_A, VALID_SCRYPT_B, VALID_SCRYPT_C] }))
        );
        return { status: 'PASS', details: 'Valid 3-item recoveryCodeHashes accepted.' };
      }
    );

    await runAuditCase(
      {
        id: 'recovery-2',
        category: 'recoveryCodes',
        name: 'First valid + second invalid element must be DENIED',
        ruleLines: 'L596-600',
      },
      async () => {
        const allowed = await isAllowed(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), {
            recoveryCodeHashes: [VALID_SCRYPT_A, 'invalid-second-hash'],
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? { status: 'SECURITY_GAP', details: 'Actual: ALLOWED. isValidRecoveryHashList only validates list[0].' }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'recovery-3',
        category: 'recoveryCodes',
        name: 'First valid + last invalid element must be DENIED',
        ruleLines: 'L596-600',
      },
      async () => {
        const allowed = await isAllowed(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), {
            recoveryCodeHashes: [VALID_SCRYPT_A, VALID_SCRYPT_B, VALID_SCRYPT_C, VALID_SCRYPT_A, 'INVALID_LAST'],
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? { status: 'SECURITY_GAP', details: 'Actual: ALLOWED. Only list[0] is checked; trailing items unchecked.' }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'recovery-4',
        category: 'recoveryCodes',
        name: 'Empty string as first element is DENIED',
        ruleLines: 'L599',
      },
      async () => {
        await assertFails(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), {
            recoveryCodeHashes: [''],
            updatedAt: serverTimestamp(),
          })
        );
        return { status: 'PASS', details: 'Empty list[0] rejected by regex check.' };
      }
    );

    await runAuditCase(
      {
        id: 'recovery-5',
        category: 'recoveryCodes',
        name: 'Empty string after valid first element must be DENIED',
        ruleLines: 'L596-600',
      },
      async () => {
        const allowed = await isAllowed(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), {
            recoveryCodeHashes: [VALID_SCRYPT_A, ''],
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? { status: 'SECURITY_GAP', details: 'Actual: ALLOWED. Empty element at index 1 bypasses list[0]-only guard.' }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'recovery-6',
        category: 'recoveryCodes',
        name: 'Duplicate recovery code hashes should be DENIED',
        ruleLines: 'L596-600',
      },
      async () => {
        const allowed = await isAllowed(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), {
            recoveryCodeHashes: [VALID_SCRYPT_A, VALID_SCRYPT_A],
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? { status: 'SECURITY_GAP', details: 'Actual: ALLOWED. No uniqueness check exists in rules.' }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'recovery-7',
        category: 'recoveryCodes',
        name: 'List exceeding max allowed size (13 > 12) is DENIED',
        ruleLines: 'L598',
      },
      async () => {
        const thirteen = Array.from({ length: 13 }, (_, i) => `scrypt:${i.toString(16).padStart(64, '0')}:${'a'.repeat(128)}`);
        await assertFails(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), {
            recoveryCodeHashes: thirteen,
            updatedAt: serverTimestamp(),
          })
        );
        return { status: 'PASS', details: '13-item list rejected by list.size() <= 12.' };
      }
    );

    // =========================================================================
    // 3. Visit & Search Stats (dailyVisits & searchStats)
    // =========================================================================
    await runAuditCase(
      {
        id: 'analytics-1',
        category: 'analytics',
        name: 'Today date counter creation & +1 update are ALLOWED',
        ruleLines: 'L14-16, L438-456, L478-504',
      },
      async () => {
        await assertSucceeds(
          setDoc(doc(anonDb, 'dailyVisits', TODAY_KEY), { date: TODAY_KEY, count: 1, updatedAt: serverTimestamp() })
        );
        await assertSucceeds(
          updateDoc(doc(anonDb, 'dailyVisits', TODAY_KEY), { count: 2, updatedAt: serverTimestamp() })
        );
        await assertSucceeds(
          setDoc(doc(anonDb, 'searchStats', TODAY_KEY), {
            date: TODAY_KEY,
            textCount: 1,
            voiceCount: 0,
            imageCount: 0,
            assistantCount: 0,
            updatedAt: serverTimestamp(),
          })
        );
        return { status: 'PASS', details: `Allowed for TODAY=${TODAY_KEY} with strict +1 increment.` };
      }
    );

    await runAuditCase(
      {
        id: 'analytics-2',
        category: 'analytics',
        name: 'Yesterday date creation without server date check',
        ruleLines: 'L14-16, L438, L478',
      },
      async () => {
        const allowed = await isAllowed(
          setDoc(doc(anonDb, 'dailyVisits', YESTERDAY_KEY), { date: YESTERDAY_KEY, count: 1, updatedAt: serverTimestamp() })
        );
        return allowed
          ? { status: 'SECURITY_GAP', details: `Actual: ALLOWED for ${YESTERDAY_KEY}. Rules do not compare dateKey against request.time.` }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'analytics-3',
        category: 'analytics',
        name: 'Future date creation (2099-01-01) must be DENIED',
        ruleLines: 'L14-16, L438, L478',
      },
      async () => {
        const allowed = await isAllowed(
          setDoc(doc(anonDb, 'dailyVisits', FUTURE_KEY), { date: FUTURE_KEY, count: 1, updatedAt: serverTimestamp() })
        );
        return allowed
          ? { status: 'SECURITY_GAP', details: `Actual: ALLOWED for ${FUTURE_KEY}. Any YYYY-MM-DD key is accepted.` }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'analytics-4',
        category: 'analytics',
        name: 'Forged impossible calendar date (2026-02-31) must be DENIED',
        ruleLines: 'L14-16, L438, L478',
      },
      async () => {
        const allowed = await isAllowed(
          setDoc(doc(anonDb, 'searchStats', FORGED_CALENDAR_DATE), {
            date: FORGED_CALENDAR_DATE,
            textCount: 1,
            voiceCount: 0,
            imageCount: 0,
            assistantCount: 0,
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? { status: 'SECURITY_GAP', details: `Actual: ALLOWED for ${FORGED_CALENDAR_DATE}. Regex checks digits only, not calendar validity.` }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'analytics-5',
        category: 'analytics',
        name: 'Disallowed counter jumps (+2, -1, multi-channel increment) are DENIED',
        ruleLines: 'L444, L454, L482-486, L493-502',
      },
      async () => {
        await assertFails(
          setDoc(doc(anonDb, 'dailyVisits', '2026-12-20'), { date: '2026-12-20', count: 2, updatedAt: serverTimestamp() })
        );
        await assertFails(
          updateDoc(doc(anonDb, 'dailyVisits', TODAY_KEY), { count: 4, updatedAt: serverTimestamp() })
        );
        await assertFails(
          updateDoc(doc(anonDb, 'dailyVisits', TODAY_KEY), { count: 1, updatedAt: serverTimestamp() })
        );
        await assertFails(
          updateDoc(doc(anonDb, 'searchStats', TODAY_KEY), {
            textCount: 2,
            voiceCount: 1,
            updatedAt: serverTimestamp(),
          })
        );
        return { status: 'PASS', details: 'All invalid counter jumps denied.' };
      }
    );

    await runAuditCase(
      {
        id: 'analytics-6',
        category: 'analytics',
        name: 'searchStats create rejects out-of-range values (-1, 2)',
        ruleLines: 'L462-464, L482-486',
      },
      async () => {
        await assertFails(
          setDoc(doc(anonDb, 'searchStats', '2026-12-21'), {
            date: '2026-12-21',
            textCount: -1,
            voiceCount: 2,
            imageCount: 0,
            assistantCount: 0,
            updatedAt: serverTimestamp(),
          })
        );
        await assertFails(
          setDoc(doc(anonDb, 'searchStats', '2026-12-22'), {
            date: '2026-12-22',
            textCount: 2,
            voiceCount: 0,
            imageCount: 0,
            assistantCount: 0,
            updatedAt: serverTimestamp(),
          })
        );
        return { status: 'PASS', details: 'Out-of-range create values rejected.' };
      }
    );

    await runAuditCase(
      {
        id: 'analytics-7',
        category: 'analytics',
        name: 'searchStats update must NOT exceed 100000000 counter cap',
        ruleLines: 'L462-468, L490-504',
      },
      async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(ctx.firestore(), 'searchStats', '2026-12-23'), {
            date: '2026-12-23',
            textCount: 100000000,
            voiceCount: 0,
            imageCount: 0,
            assistantCount: 0,
            updatedAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
          });
        });
        const allowed = await isAllowed(
          updateDoc(doc(anonDb, 'searchStats', '2026-12-23'), {
            textCount: 100000001,
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? {
              status: 'SECURITY_GAP',
              details: 'Rule behavior: ALLOWED (seeded 100000000 -> 100000001). allow update does not call isValidChannelCounter(newVal).',
            }
          : { status: 'PASS', details: 'Rule behavior: DENIED at cap 100000000.' };
      }
    );

    await runAuditCase(
      {
        id: 'analytics-8',
        category: 'analytics',
        name: 'dailyVisits update has NO upper cap (100000000 -> 100000001)',
        ruleLines: 'L449-456',
      },
      async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          await setDoc(doc(ctx.firestore(), 'dailyVisits', '2026-12-24'), {
            date: '2026-12-24',
            count: 100000000,
            updatedAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
          });
        });
        const allowed = await isAllowed(
          updateDoc(doc(anonDb, 'dailyVisits', '2026-12-24'), {
            count: 100000001,
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? {
              status: 'SECURITY_GAP',
              details: 'Rule behavior: ALLOWED (seeded 100000000 -> 100000001). dailyVisits update checks +1 only with no upper bound.',
            }
          : { status: 'PASS', details: 'Rule behavior: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'analytics-9',
        category: 'analytics',
        name: 'dailyVisits forged impossible calendar date (2026-02-31) must be DENIED',
        ruleLines: 'L14-16, L438-446',
      },
      async () => {
        const allowed = await isAllowed(
          setDoc(doc(anonDb, 'dailyVisits', FORGED_CALENDAR_DATE), {
            date: FORGED_CALENDAR_DATE,
            count: 1,
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? {
              status: 'SECURITY_GAP',
              details: `Rule behavior: ALLOWED for ${FORGED_CALENDAR_DATE}. Regex checks digits only, not calendar validity.`,
            }
          : { status: 'PASS', details: 'Rule behavior: DENIED.' };
      }
    );

    // =========================================================================
    // 4. Product Search Stats (/productSearches/{productId})
    // =========================================================================
    await runAuditCase(
      {
        id: 'prodsearch-1',
        category: 'productSearches',
        name: 'Search stat for existing product is ALLOWED',
        ruleLines: 'L545-560',
      },
      async () => {
        await assertSucceeds(
          setDoc(doc(anonDb, 'productSearches', 'prod-audit-1'), {
            productId: 'prod-audit-1',
            name: 'Existing Audit Product',
            count: 1,
            updatedAt: serverTimestamp(),
          })
        );
        return { status: 'PASS', details: 'Created search stat for existing prod-audit-1.' };
      }
    );

    await runAuditCase(
      {
        id: 'prodsearch-2',
        category: 'productSearches',
        name: 'Search stat for non-existent product must be DENIED',
        ruleLines: 'L545-552',
      },
      async () => {
        const allowed = await isAllowed(
          setDoc(doc(anonDb, 'productSearches', 'prod-does-not-exist'), {
            productId: 'prod-does-not-exist',
            name: 'Ghost Product',
            count: 1,
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? {
              status: 'SECURITY_GAP',
              details: 'Actual: ALLOWED. No exists(/products/$(productId)) check in create/update.',
            }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'prodsearch-3',
        category: 'productSearches',
        name: 'Empty productId field is DENIED',
        ruleLines: 'L10-12, L548',
      },
      async () => {
        await assertFails(
          setDoc(doc(anonDb, 'productSearches', 'prod-empty-field'), {
            productId: '',
            name: 'Empty ID Product',
            count: 1,
            updatedAt: serverTimestamp(),
          })
        );
        return { status: 'PASS', details: 'Empty productId rejected by incoming().productId == productId.' };
      }
    );

    await runAuditCase(
      {
        id: 'prodsearch-4',
        category: 'productSearches',
        name: 'Invalid productId format is DENIED',
        ruleLines: 'L10-12, L545',
      },
      async () => {
        await assertFails(
          setDoc(doc(anonDb, 'productSearches', 'bad$id!'), {
            productId: 'bad$id!',
            name: 'Invalid ID Product',
            count: 1,
            updatedAt: serverTimestamp(),
          })
        );
        return { status: 'PASS', details: 'Invalid productId rejected by isValidId().' };
      }
    );

    await runAuditCase(
      {
        id: 'prodsearch-5',
        category: 'productSearches',
        name: 'Search stat for deleted product must be DENIED',
        ruleLines: 'L545-560',
      },
      async () => {
        await env.withSecurityRulesDisabled(async (ctx) => {
          const db = ctx.firestore();
          await setDoc(doc(db, 'products', 'prod-temp-deleted'), {
            ...productPayload('prod-temp-deleted', 'cat-audit-1'),
            updatedAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')),
          });
          await deleteDoc(doc(db, 'products', 'prod-temp-deleted'));
        });
        const allowed = await isAllowed(
          setDoc(doc(anonDb, 'productSearches', 'prod-temp-deleted'), {
            productId: 'prod-temp-deleted',
            name: 'Deleted Product',
            count: 1,
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? {
              status: 'SECURITY_GAP',
              details: 'Actual: ALLOWED for deleted product. No product existence check.',
            }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    // =========================================================================
    // 5. adminVault & Encryption Field Validation (/adminVault/config)
    // =========================================================================
    await runAuditCase(
      {
        id: 'vault-1',
        category: 'adminVault',
        name: 'Owner can get/update config; list and delete are DENIED',
        ruleLines: 'L592-594, L618-646',
      },
      async () => {
        await assertSucceeds(getDoc(doc(ownerDb, 'adminVault', 'config')));
        await assertSucceeds(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), { keyMode: 'env', updatedAt: serverTimestamp() })
        );
        await assertFails(getDocs(collection(ownerDb, 'adminVault')));
        await assertFails(deleteDoc(doc(ownerDb, 'adminVault', 'config')));
        return { status: 'PASS', details: 'Owner get/update allowed; list/delete denied.' };
      }
    );

    await runAuditCase(
      {
        id: 'vault-2',
        category: 'adminVault',
        name: 'Secondary admin and regular user are DENIED all adminVault access',
        ruleLines: 'L592-594, L618-646',
      },
      async () => {
        for (const db of [secondaryAdminDb, regularUserDb]) {
          await assertFails(getDoc(doc(db, 'adminVault', 'config')));
          await assertFails(getDocs(collection(db, 'adminVault')));
          await assertFails(setDoc(doc(db, 'adminVault', 'config'), vaultPayload()));
          await assertFails(updateDoc(doc(db, 'adminVault', 'config'), { keyMode: 'vault', updatedAt: serverTimestamp() }));
          await assertFails(deleteDoc(doc(db, 'adminVault', 'config')));
        }
        return { status: 'PASS', details: 'Secondary admin and regular user fully blocked.' };
      }
    );

    await runAuditCase(
      {
        id: 'vault-3',
        category: 'adminVault',
        name: 'Unauthenticated and unverified owner are DENIED all adminVault access',
        ruleLines: 'L30-32, L592-594, L618-646',
      },
      async () => {
        for (const db of [anonDb, unverifiedOwnerDb]) {
          await assertFails(getDoc(doc(db, 'adminVault', 'config')));
          await assertFails(getDocs(collection(db, 'adminVault')));
          await assertFails(updateDoc(doc(db, 'adminVault', 'config'), { keyMode: 'vault', updatedAt: serverTimestamp() }));
          await assertFails(deleteDoc(doc(db, 'adminVault', 'config')));
        }
        return { status: 'PASS', details: 'Unauthenticated and unverified owner fully blocked.' };
      }
    );

    await runAuditCase(
      {
        id: 'vault-4',
        category: 'adminVault',
        name: 'vaultKeyHex format enforced, but key co-location with twoFactorSecretEnc is allowed',
        ruleLines: 'L609, L612',
      },
      async () => {
        await assertFails(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), { vaultKeyHex: 'not-64-hex', updatedAt: serverTimestamp() })
        );
        const coLocatedAllowed = await isAllowed(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), {
            keyMode: 'vault',
            twoFactorEnabled: true,
            twoFactorSecretEnc: '00'.repeat(12) + ':' + '11'.repeat(16) + ':' + '22'.repeat(20),
            vaultKeyHex: VALID_VAULT_KEY_HEX,
            updatedAt: serverTimestamp(),
          })
        );
        return coLocatedAllowed
          ? {
              status: 'SECURITY_GAP',
              details:
                'Invalid vaultKeyHex denied, but storing vaultKeyHex alongside twoFactorSecretEnc in the same doc is ALLOWED (separate crypto design review required).',
            }
          : { status: 'PASS', details: 'Co-location denied.' };
      }
    );

    await runAuditCase(
      {
        id: 'vault-5',
        category: 'adminVault',
        name: 'twoFactorSecretEnc accepts unencrypted plaintext string (no ciphertext format check)',
        ruleLines: 'L609',
      },
      async () => {
        const allowed = await isAllowed(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), {
            twoFactorSecretEnc: 'PLAIN_UNENCRYPTED_SECRET',
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? {
              status: 'SECURITY_GAP',
              details:
                'Actual: ALLOWED. Rule checks only string && size() <= 1024; does not enforce iv:tag:ciphertext format or cryptographic strength.',
            }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'vault-6',
        category: 'adminVault',
        name: 'Oversized twoFactorSecretEnc (>1024 chars) is DENIED',
        ruleLines: 'L609',
      },
      async () => {
        await assertFails(
          updateDoc(doc(ownerDb, 'adminVault', 'config'), {
            twoFactorSecretEnc: 'a'.repeat(1025),
            updatedAt: serverTimestamp(),
          })
        );
        return { status: 'PASS', details: 'Rejected by size() <= 1024.' };
      }
    );

    // =========================================================================
    // 6. Prices (/products/{productId}: price & oldPrice)
    // =========================================================================
    await runAuditCase(
      {
        id: 'prices-1',
        category: 'prices',
        name: 'Valid price with oldPrice > price is ALLOWED',
        ruleLines: 'L56-58, L215-216',
      },
      async () => {
        await assertSucceeds(
          setDoc(doc(ownerDb, 'products', 'prod-price-1'), productPayload('prod-price-1', 'cat-audit-1', { price: 5.5, oldPrice: 7.0 }))
        );
        return { status: 'PASS', details: 'price=5.5, oldPrice=7.0 allowed as expected.' };
      }
    );

    await runAuditCase(
      {
        id: 'prices-2',
        category: 'prices',
        name: 'oldPrice < price matches current numeric-range-only rules',
        ruleLines: 'L56-58, L215-216',
      },
      async () => {
        await assertSucceeds(
          setDoc(doc(ownerDb, 'products', 'prod-price-2'), productPayload('prod-price-2', 'cat-audit-1', { price: 10, oldPrice: 5 }))
        );
        return {
          status: 'RULE_BEHAVIOR_ONLY',
          details: 'Rule behavior: ALLOWED (no commercial oldPrice >= price constraint in rules). NOT counted as a security guarantee.',
        };
      }
    );

    await runAuditCase(
      {
        id: 'prices-3',
        category: 'prices',
        name: 'oldPrice == price matches current numeric-range-only rules',
        ruleLines: 'L56-58, L215-216',
      },
      async () => {
        await assertSucceeds(
          setDoc(doc(ownerDb, 'products', 'prod-price-3'), productPayload('prod-price-3', 'cat-audit-1', { price: 10, oldPrice: 10 }))
        );
        return {
          status: 'RULE_BEHAVIOR_ONLY',
          details: 'Rule behavior: ALLOWED (no commercial oldPrice > price constraint in rules). NOT counted as a security guarantee.',
        };
      }
    );

    await runAuditCase(
      {
        id: 'prices-4',
        category: 'prices',
        name: 'Negative, non-numeric, or >1000000 prices are DENIED',
        ruleLines: 'L56-58, L215-216',
      },
      async () => {
        await assertFails(
          setDoc(doc(ownerDb, 'products', 'prod-price-neg'), productPayload('prod-price-neg', 'cat-audit-1', { price: -1 }))
        );
        await assertFails(
          setDoc(doc(ownerDb, 'products', 'prod-price-old-neg'), productPayload('prod-price-old-neg', 'cat-audit-1', { price: 5, oldPrice: -0.5 }))
        );
        await assertFails(
          setDoc(doc(ownerDb, 'products', 'prod-price-str'), productPayload('prod-price-str', 'cat-audit-1', { price: '10' }))
        );
        await assertFails(
          setDoc(doc(ownerDb, 'products', 'prod-price-old-str'), productPayload('prod-price-old-str', 'cat-audit-1', { price: 5, oldPrice: '10' }))
        );
        await assertFails(
          setDoc(doc(ownerDb, 'products', 'prod-price-max'), productPayload('prod-price-max', 'cat-audit-1', { price: 1000001 }))
        );
        return { status: 'PASS', details: 'All negative, non-numeric, and out-of-range prices denied.' };
      }
    );

    // =========================================================================
    // 7. Flyer Categories (/flyers/{flyerId}: categoryId)
    // =========================================================================
    await runAuditCase(
      {
        id: 'flyers-1',
        category: 'flyers',
        name: 'Flyer pointing to existing category is ALLOWED',
        ruleLines: 'L250, L396-401',
      },
      async () => {
        await assertSucceeds(
          setDoc(doc(ownerDb, 'flyers', 'flyer-cat-ok'), flyerPayload('flyer-cat-ok', 'cat-audit-1'))
        );
        return { status: 'PASS', details: 'Flyer with existing categoryId allowed.' };
      }
    );

    await runAuditCase(
      {
        id: 'flyers-2',
        category: 'flyers',
        name: 'Flyer pointing to non-existent category must be DENIED',
        ruleLines: 'L250, L396-401',
      },
      async () => {
        const allowed = await isAllowed(
          setDoc(doc(ownerDb, 'flyers', 'flyer-cat-missing'), flyerPayload('flyer-cat-missing', 'cat-does-not-exist'))
        );
        return allowed
          ? {
              status: 'SECURITY_GAP',
              details: 'Actual: ALLOWED. Unlike /products (L345), /flyers create does not check existsAfter(/categories/...).',
            }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );

    await runAuditCase(
      {
        id: 'flyers-3',
        category: 'flyers',
        name: 'Flyer with empty categoryId is DENIED',
        ruleLines: 'L10-12, L250',
      },
      async () => {
        await assertFails(
          setDoc(doc(ownerDb, 'flyers', 'flyer-cat-empty'), flyerPayload('flyer-cat-empty', ''))
        );
        return { status: 'PASS', details: 'Empty categoryId rejected by isValidId().' };
      }
    );

    await runAuditCase(
      {
        id: 'flyers-4',
        category: 'flyers',
        name: 'Flyer with invalid categoryId format is DENIED',
        ruleLines: 'L10-12, L250',
      },
      async () => {
        await assertFails(
          setDoc(doc(ownerDb, 'flyers', 'flyer-cat-bad'), flyerPayload('flyer-cat-bad', 'bad category/id!'))
        );
        return { status: 'PASS', details: 'Invalid categoryId format rejected by isValidId().' };
      }
    );

    await runAuditCase(
      {
        id: 'flyers-5',
        category: 'flyers',
        name: 'Updating flyer categoryId to non-existent category must be DENIED',
        ruleLines: 'L250, L403-410',
      },
      async () => {
        const allowed = await isAllowed(
          updateDoc(doc(ownerDb, 'flyers', 'flyer-audit-1'), {
            categoryId: 'cat-missing-after-update',
            updatedAt: serverTimestamp(),
          })
        );
        return allowed
          ? {
              status: 'SECURITY_GAP',
              details: 'Actual: ALLOWED. Unlike /products (L362), /flyers update does not check existsAfter(/categories/...).',
            }
          : { status: 'PASS', details: 'Actual: DENIED.' };
      }
    );
  } finally {
    await env.cleanup();
  }

  const securePass = auditResults.filter((r) => r.status === 'PASS').length;
  const ruleBehaviorOnly = auditResults.filter((r) => r.status === 'RULE_BEHAVIOR_ONLY').length;
  const gaps = auditResults.filter((r) => r.status === 'SECURITY_GAP').length;
  const failed = auditResults.filter((r) => r.status === 'FAIL').length;

  console.log('\nADDITIONAL_RULES_TESTS:');
  console.log(`- TOTAL: ${auditResults.length}`);
  console.log(`- SECURE_PASS: ${securePass}`);
  console.log(`- RULE_BEHAVIOR_ONLY: ${ruleBehaviorOnly}`);
  console.log(`- SECURITY_GAP: ${gaps}`);
  console.log(`- FAILED: ${failed}`);
  console.log('- NOT_EXECUTED: 0');

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('ADDITIONAL_RULES_TESTS_RUNNER_ERROR:', err);
  process.exitCode = 1;
});
