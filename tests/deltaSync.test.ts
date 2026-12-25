import {
  applySucceededOpsToState,
  buildBaselineFromCategories,
  buildBaselineFromFlyers,
  buildBaselineFromProducts,
  buildBaselineFromSettings,
  computeDeltaPlan,
  createEmptyBaseline,
  createInitialDeltaSyncState,
  hashImageValue,
} from '../src/lib/deltaSync.ts';
import {
  buildProductUpdatePayload,
  buildRestWritesForSyncOp,
} from '../src/lib/storeSync.ts';
import type { Category, OfferFlyer, Product, StoreSettings } from '../src/types.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`ASSERTION_FAILED: ${msg}`);
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`ASSERTION_FAILED: ${msg} (expected ${String(expected)}, got ${String(actual)})`);
  }
}

function assertSameStrings(actual: string[], expected: string[], msg: string): void {
  const a = [...actual].sort().join(',');
  const e = [...expected].sort().join(',');
  if (a !== e) {
    throw new Error(`ASSERTION_FAILED: ${msg} (expected [${e}], got [${a}])`);
  }
}

function makeBase64(fillChar: string, len = 274000): string {
  const prefix = 'data:image/jpeg;base64,';
  return prefix + fillChar.repeat(len - prefix.length);
}

const settings: StoreSettings = {
  storeName: 'عمران مول',
  storeSubtitle: 'Emran mall',
  currency: 'JD',
  phone: '0790000000',
  address: 'عمان',
  openingHours: '9-11',
  publicUrl: 'https://example.com',
  isStoreClosed: false,
  closedMessage: 'مغلق',
  offerStartAt: '2026-01-01T00:00',
  offerEndAt: '2026-12-31T23:59',
  showOfferCountdown: true,
  isFlyersHidden: false,
};

const cats: Category[] = [
  { id: 'cat-1', name: 'مواد غذائية', isHidden: false, createdAt: '2026-01-01' },
  { id: 'cat-2', name: 'مشروبات', isHidden: false, createdAt: '2026-01-01' },
];
const flyers: OfferFlyer[] = [];

const imgA = makeBase64('A');
const imgB = makeBase64('B');
const hashA = hashImageValue(imgA);
const hashB = hashImageValue(imgB);

const legacyProd: Product = {
  id: 'prod-legacy',
  name: 'أرز بسمتي',
  price: 5.5,
  oldPrice: 6.5,
  categoryId: 'cat-1',
  imageUrl: imgA,
  isActive: true,
  isSpecialOffer: true,
  isNew: false,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
};

const sepCloudProd: Product = {
  id: 'prod-sep',
  name: 'زيت زيتون',
  price: 12.0,
  categoryId: 'cat-1',
  imageUrl: '',
  imageRef: 'prod-sep',
  imageHash: hashA,
  isActive: true,
  isSpecialOffer: false,
  isNew: false,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
};

const sepHydratedProd: Product = { ...sepCloudProd, imageUrl: imgA };

let baseline = createEmptyBaseline();
baseline = buildBaselineFromSettings(baseline, settings);
baseline = buildBaselineFromCategories(baseline, cats, [100, 200]);
baseline = buildBaselineFromFlyers(baseline, flyers, []);
baseline = buildBaselineFromProducts(baseline, [legacyProd, sepCloudProd], [100, 200]);

function checkCase(
  label: string,
  modified: Product,
  expectedFields: string[],
  expectSepWrite: boolean,
  expectImageInPayload: boolean
): void {
  const products =
    modified.id === legacyProd.id ? [modified, sepHydratedProd] : [legacyProd, modified];
  const plan = computeDeltaPlan({ baseline, settings, categories: cats, products, flyers });
  assertEqual(plan.ops.length, 1, `${label}: expected 1 op`);
  const op = plan.ops[0];
  assert(op.type === 'prod_update', `${label}: expected prod_update`);
  if (op.type !== 'prod_update') return;

  assertSameStrings(op.changedFields ?? [], expectedFields, `${label}: changedFields`);
  assertEqual(Boolean(op.separatedImageWrite), expectSepWrite, `${label}: separatedImageWrite`);

  const sdkPayload = buildProductUpdatePayload(op);
  const sdkKeys = Object.keys(sdkPayload).filter((k) => k !== 'updatedAt');
  assertSameStrings(sdkKeys, expectedFields, `${label}: SDK payload keys`);
  assertEqual('imageUrl' in sdkPayload, expectImageInPayload, `${label}: SDK imageUrl presence`);

  const restWrites = buildRestWritesForSyncOp(op);
  assertEqual(restWrites.length, expectSepWrite ? 2 : 1, `${label}: REST writes length`);
  const prodWrite = restWrites[restWrites.length - 1] as {
    update: { fields: Record<string, unknown> };
    updateMask: { fieldPaths: string[] };
  };
  assertSameStrings(prodWrite.updateMask.fieldPaths, expectedFields, `${label}: REST updateMask`);
  assertEqual('imageUrl' in prodWrite.update.fields, expectImageInPayload, `${label}: REST imageUrl presence`);

  if (expectSepWrite) {
    const imgWrite = restWrites[0] as {
      update: { name: string; fields: Record<string, unknown> };
      updateTransforms: Array<{ fieldPath: string; setToServerValue: string }>;
    };
    assert(imgWrite.update.name.endsWith(`/productImages/${modified.imageRef}`), `${label}: wrong productImages doc path`);
    assertSameStrings(Object.keys(imgWrite.update.fields), ['imageBase64', 'imageHash'], `${label}: productImages fields`);
    assertEqual(imgWrite.updateTransforms[0]?.fieldPath, 'updatedAt', `${label}: updatedAt transform`);
    assertEqual(imgWrite.updateTransforms[0]?.setToServerValue, 'REQUEST_TIME', `${label}: REQUEST_TIME`);
  }

  console.log(`PASS: ${label} -> [${expectedFields.join(', ')}] (writes=${restWrites.length})`);
}

// 0. Unchanged baseline => 0 ops
{
  const plan = computeDeltaPlan({
    baseline,
    settings,
    categories: cats,
    products: [legacyProd, sepHydratedProd],
    flyers,
  });
  assertEqual(plan.ops.length, 0, 'Unchanged legacy + hydrated separated must be 0 ops');
  console.log('PASS: Unchanged legacy + hydrated separated (0 ops)');
}

// Legacy 274 KB Base64 product (cases 1-7)
checkCase('Legacy 1. price-only', { ...legacyProd, price: 4.99 }, ['price'], false, false);
checkCase('Legacy 2. name-only', { ...legacyProd, name: 'أرز بسمتي ممتاز' }, ['name'], false, false);
checkCase('Legacy 3. category-only', { ...legacyProd, categoryId: 'cat-2' }, ['categoryId'], false, false);
checkCase('Legacy 4. price+name', { ...legacyProd, price: 4.5, name: 'أرز جديد' }, ['name', 'price'], false, false);
checkCase('Legacy 5. image-only', { ...legacyProd, imageUrl: imgB }, ['imageUrl'], false, true);
checkCase('Legacy 6. image+price', { ...legacyProd, price: 4.2, imageUrl: imgB }, ['imageUrl', 'price'], false, true);
checkCase('Legacy 7. price+name+category', { ...legacyProd, price: 4.1, name: 'أرز', categoryId: 'cat-2' }, ['categoryId', 'name', 'price'], false, false);

// Separated imageRef product (case 8 & all subcases)
checkCase('Separated 1. price-only', { ...sepHydratedProd, price: 10.5 }, ['price'], false, false);
checkCase('Separated 2. name-only', { ...sepHydratedProd, name: 'زيت زيتون بلدي' }, ['name'], false, false);
checkCase('Separated 3. category-only', { ...sepHydratedProd, categoryId: 'cat-2' }, ['categoryId'], false, false);
checkCase('Separated 4. price+name', { ...sepHydratedProd, price: 9.9, name: 'زيت ممتاز' }, ['name', 'price'], false, false);
checkCase('Separated 5. image-only', { ...sepHydratedProd, imageUrl: imgB }, ['imageHash'], true, false);
checkCase('Separated 6. image+price', { ...sepHydratedProd, price: 11.2, imageUrl: imgB }, ['imageHash', 'price'], true, false);
checkCase('Separated 7. unhydrated price-only', { ...sepCloudProd, price: 11.5 }, ['price'], false, false);

// Partial sync failure retention: baseline stays intact if op did not succeed
{
  const modifiedSep = { ...sepHydratedProd, price: 11.2, imageUrl: imgB };
  const plan1 = computeDeltaPlan({
    baseline,
    settings,
    categories: cats,
    products: [legacyProd, modifiedSep],
    flyers,
  });
  assertEqual(plan1.ops.length, 1, 'Pending separated image+price op exists');
  // Simulate failure: applySucceededOpsToState receives []
  const afterFailure = applySucceededOpsToState({ ...createInitialDeltaSyncState(), baseline }, []);
  const planRetry = computeDeltaPlan({
    baseline: afterFailure.baseline,
    settings,
    categories: cats,
    products: [legacyProd, modifiedSep],
    flyers,
  });
  assertEqual(planRetry.ops.length, 1, 'Retry after failed sync must retain product & image change');

  // Simulate success -> next sync must be 0 ops
  const afterSuccess = applySucceededOpsToState(afterFailure, planRetry.ops);
  const localAfterSuccess = [legacyProd, { ...modifiedSep, imageHash: hashB }];
  const planAfterSuccess = computeDeltaPlan({
    baseline: afterSuccess.baseline,
    settings,
    categories: cats,
    products: localAfterSuccess,
    flyers,
  });
  assertEqual(planAfterSuccess.ops.length, 0, 'Next sync after success must be 0 ops');
  console.log('PASS: Sync failure preserves local image/data and converges to 0 ops after success');
}

console.log('ALL_DELTA_SYNC_TESTS_PASSED');
