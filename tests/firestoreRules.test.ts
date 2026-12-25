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

const DEMO_PROJECT_ID = 'demo-emran-mall-rules-test';
const OWNER_EMAIL = 'ramadanmansor17@gmail.com';
const VALID_BASE64 = 'data:image/jpeg;base64,' + 'A'.repeat(256);
const VALID_BASE64_2 = 'data:image/webp;base64,' + 'B'.repeat(256);
const OVERSIZED_BASE64 = 'data:image/jpeg;base64,' + 'C'.repeat(300001);
const VALID_HASH = 'a1b2c3d4e5f60718';
const VALID_HASH_2 = 'deadbeefcafebabe';

function validImagePayload(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    imageBase64: VALID_BASE64,
    imageHash: VALID_HASH,
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function validAdminPayload(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    email: 'newadmin@emranmall.example',
    role: 'admin',
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

async function seedStoreState(
  testEnv: RulesTestEnvironment,
  options: { isStoreClosed: boolean; seedImageId?: string; secondaryAdminUid?: string }
): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'settings', 'store'), {
      storeName: 'عمران مول',
      storeSubtitle: 'Emran mall',
      currency: 'JD',
      phone: '0790000000',
      address: 'عمان',
      openingHours: '9-11',
      publicUrl: 'https://example.com',
      isStoreClosed: options.isStoreClosed,
      closedMessage: 'الرجاء الانتظار لحين وضع العروض',
      updatedAt: Timestamp.now(),
    });
    if (options.seedImageId) {
      await setDoc(doc(db, 'productImages', options.seedImageId), {
        imageBase64: VALID_BASE64,
        imageHash: VALID_HASH,
        updatedAt: Timestamp.now(),
      });
    }
    if (options.secondaryAdminUid) {
      await setDoc(doc(db, 'admins', options.secondaryAdminUid), {
        email: 'helper@emranmall.example',
        role: 'admin',
        createdAt: Timestamp.now(),
      });
    }
  });
}

async function main(): Promise<void> {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = readFileSync(rulesPath, 'utf8');

  const testEnv = await initializeTestEnvironment({
    projectId: DEMO_PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });

  let passed = 0;
  let failed = 0;
  const failures: string[] = [];

  async function runCase(name: string, fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
      passed += 1;
      console.log(`PASS: ${name}`);
    } catch (err) {
      failed += 1;
      const reason = err instanceof Error ? err.message : String(err);
      failures.push(`${name}: ${reason}`);
      console.error(`FAIL: ${name} -> ${reason}`);
    }
  }

  try {
    await testEnv.clearFirestore();
    await seedStoreState(testEnv, {
      isStoreClosed: false,
      seedImageId: 'prod-1',
      secondaryAdminUid: 'admin-uid-2',
    });

    const visitorDb = testEnv.unauthenticatedContext().firestore();
    const regularUserDb = testEnv
      .authenticatedContext('user-1', {
        email: 'visitor@example.com',
        email_verified: true,
      })
      .firestore();
    const unverifiedUserDb = testEnv
      .authenticatedContext('unverified-uid', {
        email: 'unverified@example.com',
        email_verified: false,
      })
      .firestore();
    const unverifiedOwnerDb = testEnv
      .authenticatedContext('owner-unverified', {
        email: OWNER_EMAIL,
        email_verified: false,
      })
      .firestore();
    const ownerAdminDb = testEnv
      .authenticatedContext('owner-uid', {
        email: OWNER_EMAIL,
        email_verified: true,
      })
      .firestore();
    const secondaryAdminDb = testEnv
      .authenticatedContext('admin-uid-2', {
        email: 'helper@emranmall.example',
        email_verified: true,
      })
      .firestore();

    // ==================== /productImages/{productId} READ (GET / LIST) ====================
    await runCase('productImages: visitor can get single doc when store is open', async () => {
      await assertSucceeds(getDoc(doc(visitorDb, 'productImages', 'prod-1')));
    });

    await runCase('productImages: invalid document ID denied on get', async () => {
      await assertFails(getDoc(doc(visitorDb, 'productImages', 'bad!id')));
      await assertFails(getDoc(doc(ownerAdminDb, 'productImages', 'bad!id')));
    });

    await runCase('productImages: visitor cannot list collection', async () => {
      await assertFails(getDocs(collection(visitorDb, 'productImages')));
    });

    await runCase('productImages: authenticated non-admin cannot list collection', async () => {
      await assertFails(getDocs(collection(regularUserDb, 'productImages')));
    });

    await runCase('productImages: unverified owner cannot list collection', async () => {
      await assertFails(getDocs(collection(unverifiedOwnerDb, 'productImages')));
    });

    await runCase('productImages: verified owner admin can list collection', async () => {
      await assertSucceeds(getDocs(collection(ownerAdminDb, 'productImages')));
    });

    await runCase('productImages: verified secondary admin can list collection', async () => {
      await assertSucceeds(getDocs(collection(secondaryAdminDb, 'productImages')));
    });

    // ==================== /productImages/{productId} UNAUTHORIZED WRITES ====================
    await runCase('productImages: visitor cannot create doc', async () => {
      await assertFails(setDoc(doc(visitorDb, 'productImages', 'prod-unauth'), validImagePayload()));
    });

    await runCase('productImages: visitor cannot update doc', async () => {
      await assertFails(
        updateDoc(doc(visitorDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          updatedAt: serverTimestamp(),
        })
      );
    });

    await runCase('productImages: visitor cannot delete doc', async () => {
      await assertFails(deleteDoc(doc(visitorDb, 'productImages', 'prod-1')));
    });

    await runCase('productImages: authenticated non-admin cannot create, update, or delete', async () => {
      await assertFails(setDoc(doc(regularUserDb, 'productImages', 'prod-user'), validImagePayload()));
      await assertFails(
        updateDoc(doc(regularUserDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(deleteDoc(doc(regularUserDb, 'productImages', 'prod-1')));
    });

    await runCase('productImages: unverified owner cannot create, update, or delete', async () => {
      await assertFails(setDoc(doc(unverifiedOwnerDb, 'productImages', 'prod-unv'), validImagePayload()));
      await assertFails(
        updateDoc(doc(unverifiedOwnerDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(deleteDoc(doc(unverifiedOwnerDb, 'productImages', 'prod-1')));
    });

    // ==================== /productImages/{productId} ADMIN VALID CRUD ====================
    await runCase('productImages: admin can create, update, and delete valid doc', async () => {
      const ref = doc(ownerAdminDb, 'productImages', 'prod-admin-crud');
      await assertSucceeds(setDoc(ref, validImagePayload()));
      await assertSucceeds(
        updateDoc(ref, {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          updatedAt: serverTimestamp(),
        })
      );
      await assertSucceeds(deleteDoc(ref));
    });

    // ==================== /productImages/{productId} SCHEMA VALIDATION ====================
    await runCase('productImages: reject extra field on create', async () => {
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-extra-c'),
          validImagePayload({ extraField: 'not-allowed' })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-extra-url'),
          validImagePayload({ imageUrl: '' })
        )
      );
    });

    await runCase('productImages: reject extra field on update', async () => {
      await assertFails(
        updateDoc(doc(ownerAdminDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          extraField: 'not-allowed',
          updatedAt: serverTimestamp(),
        })
      );
    });

    await runCase('productImages: reject missing required fields on create', async () => {
      await assertFails(
        setDoc(doc(ownerAdminDb, 'productImages', 'prod-miss-b64'), {
          imageHash: VALID_HASH,
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(ownerAdminDb, 'productImages', 'prod-miss-hash'), {
          imageBase64: VALID_BASE64,
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(ownerAdminDb, 'productImages', 'prod-miss-time'), {
          imageBase64: VALID_BASE64,
          imageHash: VALID_HASH,
        })
      );
    });

    await runCase('productImages: reject invalid imageBase64 formats on create and update', async () => {
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-bad-http'),
          validImagePayload({ imageBase64: 'https://example.com/image.jpg' })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-bad-svg'),
          validImagePayload({ imageBase64: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-bad-chars'),
          validImagePayload({ imageBase64: 'data:image/jpeg;base64,!!!invalid!!!' })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-bad-empty'),
          validImagePayload({ imageBase64: '' })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-bad-type'),
          validImagePayload({ imageBase64: 12345 })
        )
      );
      await assertFails(
        updateDoc(doc(ownerAdminDb, 'productImages', 'prod-1'), {
          imageBase64: 'https://example.com/invalid.jpg',
          updatedAt: serverTimestamp(),
        })
      );
    });

    await runCase('productImages: reject oversized imageBase64 (> 300000 chars)', async () => {
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-too-big'),
          validImagePayload({ imageBase64: OVERSIZED_BASE64 })
        )
      );
    });

    await runCase('productImages: reject invalid imageHash values on create and update', async () => {
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-hash-empty'),
          validImagePayload({ imageHash: '' })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-hash-nonhex'),
          validImagePayload({ imageHash: 'not-a-hex-hash!' })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-hash-type'),
          validImagePayload({ imageHash: 999999 })
        )
      );
      await assertFails(
        updateDoc(doc(ownerAdminDb, 'productImages', 'prod-1'), {
          imageHash: 'invalid!',
          updatedAt: serverTimestamp(),
        })
      );
    });

    await runCase('productImages: reject oversized imageHash (> 64 hex chars)', async () => {
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-hash-long'),
          validImagePayload({ imageHash: 'a'.repeat(65) })
        )
      );
    });

    await runCase('productImages: reject client timestamp or wrong-type updatedAt on create', async () => {
      const clientTime = Timestamp.fromDate(new Date('2025-01-01T00:00:00Z'));
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-bad-ts-create'),
          validImagePayload({ updatedAt: clientTime })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-str-ts-create'),
          validImagePayload({ updatedAt: '2026-01-01T00:00:00Z' })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-num-ts-create'),
          validImagePayload({ updatedAt: 1735689600 })
        )
      );
    });

    await runCase('productImages: reject client timestamp or wrong-type updatedAt on update', async () => {
      const clientTime = Timestamp.fromDate(new Date('2025-01-01T00:00:00Z'));
      await assertFails(
        updateDoc(doc(ownerAdminDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          updatedAt: clientTime,
        })
      );
      await assertFails(
        updateDoc(doc(ownerAdminDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          updatedAt: '2026-01-01T00:00:00Z',
        })
      );
      await assertFails(
        updateDoc(doc(ownerAdminDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          updatedAt: 1735689600,
        })
      );
      await assertFails(
        updateDoc(doc(ownerAdminDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          updatedAt: null,
        })
      );
    });

    // ==================== /admins/{uid} PERMISSIONS ====================
    await runCase('admins: unauthenticated visitor cannot get doc', async () => {
      await assertFails(getDoc(doc(visitorDb, 'admins', 'admin-uid-2')));
    });

    await runCase('admins: unverified user cannot get own doc', async () => {
      await assertFails(getDoc(doc(unverifiedUserDb, 'admins', 'unverified-uid')));
    });

    await runCase('admins: verified regular user can get own doc', async () => {
      await assertSucceeds(getDoc(doc(regularUserDb, 'admins', 'user-1')));
    });

    await runCase('admins: verified regular user cannot get another user doc', async () => {
      await assertFails(getDoc(doc(regularUserDb, 'admins', 'admin-uid-2')));
    });

    await runCase('admins: verified admin can get another admin doc', async () => {
      await assertSucceeds(getDoc(doc(ownerAdminDb, 'admins', 'admin-uid-2')));
    });

    await runCase('admins: invalid doc ID denied on get', async () => {
      await assertFails(getDoc(doc(ownerAdminDb, 'admins', 'bad!id')));
    });

    await runCase('admins: list is strictly denied for visitor, user, and admins', async () => {
      await assertFails(getDocs(collection(visitorDb, 'admins')));
      await assertFails(getDocs(collection(regularUserDb, 'admins')));
      await assertFails(getDocs(collection(ownerAdminDb, 'admins')));
      await assertFails(getDocs(collection(secondaryAdminDb, 'admins')));
    });

    await runCase('admins: unauthorized users cannot create doc', async () => {
      await assertFails(setDoc(doc(visitorDb, 'admins', 'new-v'), validAdminPayload()));
      await assertFails(setDoc(doc(regularUserDb, 'admins', 'user-1'), validAdminPayload()));
      await assertFails(setDoc(doc(unverifiedOwnerDb, 'admins', 'new-u'), validAdminPayload()));
    });

    await runCase('admins: verified admin can create valid admin member', async () => {
      await assertSucceeds(setDoc(doc(ownerAdminDb, 'admins', 'admin-new-1'), validAdminPayload()));
      await assertSucceeds(
        setDoc(
          doc(secondaryAdminDb, 'admins', 'admin-new-2'),
          validAdminPayload({ email: 'second@emranmall.example' })
        )
      );
    });

    await runCase('admins: reject invalid create payloads (extra/missing/role/email/createdAt)', async () => {
      const clientTime = Timestamp.fromDate(new Date('2025-01-01T00:00:00Z'));
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'admins', 'admin-extra'),
          validAdminPayload({ extraField: true })
        )
      );
      await assertFails(
        setDoc(doc(ownerAdminDb, 'admins', 'admin-miss-email'), {
          role: 'admin',
          createdAt: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(ownerAdminDb, 'admins', 'admin-miss-role'), {
          email: 'x@example.com',
          createdAt: serverTimestamp(),
        })
      );
      await assertFails(
        setDoc(doc(ownerAdminDb, 'admins', 'admin-miss-ts'), {
          email: 'x@example.com',
          role: 'admin',
        })
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'admins', 'admin-bad-role'),
          validAdminPayload({ role: 'superadmin' })
        )
      );
      await assertFails(
        setDoc(doc(ownerAdminDb, 'admins', 'admin-bad-email-short'), validAdminPayload({ email: 'a@' }))
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'admins', 'admin-bad-email-long'),
          validAdminPayload({ email: 'a'.repeat(250) + '@x.com' })
        )
      );
      await assertFails(
        setDoc(doc(ownerAdminDb, 'admins', 'admin-bad-email-type'), validAdminPayload({ email: 123 }))
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'admins', 'admin-bad-ts'),
          validAdminPayload({ createdAt: clientTime })
        )
      );
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'admins', 'admin-str-ts'),
          validAdminPayload({ createdAt: '2026-01-01T00:00:00Z' })
        )
      );
    });

    await runCase('admins: update is strictly denied for everyone including admins', async () => {
      await assertFails(
        updateDoc(doc(ownerAdminDb, 'admins', 'admin-uid-2'), {
          email: 'changed@emranmall.example',
        })
      );
      await assertFails(
        updateDoc(doc(secondaryAdminDb, 'admins', 'admin-uid-2'), {
          role: 'admin',
        })
      );
      await assertFails(
        updateDoc(doc(regularUserDb, 'admins', 'admin-uid-2'), {
          role: 'admin',
        })
      );
    });

    await runCase('admins: unauthorized users cannot delete doc', async () => {
      await assertFails(deleteDoc(doc(visitorDb, 'admins', 'admin-uid-2')));
      await assertFails(deleteDoc(doc(regularUserDb, 'admins', 'admin-uid-2')));
      await assertFails(deleteDoc(doc(unverifiedOwnerDb, 'admins', 'admin-uid-2')));
    });

    await runCase('admins: verified admin can delete admin member', async () => {
      await assertSucceeds(deleteDoc(doc(ownerAdminDb, 'admins', 'admin-new-1')));
    });

    // ==================== CLOSED STORE READ RESTRICTION ====================
    await testEnv.clearFirestore();
    await seedStoreState(testEnv, {
      isStoreClosed: true,
      seedImageId: 'prod-1',
    });

    await runCase('productImages: visitor cannot get doc when store is closed, admin still can', async () => {
      await assertFails(getDoc(doc(visitorDb, 'productImages', 'prod-1')));
      await assertSucceeds(getDoc(doc(ownerAdminDb, 'productImages', 'prod-1')));
    });

    console.log(`RULES_SUMMARY: TOTAL=${passed + failed} PASSED=${passed} FAILED=${failed}`);
    if (failed > 0) {
      console.error('FAILED_CASES:', failures);
      process.exitCode = 1;
    } else {
      console.log('ALL_FIRESTORE_RULES_EMULATOR_TESTS_PASSED');
    }
  } finally {
    await testEnv.cleanup();
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
