import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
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
import type {
  Category,
  DailySearchStats,
  DailyVisit,
  OfferFlyer,
  Product,
  ProductSearchStat,
  SearchChannel,
  SearchQueryStat,
  SellingMethod,
  StoreSettings,
} from '../types';
import { DEFAULT_SETTINGS } from '../data/seed';
import { getReviewedSellingMethod } from '../data/sellingMethodsSeed';
import {
  isBundleCountApplicable,
  isValidSellingMethod,
  normalizePriceBaseGrams,
  normalizeSellingUnitCount,
  normalizeSellingUnitCountLabel,
} from '../utils/sellingMethod';
import {
  normalizeBranchList,
  normalizeSavedCountLabels,
  resolvePublicStoreUrl,
} from '../utils/storage';
import { normalizeOfferDateTime } from '../utils/offerTimer';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  auth,
  db,
  buildFirestoreErrorInfo,
  handleFirestoreError,
  isPermissionDeniedError,
  OperationType,
} from './firebase';
import type { DeltaPlan, SyncOp } from './deltaSync';
import {
  buildProductImageDocPayload,
  PRODUCT_IMAGES_COLLECTION,
} from './productImages';

const FIRESTORE_DOC_ROOT = `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;
const FIRESTORE_REST_BASE = `https://firestore.googleapis.com/v1/${FIRESTORE_DOC_ROOT}`;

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

const SAFE_PUBLIC_URL_RE = /^https?:\/\/[^\s<>"']+$/;
const SAFE_IMAGE_URL_RE = /^(\/assets\/[a-zA-Z0-9_./-]+|https?:\/\/[^\s<>"']+|data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+)$/;
const MAX_BATCH_BYTES = 2_500_000;
const MAX_BATCH_OPS = 120;

function extractFirestoreErrorMeta(error: unknown): { code: string; detail: string } {
  const directCode = typeof (error as { code?: unknown })?.code === 'string'
    ? String((error as { code: string }).code)
    : '';
  let raw = error instanceof Error ? error.message : String(error ?? '');
  if (raw.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: unknown; operationType?: unknown; path?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        raw = parsed.error.trim();
      }
    } catch {
      // keep raw
    }
  }
  const codeMatch = raw.match(/\(([a-z0-9-]+(?:\/[a-z0-9-]+)?)\)/i);
  const code = directCode || (codeMatch ? codeMatch[1] : '');
  return { code, detail: raw };
}

export function formatCloudSyncErrorArabic(error: unknown): string {
  const { code, detail } = extractFirestoreErrorMeta(error);
  if (detail.startsWith('SYNC_USER_MSG:')) {
    return detail.slice('SYNC_USER_MSG:'.length);
  }
  const lower = `${code} ${detail}`.toLowerCase();
  const tag = code ? ` [${code}]` : '';
  if (lower.includes('resource-exhausted') || lower.includes('quota')) {
    return `تم استهلاك الحد المجاني اليومي للكتابة في السحابة (Firestore Quota)${tag}. التعديلات محفوظة محلياً — اضغط «مزامنة الآن» بعد تجدّد الحصة اليومية.`;
  }
  if (lower.includes('permission-denied') || lower.includes('missing or insufficient permissions')) {
    return `تعذّرت المزامنة بسبب الصلاحيات${tag}. تأكد من ربط حساب Google للمالك (ramadanmansor17@gmail.com) ثم حاول مجدداً.`;
  }
  if (lower.includes('unauthenticated') || lower.includes('auth/')) {
    return `انتهت جلسة حساب Google${tag}. اضغط «ربط حساب Google للمالك» ثم أعد المحاولة.`;
  }
  if (lower.includes('maximum') || lower.includes('payload') || lower.includes('too large') || lower.includes('size')) {
    return `تعذّرت المزامنة لأن حجم الصور المرسلة كبير جداً${tag}. جرّب تقليل حجم الصور ثم أعد المحاولة.`;
  }
  if (lower.includes('unavailable') || lower.includes('offline') || lower.includes('network')) {
    return `تعذّر الاتصال بالسحابة${tag}. تحقق من الإنترنت وأعد المحاولة.`;
  }
  if (lower.includes('deadline-exceeded') || lower.includes('timeout')) {
    return `انتهت مهلة الاتصال بالسحابة أثناء رفع البيانات${tag}. أعد المحاولة مرة أخرى.`;
  }
  const shortDetail = detail.trim().slice(0, 80);
  return shortDetail
    ? `تعذّرت المزامنة مع السحابة (${shortDetail}). يرجى المحاولة مرة أخرى.`
    : 'تعذّرت المزامنة مع السحابة. يرجى المحاولة مرة أخرى.';
}

function estimatePayloadBytes(payload: DocumentData): number {
  let bytes = 512;
  for (const val of Object.values(payload)) {
    if (typeof val === 'string') {
      bytes += val.length * 2;
    } else if (Array.isArray(val)) {
      bytes += val.reduce((sum, item) => sum + (typeof item === 'string' ? item.length * 2 : 32), 0);
    } else {
      bytes += 32;
    }
  }
  return bytes;
}

function isNotFoundError(error: unknown): boolean {
  const code = (error as { code?: string })?.code;
  if (code === 'not-found') return true;
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return msg.toLowerCase().includes('not-found') || msg.toLowerCase().includes('no document to update');
}

function assertSafeProductImageUrl(imageUrl: string, productName: string): string {
  const trimmed = typeof imageUrl === 'string' ? imageUrl.trim() : '';
  if (!trimmed) return '';
  if (trimmed.length > 300000) {
    throw new Error(
      `SYNC_USER_MSG:حجم صورة الصنف «${productName}» كبير جداً للسحابة. يرجى إعادة رفع صورة أصغر حجماً.`
    );
  }
  if (!SAFE_IMAGE_URL_RE.test(trimmed)) {
    throw new Error(
      `SYNC_USER_MSG:صيغة صورة الصنف «${productName}» غير صالحة للمزامنة. يرجى إعادة رفع الصورة.`
    );
  }
  return trimmed;
}

function assertSafeFlyerImageUrl(imageUrl: string, flyerTitle: string): string {
  const trimmed = typeof imageUrl === 'string' ? imageUrl.trim() : '';
  if (!trimmed || trimmed.length > 300000 || !SAFE_IMAGE_URL_RE.test(trimmed)) {
    throw new Error(
      `SYNC_USER_MSG:صورة صفحة المجلة «${flyerTitle}» غير صالحة أو كبيرة جداً للسحابة. يرجى استبدالها ثم المحاولة مجدداً.`
    );
  }
  return trimmed;
}

function sanitizeSettingsPayload(settings: StoreSettings): DocumentData {
  const branches = normalizeBranchList(settings.branches, 20);
  const savedCountLabels = normalizeSavedCountLabels(settings.savedCountLabels, 30);
  const resolvedUrl = clampStr(resolvePublicStoreUrl(settings.publicUrl), 500, '');
  const safePublicUrl = SAFE_PUBLIC_URL_RE.test(resolvedUrl) ? resolvedUrl : '';
  const payload: DocumentData = {
    storeName: clampStr(settings.storeName, 120, 'عمران مول') || 'عمران مول',
    storeSubtitle: clampStr(settings.storeSubtitle, 120, 'Emran mall'),
    currency: clampStr(settings.currency, 20, 'JD') || 'JD',
    phone: clampStr(settings.phone, 40, ''),
    address: clampStr(settings.address, 300, ''),
    openingHours: clampStr(settings.openingHours, 200, ''),
    publicUrl: safePublicUrl,
    isStoreClosed: Boolean(settings.isStoreClosed),
    closedMessage:
      clampStr(settings.closedMessage, 300, 'الرجاء الانتظار لحين وضع العروض') ||
      'الرجاء الانتظار لحين وضع العروض',
    offerStartAt: normalizeOfferDateTime(settings.offerStartAt),
    offerEndAt: normalizeOfferDateTime(settings.offerEndAt),
    showOfferCountdown: settings.showOfferCountdown !== false,
    isFlyersHidden: Boolean(settings.isFlyersHidden),
    updatedAt: serverTimestamp(),
  };
  if (branches.length > 0) {
    payload.branches = branches;
  }
  if (savedCountLabels.length > 0) {
    payload.savedCountLabels = savedCountLabels;
  }
  return payload;
}

function sanitizeCategoryPayload(category: Category, sortOrder: number): DocumentData {
  const id = ensureValidId(category.id, 'cat');
  return {
    id,
    name: clampStr(category.name, 120, 'قسم') || 'قسم',
    isHidden: Boolean(category.isHidden),
    sortOrder: clampInt(sortOrder, 10000),
    createdAt: clampStr(category.createdAt, 60, new Date().toISOString()),
    updatedAt: serverTimestamp(),
  };
}

function sanitizeProductPayload(
  product: Product,
  sortOrder: number,
  forUpdate = false,
  skipImageField = false
): DocumentData {
  const id = ensureValidId(product.id, 'prod');
  const categoryId = ensureValidId(product.categoryId, 'cat');
  const safeName = clampStr(product.name, 200, 'منتج') || 'منتج';

  const payload: DocumentData = {
    id,
    name: safeName,
    price: clampNonNegNum(product.price, 0),
    categoryId,
    isActive: Boolean(product.isActive),
    isSpecialOffer: Boolean(product.isSpecialOffer),
    isNew: Boolean(product.isNew),
    sortOrder: clampInt(sortOrder, 100000),
    createdAt: clampStr(product.createdAt, 60, new Date().toISOString()),
    updatedAt: serverTimestamp(),
  };

  if (!skipImageField) {
    payload.imageUrl = assertSafeProductImageUrl(product.imageUrl, safeName);
  }

  if (typeof product.imageRef === 'string' && product.imageRef.trim().length > 0) {
    payload.imageRef = ensureValidId(product.imageRef.trim(), 'prod');
  } else if (forUpdate) {
    payload.imageRef = deleteField();
  }

  if (
    typeof product.imageHash === 'string' &&
    /^[a-fA-F0-9]{1,64}$/.test(product.imageHash.trim())
  ) {
    payload.imageHash = product.imageHash.trim();
  } else if (forUpdate) {
    payload.imageHash = deleteField();
  }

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

  if (isValidSellingMethod(product.sellingMethod)) {
    payload.sellingMethod = product.sellingMethod;
  } else if (forUpdate) {
    payload.sellingMethod = deleteField();
  }

  if (
    product.sellingMethod === 'other' &&
    typeof product.customSellingUnit === 'string' &&
    product.customSellingUnit.trim().length > 0
  ) {
    payload.customSellingUnit = clampStr(product.customSellingUnit, 60);
  } else if (forUpdate) {
    payload.customSellingUnit = deleteField();
  }

  if (typeof product.hideSellingMethodFromCustomer === 'boolean') {
    payload.hideSellingMethodFromCustomer = product.hideSellingMethodFromCustomer;
  } else if (forUpdate) {
    payload.hideSellingMethodFromCustomer = deleteField();
  }

  const subKiloGrams =
    product.sellingMethod === 'kg' ? normalizePriceBaseGrams(product.priceBaseGrams) : undefined;
  if (subKiloGrams !== undefined) {
    payload.priceBaseGrams = subKiloGrams;
  } else if (forUpdate) {
    payload.priceBaseGrams = deleteField();
  }

  const bundleCount =
    (!product.sellingMethod || isBundleCountApplicable(product.sellingMethod))
      ? normalizeSellingUnitCount(product.sellingUnitCount)
      : undefined;
  if (bundleCount !== undefined) {
    payload.sellingUnitCount = bundleCount;
  } else if (forUpdate) {
    payload.sellingUnitCount = deleteField();
  }

  const bundleCountLabel =
    !product.sellingMethod || isBundleCountApplicable(product.sellingMethod)
      ? normalizeSellingUnitCountLabel(product.sellingUnitCountLabel)
      : undefined;
  if (bundleCountLabel !== undefined) {
    payload.sellingUnitCountLabel = bundleCountLabel;
  } else if (forUpdate) {
    payload.sellingUnitCountLabel = deleteField();
  }

  const optionalStrings: Array<[keyof Product, number]> = [
    ['unit', 80],
    ['description', 1000],
    ['origin', 120],
    ['weight', 120],
    ['brand', 100],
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

  if (typeof product.hideFromSearch === 'boolean') {
    payload.hideFromSearch = product.hideFromSearch;
  } else if (forUpdate) {
    payload.hideFromSearch = deleteField();
  }

  const availableBranches = normalizeBranchList(product.availableBranches, 10);
  if (availableBranches.length > 0) {
    payload.availableBranches = availableBranches;
  } else if (forUpdate) {
    payload.availableBranches = deleteField();
  }

  const aliases = Array.isArray(product.aliases)
    ? Array.from(
        new Set(
          product.aliases
            .filter((s): s is string => typeof s === 'string')
            .map((s) => s.trim().slice(0, 100))
            .filter(Boolean)
        )
      ).slice(0, 20)
    : [];
  if (aliases.length > 0) {
    payload.aliases = aliases;
  } else if (forUpdate) {
    payload.aliases = deleteField();
  }

  const relatedProductIds = Array.isArray(product.relatedProductIds)
    ? Array.from(
        new Set(
          product.relatedProductIds
            .filter((s): s is string => typeof s === 'string' && ID_PATTERN.test(s.trim()))
            .map((s) => s.trim().slice(0, 100))
            .filter((rid) => rid !== id)
        )
      ).slice(0, 12)
    : [];
  if (relatedProductIds.length > 0) {
    payload.relatedProductIds = relatedProductIds;
  } else if (forUpdate) {
    payload.relatedProductIds = deleteField();
  }

  return payload;
}

function sanitizeFlyerPayload(flyer: OfferFlyer, sortOrder: number, forUpdate = false): DocumentData {
  const id = ensureValidId(flyer.id, 'flyer');
  const safeTitle = clampStr(flyer.title, 200, 'صفحة عروض') || 'صفحة عروض';
  const payload: DocumentData = {
    id,
    imageUrl: assertSafeFlyerImageUrl(flyer.imageUrl, safeTitle),
    title: safeTitle,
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
    savedCountLabels: normalizeSavedCountLabels(data.savedCountLabels, 30),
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
    isFlyersHidden: Boolean(data.isFlyersHidden),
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
  onData: (categories: Category[], sortOrders?: number[]) => void,
  onLocked?: () => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'categories';
  const q = query(collection(db, path), orderBy('sortOrder', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const sortOrders: number[] = [];
      const list: Category[] = snap.docs.map((d, idx) => {
        const data = d.data();
        const rawSort =
          typeof data.sortOrder === 'number' && Number.isInteger(data.sortOrder)
            ? clampInt(data.sortOrder, 10000)
            : clampInt(idx, 10000);
        sortOrders.push(rawSort);
        return {
          id: typeof data.id === 'string' ? data.id : d.id,
          name: typeof data.name === 'string' ? data.name : '',
          isHidden: Boolean(data.isHidden),
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
        };
      });
      onData(list, sortOrders);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        onLocked?.();
        return;
      }
      console.error('Firestore Error: ', JSON.stringify(buildFirestoreErrorInfo(error, OperationType.LIST, path)));
      onError?.(error);
    }
  );
}

export function subscribeProducts(
  onData: (products: Product[], sortOrders?: number[]) => void,
  onLocked?: () => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'products';
  const q = query(collection(db, path), orderBy('sortOrder', 'asc'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const sortOrders: number[] = [];
      const list: Product[] = snap.docs.map((d, idx) => {
        const data = d.data();
        const rawSort =
          typeof data.sortOrder === 'number' && Number.isInteger(data.sortOrder)
            ? clampInt(data.sortOrder, 100000)
            : clampInt(idx, 100000);
        sortOrders.push(rawSort);
        return {
          id: typeof data.id === 'string' ? data.id : d.id,
          imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
          imageRef:
            typeof data.imageRef === 'string' && data.imageRef.trim()
              ? data.imageRef.trim()
              : undefined,
          imageHash:
            typeof data.imageHash === 'string' && data.imageHash.trim()
              ? data.imageHash.trim()
              : undefined,
          fallbackKind: data.fallbackKind,
          name: typeof data.name === 'string' ? data.name : '',
          price: typeof data.price === 'number' ? data.price : 0,
          oldPrice: typeof data.oldPrice === 'number' ? data.oldPrice : undefined,
          categoryId: typeof data.categoryId === 'string' ? data.categoryId : '',
          sellingMethod: isValidSellingMethod(data.sellingMethod)
            ? data.sellingMethod
            : getReviewedSellingMethod(typeof data.id === 'string' ? data.id : d.id),
          customSellingUnit:
            typeof data.customSellingUnit === 'string' && data.customSellingUnit.trim()
              ? data.customSellingUnit.trim()
              : undefined,
          hideSellingMethodFromCustomer:
            typeof data.hideSellingMethodFromCustomer === 'boolean'
              ? data.hideSellingMethodFromCustomer
              : undefined,
          priceBaseGrams:
            isValidSellingMethod(data.sellingMethod) && data.sellingMethod === 'kg'
              ? normalizePriceBaseGrams(data.priceBaseGrams)
              : undefined,
          sellingUnitCount: (() => {
            const method = isValidSellingMethod(data.sellingMethod)
              ? data.sellingMethod
              : getReviewedSellingMethod(typeof data.id === 'string' ? data.id : d.id);
            return !method || isBundleCountApplicable(method)
              ? normalizeSellingUnitCount(data.sellingUnitCount)
              : undefined;
          })(),
          sellingUnitCountLabel: (() => {
            const method = isValidSellingMethod(data.sellingMethod)
              ? data.sellingMethod
              : getReviewedSellingMethod(typeof data.id === 'string' ? data.id : d.id);
            return !method || isBundleCountApplicable(method)
              ? normalizeSellingUnitCountLabel(data.sellingUnitCountLabel)
              : undefined;
          })(),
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
          brand: typeof data.brand === 'string' && data.brand.trim() ? data.brand.trim() : undefined,
          aliases: Array.isArray(data.aliases)
            ? data.aliases
                .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
                .map((x) => x.trim())
                .slice(0, 20)
            : undefined,
          relatedProductIds: Array.isArray(data.relatedProductIds)
            ? data.relatedProductIds
                .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
                .map((x) => x.trim())
                .slice(0, 12)
            : undefined,
          hideFromSearch: typeof data.hideFromSearch === 'boolean' ? data.hideFromSearch : undefined,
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
      onData(list, sortOrders);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        onLocked?.();
        return;
      }
      console.error('Firestore Error: ', JSON.stringify(buildFirestoreErrorInfo(error, OperationType.LIST, path)));
      onError?.(error);
    }
  );
}

export function subscribeFlyers(
  onData: (flyers: OfferFlyer[], sortOrders?: number[]) => void,
  onLocked?: () => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'flyers';
  const q = query(collection(db, path), orderBy('sortOrder', 'asc'), limit(60));
  return onSnapshot(
    q,
    (snap) => {
      const sortOrders: number[] = [];
      const list: OfferFlyer[] = snap.docs.map((d, idx) => {
        const data = d.data();
        const rawSort =
          typeof data.sortOrder === 'number' && Number.isInteger(data.sortOrder)
            ? clampInt(data.sortOrder, 10000)
            : clampInt(idx, 10000);
        sortOrders.push(rawSort);
        return {
          id: typeof data.id === 'string' ? data.id : d.id,
          imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
          title: typeof data.title === 'string' ? data.title : '',
          subtitle: typeof data.subtitle === 'string' ? data.subtitle : '',
          categoryId: typeof data.categoryId === 'string' ? data.categoryId : undefined,
        };
      });
      onData(list, sortOrders);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        onLocked?.();
        return;
      }
      console.error('Firestore Error: ', JSON.stringify(buildFirestoreErrorInfo(error, OperationType.LIST, path)));
      onError?.(error);
    }
  );
}

let catalogWriteQueue: Promise<void> = Promise.resolve();

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  if (timeoutMs <= 0) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => {
      reject(new Error(`deadline-exceeded: timeout waiting for ${label} after ${timeoutMs}ms`));
    }, timeoutMs);
    promise.then(
      (value) => {
        globalThis.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        globalThis.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function enqueueSerialWrite<T>(task: () => Promise<T>, timeoutMs = 45_000): Promise<T> {
  const prev = catalogWriteQueue;
  const run = prev
    .catch(() => undefined)
    .then(() => withTimeout(task(), timeoutMs, 'cloud-sync-task'));
  catalogWriteQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

async function getOwnerIdTokenOptional(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await withTimeout(user.getIdToken(), 8_000, 'firebase-id-token');
  } catch {
    return null;
  }
}

async function getOwnerIdTokenOrThrow(): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('unauthenticated: Google owner account is not connected.');
  }
  return withTimeout(user.getIdToken(), 8_000, 'firebase-id-token');
}

function toFirestoreRestValue(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    const values = value
      .map((item) => toFirestoreRestValue(item))
      .filter((v): v is Record<string, unknown> => v !== null);
    return { arrayValue: { values } };
  }
  return null;
}

function toFirestoreRestFields(payload: DocumentData): Record<string, Record<string, unknown>> {
  const fields: Record<string, Record<string, unknown>> = {};
  for (const [key, val] of Object.entries(payload)) {
    if (key === 'updatedAt') continue;
    const encoded = toFirestoreRestValue(val);
    if (encoded) fields[key] = encoded;
  }
  return fields;
}

function parseRestCommitError(status: number, bodyText: string): Error {
  let code = '';
  let message = `HTTP ${status}`;
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { status?: string; message?: string };
    };
    if (parsed.error?.status === 'PERMISSION_DENIED') code = 'permission-denied';
    else if (parsed.error?.status === 'UNAUTHENTICATED') code = 'unauthenticated';
    else if (parsed.error?.status === 'RESOURCE_EXHAUSTED') code = 'resource-exhausted';
    else if (parsed.error?.status === 'DEADLINE_EXCEEDED') code = 'deadline-exceeded';
    else if (parsed.error?.status) code = parsed.error.status.toLowerCase();
    if (parsed.error?.message) message = parsed.error.message;
  } catch {
    if (bodyText.trim()) message = bodyText.trim().slice(0, 160);
  }
  const err = new Error(code ? `${code}: ${message}` : message) as Error & { code?: string };
  if (code) err.code = code;
  return err;
}

async function listCollectionMetaRest(
  collectionId: 'categories' | 'products' | 'flyers',
  includeCreatedAt = true
): Promise<Array<{ id: string; createdAt?: string }>> {
  const token = await getOwnerIdTokenOptional();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const fields = includeCreatedAt
    ? [{ fieldPath: 'createdAt' }]
    : [{ fieldPath: '__name__' }];

  const res = await withTimeout(
    fetch(`${FIRESTORE_REST_BASE}:runQuery`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          select: { fields },
        },
      }),
    }),
    12_000,
    `rest-query-${collectionId}`
  );

  if (!res.ok) {
    throw parseRestCommitError(res.status, await res.text());
  }

  const rows = (await res.json()) as Array<{
    document?: {
      name?: string;
      fields?: { createdAt?: { stringValue?: string } };
    };
  }>;

  const result: Array<{ id: string; createdAt?: string }> = [];
  for (const row of rows) {
    const fullName = row.document?.name;
    if (!fullName) continue;
    const id = fullName.split('/').pop();
    if (!id) continue;
    const createdAt = row.document?.fields?.createdAt?.stringValue;
    result.push({
      id,
      createdAt: typeof createdAt === 'string' && createdAt.length <= 60 ? createdAt : undefined,
    });
  }
  return result;
}

async function restDeleteDocs(
  collectionId: 'products' | 'flyers' | 'categories',
  docIds: string[]
): Promise<void> {
  if (docIds.length === 0) return;
  const token = await getOwnerIdTokenOrThrow();
  const chunkSize = 100;
  for (let i = 0; i < docIds.length; i += chunkSize) {
    const slice = docIds.slice(i, i + chunkSize);
    const writes = slice.map((id) => ({
      delete: `${FIRESTORE_DOC_ROOT}/${collectionId}/${id}`,
    }));
    const res = await withTimeout(
      fetch(`${FIRESTORE_REST_BASE}:commit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ writes }),
      }),
      15_000,
      `rest-delete-${collectionId}`
    );
    if (!res.ok) {
      throw parseRestCommitError(res.status, await res.text());
    }
  }
}

async function restCommitSetDocs(
  entries: Array<{ collection: 'settings' | 'categories' | 'products' | 'flyers'; id: string; payload: DocumentData }>
): Promise<void> {
  if (entries.length === 0) return;
  const token = await getOwnerIdTokenOrThrow();
  let writes: Array<Record<string, unknown>> = [];
  let byteCount = 0;

  const flush = async () => {
    if (writes.length === 0) return;
    const res = await withTimeout(
      fetch(`${FIRESTORE_REST_BASE}:commit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ writes }),
      }),
      20_000,
      'rest-commit-docs'
    );
    if (!res.ok) {
      throw parseRestCommitError(res.status, await res.text());
    }
    writes = [];
    byteCount = 0;
  };

  for (const entry of entries) {
    const est = estimatePayloadBytes(entry.payload);
    if (writes.length > 0 && (writes.length >= MAX_BATCH_OPS || byteCount + est > MAX_BATCH_BYTES)) {
      await flush();
    }
    writes.push({
      update: {
        name: `${FIRESTORE_DOC_ROOT}/${entry.collection}/${entry.id}`,
        fields: toFirestoreRestFields(entry.payload),
      },
      updateTransforms: [
        {
          fieldPath: 'updatedAt',
          setToServerValue: 'REQUEST_TIME',
        },
      ],
    });
    byteCount += est;
  }
  await flush();
}

export async function saveStoreSettingsCloud(settings: StoreSettings): Promise<void> {
  return enqueueSerialWrite(async () => {
    const path = 'settings/store';
    try {
      await setDoc(doc(db, 'settings', 'store'), sanitizeSettingsPayload(settings));
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function saveCategoryCloud(category: Category, sortOrder: number): Promise<void> {
  return enqueueSerialWrite(async () => {
    const id = ensureValidId(category.id, 'cat');
    const path = `categories/${id}`;
    try {
      const ref = doc(db, 'categories', id);
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          name: clampStr(category.name, 120, 'قسم') || 'قسم',
          isHidden: Boolean(category.isHidden),
          sortOrder: clampInt(sortOrder, 10000),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, sanitizeCategoryPayload(category, sortOrder));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function toggleCategoryHiddenCloud(
  category: Category,
  sortOrder: number
): Promise<void> {
  return enqueueSerialWrite(async () => {
    const id = ensureValidId(category.id, 'cat');
    const path = `categories/${id}`;
    const ref = doc(db, 'categories', id);
    try {
      await updateDoc(ref, {
        isHidden: Boolean(category.isHidden),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      if (isNotFoundError(error)) {
        try {
          await setDoc(ref, sanitizeCategoryPayload(category, sortOrder));
          return;
        } catch (fallbackErr) {
          handleFirestoreError(fallbackErr, OperationType.WRITE, path);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function deleteCategoryCloud(categoryId: string): Promise<void> {
  return enqueueSerialWrite(async () => {
    const id = ensureValidId(categoryId, 'cat');
    const path = `categories/${id}`;
    try {
      await deleteDoc(doc(db, 'categories', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  });
}

export async function saveCategoriesOrderCloud(categories: Category[]): Promise<void> {
  return enqueueSerialWrite(async () => {
    const path = 'categories';
    try {
      const chunkSize = 150;
      for (let i = 0; i < categories.length; i += chunkSize) {
        const slice = categories.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        slice.forEach((cat, offset) => {
          const id = ensureValidId(cat.id, 'cat');
          batch.update(doc(db, 'categories', id), {
            sortOrder: clampInt(i + offset, 10000),
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
    } catch (error) {
      if (isNotFoundError(error)) {
        try {
          const existingSnap = await getDocs(collection(db, 'categories'));
          const existingCreatedAt = new Map<string, string>();
          existingSnap.docs.forEach((d) => {
            const val = d.data()?.createdAt;
            if (typeof val === 'string' && val.length <= 60) existingCreatedAt.set(d.id, val);
          });
          const batch = writeBatch(db);
          categories.forEach((cat, idx) => {
            const id = ensureValidId(cat.id, 'cat');
            const preserved = existingCreatedAt.get(id) ?? cat.createdAt;
            batch.set(doc(db, 'categories', id), sanitizeCategoryPayload({ ...cat, createdAt: preserved }, idx));
          });
          await batch.commit();
          return;
        } catch (fallbackErr) {
          handleFirestoreError(fallbackErr, OperationType.WRITE, path);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function saveProductCloud(
  product: Product,
  sortOrder: number,
  existsInCloud: boolean,
  categoryToEnsure?: { category: Category; sortOrder: number },
  orderUpdate?: { orderedIds: string[]; existingCloudIds: string[] }
): Promise<void> {
  return enqueueSerialWrite(async () => {
    const id = ensureValidId(product.id, 'prod');
    const path = `products/${id}`;
    const existingSet = new Set(
      (orderUpdate?.existingCloudIds ?? []).map((rawId) => ensureValidId(rawId, 'prod'))
    );
    const siblingsToReindex: Array<{ id: string; sortOrder: number }> = [];
    if (orderUpdate && orderUpdate.orderedIds.length > 0) {
      orderUpdate.orderedIds.forEach((rawId, idx) => {
        const siblingId = ensureValidId(rawId, 'prod');
        if (siblingId !== id && existingSet.has(siblingId)) {
          siblingsToReindex.push({ id: siblingId, sortOrder: clampInt(idx, 100000) });
        }
      });
    }

    const commitSiblingSortOrders = async (
      startIndex: number,
      targetBatch?: ReturnType<typeof writeBatch>
    ): Promise<void> => {
      if (startIndex >= siblingsToReindex.length && !targetBatch) return;
      const firstCap = targetBatch ? 140 : 150;
      const firstSlice = siblingsToReindex.slice(startIndex, startIndex + firstCap);
      const batch = targetBatch ?? writeBatch(db);
      firstSlice.forEach((entry) => {
        batch.update(doc(db, 'products', entry.id), {
          sortOrder: entry.sortOrder,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();

      for (let i = startIndex + firstSlice.length; i < siblingsToReindex.length; i += 150) {
        const slice = siblingsToReindex.slice(i, i + 150);
        const nextBatch = writeBatch(db);
        slice.forEach((entry) => {
          nextBatch.update(doc(db, 'products', entry.id), {
            sortOrder: entry.sortOrder,
            updatedAt: serverTimestamp(),
          });
        });
        await nextBatch.commit();
      }
    };

    try {
      const ref = doc(db, 'products', id);
      if (categoryToEnsure) {
      const catId = ensureValidId(categoryToEnsure.category.id, 'cat');
      const catRef = doc(db, 'categories', catId);
      const [existingCatSnap, existingProdSnap] = await Promise.all([
        getDoc(catRef),
        getDoc(ref),
      ]);
      const batch = writeBatch(db);
      if (existingCatSnap.exists()) {
        batch.update(catRef, {
          name: clampStr(categoryToEnsure.category.name, 120, 'قسم') || 'قسم',
          isHidden: Boolean(categoryToEnsure.category.isHidden),
          sortOrder: clampInt(categoryToEnsure.sortOrder, 10000),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(catRef, sanitizeCategoryPayload(categoryToEnsure.category, categoryToEnsure.sortOrder));
      }
      if (existingProdSnap.exists()) {
        const payload = sanitizeProductPayload(product, sortOrder, true);
        delete payload.createdAt;
        batch.update(ref, payload);
      } else {
        batch.set(ref, sanitizeProductPayload(product, sortOrder, false));
      }
      if (siblingsToReindex.length > 0) {
        try {
          await commitSiblingSortOrders(0, batch);
        } catch (siblingErr) {
          if (!isNotFoundError(siblingErr)) throw siblingErr;
          const retryBatch = writeBatch(db);
          if (existingCatSnap.exists()) {
            retryBatch.update(catRef, {
              name: clampStr(categoryToEnsure.category.name, 120, 'قسم') || 'قسم',
              isHidden: Boolean(categoryToEnsure.category.isHidden),
              sortOrder: clampInt(categoryToEnsure.sortOrder, 10000),
              updatedAt: serverTimestamp(),
            });
          } else {
            retryBatch.set(catRef, sanitizeCategoryPayload(categoryToEnsure.category, categoryToEnsure.sortOrder));
          }
          if (existingProdSnap.exists()) {
            const payload = sanitizeProductPayload(product, sortOrder, true);
            delete payload.createdAt;
            retryBatch.update(ref, payload);
          } else {
            retryBatch.set(ref, sanitizeProductPayload(product, sortOrder, false));
          }
          await retryBatch.commit();
        }
      } else {
        await batch.commit();
      }
      return;
    }

    if (existsInCloud) {
      const payload = sanitizeProductPayload(product, sortOrder, true);
      delete payload.createdAt;
      try {
        await updateDoc(ref, payload);
      } catch (updateErr) {
        if (isNotFoundError(updateErr)) {
          await setDoc(ref, sanitizeProductPayload(product, sortOrder, false));
        } else {
          throw updateErr;
        }
      }
    } else {
      try {
        if (siblingsToReindex.length > 0) {
          const batch = writeBatch(db);
          batch.set(ref, sanitizeProductPayload(product, sortOrder, false));
          try {
            await commitSiblingSortOrders(0, batch);
          } catch (siblingErr) {
            if (!isNotFoundError(siblingErr)) throw siblingErr;
            await setDoc(ref, sanitizeProductPayload(product, sortOrder, false));
            const liveSnap = await getDocs(collection(db, 'products'));
            const liveIds = new Set(liveSnap.docs.map((d) => d.id));
            const surviving = siblingsToReindex.filter((entry) => liveIds.has(entry.id));
            for (let i = 0; i < surviving.length; i += 150) {
              const slice = surviving.slice(i, i + 150);
              const reindexBatch = writeBatch(db);
              slice.forEach((entry) => {
                reindexBatch.update(doc(db, 'products', entry.id), {
                  sortOrder: entry.sortOrder,
                  updatedAt: serverTimestamp(),
                });
              });
              await reindexBatch.commit();
            }
          }
        } else {
          await setDoc(ref, sanitizeProductPayload(product, sortOrder, false));
        }
      } catch (setErr) {
        if (isPermissionDeniedError(setErr)) {
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const payload = sanitizeProductPayload(product, sortOrder, true);
            delete payload.createdAt;
            await updateDoc(ref, payload);
            return;
          }
        }
        throw setErr;
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('SYNC_USER_MSG:')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  });
}

export async function toggleProductActiveCloud(
  product: Product,
  sortOrder: number,
  categoryToEnsure?: { category: Category; sortOrder: number }
): Promise<void> {
  return enqueueSerialWrite(async () => {
    const id = ensureValidId(product.id, 'prod');
    const path = `products/${id}`;
    const ref = doc(db, 'products', id);
    try {
      if (categoryToEnsure) {
        const catId = ensureValidId(categoryToEnsure.category.id, 'cat');
        const catRef = doc(db, 'categories', catId);
        const existingCatSnap = await getDoc(catRef);
        const batch = writeBatch(db);
        if (!existingCatSnap.exists()) {
          batch.set(catRef, sanitizeCategoryPayload(categoryToEnsure.category, categoryToEnsure.sortOrder));
        }
        batch.update(ref, {
          isActive: Boolean(product.isActive),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        return;
      }
      await updateDoc(ref, {
        isActive: Boolean(product.isActive),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      if (isNotFoundError(error)) {
        try {
          if (categoryToEnsure) {
            const catId = ensureValidId(categoryToEnsure.category.id, 'cat');
            const catRef = doc(db, 'categories', catId);
            const existingCatSnap = await getDoc(catRef);
            const batch = writeBatch(db);
            if (!existingCatSnap.exists()) {
              batch.set(catRef, sanitizeCategoryPayload(categoryToEnsure.category, categoryToEnsure.sortOrder));
            }
            batch.set(ref, sanitizeProductPayload(product, sortOrder, false));
            await batch.commit();
            return;
          }
          await setDoc(ref, sanitizeProductPayload(product, sortOrder, false));
          return;
        } catch (fallbackErr) {
          if (fallbackErr instanceof Error && fallbackErr.message.startsWith('SYNC_USER_MSG:')) {
            throw fallbackErr;
          }
          handleFirestoreError(fallbackErr, OperationType.WRITE, path);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

async function deleteProductsBatchInternal(productIds: string[]): Promise<void> {
  const uniqueIds = Array.from(
    new Set(
      productIds
        .map((rawId) => ensureValidId(rawId, 'prod'))
        .filter((id) => id.length > 0 && ID_PATTERN.test(id))
    )
  );
  if (uniqueIds.length === 0) return;
  const path = 'products';
  const chunkSize = 100;
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const slice = uniqueIds.slice(i, i + chunkSize);
    try {
      const batch = writeBatch(db);
      slice.forEach((id) => {
        batch.delete(doc(db, 'products', id));
      });
      await withTimeout(batch.commit(), 8_000, 'delete-products-batch');
    } catch (sdkErr) {
      // Primary fallback: authenticated Firestore REST commit (bypasses WebChannel stalls completely)
      try {
        await restDeleteDocs('products', slice);
        continue;
      } catch (restErr) {
        const restCode = (restErr as { code?: string })?.code;
        if (isPermissionDeniedError(restErr) || restCode === 'resource-exhausted' || restCode === 'unauthenticated') {
          handleFirestoreError(restErr, OperationType.DELETE, path);
        }
      }
      // Secondary fallback: individual deleteDoc calls
      let firstError: unknown = sdkErr;
      let anySucceeded = false;
      for (const id of slice) {
        try {
          await withTimeout(deleteDoc(doc(db, 'products', id)), 6_000, `delete-product-${id}`);
          anySucceeded = true;
        } catch (docErr) {
          if (isNotFoundError(docErr)) {
            anySucceeded = true;
          } else {
            firstError = docErr;
          }
        }
      }
      if (!anySucceeded && firstError) {
        handleFirestoreError(firstError, OperationType.DELETE, path);
      }
    }
  }
}

export async function deleteProductCloud(productId: string): Promise<void> {
  return enqueueSerialWrite(async () => {
    const id = ensureValidId(productId, 'prod');
    const path = `products/${id}`;
    try {
      await deleteDoc(doc(db, 'products', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  });
}

export async function deleteProductsBatchCloud(productIds: string[]): Promise<void> {
  return enqueueSerialWrite(() => deleteProductsBatchInternal(productIds));
}

export async function deleteAllProductsCloud(knownIds: string[] = []): Promise<void> {
  return enqueueSerialWrite(async () => {
    const path = 'products';
    const normalizedKnown = Array.from(
      new Set(
        knownIds
          .map((rawId) => ensureValidId(rawId, 'prod'))
          .filter((id) => id.length > 0 && ID_PATTERN.test(id))
      )
    );
    try {
      // 1. Delete all locally known product IDs first without waiting for a collection query
      if (normalizedKnown.length > 0) {
        await deleteProductsBatchInternal(normalizedKnown);
      }

      // 2. Sweep any remaining product IDs in Firestore using lightweight __name__ REST query (no base64 payload)
      let cloudIds: string[] = [];
      try {
        const meta = await listCollectionMetaRest('products', false);
        cloudIds = meta.map((m) => m.id);
      } catch {
        try {
          const snap = await withTimeout(getDocs(collection(db, path)), 12_000, 'list-products-for-delete');
          cloudIds = snap.docs.map((d) => d.id);
        } catch (listErr) {
          if (normalizedKnown.length === 0) {
            throw listErr;
          }
          return;
        }
      }

      const knownSet = new Set(normalizedKnown);
      const remainingIds = cloudIds.filter((id) => !knownSet.has(id));
      if (remainingIds.length > 0) {
        await deleteProductsBatchInternal(remainingIds);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }, 60_000);
}

export async function saveProductsOrderCloud(
  products: Product[],
  includeCategoryId = false
): Promise<void> {
  return enqueueSerialWrite(async () => {
    const path = 'products';
    try {
      const chunkSize = 150;
      for (let i = 0; i < products.length; i += chunkSize) {
        const slice = products.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        slice.forEach((p, offset) => {
          const id = ensureValidId(p.id, 'prod');
          const updateData: DocumentData = {
            sortOrder: clampInt(i + offset, 100000),
            updatedAt: serverTimestamp(),
          };
          if (includeCategoryId) {
            updateData.categoryId = ensureValidId(p.categoryId, 'cat');
          }
          batch.update(doc(db, 'products', id), updateData);
        });
        await batch.commit();
      }
    } catch (error) {
      if (isNotFoundError(error)) {
        try {
          const existingSnap = await getDocs(collection(db, 'products'));
          const existingCreatedAt = new Map<string, string>();
          existingSnap.docs.forEach((d) => {
            const val = d.data()?.createdAt;
            if (typeof val === 'string' && val.length <= 60) existingCreatedAt.set(d.id, val);
          });
          let batch = writeBatch(db);
          let opCount = 0;
          let byteCount = 0;
          for (let i = 0; i < products.length; i += 1) {
            const p = products[i];
            const id = ensureValidId(p.id, 'prod');
            const preserved = existingCreatedAt.get(id) ?? p.createdAt;
            const payload = sanitizeProductPayload({ ...p, createdAt: preserved }, i, false);
            const est = estimatePayloadBytes(payload);
            if (opCount > 0 && (opCount >= MAX_BATCH_OPS || byteCount + est > MAX_BATCH_BYTES)) {
              await batch.commit();
              batch = writeBatch(db);
              opCount = 0;
              byteCount = 0;
            }
            batch.set(doc(db, 'products', id), payload);
            opCount += 1;
            byteCount += est;
          }
          if (opCount > 0) await batch.commit();
          return;
        } catch (fallbackErr) {
          if (fallbackErr instanceof Error && fallbackErr.message.startsWith('SYNC_USER_MSG:')) {
            throw fallbackErr;
          }
          handleFirestoreError(fallbackErr, OperationType.WRITE, path);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function updateProductSellingMethodsBatchCloud(
  updates: Array<{ id: string; sellingMethod: SellingMethod; customSellingUnit?: string }>
): Promise<void> {
  return enqueueSerialWrite(async () => {
    if (updates.length === 0) return;
    const path = 'products';
    try {
      const chunkSize = 150;
      for (let i = 0; i < updates.length; i += chunkSize) {
        const slice = updates.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        slice.forEach((entry) => {
          const id = ensureValidId(entry.id, 'prod');
          const payload: DocumentData = {
            sellingMethod: entry.sellingMethod,
            updatedAt: serverTimestamp(),
          };
          if (entry.sellingMethod === 'other' && entry.customSellingUnit?.trim()) {
            payload.customSellingUnit = clampStr(entry.customSellingUnit, 60);
          } else {
            payload.customSellingUnit = deleteField();
          }
          batch.update(doc(db, 'products', id), payload);
        });
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function saveFlyerCloud(
  flyer: OfferFlyer,
  sortOrder: number,
  existsInCloud: boolean
): Promise<void> {
  return enqueueSerialWrite(async () => {
    const id = ensureValidId(flyer.id, 'flyer');
    const path = `flyers/${id}`;
    try {
      const ref = doc(db, 'flyers', id);
      if (existsInCloud) {
        try {
          await updateDoc(ref, sanitizeFlyerPayload(flyer, sortOrder, true));
        } catch (updateErr) {
          if (isNotFoundError(updateErr)) {
            await setDoc(ref, sanitizeFlyerPayload(flyer, sortOrder, false));
          } else {
            throw updateErr;
          }
        }
      } else {
        await setDoc(ref, sanitizeFlyerPayload(flyer, sortOrder, false));
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('SYNC_USER_MSG:')) {
        throw error;
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function saveFlyersOrderCloud(flyers: OfferFlyer[]): Promise<void> {
  return enqueueSerialWrite(async () => {
    const path = 'flyers';
    try {
      const chunkSize = 150;
      for (let i = 0; i < flyers.length; i += chunkSize) {
        const slice = flyers.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        slice.forEach((f, offset) => {
          const id = ensureValidId(f.id, 'flyer');
          batch.update(doc(db, 'flyers', id), {
            sortOrder: clampInt(i + offset, 10000),
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
    } catch (error) {
      if (isNotFoundError(error)) {
        try {
          let batch = writeBatch(db);
          let opCount = 0;
          let byteCount = 0;
          for (let i = 0; i < flyers.length; i += 1) {
            const f = flyers[i];
            const id = ensureValidId(f.id, 'flyer');
            const payload = sanitizeFlyerPayload(f, i, false);
            const est = estimatePayloadBytes(payload);
            if (opCount > 0 && (opCount >= MAX_BATCH_OPS || byteCount + est > MAX_BATCH_BYTES)) {
              await batch.commit();
              batch = writeBatch(db);
              opCount = 0;
              byteCount = 0;
            }
            batch.set(doc(db, 'flyers', id), payload);
            opCount += 1;
            byteCount += est;
          }
          if (opCount > 0) await batch.commit();
          return;
        } catch (fallbackErr) {
          if (fallbackErr instanceof Error && fallbackErr.message.startsWith('SYNC_USER_MSG:')) {
            throw fallbackErr;
          }
          handleFirestoreError(fallbackErr, OperationType.WRITE, path);
        }
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  });
}

export async function deleteAllFlyersCloud(knownIds: string[] = []): Promise<void> {
  return enqueueSerialWrite(async () => {
    const path = 'flyers';
    const normalizedKnown = Array.from(
      new Set(
        knownIds
          .map((rawId) => ensureValidId(rawId, 'flyer'))
          .filter((id) => id.length > 0 && ID_PATTERN.test(id))
      )
    );
    try {
      let cloudIds: string[] = [];
      try {
        const meta = await listCollectionMetaRest('flyers', false);
        cloudIds = meta.map((m) => m.id);
      } catch {
        try {
          const snap = await withTimeout(getDocs(collection(db, path)), 12_000, 'list-flyers-for-delete');
          cloudIds = snap.docs.map((d) => d.id);
        } catch {
          cloudIds = [];
        }
      }
      const ids = Array.from(new Set([...normalizedKnown, ...cloudIds]));
      const chunkSize = 100;
      for (let i = 0; i < ids.length; i += chunkSize) {
        const slice = ids.slice(i, i + chunkSize);
        try {
          const batch = writeBatch(db);
          slice.forEach((id) => batch.delete(doc(db, 'flyers', id)));
          await withTimeout(batch.commit(), 8_000, 'delete-flyers-batch');
        } catch {
          await restDeleteDocs('flyers', slice);
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  });
}

export async function syncFullCatalogToCloud(
  settings: StoreSettings,
  categories: Category[],
  products: Product[],
  flyers: OfferFlyer[],
  staleProductIds: string[] = [],
  staleFlyerIds: string[] = []
): Promise<void> {
  return enqueueSerialWrite(async () => {
    const path = 'batch-sync';
    try {
    // 0. Inspect ONLY document IDs and `createdAt` metadata via lightweight REST runQuery
    //    (avoids downloading megabytes of base64 images over mobile connections).
    const loadMetaWithFallback = async (
      col: 'categories' | 'products' | 'flyers',
      includeCreatedAt: boolean
    ): Promise<Array<{ id: string; createdAt?: string }>> => {
      try {
        return await listCollectionMetaRest(col, includeCreatedAt);
      } catch {
        const snap = await withTimeout(getDocs(collection(db, col)), 15_000, `read-${col}`);
        return snap.docs.map((d) => {
          const createdAt = d.data()?.createdAt;
          return {
            id: d.id,
            createdAt: typeof createdAt === 'string' && createdAt.length <= 60 ? createdAt : undefined,
          };
        });
      }
    };

    const [existingCatsMeta, existingProdsMeta, existingFlyersMeta] = await withTimeout(
      Promise.all([
        loadMetaWithFallback('categories', true),
        loadMetaWithFallback('products', true),
        loadMetaWithFallback('flyers', false),
      ]),
      18_000,
      'read-existing-catalog'
    );

    const existingCatCreatedAt = new Map<string, string>();
    existingCatsMeta.forEach((m) => {
      if (m.createdAt) existingCatCreatedAt.set(m.id, m.createdAt);
    });

    const existingProdCreatedAt = new Map<string, string>();
    const allCloudProductIds = new Set<string>(staleProductIds.map((id) => ensureValidId(id, 'prod')));
    existingProdsMeta.forEach((m) => {
      allCloudProductIds.add(m.id);
      if (m.createdAt) existingProdCreatedAt.set(m.id, m.createdAt);
    });

    const allCloudFlyerIds = new Set<string>(staleFlyerIds.map((id) => ensureValidId(id, 'flyer')));
    existingFlyersMeta.forEach((m) => {
      allCloudFlyerIds.add(m.id);
    });

    // 1. Validate local catalog integrity before writing to Firestore
    const activeCategoryIds = new Set(categories.map((c) => ensureValidId(c.id, 'cat')));
    const firstCategoryId = categories.length > 0 ? ensureValidId(categories[0].id, 'cat') : '';
    const sanitizedProducts = products.map((p, idx) => {
      const id = ensureValidId(p.id, 'prod');
      const rawCatId = ensureValidId(p.categoryId, 'cat');
      const safeCatId = activeCategoryIds.has(rawCatId) ? rawCatId : firstCategoryId;
      if (!safeCatId) {
        throw new Error(`SYNC_USER_MSG:يرجى إنشاء قسم واحد على الأقل قبل مزامنة الصنف «${p.name}».`);
      }
      const preservedCreatedAt = existingProdCreatedAt.get(id) ?? p.createdAt;
      return {
        id,
        payload: sanitizeProductPayload(
          { ...p, categoryId: safeCatId, createdAt: preservedCreatedAt },
          idx,
          false
        ),
      };
    });
    const sanitizedFlyers = flyers.map((f, idx) => ({
      id: ensureValidId(f.id, 'flyer'),
      payload: sanitizeFlyerPayload(f, idx, false),
    }));

    // 1b. Compute stale products early; if the user cleared all products, purge cloud products immediately
    const activeProductIds = new Set(sanitizedProducts.map((p) => p.id));
    const productIdsToDelete = Array.from(allCloudProductIds).filter(
      (id) => !activeProductIds.has(id)
    );
    if (sanitizedProducts.length === 0 && productIdsToDelete.length > 0) {
      await deleteProductsBatchInternal(productIdsToDelete);
    }

    // 2. Settings + categories first so category existence rules pass for products
    const settingsPayload = sanitizeSettingsPayload(settings);
    const categoryEntries = categories.map((cat, idx) => {
      const id = ensureValidId(cat.id, 'cat');
      const preservedCreatedAt = existingCatCreatedAt.get(id) ?? cat.createdAt;
      return {
        id,
        payload: sanitizeCategoryPayload({ ...cat, createdAt: preservedCreatedAt }, idx),
      };
    });
    try {
      const headerBatch = writeBatch(db);
      headerBatch.set(doc(db, 'settings', 'store'), settingsPayload);
      categoryEntries.forEach((entry) => {
        headerBatch.set(doc(db, 'categories', entry.id), entry.payload);
      });
      await withTimeout(headerBatch.commit(), 8_000, 'sync-settings-categories');
    } catch {
      await restCommitSetDocs([
        { collection: 'settings', id: 'store', payload: settingsPayload },
        ...categoryEntries.map((entry) => ({
          collection: 'categories' as const,
          id: entry.id,
          payload: entry.payload,
        })),
      ]);
    }

    // 3. Flyers in byte-capped batches so base64 pages never exceed Firestore's 10 MiB limit
    if (sanitizedFlyers.length > 0) {
      try {
        let flyerBatch = writeBatch(db);
        let opCount = 0;
        let byteCount = 0;
        for (const entry of sanitizedFlyers) {
          const est = estimatePayloadBytes(entry.payload);
          if (opCount > 0 && (opCount >= MAX_BATCH_OPS || byteCount + est > MAX_BATCH_BYTES)) {
            await withTimeout(flyerBatch.commit(), 12_000, 'sync-flyers-batch');
            flyerBatch = writeBatch(db);
            opCount = 0;
            byteCount = 0;
          }
          flyerBatch.set(doc(db, 'flyers', entry.id), entry.payload);
          opCount += 1;
          byteCount += est;
        }
        if (opCount > 0) await withTimeout(flyerBatch.commit(), 12_000, 'sync-flyers-final');
      } catch {
        await restCommitSetDocs(
          sanitizedFlyers.map((entry) => ({
            collection: 'flyers' as const,
            id: entry.id,
            payload: entry.payload,
          }))
        );
      }
    }

    // 4. Products in byte-capped batches (preserving existing createdAt on updates)
    if (sanitizedProducts.length > 0) {
      try {
        let prodBatch = writeBatch(db);
        let opCount = 0;
        let byteCount = 0;
        for (const entry of sanitizedProducts) {
          const est = estimatePayloadBytes(entry.payload);
          if (opCount > 0 && (opCount >= MAX_BATCH_OPS || byteCount + est > MAX_BATCH_BYTES)) {
            await withTimeout(prodBatch.commit(), 12_000, 'sync-products-batch');
            prodBatch = writeBatch(db);
            opCount = 0;
            byteCount = 0;
          }
          prodBatch.set(doc(db, 'products', entry.id), entry.payload);
          opCount += 1;
          byteCount += est;
        }
        if (opCount > 0) await withTimeout(prodBatch.commit(), 12_000, 'sync-products-final');
      } catch {
        await restCommitSetDocs(
          sanitizedProducts.map((entry) => ({
            collection: 'products' as const,
            id: entry.id,
            payload: entry.payload,
          }))
        );
      }
    }

    // 5. Remove stale old products & flyers that are no longer in the catalog
    const chunkSize = 100;
    if (sanitizedProducts.length > 0 && productIdsToDelete.length > 0) {
      await deleteProductsBatchInternal(productIdsToDelete);
    }

    const activeFlyerIds = new Set(sanitizedFlyers.map((f) => f.id));
    const flyerIdsToDelete = Array.from(allCloudFlyerIds).filter(
      (id) => !activeFlyerIds.has(id)
    );
    for (let i = 0; i < flyerIdsToDelete.length; i += chunkSize) {
      const slice = flyerIdsToDelete.slice(i, i + chunkSize);
      try {
        const batch = writeBatch(db);
        slice.forEach((id) => batch.delete(doc(db, 'flyers', id)));
        await withTimeout(batch.commit(), 8_000, 'delete-stale-flyers');
      } catch {
        await restDeleteDocs('flyers', slice);
      }
    }

    // 6. Remove stale categories that are no longer in the catalog (after products are updated/deleted)
    const categoryIdsToDelete = existingCatsMeta
      .map((m) => m.id)
      .filter((id) => !activeCategoryIds.has(id));
    for (let i = 0; i < categoryIdsToDelete.length; i += chunkSize) {
      const slice = categoryIdsToDelete.slice(i, i + chunkSize);
      try {
        const batch = writeBatch(db);
        slice.forEach((id) => batch.delete(doc(db, 'categories', id)));
        await withTimeout(batch.commit(), 8_000, 'delete-stale-categories');
      } catch {
        await restDeleteDocs('categories', slice);
      }
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('SYNC_USER_MSG:')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  }, 75_000);
}

// ==================== DELTA SYNC BATCH EXECUTOR ====================

/**
 * Builds a minimal field-level partial update payload for `prod_update`.
 * When `op.changedFields` is present, strictly sends ONLY changed keys + `updatedAt`,
 * and never includes `imageUrl` when `op.skipImageField` is true.
 */
export function buildProductUpdatePayload(
  op: Extract<SyncOp, { type: 'prod_create' | 'prod_update' }>
): DocumentData {
  const fullPayload = sanitizeProductPayload(
    op.product,
    op.sortOrder,
    true,
    Boolean(op.skipImageField)
  );
  delete fullPayload.createdAt;
  if (op.skipImageField) {
    delete fullPayload.imageUrl;
  }

  if (!Array.isArray(op.changedFields)) {
    return fullPayload;
  }

  const partial: DocumentData = {};
  for (const field of op.changedFields) {
    if (field === 'id' || field === 'createdAt' || field === 'updatedAt') continue;
    if (field === 'imageUrl' && op.skipImageField) continue;
    if (Object.prototype.hasOwnProperty.call(fullPayload, field)) {
      partial[field] = fullPayload[field];
    } else {
      partial[field] = deleteField();
    }
  }
  partial.updatedAt = serverTimestamp();
  return partial;
}

export function buildRestWritesForSyncOp(op: SyncOp): Record<string, unknown>[] {
  switch (op.type) {
    case 'settings_set': {
      const payload = sanitizeSettingsPayload(op.settings);
      return [
        {
          update: {
            name: `${FIRESTORE_DOC_ROOT}/settings/store`,
            fields: toFirestoreRestFields(payload),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ];
    }
    case 'cat_create': {
      const payload = sanitizeCategoryPayload(op.category, op.sortOrder);
      return [
        {
          update: {
            name: `${FIRESTORE_DOC_ROOT}/categories/${op.id}`,
            fields: toFirestoreRestFields(payload),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ];
    }
    case 'cat_update': {
      const payload = sanitizeCategoryPayload(op.category, op.sortOrder);
      delete payload.createdAt;
      const fields = toFirestoreRestFields(payload);
      return [
        {
          update: {
            name: `${FIRESTORE_DOC_ROOT}/categories/${op.id}`,
            fields,
          },
          updateMask: { fieldPaths: Object.keys(fields) },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ];
    }
    case 'cat_sort':
      return [
        {
          update: {
            name: `${FIRESTORE_DOC_ROOT}/categories/${op.id}`,
            fields: { sortOrder: { integerValue: String(clampInt(op.sortOrder, 10000)) } },
          },
          updateMask: { fieldPaths: ['sortOrder'] },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ];
    case 'cat_delete':
      return [{ delete: `${FIRESTORE_DOC_ROOT}/categories/${op.id}` }];

    case 'prod_create': {
      const writes: Record<string, unknown>[] = [];
      if (op.separatedImageWrite) {
        const sw = op.separatedImageWrite;
        const imgPayload = buildProductImageDocPayload(sw.productId, sw.imageBase64);
        writes.push({
          update: {
            name: `${FIRESTORE_DOC_ROOT}/${PRODUCT_IMAGES_COLLECTION}/${ensureValidId(sw.productId, 'prod')}`,
            fields: toFirestoreRestFields(imgPayload),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }
      const payload = sanitizeProductPayload(op.product, op.sortOrder, false, false);
      writes.push({
        update: {
          name: `${FIRESTORE_DOC_ROOT}/products/${op.id}`,
          fields: toFirestoreRestFields(payload),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
      return writes;
    }
    case 'prod_update': {
      const writes: Record<string, unknown>[] = [];
      if (op.separatedImageWrite) {
        const sw = op.separatedImageWrite;
        const imgPayload = buildProductImageDocPayload(sw.productId, sw.imageBase64);
        writes.push({
          update: {
            name: `${FIRESTORE_DOC_ROOT}/${PRODUCT_IMAGES_COLLECTION}/${ensureValidId(sw.productId, 'prod')}`,
            fields: toFirestoreRestFields(imgPayload),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }
      const payload = buildProductUpdatePayload(op);
      const fields = toFirestoreRestFields(payload);
      const maskPaths = new Set<string>(Object.keys(fields));
      for (const [k, v] of Object.entries(payload)) {
        if (k !== 'updatedAt' && v !== undefined && !(k in fields)) {
          maskPaths.add(k); // deleteField() sentinel -> omitted in `fields` but present in `updateMask` clears it
        }
      }
      writes.push({
        update: {
          name: `${FIRESTORE_DOC_ROOT}/products/${op.id}`,
          fields,
        },
        updateMask: { fieldPaths: Array.from(maskPaths) },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
      return writes;
    }
    case 'prod_sort':
      return [
        {
          update: {
            name: `${FIRESTORE_DOC_ROOT}/products/${op.id}`,
            fields: { sortOrder: { integerValue: String(clampInt(op.sortOrder, 100000)) } },
          },
          updateMask: { fieldPaths: ['sortOrder'] },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ];
    case 'prod_delete':
      return [{ delete: `${FIRESTORE_DOC_ROOT}/products/${op.id}` }];

    case 'flyer_create': {
      const payload = sanitizeFlyerPayload(op.flyer, op.sortOrder, false);
      return [
        {
          update: {
            name: `${FIRESTORE_DOC_ROOT}/flyers/${op.id}`,
            fields: toFirestoreRestFields(payload),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ];
    }
    case 'flyer_update': {
      const payload = sanitizeFlyerPayload(op.flyer, op.sortOrder, true);
      if (op.skipImageField) {
        delete payload.imageUrl;
      }
      const fields = toFirestoreRestFields(payload);
      const maskPaths = new Set<string>(Object.keys(fields));
      if (!op.flyer.categoryId) maskPaths.add('categoryId');
      return [
        {
          update: {
            name: `${FIRESTORE_DOC_ROOT}/flyers/${op.id}`,
            fields,
          },
          updateMask: { fieldPaths: Array.from(maskPaths) },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ];
    }
    case 'flyer_sort':
      return [
        {
          update: {
            name: `${FIRESTORE_DOC_ROOT}/flyers/${op.id}`,
            fields: { sortOrder: { integerValue: String(clampInt(op.sortOrder, 10000)) } },
          },
          updateMask: { fieldPaths: ['sortOrder'] },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ];
    case 'flyer_delete':
      return [{ delete: `${FIRESTORE_DOC_ROOT}/flyers/${op.id}` }];
  }
}

function getSyncOpWriteCount(op: SyncOp): number {
  return (op.type === 'prod_create' || op.type === 'prod_update') && op.separatedImageWrite ? 2 : 1;
}

function estimateSyncOpBytes(op: SyncOp): number {
  switch (op.type) {
    case 'settings_set':
      return 2048;
    case 'prod_create':
      return (
        1024 +
        (op.separatedImageWrite ? op.separatedImageWrite.imageBase64.length * 2 + 512 : 0) +
        (op.product.imageUrl?.length || 0) * 2 +
        (op.product.description?.length || 0) * 2
      );
    case 'prod_update':
      return (
        1024 +
        (op.separatedImageWrite ? op.separatedImageWrite.imageBase64.length * 2 + 512 : 0) +
        (op.skipImageField ? 0 : (op.product.imageUrl?.length || 0) * 2) +
        (op.product.description?.length || 0) * 2
      );
    case 'flyer_create':
      return 1024 + (op.flyer.imageUrl?.length || 0) * 2;
    case 'flyer_update':
      return 1024 + (op.skipImageField ? 0 : (op.flyer.imageUrl?.length || 0) * 2);
    case 'cat_create':
    case 'cat_update':
      return 512 + (op.category.name?.length || 0) * 2;
    default:
      return 256;
  }
}

function packSyncOpsIntoBatches(ops: SyncOp[]): SyncOp[][] {
  const batches: SyncOp[][] = [];
  let current: SyncOp[] = [];
  let writeOps = 0;
  let bytes = 0;

  for (const op of ops) {
    const est = estimateSyncOpBytes(op);
    const opWrites = getSyncOpWriteCount(op);
    if (
      current.length > 0 &&
      (writeOps + opWrites > MAX_BATCH_OPS || bytes + est > MAX_BATCH_BYTES)
    ) {
      batches.push(current);
      current = [];
      writeOps = 0;
      bytes = 0;
    }
    current.push(op);
    writeOps += opWrites;
    bytes += est;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

function applySyncOpToWriteBatch(batch: ReturnType<typeof writeBatch>, op: SyncOp): void {
  switch (op.type) {
    case 'settings_set':
      batch.set(doc(db, 'settings', 'store'), sanitizeSettingsPayload(op.settings));
      return;
    case 'cat_create':
      batch.set(doc(db, 'categories', op.id), sanitizeCategoryPayload(op.category, op.sortOrder));
      return;
    case 'cat_update': {
      const payload = sanitizeCategoryPayload(op.category, op.sortOrder);
      delete payload.createdAt;
      batch.update(doc(db, 'categories', op.id), payload);
      return;
    }
    case 'cat_sort':
      batch.update(doc(db, 'categories', op.id), {
        sortOrder: clampInt(op.sortOrder, 10000),
        updatedAt: serverTimestamp(),
      });
      return;
    case 'cat_delete':
      batch.delete(doc(db, 'categories', op.id));
      return;
    case 'prod_create': {
      if (op.separatedImageWrite) {
        const sw = op.separatedImageWrite;
        batch.set(
          doc(db, PRODUCT_IMAGES_COLLECTION, ensureValidId(sw.productId, 'prod')),
          buildProductImageDocPayload(sw.productId, sw.imageBase64)
        );
      }
      batch.set(
        doc(db, 'products', op.id),
        sanitizeProductPayload(op.product, op.sortOrder, false, false)
      );
      return;
    }
    case 'prod_update': {
      if (op.separatedImageWrite) {
        const sw = op.separatedImageWrite;
        batch.set(
          doc(db, PRODUCT_IMAGES_COLLECTION, ensureValidId(sw.productId, 'prod')),
          buildProductImageDocPayload(sw.productId, sw.imageBase64)
        );
      }
      batch.update(doc(db, 'products', op.id), buildProductUpdatePayload(op));
      return;
    }
    case 'prod_sort':
      batch.update(doc(db, 'products', op.id), {
        sortOrder: clampInt(op.sortOrder, 100000),
        updatedAt: serverTimestamp(),
      });
      return;
    case 'prod_delete':
      batch.delete(doc(db, 'products', op.id));
      return;
    case 'flyer_create':
      batch.set(doc(db, 'flyers', op.id), sanitizeFlyerPayload(op.flyer, op.sortOrder, false));
      return;
    case 'flyer_update': {
      const payload = sanitizeFlyerPayload(op.flyer, op.sortOrder, true);
      if (op.skipImageField) {
        delete payload.imageUrl;
      }
      batch.update(doc(db, 'flyers', op.id), payload);
      return;
    }
    case 'flyer_sort':
      batch.update(doc(db, 'flyers', op.id), {
        sortOrder: clampInt(op.sortOrder, 10000),
        updatedAt: serverTimestamp(),
      });
      return;
    case 'flyer_delete':
      batch.delete(doc(db, 'flyers', op.id));
      return;
  }
}

async function restCommitDeltaBatch(ops: SyncOp[]): Promise<void> {
  if (ops.length === 0) return;
  const token = await getOwnerIdTokenOrThrow();
  const writes = ops.flatMap((op) => buildRestWritesForSyncOp(op));
  const res = await withTimeout(
    fetch(`${FIRESTORE_REST_BASE}:commit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ writes }),
    }),
    20_000,
    'rest-delta-commit'
  );
  if (!res.ok) {
    throw parseRestCommitError(res.status, await res.text());
  }
}

function isFatalSyncCode(err: unknown): boolean {
  const { code, detail } = extractFirestoreErrorMeta(err);
  const lower = `${code} ${detail}`.toLowerCase();
  return (
    code === 'resource-exhausted' ||
    code === 'permission-denied' ||
    code === 'unauthenticated' ||
    lower.includes('resource-exhausted') ||
    lower.includes('quota') ||
    lower.includes('permission-denied') ||
    lower.includes('unauthenticated')
  );
}

export interface DeltaSyncExecutionResult {
  actualWrites: number;
  succeededOps: SyncOp[];
  failedOps: SyncOp[];
  errorMessage?: string;
  isQuotaError: boolean;
}

/**
 * Executes ONLY the delta operations in `plan` using byte-capped & count-capped
 * Firestore writeBatches with authenticated REST fallback.
 * Performs ZERO reads just to check for changes.
 * Advances baseline after every committed batch via `onBatchSucceeded`.
 */
export async function executeDeltaSyncPlan(
  plan: DeltaPlan,
  options?: {
    onBatchSucceeded?: (ops: SyncOp[]) => void;
  }
): Promise<DeltaSyncExecutionResult> {
  if (plan.ops.length === 0) {
    return {
      actualWrites: 0,
      succeededOps: [],
      failedOps: [],
      isQuotaError: false,
    };
  }

  return enqueueSerialWrite(async () => {
    const orderedPhases: SyncOp[][] = [
      plan.phases.headers,
      plan.phases.flyers,
      plan.phases.products,
      plan.phases.productDeletes,
      plan.phases.flyerDeletes,
      plan.phases.categoryDeletes,
    ];

    const allBatches: SyncOp[][] = [];
    for (const phaseOps of orderedPhases) {
      if (phaseOps.length > 0) {
        allBatches.push(...packSyncOpsIntoBatches(phaseOps));
      }
    }

    const succeededOps: SyncOp[] = [];
    const failedOps: SyncOp[] = [];
    let firstError: unknown = null;
    let isQuotaError = false;
    let aborted = false;

    for (let i = 0; i < allBatches.length; i += 1) {
      const batchOps = allBatches[i];
      if (aborted) {
        failedOps.push(...batchOps);
        continue;
      }

      try {
        // Validate image payloads before attempting commit so invalid payloads never waste a write
        for (const op of batchOps) {
          if (op.type === 'prod_create' || op.type === 'prod_update') {
            if (op.separatedImageWrite) {
              buildProductImageDocPayload(
                op.separatedImageWrite.productId,
                op.separatedImageWrite.imageBase64
              );
            } else if (!op.skipImageField) {
              assertSafeProductImageUrl(op.product.imageUrl, clampStr(op.product.name, 200, 'منتج'));
            }
          } else if (op.type === 'flyer_create' || (op.type === 'flyer_update' && !op.skipImageField)) {
            assertSafeFlyerImageUrl(op.flyer.imageUrl, clampStr(op.flyer.title, 200, 'صفحة عروض'));
          }
        }

        const batch = writeBatch(db);
        for (const op of batchOps) {
          applySyncOpToWriteBatch(batch, op);
        }
        await withTimeout(batch.commit(), 10_000, `delta-batch-${i + 1}`);
        succeededOps.push(...batchOps);
        options?.onBatchSucceeded?.(batchOps);
      } catch (sdkErr) {
        if (sdkErr instanceof Error && sdkErr.message.startsWith('SYNC_USER_MSG:')) {
          firstError = sdkErr;
          failedOps.push(...batchOps);
          continue;
        }
        if (isFatalSyncCode(sdkErr)) {
          firstError = sdkErr;
          const { code, detail } = extractFirestoreErrorMeta(sdkErr);
          isQuotaError = code === 'resource-exhausted' || detail.toLowerCase().includes('quota');
          failedOps.push(...batchOps);
          aborted = true;
          continue;
        }

        // Primary fallback: authenticated Firestore REST :commit (bypasses WebChannel stalls & supports updateMask)
        try {
          await restCommitDeltaBatch(batchOps);
          succeededOps.push(...batchOps);
          options?.onBatchSucceeded?.(batchOps);
        } catch (restErr) {
          firstError = restErr;
          const { code, detail } = extractFirestoreErrorMeta(restErr);
          if (code === 'resource-exhausted' || detail.toLowerCase().includes('quota')) {
            isQuotaError = true;
            aborted = true;
          } else if (code === 'permission-denied' || code === 'unauthenticated') {
            aborted = true;
          }
          failedOps.push(...batchOps);
        }
      }
    }

    const actualWrites = succeededOps.reduce((sum, op) => sum + getSyncOpWriteCount(op), 0);
    return {
      actualWrites,
      succeededOps,
      failedOps,
      errorMessage: firstError ? formatCloudSyncErrorArabic(firstError) : undefined,
      isQuotaError,
    };
  }, 90_000);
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

// ==================== SEARCH ANALYTICS (NO PII) ====================

function hashQueryKey(normalized: string): string {
  // Deterministic FNV-1a 64-bit hex-ish ID compatible with ^[a-zA-Z0-9_-]+$
  let h1 = 0xdeadbeef ^ normalized.length;
  let h2 = 0x41c6ce57 ^ normalized.length;
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `q_${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}`;
}

const CHANNEL_FIELD_MAP: Record<SearchChannel, 'textCount' | 'voiceCount' | 'imageCount' | 'assistantCount'> = {
  text: 'textCount',
  voice: 'voiceCount',
  image: 'imageCount',
  assistant: 'assistantCount',
};

const ANALYTICS_SESSION_KEY = 'emran_mall_analytics_session_v1';

function hasRecordedAnalyticsKey(key: string): boolean {
  try {
    if (typeof sessionStorage === 'undefined') return false;
    const raw = sessionStorage.getItem(ANALYTICS_SESSION_KEY);
    if (!raw) return false;
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) && arr.includes(key);
  } catch {
    return false;
  }
}

function markRecordedAnalyticsKey(key: string): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const raw = sessionStorage.getItem(ANALYTICS_SESSION_KEY);
    const arr = raw ? (JSON.parse(raw) as string[]) : [];
    const safe = Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : [];
    if (!safe.includes(key)) {
      safe.push(key);
      sessionStorage.setItem(ANALYTICS_SESSION_KEY, JSON.stringify(safe.slice(-120)));
    }
  } catch {
    // ignore storage errors
  }
}

export async function recordSearchChannelUsage(
  dateKey: string,
  channel: SearchChannel
): Promise<void> {
  if (!DATE_KEY_PATTERN.test(dateKey)) return;
  const dedupeKey = `ch:${dateKey}:${channel}`;
  if (hasRecordedAnalyticsKey(dedupeKey)) return;
  markRecordedAnalyticsKey(dedupeKey);

  const field = CHANNEL_FIELD_MAP[channel];
  const ref = doc(db, 'searchStats', dateKey);
  try {
    await updateDoc(ref, {
      [field]: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'not-found') {
      try {
        await setDoc(ref, {
          date: dateKey,
          textCount: channel === 'text' ? 1 : 0,
          voiceCount: channel === 'voice' ? 1 : 0,
          imageCount: channel === 'image' ? 1 : 0,
          assistantCount: channel === 'assistant' ? 1 : 0,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // ignore race/permission errors on best-effort analytics
      }
    }
  }
}

export async function recordSearchQueryStat(
  rawQuery: string,
  normalizedQuery: string,
  hadZeroResults: boolean,
  channel: SearchChannel
): Promise<void> {
  const cleanDisplay = rawQuery.trim().slice(0, 80);
  const cleanNorm = normalizedQuery.trim().slice(0, 80);
  if (cleanDisplay.length < 2 || cleanNorm.length < 2) return;

  const queryId = hashQueryKey(cleanNorm);
  const dedupeKey = `q:${queryId}`;
  if (hasRecordedAnalyticsKey(dedupeKey)) return;
  markRecordedAnalyticsKey(dedupeKey);

  const ref = doc(db, 'searchQueries', queryId);
  try {
    const updatePayload: DocumentData = {
      count: increment(1),
      lastChannel: channel,
      updatedAt: serverTimestamp(),
    };
    if (hadZeroResults) {
      updatePayload.zeroResultCount = increment(1);
    }
    await updateDoc(ref, updatePayload);
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'not-found') {
      try {
        await setDoc(ref, {
          id: queryId,
          query: cleanDisplay,
          count: 1,
          zeroResultCount: hadZeroResults ? 1 : 0,
          lastChannel: channel,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // ignore race/permission errors on best-effort analytics
      }
    }
  }
}

export async function recordProductSearchSelection(product: Product): Promise<void> {
  const id = ensureValidId(product.id, 'prod');
  const dedupeKey = `p:${id}`;
  if (hasRecordedAnalyticsKey(dedupeKey)) return;
  markRecordedAnalyticsKey(dedupeKey);

  const name = clampStr(product.name, 200, 'منتج') || 'منتج';
  const ref = doc(db, 'productSearches', id);
  try {
    await updateDoc(ref, {
      name,
      count: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'not-found') {
      try {
        await setDoc(ref, {
          productId: id,
          name,
          count: 1,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // ignore race/permission errors on best-effort analytics
      }
    }
  }
}

export async function fetchSearchAnalytics(): Promise<{
  dailyStats: DailySearchStats[];
  topQueries: SearchQueryStat[];
  zeroResultQueries: SearchQueryStat[];
  topProducts: ProductSearchStat[];
}> {
  try {
    const [statsSnap, queriesSnap, productsSnap] = await Promise.all([
      getDocs(query(collection(db, 'searchStats'), orderBy('date', 'desc'), limit(30))),
      getDocs(query(collection(db, 'searchQueries'), orderBy('count', 'desc'), limit(60))),
      getDocs(query(collection(db, 'productSearches'), orderBy('count', 'desc'), limit(20))),
    ]);

    const dailyStats: DailySearchStats[] = statsSnap.docs.map((d) => {
      const data = d.data();
      return {
        date: typeof data.date === 'string' ? data.date : d.id,
        textCount: typeof data.textCount === 'number' ? data.textCount : 0,
        voiceCount: typeof data.voiceCount === 'number' ? data.voiceCount : 0,
        imageCount: typeof data.imageCount === 'number' ? data.imageCount : 0,
        assistantCount: typeof data.assistantCount === 'number' ? data.assistantCount : 0,
        updatedAt:
          data.updatedAt && typeof data.updatedAt.toDate === 'function'
            ? data.updatedAt.toDate().toISOString()
            : undefined,
      };
    });

    const allQueries: SearchQueryStat[] = queriesSnap.docs.map((d) => {
      const data = d.data();
      const ch = data.lastChannel;
      const safeChannel: SearchChannel =
        ch === 'voice' || ch === 'image' || ch === 'assistant' ? ch : 'text';
      return {
        id: typeof data.id === 'string' ? data.id : d.id,
        query: typeof data.query === 'string' ? data.query : '',
        count: typeof data.count === 'number' ? data.count : 0,
        zeroResultCount: typeof data.zeroResultCount === 'number' ? data.zeroResultCount : 0,
        lastChannel: safeChannel,
        updatedAt:
          data.updatedAt && typeof data.updatedAt.toDate === 'function'
            ? data.updatedAt.toDate().toISOString()
            : undefined,
      };
    });

    const zeroResultQueries = allQueries
      .filter((q) => q.zeroResultCount > 0)
      .sort((a, b) => b.zeroResultCount - a.zeroResultCount)
      .slice(0, 15);

    const topProducts: ProductSearchStat[] = productsSnap.docs.map((d) => {
      const data = d.data();
      return {
        productId: typeof data.productId === 'string' ? data.productId : d.id,
        name: typeof data.name === 'string' ? data.name : '',
        count: typeof data.count === 'number' ? data.count : 0,
        updatedAt:
          data.updatedAt && typeof data.updatedAt.toDate === 'function'
            ? data.updatedAt.toDate().toISOString()
            : undefined,
      };
    });

    return {
      dailyStats,
      topQueries: allQueries.slice(0, 20),
      zeroResultQueries,
      topProducts,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'searchStats');
  }
}

// ==================== IMMUTABLE CLOUD SECURITY LOGS ====================

export async function logAdminSecurityEventCloud(_params: {
  category: 'auth' | 'admin_action' | 'backup' | 'upload_guard' | 'security';
  action: string;
  severity: 'info' | 'warning' | 'critical';
  actorEmail: string;
  targetId?: string;
  details: string;
}): Promise<void> {
  // Intentionally disabled to conserve Firestore daily Write quota:
  // authoritative admin audit logs are persisted on the backend (.security/security-state.json)
  // and no UI or server endpoint reads Firestore `securityLogs`.
}


