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
const SECONDARY_ADMIN_UID = 'admin-uid-2';
const SECONDARY_ADMIN_EMAIL = 'helper@emranmall.example';

const VALID_BASE64 = 'data:image/jpeg;base64,' + 'A'.repeat(256);
const VALID_BASE64_2 = 'data:image/webp;base64,' + 'B'.repeat(256);
const OVERSIZED_BASE64 = 'data:image/jpeg;base64,' + 'C'.repeat(300001);
const VALID_HASH = 'a1b2c3d4e5f60718';
const VALID_HASH_2 = 'deadbeefcafebabe';
const VALID_SCRYPT = `scrypt:${'a'.repeat(64)}:${'b'.repeat(128)}`;
const VALID_VAULT_KEY = 'f'.repeat(64);
const VALID_ENC_SECRET = `${'a'.repeat(24)}:${'b'.repeat(32)}:${'c'.repeat(32)}`;
const DATE_KEY = new Date().toISOString().slice(0, 10);
const DATE_KEY_2 = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const CLIENT_PAST_TS = Timestamp.fromDate(new Date('2025-01-01T00:00:00Z'));

function settingsPayload(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    storeName: 'عمران مول',
    storeSubtitle: 'Emran mall',
    currency: 'JD',
    phone: '0790000000',
    address: 'عمان - الأردن',
    openingHours: '09:00 - 23:00',
    publicUrl: 'https://emranmall.example',
    isStoreClosed: false,
    closedMessage: 'الرجاء الانتظار لحين وضع العروض',
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function categoryPayload(id: string, overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    name: 'مواد غذائية',
    isHidden: false,
    sortOrder: 100,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function productPayload(id: string, categoryId = 'cat-1', overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    imageUrl: '',
    imageRef: id,
    imageHash: VALID_HASH,
    fallbackKind: 'pantry',
    name: 'أرز بسمتي',
    price: 5.5,
    oldPrice: 6.5,
    categoryId,
    sellingMethod: 'bag',
    isActive: true,
    isSpecialOffer: true,
    isNew: false,
    sortOrder: 100,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function imagePayload(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    imageBase64: VALID_BASE64,
    imageHash: VALID_HASH,
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function flyerPayload(id: string, overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    imageUrl: VALID_BASE64,
    title: 'صفحة عروض 1',
    subtitle: 'عروض الأسبوع',
    categoryId: 'cat-1',
    sortOrder: 100,
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function adminPayload(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    email: 'newadmin@emranmall.example',
    role: 'admin',
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

function dailyVisitCreatePayload(dateKey: string, overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    date: dateKey,
    count: 1,
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function searchStatsCreatePayload(dateKey: string, overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    date: dateKey,
    textCount: 1,
    voiceCount: 0,
    imageCount: 0,
    assistantCount: 0,
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function searchQueryCreatePayload(id: string, overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    query: 'أرز بسمتي',
    count: 1,
    zeroResultCount: 0,
    lastChannel: 'text',
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function productSearchCreatePayload(productId: string, overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    productId,
    name: 'أرز بسمتي',
    count: 1,
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function securityLogPayload(id: string, actorEmail: string, overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    category: 'admin_action',
    action: 'price_updated',
    severity: 'info',
    actorEmail,
    targetId: 'prod-1',
    details: 'تحديث سعر المنتج لاختبار القواعد',
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

function adminVaultPayload(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    version: 1,
    passwordHash: VALID_SCRYPT,
    twoFactorEnabled: false,
    recoveryCodeHashes: [VALID_SCRYPT],
    keyMode: 'env',
    updatedAtIso: '2026-12-25T00:00:00.000Z',
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

async function seedAllCollections(
  testEnv: RulesTestEnvironment,
  isStoreClosed: boolean
): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();

    await setDoc(doc(db, 'settings', 'store'), {
      storeName: 'عمران مول',
      storeSubtitle: 'Emran mall',
      currency: 'JD',
      phone: '0790000000',
      address: 'عمان',
      openingHours: '9-11',
      publicUrl: 'https://emranmall.example',
      isStoreClosed,
      closedMessage: 'الرجاء الانتظار لحين وضع العروض',
      updatedAt: now,
    });

    await setDoc(doc(db, 'admins', SECONDARY_ADMIN_UID), {
      email: SECONDARY_ADMIN_EMAIL,
      role: 'admin',
      createdAt: now,
    });

    await setDoc(doc(db, 'categories', 'cat-1'), {
      id: 'cat-1',
      name: 'مواد غذائية',
      isHidden: false,
      sortOrder: 100,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: now,
    });

    await setDoc(doc(db, 'products', 'prod-1'), {
      id: 'prod-1',
      imageUrl: '',
      imageRef: 'prod-1',
      imageHash: VALID_HASH,
      fallbackKind: 'pantry',
      name: 'أرز بسمتي',
      price: 5.5,
      oldPrice: 6.5,
      categoryId: 'cat-1',
      sellingMethod: 'bag',
      isActive: true,
      isSpecialOffer: true,
      isNew: false,
      sortOrder: 100,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: now,
    });

    await setDoc(doc(db, 'products', 'prod-2'), {
      id: 'prod-2',
      imageUrl: '',
      fallbackKind: 'pantry',
      name: 'زيت زيتون',
      price: 8.5,
      categoryId: 'cat-1',
      isActive: true,
      isSpecialOffer: false,
      isNew: false,
      sortOrder: 101,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: now,
    });

    await setDoc(doc(db, 'productImages', 'prod-1'), {
      imageBase64: VALID_BASE64,
      imageHash: VALID_HASH,
      updatedAt: now,
    });

    await setDoc(doc(db, 'flyers', 'flyer-1'), {
      id: 'flyer-1',
      imageUrl: VALID_BASE64,
      title: 'مجلة العروض',
      subtitle: 'صفحة 1',
      categoryId: 'cat-1',
      sortOrder: 100,
      updatedAt: now,
    });

    await setDoc(doc(db, 'dailyVisits', DATE_KEY), {
      date: DATE_KEY,
      count: 5,
      updatedAt: now,
    });

    await setDoc(doc(db, 'searchStats', DATE_KEY), {
      date: DATE_KEY,
      textCount: 3,
      voiceCount: 1,
      imageCount: 0,
      assistantCount: 2,
      updatedAt: now,
    });

    await setDoc(doc(db, 'searchQueries', 'q-1'), {
      id: 'q-1',
      query: 'زيت زيتون',
      count: 2,
      zeroResultCount: 0,
      lastChannel: 'text',
      updatedAt: now,
    });

    await setDoc(doc(db, 'productSearches', 'prod-1'), {
      productId: 'prod-1',
      name: 'أرز بسمتي',
      count: 3,
      updatedAt: now,
    });

    await setDoc(doc(db, 'securityLogs', 'log-1'), {
      id: 'log-1',
      category: 'admin_action',
      action: 'seed',
      severity: 'info',
      actorEmail: OWNER_EMAIL,
      details: 'سجل ابتدائي',
      createdAt: now,
    });

    await setDoc(doc(db, 'adminVault', 'config'), {
      version: 1,
      passwordHash: VALID_SCRYPT,
      twoFactorEnabled: false,
      recoveryCodeHashes: [VALID_SCRYPT],
      keyMode: 'env',
      updatedAtIso: '2026-12-25T00:00:00.000Z',
      updatedAt: now,
    });
  });
}

async function main(): Promise<void> {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = readFileSync(rulesPath, 'utf8');

  const [emuHost, emuPortRaw] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
  const emuPort = Number(emuPortRaw) || 8080;

  const testEnv = await initializeTestEnvironment({
    projectId: DEMO_PROJECT_ID,
    firestore: {
      rules,
      host: emuHost || '127.0.0.1',
      port: emuPort,
    },
  });

  let passed = 0;
  let failed = 0;
  const failures: string[] = [];

  async function runCase(group: string, name: string, fn: () => Promise<void>): Promise<void> {
    const label = `[${group}] ${name}`;
    try {
      await fn();
      passed += 1;
      console.log(`PASS: ${label}`);
    } catch (err) {
      failed += 1;
      const reason = err instanceof Error ? err.message : String(err);
      failures.push(`${label}: ${reason}`);
      console.error(`FAIL: ${label} -> ${reason}`);
    }
  }

  try {
    await testEnv.clearFirestore();
    await seedAllCollections(testEnv, false);

    const visitorDb = testEnv.unauthenticatedContext().firestore();
    const regularUserDb = testEnv
      .authenticatedContext('user-1', { email: 'visitor@example.com', email_verified: true })
      .firestore();
    const unverifiedUserDb = testEnv
      .authenticatedContext('unverified-uid', { email: 'unverified@example.com', email_verified: false })
      .firestore();
    const unverifiedOwnerDb = testEnv
      .authenticatedContext('owner-unverified', { email: OWNER_EMAIL, email_verified: false })
      .firestore();
    const ownerDb = testEnv
      .authenticatedContext('owner-uid', { email: OWNER_EMAIL, email_verified: true })
      .firestore();
    const adminDb = testEnv
      .authenticatedContext(SECONDARY_ADMIN_UID, { email: SECONDARY_ADMIN_EMAIL, email_verified: true })
      .firestore();

    // ==================== A. settings ====================
    await runCase('settings', 'visitor can get settings/store', async () => {
      await assertSucceeds(getDoc(doc(visitorDb, 'settings', 'store')));
    });
    await runCase('settings', 'list denied for visitor, user, and owner', async () => {
      await assertFails(getDocs(collection(visitorDb, 'settings')));
      await assertFails(getDocs(collection(regularUserDb, 'settings')));
      await assertFails(getDocs(collection(ownerDb, 'settings')));
    });
    await runCase('settings', 'disallowed settings doc ID denied on get/write', async () => {
      await assertFails(getDoc(doc(visitorDb, 'settings', 'private')));
      await assertFails(getDoc(doc(ownerDb, 'settings', 'private')));
      await assertFails(setDoc(doc(ownerDb, 'settings', 'private'), settingsPayload()));
    });
    await runCase('settings', 'regular user and unverified owner cannot update settings/store', async () => {
      await assertFails(updateDoc(doc(visitorDb, 'settings', 'store'), { isStoreClosed: true, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(regularUserDb, 'settings', 'store'), { isStoreClosed: true, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(unverifiedOwnerDb, 'settings', 'store'), { isStoreClosed: true, updatedAt: serverTimestamp() }));
    });
    await runCase('settings', 'verified admin can update valid required and optional fields', async () => {
      await assertSucceeds(
        setDoc(
          doc(ownerDb, 'settings', 'store'),
          settingsPayload({
            branches: ['فرع عمان'],
            savedCountLabels: ['حبة'],
            offerStartAt: '2026-12-01T09:00',
            offerEndAt: '2026-12-31T23:59',
            showOfferCountdown: true,
            isFlyersHidden: false,
          })
        )
      );
      await assertSucceeds(
        updateDoc(doc(adminDb, 'settings', 'store'), {
          isStoreClosed: false,
          closedMessage: 'قريباً',
          updatedAt: serverTimestamp(),
        })
      );
    });
    await runCase('settings', 'reject invalid optional fields, extra fields, and client timestamp', async () => {
      await assertFails(updateDoc(doc(ownerDb, 'settings', 'store'), { publicUrl: 'ftp://bad.url', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'settings', 'store'), { offerStartAt: 'not-a-date', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'settings', 'store'), { extraField: true, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'settings', 'store'), { storeName: '', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'settings', 'store'), { storeName: 'س', updatedAt: CLIENT_PAST_TS }));
    });
    await runCase('settings', 'delete denied even for owner', async () => {
      await assertFails(deleteDoc(doc(ownerDb, 'settings', 'store')));
    });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await deleteDoc(doc(ctx.firestore(), 'settings', 'store'));
    });
    await runCase('settings', 'verified admin can create settings/store when absent and missing fields fail', async () => {
      await assertFails(setDoc(doc(ownerDb, 'settings', 'store'), { storeName: 'عمران مول', updatedAt: serverTimestamp() }));
      await assertFails(setDoc(doc(ownerDb, 'settings', 'store'), settingsPayload({ extra: 1 })));
      await assertSucceeds(setDoc(doc(ownerDb, 'settings', 'store'), settingsPayload()));
    });

    // ==================== B. categories ====================
    await runCase('categories', 'visitor can get and list when store is open', async () => {
      await assertSucceeds(getDoc(doc(visitorDb, 'categories', 'cat-1')));
      await assertSucceeds(getDocs(collection(visitorDb, 'categories')));
    });
    await runCase('categories', 'non-admins cannot create, update, or delete', async () => {
      await assertFails(setDoc(doc(visitorDb, 'categories', 'cat-v'), categoryPayload('cat-v')));
      await assertFails(setDoc(doc(regularUserDb, 'categories', 'cat-u'), categoryPayload('cat-u')));
      await assertFails(setDoc(doc(unverifiedOwnerDb, 'categories', 'cat-uo'), categoryPayload('cat-uo')));
      await assertFails(updateDoc(doc(regularUserDb, 'categories', 'cat-1'), { name: 'معدل', updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(regularUserDb, 'categories', 'cat-1')));
    });
    await runCase('categories', 'verified admin can create, update, and delete valid category', async () => {
      const ref = doc(adminDb, 'categories', 'cat-temp');
      await assertSucceeds(setDoc(ref, categoryPayload('cat-temp')));
      await assertSucceeds(updateDoc(ref, { name: 'مشروبات', isHidden: true, sortOrder: 250, updatedAt: serverTimestamp() }));
      await assertSucceeds(deleteDoc(ref));
    });
    await runCase('categories', 'reject immutable id/createdAt changes and invalid values', async () => {
      await assertFails(updateDoc(doc(ownerDb, 'categories', 'cat-1'), { id: 'cat-other', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'categories', 'cat-1'), { createdAt: '2027-01-01', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'categories', 'cat-1'), { sortOrder: 10001, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'categories', 'cat-1'), { sortOrder: -1, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'categories', 'cat-1'), { sortOrder: 1.5, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'categories', 'cat-1'), { name: '', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'categories', 'cat-1'), { name: 'أ'.repeat(121), updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'categories', 'cat-1'), { isHidden: 'yes', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'categories', 'cat-1'), { extra: 'x', updatedAt: serverTimestamp() }));
      await assertFails(setDoc(doc(ownerDb, 'categories', 'cat-miss'), { id: 'cat-miss', name: 'قسم' }));
      await assertFails(setDoc(doc(ownerDb, 'categories', 'cat-mismatch'), categoryPayload('cat-wrong')));
    });

    // ==================== C. products ====================
    await runCase('products', 'visitor can get and list when store is open', async () => {
      await assertSucceeds(getDoc(doc(visitorDb, 'products', 'prod-1')));
      await assertSucceeds(getDocs(collection(visitorDb, 'products')));
    });
    await runCase('products', 'non-admins cannot create, update, or delete', async () => {
      await assertFails(setDoc(doc(visitorDb, 'products', 'prod-v'), productPayload('prod-v')));
      await assertFails(setDoc(doc(regularUserDb, 'products', 'prod-u'), productPayload('prod-u')));
      await assertFails(setDoc(doc(unverifiedOwnerDb, 'products', 'prod-uo'), productPayload('prod-uo')));
      await assertFails(updateDoc(doc(regularUserDb, 'products', 'prod-1'), { price: 1, updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(regularUserDb, 'products', 'prod-1')));
    });
    await runCase('products', 'admin CRUD works with existing categoryId and rejects nonexistent categoryId', async () => {
      const ref = doc(ownerDb, 'products', 'prod-temp');
      await assertSucceeds(setDoc(ref, productPayload('prod-temp', 'cat-1')));
      await assertSucceeds(updateDoc(ref, { price: 4.99, name: 'أرز محدث', updatedAt: serverTimestamp() }));
      await assertSucceeds(deleteDoc(ref));
      await assertFails(setDoc(doc(ownerDb, 'products', 'prod-nocat'), productPayload('prod-nocat', 'cat-missing')));
      await assertFails(updateDoc(doc(ownerDb, 'products', 'prod-1'), { categoryId: 'cat-missing', updatedAt: serverTimestamp() }));
    });
    await runCase('products', 'test sellingMethod, fallbackKind, optional fields, and imageRef/imageHash', async () => {
      const ref = doc(adminDb, 'products', 'prod-opt');
      await assertSucceeds(
        setDoc(
          ref,
          productPayload('prod-opt', 'cat-1', {
            sellingMethod: 'kg',
            priceBaseGrams: 500,
            sellingUnitCount: 2,
            sellingUnitCountLabel: 'حزمتان',
            fallbackKind: 'produce',
            brand: 'عمران',
            aliases: ['رز'],
            relatedProductIds: ['prod-1'],
            availableBranches: ['عمان'],
            hideFromSearch: false,
            needsDetails: false,
          })
        )
      );
      await assertFails(updateDoc(ref, { sellingMethod: 'invalid-method', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref, { fallbackKind: 'invalid-kind', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref, { priceBaseGrams: 1000, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref, { sellingUnitCount: 1, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref, { imageRef: 'bad!ref', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref, { imageHash: 'zzz-not-hex', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref, { imageUrl: 'data:image/svg+xml;base64,PHN2Zz4=', updatedAt: serverTimestamp() }));
      await assertSucceeds(deleteDoc(ref));
    });
    await runCase('products', 'reject immutable id/createdAt, extra/missing fields, and out-of-range bounds', async () => {
      await assertFails(updateDoc(doc(ownerDb, 'products', 'prod-1'), { id: 'prod-other', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'products', 'prod-1'), { createdAt: '2027-01-01', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'products', 'prod-1'), { price: -1, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'products', 'prod-1'), { price: 1000001, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'products', 'prod-1'), { oldPrice: -5, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'products', 'prod-1'), { sortOrder: 100001, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'products', 'prod-1'), { name: 'س'.repeat(201), updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'products', 'prod-1'), { extraField: 'nope', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'products', 'prod-1'), { price: 3, updatedAt: CLIENT_PAST_TS }));
      await assertFails(setDoc(doc(ownerDb, 'products', 'prod-miss'), { id: 'prod-miss', name: 'ناقص' }));
    });

    // ==================== D. productImages ====================
    await runCase('productImages', 'visitor can get single doc when open; invalid id denied', async () => {
      await assertSucceeds(getDoc(doc(visitorDb, 'productImages', 'prod-1')));
      await assertSucceeds(getDoc(doc(regularUserDb, 'productImages', 'prod-1')));
      await assertFails(getDoc(doc(visitorDb, 'productImages', 'bad!id')));
      await assertFails(getDoc(doc(ownerDb, 'productImages', 'bad!id')));
    });
    await runCase('productImages', 'list denied for non-admins and allowed for verified admins', async () => {
      await assertFails(getDocs(collection(visitorDb, 'productImages')));
      await assertFails(getDocs(collection(regularUserDb, 'productImages')));
      await assertFails(getDocs(collection(unverifiedOwnerDb, 'productImages')));
      await assertSucceeds(getDocs(collection(ownerDb, 'productImages')));
      await assertSucceeds(getDocs(collection(adminDb, 'productImages')));
    });
    await runCase('productImages', 'unauthorized writes denied; admin CRUD allowed', async () => {
      await assertFails(setDoc(doc(visitorDb, 'productImages', 'img-v'), imagePayload()));
      await assertFails(setDoc(doc(regularUserDb, 'productImages', 'img-u'), imagePayload()));
      await assertFails(setDoc(doc(unverifiedOwnerDb, 'productImages', 'img-uo'), imagePayload()));
      await assertFails(updateDoc(doc(regularUserDb, 'productImages', 'prod-1'), { imageBase64: VALID_BASE64_2, imageHash: VALID_HASH_2, updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(visitorDb, 'productImages', 'prod-1')));
      await assertFails(deleteDoc(doc(regularUserDb, 'productImages', 'prod-1')));

      const ref = doc(ownerDb, 'productImages', 'img-crud');
      await assertSucceeds(setDoc(ref, imagePayload()));
      await assertSucceeds(updateDoc(ref, { imageBase64: VALID_BASE64_2, imageHash: VALID_HASH_2, updatedAt: serverTimestamp() }));
      await assertSucceeds(deleteDoc(ref));
    });
    await runCase('productImages', 'reject invalid/oversized imageBase64, invalid imageHash, extra/missing fields', async () => {
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-http'), imagePayload({ imageBase64: 'https://example.com/a.jpg' })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-svg'), imagePayload({ imageBase64: 'data:image/svg+xml;base64,PHN2Zz4=' })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-xml'), imagePayload({ imageBase64: '<svg></svg>' })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-empty'), imagePayload({ imageBase64: '' })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-badb64'), imagePayload({ imageBase64: 'data:image/jpeg;base64,***' })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-big'), imagePayload({ imageBase64: OVERSIZED_BASE64 })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-h-empty'), imagePayload({ imageHash: '' })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-h-bad'), imagePayload({ imageHash: 'not-hex!' })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-h-num'), imagePayload({ imageHash: 123 })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-h-long'), imagePayload({ imageHash: 'a'.repeat(65) })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-extra'), imagePayload({ extra: true })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-miss'), { imageHash: VALID_HASH, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'productImages', 'prod-1'), { extra: true, updatedAt: serverTimestamp() }));
    });
    await runCase('productImages', 'reject invalid updatedAt types on create and update', async () => {
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-ts1'), imagePayload({ updatedAt: CLIENT_PAST_TS })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-ts2'), imagePayload({ updatedAt: '2026-01-01' })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-ts3'), imagePayload({ updatedAt: 1735689600 })));
      await assertFails(setDoc(doc(ownerDb, 'productImages', 'img-ts4'), imagePayload({ updatedAt: null })));
      await assertFails(updateDoc(doc(ownerDb, 'productImages', 'prod-1'), { imageBase64: VALID_BASE64_2, updatedAt: CLIENT_PAST_TS }));
      await assertFails(updateDoc(doc(ownerDb, 'productImages', 'prod-1'), { imageBase64: VALID_BASE64_2, updatedAt: '2026-01-01' }));
      await assertFails(updateDoc(doc(ownerDb, 'productImages', 'prod-1'), { imageBase64: VALID_BASE64_2, updatedAt: 1735689600 }));
      await assertFails(updateDoc(doc(ownerDb, 'productImages', 'prod-1'), { imageBase64: VALID_BASE64_2, updatedAt: null }));
    });

    // ==================== E. flyers ====================
    await runCase('flyers', 'visitor can get and list when store is open; non-admin writes denied', async () => {
      await assertSucceeds(getDoc(doc(visitorDb, 'flyers', 'flyer-1')));
      await assertSucceeds(getDocs(collection(visitorDb, 'flyers')));
      await assertFails(setDoc(doc(visitorDb, 'flyers', 'flyer-v'), flyerPayload('flyer-v')));
      await assertFails(setDoc(doc(regularUserDb, 'flyers', 'flyer-u'), flyerPayload('flyer-u')));
      await assertFails(updateDoc(doc(regularUserDb, 'flyers', 'flyer-1'), { title: 'معدل', updatedAt: serverTimestamp() }));
      await assertFails(deleteDoc(doc(regularUserDb, 'flyers', 'flyer-1')));
    });
    await runCase('flyers', 'admin CRUD works; reject empty imageUrl, id mutation, extra/missing/invalid fields', async () => {
      const ref = doc(ownerDb, 'flyers', 'flyer-temp');
      await assertSucceeds(setDoc(ref, flyerPayload('flyer-temp')));
      await assertSucceeds(updateDoc(ref, { title: 'عنوان جديد', sortOrder: 200, updatedAt: serverTimestamp() }));
      await assertSucceeds(deleteDoc(ref));

      await assertFails(setDoc(doc(ownerDb, 'flyers', 'flyer-empty-img'), flyerPayload('flyer-empty-img', { imageUrl: '' })));
      await assertFails(setDoc(doc(ownerDb, 'flyers', 'flyer-bad-cat'), flyerPayload('flyer-bad-cat', { categoryId: 'bad!cat' })));
      await assertFails(setDoc(doc(ownerDb, 'flyers', 'flyer-miss'), { id: 'flyer-miss', title: 'ناقص' }));
      await assertFails(setDoc(doc(ownerDb, 'flyers', 'flyer-extra'), flyerPayload('flyer-extra', { extra: 1 })));
      await assertFails(updateDoc(doc(ownerDb, 'flyers', 'flyer-1'), { id: 'flyer-other', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'flyers', 'flyer-1'), { sortOrder: 10001, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'flyers', 'flyer-1'), { title: '', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'flyers', 'flyer-1'), { subtitle: 'أ'.repeat(301), updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'flyers', 'flyer-1'), { title: 'عنوان', updatedAt: CLIENT_PAST_TS }));
    });

    // ==================== F. admins ====================
    await runCase('admins', 'get permissions for visitor, unverified, regular user, and admin', async () => {
      await assertFails(getDoc(doc(visitorDb, 'admins', SECONDARY_ADMIN_UID)));
      await assertFails(getDoc(doc(unverifiedUserDb, 'admins', 'unverified-uid')));
      await assertSucceeds(getDoc(doc(regularUserDb, 'admins', 'user-1')));
      await assertFails(getDoc(doc(regularUserDb, 'admins', SECONDARY_ADMIN_UID)));
      await assertSucceeds(getDoc(doc(ownerDb, 'admins', SECONDARY_ADMIN_UID)));
      await assertFails(getDoc(doc(ownerDb, 'admins', 'bad!id')));
    });
    await runCase('admins', 'list strictly denied for everyone including owner and admins', async () => {
      await assertFails(getDocs(collection(visitorDb, 'admins')));
      await assertFails(getDocs(collection(regularUserDb, 'admins')));
      await assertFails(getDocs(collection(ownerDb, 'admins')));
      await assertFails(getDocs(collection(adminDb, 'admins')));
    });
    await runCase('admins', 'create/delete restricted to owner only; update denied for everyone', async () => {
      await assertFails(setDoc(doc(visitorDb, 'admins', 'a-v'), adminPayload()));
      await assertFails(setDoc(doc(regularUserDb, 'admins', 'user-1'), adminPayload()));
      await assertFails(setDoc(doc(unverifiedOwnerDb, 'admins', 'a-uo'), adminPayload()));
      await assertFails(setDoc(doc(adminDb, 'admins', 'a-by-secondary'), adminPayload()));

      await assertSucceeds(setDoc(doc(ownerDb, 'admins', 'admin-new-1'), adminPayload()));
      await assertFails(setDoc(doc(ownerDb, 'admins', 'admin-extra'), adminPayload({ extra: true })));
      await assertFails(setDoc(doc(ownerDb, 'admins', 'admin-miss'), { email: 'x@example.com', role: 'admin' }));
      await assertFails(setDoc(doc(ownerDb, 'admins', 'admin-role'), adminPayload({ role: 'superadmin' })));
      await assertFails(setDoc(doc(ownerDb, 'admins', 'admin-email-short'), adminPayload({ email: 'a@' })));
      await assertFails(setDoc(doc(ownerDb, 'admins', 'admin-email-num'), adminPayload({ email: 123 })));
      await assertFails(setDoc(doc(ownerDb, 'admins', 'admin-ts'), adminPayload({ createdAt: CLIENT_PAST_TS })));

      await assertFails(updateDoc(doc(ownerDb, 'admins', SECONDARY_ADMIN_UID), { email: 'x@emranmall.example' }));
      await assertFails(updateDoc(doc(adminDb, 'admins', SECONDARY_ADMIN_UID), { role: 'admin' }));
      await assertFails(deleteDoc(doc(regularUserDb, 'admins', 'admin-new-1')));
      await assertFails(deleteDoc(doc(adminDb, 'admins', 'admin-new-1')));
      await assertSucceeds(deleteDoc(doc(ownerDb, 'admins', 'admin-new-1')));
    });

    // ==================== G. dailyVisits ====================
    await runCase('dailyVisits', 'read restricted to admins; delete denied for everyone', async () => {
      await assertFails(getDoc(doc(visitorDb, 'dailyVisits', DATE_KEY)));
      await assertFails(getDocs(collection(regularUserDb, 'dailyVisits')));
      await assertSucceeds(getDoc(doc(ownerDb, 'dailyVisits', DATE_KEY)));
      await assertSucceeds(getDocs(collection(adminDb, 'dailyVisits')));
      await assertFails(deleteDoc(doc(ownerDb, 'dailyVisits', DATE_KEY)));
    });
    await runCase('dailyVisits', 'visitor can create today UTC count=1 and increment by +1 only; past/future rejected', async () => {
      await assertFails(setDoc(doc(visitorDb, 'dailyVisits', 'bad-date'), dailyVisitCreatePayload('bad-date')));
      await assertFails(setDoc(doc(visitorDb, 'dailyVisits', '2026-02-31'), dailyVisitCreatePayload('2026-02-31')));
      await assertFails(setDoc(doc(visitorDb, 'dailyVisits', DATE_KEY_2), dailyVisitCreatePayload(DATE_KEY_2)));
      await assertFails(setDoc(doc(visitorDb, 'dailyVisits', DATE_KEY), dailyVisitCreatePayload(DATE_KEY, { count: 2 })));
      await assertSucceeds(updateDoc(doc(visitorDb, 'dailyVisits', DATE_KEY), { count: 6, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'dailyVisits', DATE_KEY), { count: 8, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'dailyVisits', DATE_KEY), { count: 5, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'dailyVisits', DATE_KEY), { date: '2026-01-01', count: 7, updatedAt: serverTimestamp() }));
    });

    // ==================== H. searchStats ====================
    await runCase('searchStats', 'read/delete restricted to admins', async () => {
      await assertFails(getDoc(doc(visitorDb, 'searchStats', DATE_KEY)));
      await assertFails(getDocs(collection(regularUserDb, 'searchStats')));
      await assertFails(deleteDoc(doc(regularUserDb, 'searchStats', DATE_KEY)));
      await assertSucceeds(getDoc(doc(ownerDb, 'searchStats', DATE_KEY)));
      await assertSucceeds(getDocs(collection(adminDb, 'searchStats')));
    });
    await runCase('searchStats', 'today UTC single +1 increment only; past/forged calendar/cap rejected', async () => {
      await assertFails(setDoc(doc(visitorDb, 'searchStats', DATE_KEY_2), searchStatsCreatePayload(DATE_KEY_2)));
      await assertFails(setDoc(doc(visitorDb, 'searchStats', '2026-02-31'), searchStatsCreatePayload('2026-02-31')));
      await assertFails(setDoc(doc(visitorDb, 'searchStats', DATE_KEY), searchStatsCreatePayload(DATE_KEY, { voiceCount: 1 })));
      await assertFails(setDoc(doc(visitorDb, 'searchStats', DATE_KEY), searchStatsCreatePayload(DATE_KEY, { textCount: 2 })));
      await assertFails(setDoc(doc(visitorDb, 'searchStats', DATE_KEY), searchStatsCreatePayload(DATE_KEY, { updatedAt: CLIENT_PAST_TS })));
      await assertSucceeds(updateDoc(doc(visitorDb, 'searchStats', DATE_KEY), { voiceCount: 2, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'searchStats', DATE_KEY), { textCount: 4, voiceCount: 3, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'searchStats', DATE_KEY), { textCount: 2, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'searchStats', DATE_KEY), { date: '2026-01-01', textCount: 4, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'searchStats', DATE_KEY), { textCount: 100000001, updatedAt: serverTimestamp() }));
      await assertSucceeds(deleteDoc(doc(ownerDb, 'searchStats', DATE_KEY)));
    });

    // ==================== I. searchQueries ====================
    await runCase('searchQueries', 'read/delete restricted to admins', async () => {
      await assertFails(getDoc(doc(visitorDb, 'searchQueries', 'q-1')));
      await assertFails(getDocs(collection(regularUserDb, 'searchQueries')));
      await assertFails(deleteDoc(doc(regularUserDb, 'searchQueries', 'q-1')));
      await assertSucceeds(getDoc(doc(ownerDb, 'searchQueries', 'q-1')));
      await assertSucceeds(getDocs(collection(adminDb, 'searchQueries')));
    });
    await runCase('searchQueries', 'validate channels, query sanitization, immutable id/query, and +1 count', async () => {
      await assertSucceeds(setDoc(doc(visitorDb, 'searchQueries', 'q-new'), searchQueryCreatePayload('q-new', { lastChannel: 'assistant', zeroResultCount: 1 })));
      await assertFails(setDoc(doc(visitorDb, 'searchQueries', 'q-bad-ch'), searchQueryCreatePayload('q-bad-ch', { lastChannel: 'sms' })));
      await assertFails(setDoc(doc(visitorDb, 'searchQueries', 'q-xss'), searchQueryCreatePayload('q-xss', { query: '<script>' })));
      await assertFails(setDoc(doc(visitorDb, 'searchQueries', 'q-empty'), searchQueryCreatePayload('q-empty', { query: '' })));
      await assertFails(setDoc(doc(visitorDb, 'searchQueries', 'q-long'), searchQueryCreatePayload('q-long', { query: 'س'.repeat(81) })));
      await assertFails(setDoc(doc(visitorDb, 'searchQueries', 'q-cnt'), searchQueryCreatePayload('q-cnt', { count: 2 })));
      await assertSucceeds(updateDoc(doc(visitorDb, 'searchQueries', 'q-1'), { count: 3, zeroResultCount: 1, lastChannel: 'voice', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'searchQueries', 'q-1'), { count: 5, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'searchQueries', 'q-1'), { query: 'معدل', count: 4, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'searchQueries', 'q-1'), { id: 'q-other', count: 4, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'searchQueries', 'q-1'), { lastChannel: 'invalid', count: 4, updatedAt: serverTimestamp() }));
      await assertSucceeds(deleteDoc(doc(ownerDb, 'searchQueries', 'q-new')));
    });

    // ==================== J. productSearches ====================
    await runCase('productSearches', 'read/delete restricted to admins', async () => {
      await assertFails(getDoc(doc(visitorDb, 'productSearches', 'prod-1')));
      await assertFails(getDocs(collection(regularUserDb, 'productSearches')));
      await assertFails(deleteDoc(doc(regularUserDb, 'productSearches', 'prod-1')));
      await assertSucceeds(getDoc(doc(ownerDb, 'productSearches', 'prod-1')));
      await assertSucceeds(getDocs(collection(adminDb, 'productSearches')));
    });
    await runCase('productSearches', 'validate create count=1, immutable productId, and +1 increment', async () => {
      await assertSucceeds(setDoc(doc(visitorDb, 'productSearches', 'prod-2'), productSearchCreatePayload('prod-2')));
      await assertFails(setDoc(doc(visitorDb, 'productSearches', 'prod-does-not-exist'), productSearchCreatePayload('prod-does-not-exist')));
      await assertFails(setDoc(doc(visitorDb, 'productSearches', 'prod-3'), productSearchCreatePayload('prod-3', { count: 2 })));
      await assertFails(setDoc(doc(visitorDb, 'productSearches', 'prod-4'), productSearchCreatePayload('wrong-id')));
      await assertFails(setDoc(doc(visitorDb, 'productSearches', 'prod-5'), productSearchCreatePayload('prod-5', { extra: true })));
      await assertFails(setDoc(doc(visitorDb, 'productSearches', 'prod-6'), { productId: 'prod-6', count: 1, updatedAt: serverTimestamp() }));
      await assertSucceeds(updateDoc(doc(visitorDb, 'productSearches', 'prod-1'), { name: 'أرز بسمتي ممتاز', count: 4, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'productSearches', 'prod-1'), { count: 6, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(visitorDb, 'productSearches', 'prod-1'), { productId: 'other', count: 5, updatedAt: serverTimestamp() }));
      await assertSucceeds(deleteDoc(doc(ownerDb, 'productSearches', 'prod-2')));
    });

    // ==================== K. securityLogs ====================
    await runCase('securityLogs', 'read restricted to admins; update and delete denied for everyone', async () => {
      await assertFails(getDoc(doc(visitorDb, 'securityLogs', 'log-1')));
      await assertFails(getDocs(collection(regularUserDb, 'securityLogs')));
      await assertSucceeds(getDoc(doc(ownerDb, 'securityLogs', 'log-1')));
      await assertSucceeds(getDocs(collection(adminDb, 'securityLogs')));
      await assertFails(updateDoc(doc(ownerDb, 'securityLogs', 'log-1'), { details: 'تعديل' }));
      await assertFails(deleteDoc(doc(ownerDb, 'securityLogs', 'log-1')));
    });
    await runCase('securityLogs', 'create restricted to verified admins with matching actorEmail and strict schema', async () => {
      await assertFails(setDoc(doc(visitorDb, 'securityLogs', 'log-v'), securityLogPayload('log-v', OWNER_EMAIL)));
      await assertFails(setDoc(doc(regularUserDb, 'securityLogs', 'log-u'), securityLogPayload('log-u', 'visitor@example.com')));
      await assertFails(setDoc(doc(ownerDb, 'securityLogs', 'log-spoof'), securityLogPayload('log-spoof', 'other@example.com')));
      await assertFails(setDoc(doc(ownerDb, 'securityLogs', 'log-cat'), securityLogPayload('log-cat', OWNER_EMAIL, { category: 'unknown' })));
      await assertFails(setDoc(doc(ownerDb, 'securityLogs', 'log-sev'), securityLogPayload('log-sev', OWNER_EMAIL, { severity: 'fatal' })));
      await assertFails(setDoc(doc(ownerDb, 'securityLogs', 'log-extra'), securityLogPayload('log-extra', OWNER_EMAIL, { extra: true })));
      await assertFails(setDoc(doc(ownerDb, 'securityLogs', 'log-ts'), securityLogPayload('log-ts', OWNER_EMAIL, { createdAt: CLIENT_PAST_TS })));
      await assertFails(setDoc(doc(ownerDb, 'securityLogs', 'log-miss'), { id: 'log-miss', actorEmail: OWNER_EMAIL }));
      await assertSucceeds(setDoc(doc(adminDb, 'securityLogs', 'log-ok'), securityLogPayload('log-ok', SECONDARY_ADMIN_EMAIL)));
    });

    // ==================== L. adminVault ====================
    await runCase('adminVault', 'strictly owner-only get/create/update; list and delete denied for everyone', async () => {
      await assertFails(getDoc(doc(visitorDb, 'adminVault', 'config')));
      await assertFails(getDoc(doc(regularUserDb, 'adminVault', 'config')));
      await assertFails(getDoc(doc(adminDb, 'adminVault', 'config')));
      await assertFails(getDoc(doc(unverifiedOwnerDb, 'adminVault', 'config')));
      await assertSucceeds(getDoc(doc(ownerDb, 'adminVault', 'config')));
      await assertFails(getDocs(collection(ownerDb, 'adminVault')));
      await assertFails(deleteDoc(doc(ownerDb, 'adminVault', 'config')));
      await assertFails(setDoc(doc(adminDb, 'adminVault', 'config'), adminVaultPayload()));
      await assertFails(updateDoc(doc(adminDb, 'adminVault', 'config'), { twoFactorEnabled: true, updatedAt: serverTimestamp() }));
    });
    await runCase('adminVault', 'validate schema fields on create/update for owner (encrypted envelope & no key co-location)', async () => {
      await assertSucceeds(
        updateDoc(doc(ownerDb, 'adminVault', 'config'), {
          twoFactorEnabled: true,
          twoFactorSecretEnc: VALID_ENC_SECRET,
          keyMode: 'env',
          updatedAtIso: '2026-12-25T10:00:00.000Z',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'adminVault', 'config'), {
          twoFactorSecretEnc: 'encrypted-secret',
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'adminVault', 'config'), {
          twoFactorSecretEnc: VALID_ENC_SECRET,
          vaultKeyHex: VALID_VAULT_KEY,
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(
        updateDoc(doc(ownerDb, 'adminVault', 'config'), {
          recoveryCodeHashes: [VALID_SCRYPT, VALID_SCRYPT],
          updatedAt: serverTimestamp(),
        })
      );
      await assertFails(updateDoc(doc(ownerDb, 'adminVault', 'config'), { version: 2, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'adminVault', 'config'), { passwordHash: 'plain-pass', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'adminVault', 'config'), { keyMode: 'invalid', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'adminVault', 'config'), { vaultKeyHex: 'short', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'adminVault', 'config'), { extra: 1, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'adminVault', 'config'), { updatedAtIso: 'bad', updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(ownerDb, 'adminVault', 'config'), { twoFactorEnabled: false, updatedAt: CLIENT_PAST_TS }));
    });

    // ==================== GENERAL CROSS-CUTTING SECURITY ====================
    await runCase('general', 'default-deny on unknown collections and documents', async () => {
      await assertFails(getDoc(doc(visitorDb, 'unknown', 'doc-1')));
      await assertFails(getDoc(doc(ownerDb, 'unknown', 'doc-1')));
      await assertFails(getDocs(collection(ownerDb, 'unknown')));
      await assertFails(setDoc(doc(ownerDb, 'unknown', 'doc-1'), { x: 1 }));
    });
    await runCase('general', 'closed store blocks visitor reads on categories, products, productImages, and flyers while admin keeps access', async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await updateDoc(doc(ctx.firestore(), 'settings', 'store'), { isStoreClosed: true });
      });
      await assertFails(getDoc(doc(visitorDb, 'categories', 'cat-1')));
      await assertFails(getDocs(collection(visitorDb, 'categories')));
      await assertFails(getDoc(doc(visitorDb, 'products', 'prod-1')));
      await assertFails(getDocs(collection(visitorDb, 'products')));
      await assertFails(getDoc(doc(visitorDb, 'productImages', 'prod-1')));
      await assertFails(getDoc(doc(visitorDb, 'flyers', 'flyer-1')));
      await assertFails(getDocs(collection(visitorDb, 'flyers')));

      await assertSucceeds(getDoc(doc(ownerDb, 'categories', 'cat-1')));
      await assertSucceeds(getDoc(doc(ownerDb, 'products', 'prod-1')));
      await assertSucceeds(getDoc(doc(ownerDb, 'productImages', 'prod-1')));
      await assertSucceeds(getDoc(doc(ownerDb, 'flyers', 'flyer-1')));
    });

    console.log('RULES_SUMMARY:');
    console.log(`TOTAL=${passed + failed}`);
    console.log(`PASSED=${passed}`);
    console.log(`FAILED=${failed}`);
    console.log('NOT_EXECUTED=0');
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
