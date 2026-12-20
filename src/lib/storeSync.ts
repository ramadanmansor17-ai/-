import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';
import type { Category, DailyVisit, OfferFlyer, Product, StoreSettings } from '../types';
import { DEFAULT_SETTINGS } from '../data/seed';
import { normalizeBranchList, resolvePublicStoreUrl } from '../utils/storage';
import { normalizeOfferDateTime } from '../utils/offerTimer';
import {
  db,
  buildFirestoreErrorInfo,
  handleFirestoreError,
  isPermissionDeniedError,
  OperationType,
} from './firebase';

const VALID_FALLBACK_KINDS = new Set([
  'meat',
  'produce',
  'dairy',
  'pantry',
  'canned',
  'detergent',
  'beverage',
  'sweets',
  'special',
  'nuts',
  'personal',
  'household',
]);

const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

function clampStr(value: string | undefined, maxLen: number, fallback = ''): string {
  const s = typeof value === 'string' ? value.trim() : fallback;
  return s.slice(0, maxLen);
}

function clampNonNegNum(value: number | undefined, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(1000000, Math.max(0, value));
}

function clampInt(value: number, maxVal = 100000): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(maxVal, Math.max(0, Math.trunc(value)));
}

function ensureValidId(id: string, prefix: string): string {
  if (id && id.length <= 128 && ID_PATTERN.test(id)) return id;
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  return cleaned || `${prefix}-${Date.now().toString(36)}`;
}

function sanitizeSettingsPayload(settings: StoreSettings): DocumentData {
  const branches = normalizeBranchList(settings.branches, 20);
  const payload: DocumentData = {
    storeName: clampStr(settings.storeName, 120, 'عمران مول') || 'عمران مول',
    storeSubtitle: clampStr(settings.storeSubtitle, 120, 'Emran mall'),
    currency: clampStr(settings.currency, 20, 'JD') || 'JD',
    phone: clampStr(settings.phone, 40, ''),
    address: clampStr(settings.address, 300, ''),
    openingHours: clampStr(settings.openingHours, 200, ''),
    publicUrl: clampStr(resolvePublicStoreUrl(settings.publicUrl), 500, ''),
    isStoreClosed: Boolean(settings.isStoreClosed),
    closedMessage:
      clampStr(settings.closedMessage, 300, 'الرجاء الانتظار لحين وضع العروض') ||
      'الرجاء الانتظار لحين وضع العروض',
    offerStartAt: normalizeOfferDateTime(settings.offerStartAt),
    offerEndAt: normalizeOfferDateTime(settings.offerEndAt),
    showOfferCountdown: settings.showOfferCountdown !== false,
    updatedAt: serverTimestamp(),
  };
  if (branches.length > 0) {
    payload.branches = branches;
  }
  return payload;
}

function sanitizeCategoryPayload(category: Category, sortOrder: number): DocumentData {
  const id = ensureValidId(category.id, 'cat');
  return {
    id,
    name: clampStr(category.name, 120, 'قسم') || 'قسم',
    sortOrder: clampInt(sortOrder, 10000),
    createdAt: clampStr(category.createdAt, 60, new Date().toISOString()),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeProductPayload(
  product: Product,
  sortOrder: number,
  forUpdate = false
): DocumentData {
  const id = ensureValidId(product.id, 'prod');
  const categoryId = ensureValidId(product.categoryId, 'cat');
  const imageUrl = typeof product.imageUrl === 'string' ? product.imageUrl.slice(0, 300000) : '';

  const payload: DocumentData = {
    id,
    imageUrl,
    name: clampStr(product.name, 200, 'منتج') || 'منتج',
    price: clampNonNegNum(product.price, 0),
    categoryId,
    isActive: Boolean(product.isActive),
    isSpecialOffer: Boolean(product.isSpecialOffer),
    isNew: Boolean(product.isNew),
    sortOrder: clampInt(sortOrder, 100000),
    createdAt: clampStr(product.createdAt, 60, new Date().toISOString()),
    updatedAt: serverTimestamp(),
  };

  if (product.fallbackKind && VALID_FALLBACK_KINDS.has(product.fallbackKind)) {
    payload.fallbackKind = product.fallbackKind;
  } else if (forUpdate) {
    payload.fallbackKind = deleteField();
  }

  if (typeof product.oldPrice === 'number' && Number.isFinite(product.oldPrice) && product.oldPrice >= 0) {
    payload.oldPrice = clampNonNegNum(product.oldPrice, 0);
  } else if (forUpdate) {
    payload.oldPrice = deleteField();
  }

  const optionalStrings: Array<[keyof Product, number]> = [
    ['unit', 80],
    ['description', 1000],
    ['origin', 120],
    ['weight', 120],
    ['offerStartDate', 20],
    ['offerEndDate', 20],
  ];
  for (const [key, maxLen] of optionalStrings) {
    const val = product[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      payload[key] = clampStr(val, maxLen);
    } else if (forUpdate) {
      payload[key] = deleteField();
    }
  }

  if (typeof product.needsDetails === 'boolean') {
    payload.needsDetails = product.needsDetails;
  } else if (forUpdate) {
    payload.needsDetails = deleteField();
  }

  const availableBranches = normalizeBranchList(product.availableBranches, 10);
  if (availableBranches.length > 0) {
    payload.availableBranches = availableBranches;
  } else if (forUpdate) {
    payload.availableBranches = deleteField();
  }

  return payload;
}

function sanitizeFlyerPayload(flyer: OfferFlyer, sortOrder: number, forUpdate = false): DocumentData {
  const id = ensureValidId(flyer.id, 'flyer');
  const payload: DocumentData = {
    id,
    imageUrl: typeof flyer.imageUrl === 'string' ? flyer.imageUrl.slice(0, 300000) : '',
    title: clampStr(flyer.title, 200, 'صفحة عروض') || 'صفحة عروض',
    subtitle: clampStr(flyer.subtitle, 300, ''),
    sortOrder: clampInt(sortOrder, 10000),
    updatedAt: serverTimestamp(),
  };

  if (flyer.categoryId && ID_PATTERN.test(flyer.categoryId) && flyer.categoryId.length <= 128) {
    payload.categoryId = flyer.categoryId;
  } else if (forUpdate) {
    payload.categoryId = deleteField();
  }

  return payload;
}

function mapDocToSettings(data: DocumentData): StoreSettings {
  return {
    storeName: typeof data.storeName === 'string' ? data.storeName : DEFAULT_SETTINGS.storeName,
    storeSubtitle:
      typeof data.storeSubtitle === 'string' ? data.storeSubtitle : DEFAULT_SETTINGS.storeSubtitle,
    currency: typeof data.currency === 'string' ? data.currency : DEFAULT_SETTINGS.currency,
    phone: typeof data.phone === 'string' ? data.phone : DEFAULT_SETTINGS.phone,
    address: typeof data.address === 'string' ? data.address : DEFAULT_SETTINGS.address,
    openingHours:
      typeof data.openingHours === 'string' ? data.openingHours : DEFAULT_SETTINGS.openingHours,
    publicUrl: resolvePublicStoreUrl(
      typeof data.publicUrl === 'string' ? data.publicUrl : undefined
    ),
    isStoreClosed: Boolean(data.isStoreClosed),
    closedMessage:
      typeof data.closedMessage === 'string' && data.closedMessage.trim().length > 0
        ? data.closedMessage
        : 'الرجاء الانتظار لحين وضع العروض',
    branches: normalizeBranchList(data.branches, 20),
    offerStartAt:
      'offerStartAt' in data && typeof data.offerStartAt === 'string'
        ? normalizeOfferDateTime(data.offerStartAt)
        : DEFAULT_SETTINGS.offerStartAt,
    offerEndAt:
      'offerEndAt' in data && typeof data.offerEndAt === 'string'
        ? normalizeOfferDateTime(data.offerEndAt)
        : DEFAULT_SETTINGS.offerEndAt,
    showOfferCountdown:
      typeof data.showOfferCountdown === 'boolean' ? data.showOfferCountdown : true,
  };
}

export function subscribeStoreSettings(
  onData: (settings: StoreSettings | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'settings/store';
  return onSnapshot(
    doc(db, 'settings', 'store'),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapDocToSettings(snap.data()));
    },
    (error) => {
      console.error('Firestore Error: ', JSON.stringify(buildFirestoreErrorInfo(error, OperationType.GET, path)));
      onError?.(error);
    }
  );
}

export function subscribeCategories(
  onData: (categories: Category[]) => void,
  onLocked?: () => void
): Unsubscribe {
  const path = 'categories';
  const q = query(collection(db, path), orderBy('sortOrder', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: Category[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: typeof data.id === 'string' ? data.id : d.id,
          name: typeof data.name === 'string' ? data.name : '',
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
        };
      });
      onData(list);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        onLocked?.();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeProducts(
  onData: (products: Product[]) => void,
  onLocked?: () => void
): Unsubscribe {
  const path = 'products';
  const q = query(collection(db, path), orderBy('sortOrder', 'asc'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const list: Product[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: typeof data.id === 'string' ? data.id : d.id,
          imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
          fallbackKind: data.fallbackKind,
          name: typeof data.name === 'string' ? data.name : '',
          price: typeof data.price === 'number' ? data.price : 0,
          oldPrice: typeof data.oldPrice === 'number' ? data.oldPrice : undefined,
          categoryId: typeof data.categoryId === 'string' ? data.categoryId : '',
          unit: typeof data.unit === 'string' ? data.unit : undefined,
          description: typeof data.description === 'string' ? data.description : undefined,
          origin: typeof data.origin === 'string' ? data.origin : undefined,
          weight: typeof data.weight === 'string' ? data.weight : undefined,
          offerStartDate:
            typeof data.offerStartDate === 'string' ? data.offerStartDate : undefined,
          offerEndDate: typeof data.offerEndDate === 'string' ? data.offerEndDate : undefined,
          availableBranches: (() => {
            const list = normalizeBranchList(data.availableBranches, 10);
            return list.length > 0 ? list : undefined;
          })(),
          isActive: Boolean(data.isActive),
          isSpecialOffer: Boolean(data.isSpecialOffer),
          isNew: Boolean(data.isNew),
          needsDetails: typeof data.needsDetails === 'boolean' ? data.needsDetails : undefined,
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
          updatedAt:
            data.updatedAt && typeof data.updatedAt.toDate === 'function'
              ? data.updatedAt.toDate().toISOString()
              : new Date().toISOString(),
        };
      });
      onData(list);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        onLocked?.();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeFlyers(
  onData: (flyers: OfferFlyer[]) => void,
  onLocked?: () => void
): Unsubscribe {
  const path = 'flyers';
  const q = query(collection(db, path), orderBy('sortOrder', 'asc'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const list: OfferFlyer[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: typeof data.id === 'string' ? data.id : d.id,
          imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
          title: typeof data.title === 'string' ? data.title : '',
          subtitle: typeof data.subtitle === 'string' ? data.subtitle : '',
          categoryId: typeof data.categoryId === 'string' ? data.categoryId : undefined,
        };
      });
      onData(list);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        onLocked?.();
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function saveStoreSettingsCloud(settings: StoreSettings): Promise<void> {
  const path = 'settings/store';
  try {
    await setDoc(doc(db, 'settings', 'store'), sanitizeSettingsPayload(settings));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCategoryCloud(category: Category, sortOrder: number): Promise<void> {
  const id = ensureValidId(category.id, 'cat');
  const path = `categories/${id}`;
  try {
    await setDoc(doc(db, 'categories', id), sanitizeCategoryPayload(category, sortOrder));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCategoryCloud(categoryId: string): Promise<void> {
  const id = ensureValidId(categoryId, 'cat');
  const path = `categories/${id}`;
  try {
    await deleteDoc(doc(db, 'categories', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveCategoriesOrderCloud(categories: Category[]): Promise<void> {
  const path = 'categories';
  try {
    const batch = writeBatch(db);
    categories.forEach((cat, idx) => {
      const id = ensureValidId(cat.id, 'cat');
      batch.set(doc(db, 'categories', id), sanitizeCategoryPayload(cat, idx));
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveProductCloud(
  product: Product,
  sortOrder: number,
  existsInCloud: boolean,
  categoryToEnsure?: { category: Category; sortOrder: number }
): Promise<void> {
  const id = ensureValidId(product.id, 'prod');
  const path = `products/${id}`;
  try {
    if (categoryToEnsure) {
      const batch = writeBatch(db);
      const catId = ensureValidId(categoryToEnsure.category.id, 'cat');
      batch.set(
        doc(db, 'categories', catId),
        sanitizeCategoryPayload(categoryToEnsure.category, categoryToEnsure.sortOrder)
      );
      batch.set(
        doc(db, 'products', id),
        sanitizeProductPayload(product, sortOrder, false)
      );
      await batch.commit();
      return;
    }

    if (existsInCloud) {
      const payload = sanitizeProductPayload(product, sortOrder, true);
      delete payload.createdAt;
      await updateDoc(doc(db, 'products', id), payload);
    } else {
      await setDoc(doc(db, 'products', id), sanitizeProductPayload(product, sortOrder, false));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteProductCloud(productId: string): Promise<void> {
  const id = ensureValidId(productId, 'prod');
  const path = `products/${id}`;
  try {
    await deleteDoc(doc(db, 'products', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteProductsBatchCloud(productIds: string[]): Promise<void> {
  if (productIds.length === 0) return;
  const path = 'products';
  try {
    const batch = writeBatch(db);
    productIds.forEach((rawId) => {
      const id = ensureValidId(rawId, 'prod');
      batch.delete(doc(db, 'products', id));
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveProductsOrderCloud(products: Product[]): Promise<void> {
  const path = 'products';
  try {
    const chunkSize = 200;
    for (let i = 0; i < products.length; i += chunkSize) {
      const slice = products.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      slice.forEach((p, offset) => {
        const id = ensureValidId(p.id, 'prod');
        batch.set(doc(db, 'products', id), sanitizeProductPayload(p, i + offset, false));
      });
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveFlyerCloud(
  flyer: OfferFlyer,
  sortOrder: number,
  existsInCloud: boolean
): Promise<void> {
  const id = ensureValidId(flyer.id, 'flyer');
  const path = `flyers/${id}`;
  try {
    if (existsInCloud) {
      await updateDoc(doc(db, 'flyers', id), sanitizeFlyerPayload(flyer, sortOrder, true));
    } else {
      await setDoc(doc(db, 'flyers', id), sanitizeFlyerPayload(flyer, sortOrder, false));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveFlyersOrderCloud(flyers: OfferFlyer[]): Promise<void> {
  const path = 'flyers';
  try {
    const batch = writeBatch(db);
    flyers.forEach((f, idx) => {
      const id = ensureValidId(f.id, 'flyer');
      batch.set(doc(db, 'flyers', id), sanitizeFlyerPayload(f, idx, false));
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncFullCatalogToCloud(
  settings: StoreSettings,
  categories: Category[],
  products: Product[],
  flyers: OfferFlyer[],
  staleProductIds: string[] = [],
  staleFlyerIds: string[] = []
): Promise<void> {
  const path = 'batch-sync';
  try {
    // 0. Inspect existing Firestore docs so we preserve immutable `createdAt` fields
    //    (required by firestore.rules on update) and purge every stale product/flyer.
    const [existingCatsSnap, existingProdsSnap, existingFlyersSnap] = await Promise.all([
      getDocs(collection(db, 'categories')),
      getDocs(collection(db, 'products')),
      getDocs(collection(db, 'flyers')),
    ]);

    const existingCatCreatedAt = new Map<string, string>();
    existingCatsSnap.docs.forEach((d) => {
      const createdAt = d.data()?.createdAt;
      if (typeof createdAt === 'string' && createdAt.length <= 60) {
        existingCatCreatedAt.set(d.id, createdAt);
      }
    });

    const existingProdCreatedAt = new Map<string, string>();
    const allCloudProductIds = new Set<string>(staleProductIds.map((id) => ensureValidId(id, 'prod')));
    existingProdsSnap.docs.forEach((d) => {
      allCloudProductIds.add(d.id);
      const createdAt = d.data()?.createdAt;
      if (typeof createdAt === 'string' && createdAt.length <= 60) {
        existingProdCreatedAt.set(d.id, createdAt);
      }
    });

    const allCloudFlyerIds = new Set<string>(staleFlyerIds.map((id) => ensureValidId(id, 'flyer')));
    existingFlyersSnap.docs.forEach((d) => {
      allCloudFlyerIds.add(d.id);
    });

    // 1. Settings + categories + flyers first so category existence rules pass for products
    const headerBatch = writeBatch(db);
    headerBatch.set(doc(db, 'settings', 'store'), sanitizeSettingsPayload(settings));
    categories.forEach((cat, idx) => {
      const id = ensureValidId(cat.id, 'cat');
      const preservedCreatedAt = existingCatCreatedAt.get(id) ?? cat.createdAt;
      headerBatch.set(
        doc(db, 'categories', id),
        sanitizeCategoryPayload({ ...cat, createdAt: preservedCreatedAt }, idx)
      );
    });
    flyers.forEach((f, idx) => {
      const id = ensureValidId(f.id, 'flyer');
      headerBatch.set(doc(db, 'flyers', id), sanitizeFlyerPayload(f, idx, false));
    });
    await headerBatch.commit();

    // 2. Products in safe chunks (preserving existing createdAt on updates)
    const chunkSize = 150;
    for (let i = 0; i < products.length; i += chunkSize) {
      const slice = products.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      slice.forEach((p, offset) => {
        const id = ensureValidId(p.id, 'prod');
        const preservedCreatedAt = existingProdCreatedAt.get(id) ?? p.createdAt;
        batch.set(
          doc(db, 'products', id),
          sanitizeProductPayload({ ...p, createdAt: preservedCreatedAt }, i + offset, false)
        );
      });
      await batch.commit();
    }

    // 3. Remove stale old products & flyers that are no longer in the catalog
    const activeProductIds = new Set(products.map((p) => ensureValidId(p.id, 'prod')));
    const productIdsToDelete = Array.from(allCloudProductIds).filter(
      (id) => !activeProductIds.has(id)
    );
    for (let i = 0; i < productIdsToDelete.length; i += chunkSize) {
      const slice = productIdsToDelete.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      slice.forEach((id) => batch.delete(doc(db, 'products', id)));
      await batch.commit();
    }

    const activeFlyerIds = new Set(flyers.map((f) => ensureValidId(f.id, 'flyer')));
    const flyerIdsToDelete = Array.from(allCloudFlyerIds).filter(
      (id) => !activeFlyerIds.has(id)
    );
    for (let i = 0; i < flyerIdsToDelete.length; i += chunkSize) {
      const slice = flyerIdsToDelete.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      slice.forEach((id) => batch.delete(doc(db, 'flyers', id)));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

const VISITED_DAY_STORAGE_KEY = 'emran_mall_visited_day_v1';
const DATE_KEY_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

/**
 * Records a single storefront visit for the given YYYY-MM-DD day per browser.
 * Safely uses updateDoc(+1) first, then create(1) if the day doc does not exist yet.
 */
export async function recordDailyVisit(dateKey: string): Promise<void> {
  if (!DATE_KEY_PATTERN.test(dateKey)) return;

  try {
    if (localStorage.getItem(VISITED_DAY_STORAGE_KEY) === dateKey) return;
  } catch {
    // ignore storage errors
  }

  const ref = doc(db, 'dailyVisits', dateKey);
  try {
    await updateDoc(ref, {
      count: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'not-found') {
      try {
        await setDoc(ref, {
          date: dateKey,
          count: 1,
          updatedAt: serverTimestamp(),
        });
      } catch (createErr) {
        // Race condition: another visitor created today's doc at the exact same moment.
        if (isPermissionDeniedError(createErr)) {
          try {
            await updateDoc(ref, {
              count: increment(1),
              updatedAt: serverTimestamp(),
            });
          } catch {
            return;
          }
        } else {
          return;
        }
      }
    } else {
      return;
    }
  }

  try {
    localStorage.setItem(VISITED_DAY_STORAGE_KEY, dateKey);
  } catch {
    // ignore storage errors
  }
}

export async function fetchDailyVisits(maxDays = 60): Promise<DailyVisit[]> {
  const path = 'dailyVisits';
  try {
    const safeLimit = Math.min(120, Math.max(1, Math.trunc(maxDays)));
    const q = query(collection(db, path), orderBy('date', 'desc'), limit(safeLimit));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((d) => {
      const data = d.data();
      return {
        date: typeof data.date === 'string' ? data.date : d.id,
        count: typeof data.count === 'number' && Number.isFinite(data.count) ? data.count : 0,
        updatedAt:
          data.updatedAt && typeof data.updatedAt.toDate === 'function'
            ? data.updatedAt.toDate().toISOString()
            : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

