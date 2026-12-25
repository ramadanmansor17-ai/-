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

async function runCase(name: string, fn: () => Promise<void>): Promise<void> {
  await fn();
  console.log(`PASS: ${name}`);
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

  try {
    // Prepare open-store baseline with one existing image and one secondary admin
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

    // ==================== READ (GET / LIST) ====================
    await runCase('Visitor can get single productImages doc when store is open', async () => {
      await assertSucceeds(getDoc(doc(visitorDb, 'productImages', 'prod-1')));
    });

    await runCase('Visitor cannot list productImages collection', async () => {
      await assertFails(getDocs(collection(visitorDb, 'productImages')));
    });

    await runCase('Authenticated non-admin cannot list productImages collection', async () => {
      await assertFails(getDocs(collection(regularUserDb, 'productImages')));
    });

    await runCase('Unverified owner cannot list productImages collection', async () => {
      await assertFails(getDocs(collection(unverifiedOwnerDb, 'productImages')));
    });

    await runCase('Verified owner admin can list productImages collection', async () => {
      await assertSucceeds(getDocs(collection(ownerAdminDb, 'productImages')));
    });

    await runCase('Verified secondary admin (/admins/{uid}) can list productImages collection', async () => {
      await assertSucceeds(getDocs(collection(secondaryAdminDb, 'productImages')));
    });

    // ==================== UNAUTHORIZED WRITES ====================
    await runCase('Visitor cannot create productImages doc', async () => {
      await assertFails(setDoc(doc(visitorDb, 'productImages', 'prod-unauth'), validImagePayload()));
    });

    await runCase('Visitor cannot update productImages doc', async () => {
      await assertFails(
        updateDoc(doc(visitorDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          updatedAt: serverTimestamp(),
        })
      );
    });

    await runCase('Visitor cannot delete productImages doc', async () => {
      await assertFails(deleteDoc(doc(visitorDb, 'productImages', 'prod-1')));
    });

    await runCase('Authenticated non-admin cannot create, update, or delete productImages doc', async () => {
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

    await runCase('Unverified owner email cannot create, update, or delete productImages doc', async () => {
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

    // ==================== ADMIN VALID CRUD ====================
    await runCase('Admin can create, update, and delete valid productImages doc', async () => {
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

    // ==================== STRICT SCHEMA: EXTRA / MISSING FIELDS ====================
    await runCase('Reject extra field on create', async () => {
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

    await runCase('Reject extra field on update', async () => {
      await assertFails(
        updateDoc(doc(ownerAdminDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          extraField: 'not-allowed',
          updatedAt: serverTimestamp(),
        })
      );
    });

    await runCase('Reject missing required fields on create', async () => {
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

    // ==================== BASE64 FORMAT & SIZE VALIDATION ====================
    await runCase('Reject invalid imageBase64 formats', async () => {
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
    });

    await runCase('Reject oversized imageBase64 (> 300000 chars)', async () => {
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-too-big'),
          validImagePayload({ imageBase64: OVERSIZED_BASE64 })
        )
      );
    });

    // ==================== imageHash VALIDATION ====================
    await runCase('Reject invalid imageHash values', async () => {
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
    });

    await runCase('Reject oversized imageHash (> 64 hex chars)', async () => {
      await assertFails(
        setDoc(
          doc(ownerAdminDb, 'productImages', 'prod-hash-long'),
          validImagePayload({ imageHash: 'a'.repeat(65) })
        )
      );
    });

    // ==================== updatedAt == request.time ====================
    await runCase('Reject client-supplied or wrong-type updatedAt on create and update', async () => {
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
        updateDoc(doc(ownerAdminDb, 'productImages', 'prod-1'), {
          imageBase64: VALID_BASE64_2,
          imageHash: VALID_HASH_2,
          updatedAt: clientTime,
        })
      );
    });

    // ==================== CLOSED STORE READ RESTRICTION ====================
    await testEnv.clearFirestore();
    await seedStoreState(testEnv, {
      isStoreClosed: true,
      seedImageId: 'prod-1',
    });

    await runCase('Visitor cannot get productImages doc when store is closed, while admin still can', async () => {
      await assertFails(getDoc(doc(visitorDb, 'productImages', 'prod-1')));
      await assertSucceeds(getDoc(doc(ownerAdminDb, 'productImages', 'prod-1')));
    });

    console.log('ALL_FIRESTORE_RULES_EMULATOR_TESTS_PASSED');
  } finally {
    await testEnv.cleanup();
  }
}

void main().catch((err) => {
  console.error(err);
  process.exit(1);
});
