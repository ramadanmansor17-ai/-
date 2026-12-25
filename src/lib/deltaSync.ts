import type { Category, OfferFlyer, Product, StoreSettings } from '../types';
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

const DELTA_STORAGE_KEY = 'emran_mall_delta_sync_v1';
const SAFE_PUBLIC_URL_RE = /^https?:\/\/[^\s<>"']+$/;
const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;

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

export function ensureSyncId(id: string, prefix: string): string {
  if (id && id.length <= 128 && ID_PATTERN.test(id)) return id;
  const cleaned = (id || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  return cleaned || `${prefix}-fallback`;
}

/**
 * Deterministic 64-bit string hash (dual 32-bit FNV-1a + Murmur avalanche).
 * Fast even for ~280 KB compressed base64 image strings so we never need to
 * duplicate full image payloads inside a second localStorage baseline key.
 */
export function hashString64(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`;
}

export function computeCanonicalHash(value: unknown): string {
  return hashString64(stableStringify(value));
}

export function canonicalizeSettingsForHash(settings: StoreSettings): Record<string, unknown> {
  const branches = normalizeBranchList(settings.branches, 20);
  const savedCountLabels = normalizeSavedCountLabels(settings.savedCountLabels, 30);
  const resolvedUrl = clampStr(
    typeof window !== 'undefined'
      ? resolvePublicStoreUrl(settings.publicUrl)
      : settings.publicUrl,
    500,
    ''
  );
  const safePublicUrl = SAFE_PUBLIC_URL_RE.test(resolvedUrl) ? resolvedUrl : '';

  const obj: Record<string, unknown> = {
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
  };
  if (branches.length > 0) obj.branches = branches;
  if (savedCountLabels.length > 0) obj.savedCountLabels = savedCountLabels;
  return obj;
}

export function canonicalizeCategoryForHash(category: Category): Record<string, unknown> {
  return {
    id: ensureSyncId(category.id, 'cat'),
    name: clampStr(category.name, 120, 'قسم') || 'قسم',
    isHidden: Boolean(category.isHidden),
  };
}

export function canonicalizeProductForHash(product: Product): Record<string, unknown> {
  const id = ensureSyncId(product.id, 'prod');
  const categoryId = ensureSyncId(product.categoryId, 'cat');
  const safeName = clampStr(product.name, 200, 'منتج') || 'منتج';
  const hasImageRef = typeof product.imageRef === 'string' && product.imageRef.trim().length > 0;
  const cleanImageHash =
    typeof product.imageHash === 'string' && /^[a-fA-F0-9]{1,64}$/.test(product.imageHash.trim())
      ? product.imageHash.trim()
      : '';
  const trimmedUrl = typeof product.imageUrl === 'string' ? product.imageUrl.trim() : '';
  const isHydratedSeparated =
    hasImageRef &&
    cleanImageHash.length > 0 &&
    (!trimmedUrl || hashImageValue(trimmedUrl) === cleanImageHash);

  const obj: Record<string, unknown> = {
    id,
    imageUrl: isHydratedSeparated ? '' : trimmedUrl,
    name: safeName,
    price: clampNonNegNum(product.price, 0),
    categoryId,
    isActive: Boolean(product.isActive),
    isSpecialOffer: Boolean(product.isSpecialOffer),
    isNew: Boolean(product.isNew),
  };

  if (hasImageRef) {
    obj.imageRef = ensureSyncId(product.imageRef!.trim(), 'prod');
  }
  if (cleanImageHash) {
    obj.imageHash = cleanImageHash;
  }
  if (product.fallbackKind && VALID_FALLBACK_KINDS.has(product.fallbackKind)) {
    obj.fallbackKind = product.fallbackKind;
  }
  if (typeof product.oldPrice === 'number' && Number.isFinite(product.oldPrice) && product.oldPrice >= 0) {
    obj.oldPrice = clampNonNegNum(product.oldPrice, 0);
  }
  if (isValidSellingMethod(product.sellingMethod)) {
    obj.sellingMethod = product.sellingMethod;
  }
  if (
    product.sellingMethod === 'other' &&
    typeof product.customSellingUnit === 'string' &&
    product.customSellingUnit.trim().length > 0
  ) {
    obj.customSellingUnit = clampStr(product.customSellingUnit, 60);
  }
  if (typeof product.hideSellingMethodFromCustomer === 'boolean') {
    obj.hideSellingMethodFromCustomer = product.hideSellingMethodFromCustomer;
  }
  const subKiloGrams =
    product.sellingMethod === 'kg' ? normalizePriceBaseGrams(product.priceBaseGrams) : undefined;
  if (subKiloGrams !== undefined) {
    obj.priceBaseGrams = subKiloGrams;
  }
  const bundleCount =
    !product.sellingMethod || isBundleCountApplicable(product.sellingMethod)
      ? normalizeSellingUnitCount(product.sellingUnitCount)
      : undefined;
  if (bundleCount !== undefined) {
    obj.sellingUnitCount = bundleCount;
  }
  const bundleCountLabel =
    !product.sellingMethod || isBundleCountApplicable(product.sellingMethod)
      ? normalizeSellingUnitCountLabel(product.sellingUnitCountLabel)
      : undefined;
  if (bundleCountLabel !== undefined) {
    obj.sellingUnitCountLabel = bundleCountLabel;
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
      obj[key] = clampStr(val, maxLen);
    }
  }
  if (typeof product.needsDetails === 'boolean') {
    obj.needsDetails = product.needsDetails;
  }
  if (typeof product.hideFromSearch === 'boolean') {
    obj.hideFromSearch = product.hideFromSearch;
  }
  const availableBranches = normalizeBranchList(product.availableBranches, 10);
  if (availableBranches.length > 0) {
    obj.availableBranches = availableBranches;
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
    obj.aliases = aliases;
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
    obj.relatedProductIds = relatedProductIds;
  }
  return obj;
}

export function canonicalizeFlyerForHash(flyer: OfferFlyer): Record<string, unknown> {
  const obj: Record<string, unknown> = {
    id: ensureSyncId(flyer.id, 'flyer'),
    imageUrl: typeof flyer.imageUrl === 'string' ? flyer.imageUrl.trim() : '',
    title: clampStr(flyer.title, 200, 'صفحة عروض') || 'صفحة عروض',
    subtitle: clampStr(flyer.subtitle, 300, ''),
  };
  if (flyer.categoryId && ID_PATTERN.test(flyer.categoryId) && flyer.categoryId.length <= 128) {
    obj.categoryId = flyer.categoryId;
  }
  return obj;
}

export function hashSettings(settings: StoreSettings): string {
  return computeCanonicalHash(canonicalizeSettingsForHash(settings));
}

export function hashCategory(category: Category): string {
  return computeCanonicalHash(canonicalizeCategoryForHash(category));
}

export function hashProduct(product: Product): string {
  return computeCanonicalHash(canonicalizeProductForHash(product));
}

export function hashFlyer(flyer: OfferFlyer): string {
  return computeCanonicalHash(canonicalizeFlyerForHash(flyer));
}

export function hashImageValue(imageUrl: string | undefined | null): string {
  const trimmed = typeof imageUrl === 'string' ? imageUrl.trim() : '';
  return trimmed ? hashString64(trimmed) : '';
}

export function extractProductMetaForBaseline(product: Product): Record<string, unknown> {
  const canonical = canonicalizeProductForHash(product);
  delete canonical.imageUrl;
  return canonical;
}

function diffCanonicalMetaFields(
  prevMeta: Record<string, unknown>,
  nextMeta: Record<string, unknown>
): string[] {
  const keys = new Set([...Object.keys(prevMeta), ...Object.keys(nextMeta)]);
  const changed: string[] = [];
  for (const key of keys) {
    if (key === 'id' || key === 'createdAt') continue;
    if (stableStringify(prevMeta[key]) !== stableStringify(nextMeta[key])) {
      changed.push(key);
    }
  }
  return changed.sort();
}

export interface CloudItemBaseline {
  hash: string;
  sortOrder: number;
  createdAt?: string;
  imageHash?: string;
  /** True when the cloud /products/{id} doc currently stores an empty imageUrl (e.g., separated into /productImages) */
  imageUrlEmpty?: boolean;
  /** Compact canonical metadata snapshot (excludes imageUrl Base64) for true field-level partial updates */
  meta?: Record<string, unknown>;
}

export interface CloudFlyerBaseline {
  hash: string;
  sortOrder: number;
  imageHash?: string;
}

export interface CloudBaseline {
  settingsInitialized: boolean;
  categoriesInitialized: boolean;
  productsInitialized: boolean;
  flyersInitialized: boolean;
  settingsHash: string | null;
  categories: Record<string, CloudItemBaseline>;
  products: Record<string, CloudItemBaseline>;
  flyers: Record<string, CloudFlyerBaseline>;
  updatedAt: string | null;
}

export interface PendingDeletes {
  categories: string[];
  products: string[];
  flyers: string[];
}

export interface LastSyncStats {
  added: number;
  updated: number;
  sortOnly: number;
  deleted: number;
  skipped: number;
  actualWrites: number;
  failedCount: number;
  syncedAt: string;
}

export interface DeltaSyncState {
  baseline: CloudBaseline;
  pendingDeletes: PendingDeletes;
  failedKeys: string[];
  lastSyncStats: LastSyncStats | null;
  lastError: string | null;
}

export function createEmptyBaseline(): CloudBaseline {
  return {
    settingsInitialized: false,
    categoriesInitialized: false,
    productsInitialized: false,
    flyersInitialized: false,
    settingsHash: null,
    categories: {},
    products: {},
    flyers: {},
    updatedAt: null,
  };
}

export function createEmptyPendingDeletes(): PendingDeletes {
  return {
    categories: [],
    products: [],
    flyers: [],
  };
}

export function createInitialDeltaSyncState(): DeltaSyncState {
  return {
    baseline: createEmptyBaseline(),
    pendingDeletes: createEmptyPendingDeletes(),
    failedKeys: [],
    lastSyncStats: null,
    lastError: null,
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function normalizeStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return Array.from(
    new Set(
      v
        .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        .map((x) => x.trim())
    )
  );
}

export function loadDeltaSyncState(): DeltaSyncState {
  try {
    if (typeof localStorage === 'undefined') return createInitialDeltaSyncState();
    const raw = localStorage.getItem(DELTA_STORAGE_KEY);
    if (!raw) return createInitialDeltaSyncState();
    const parsed = JSON.parse(raw) as Partial<DeltaSyncState>;
    const rawBase: Record<string, unknown> = isPlainObject(parsed.baseline) ? parsed.baseline : {};
    const rawDeletes: Record<string, unknown> = isPlainObject(parsed.pendingDeletes) ? parsed.pendingDeletes : {};

    const baseline: CloudBaseline = {
      settingsInitialized: Boolean(rawBase.settingsInitialized),
      categoriesInitialized: Boolean(rawBase.categoriesInitialized),
      productsInitialized: Boolean(rawBase.productsInitialized),
      flyersInitialized: Boolean(rawBase.flyersInitialized),
      settingsHash: typeof rawBase.settingsHash === 'string' ? rawBase.settingsHash : null,
      categories: isPlainObject(rawBase.categories)
        ? (rawBase.categories as Record<string, CloudItemBaseline>)
        : {},
      products: isPlainObject(rawBase.products)
        ? (rawBase.products as Record<string, CloudItemBaseline>)
        : {},
      flyers: isPlainObject(rawBase.flyers)
        ? (rawBase.flyers as Record<string, CloudFlyerBaseline>)
        : {},
      updatedAt: typeof rawBase.updatedAt === 'string' ? rawBase.updatedAt : null,
    };

    const pendingDeletes: PendingDeletes = {
      categories: normalizeStringArray(rawDeletes.categories),
      products: normalizeStringArray(rawDeletes.products),
      flyers: normalizeStringArray(rawDeletes.flyers),
    };

    const lastSyncStats =
      isPlainObject(parsed.lastSyncStats) && typeof parsed.lastSyncStats.syncedAt === 'string'
        ? (parsed.lastSyncStats as unknown as LastSyncStats)
        : null;

    return {
      baseline,
      pendingDeletes,
      failedKeys: normalizeStringArray(parsed.failedKeys),
      lastSyncStats,
      lastError: typeof parsed.lastError === 'string' ? parsed.lastError : null,
    };
  } catch {
    return createInitialDeltaSyncState();
  }
}

export function saveDeltaSyncState(state: DeltaSyncState): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(DELTA_STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function buildBaselineFromSettings(
  prev: CloudBaseline,
  settings: StoreSettings | null
): CloudBaseline {
  return {
    ...prev,
    settingsInitialized: true,
    settingsHash: settings ? hashSettings(settings) : null,
    updatedAt: new Date().toISOString(),
  };
}

export const DEFAULT_SORT_STEP = 100;

export function buildBaselineFromCategories(
  prev: CloudBaseline,
  categories: Category[],
  sortOrders?: number[]
): CloudBaseline {
  const nextMap: Record<string, CloudItemBaseline> = {};
  categories.forEach((cat, idx) => {
    const id = ensureSyncId(cat.id, 'cat');
    const rawSort = sortOrders && typeof sortOrders[idx] === 'number' ? sortOrders[idx] : idx;
    nextMap[id] = {
      hash: hashCategory(cat),
      sortOrder: clampInt(rawSort, 10000),
      createdAt: cat.createdAt ? clampStr(cat.createdAt, 60) : undefined,
    };
  });
  return {
    ...prev,
    categoriesInitialized: true,
    categories: nextMap,
    updatedAt: new Date().toISOString(),
  };
}

export function buildBaselineFromProducts(
  prev: CloudBaseline,
  products: Product[],
  sortOrders?: number[]
): CloudBaseline {
  const nextMap: Record<string, CloudItemBaseline> = {};
  products.forEach((prod, idx) => {
    const id = ensureSyncId(prod.id, 'prod');
    const rawSort = sortOrders && typeof sortOrders[idx] === 'number' ? sortOrders[idx] : idx;
    const trimmedUrl = typeof prod.imageUrl === 'string' ? prod.imageUrl.trim() : '';
    const hasDeclaredHash =
      typeof prod.imageHash === 'string' && /^[a-fA-F0-9]{1,64}$/.test(prod.imageHash.trim());
    nextMap[id] = {
      hash: hashProduct(prod),
      sortOrder: clampInt(rawSort, 100000),
      createdAt: prod.createdAt ? clampStr(prod.createdAt, 60) : undefined,
      imageHash: hasDeclaredHash ? prod.imageHash!.trim() : hashImageValue(trimmedUrl),
      imageUrlEmpty: !trimmedUrl,
      meta: extractProductMetaForBaseline(prod),
    };
  });
  return {
    ...prev,
    productsInitialized: true,
    products: nextMap,
    updatedAt: new Date().toISOString(),
  };
}

export function buildBaselineFromFlyers(
  prev: CloudBaseline,
  flyers: OfferFlyer[],
  sortOrders?: number[]
): CloudBaseline {
  const nextMap: Record<string, CloudFlyerBaseline> = {};
  flyers.forEach((flyer, idx) => {
    const id = ensureSyncId(flyer.id, 'flyer');
    const rawSort = sortOrders && typeof sortOrders[idx] === 'number' ? sortOrders[idx] : idx;
    nextMap[id] = {
      hash: hashFlyer(flyer),
      sortOrder: clampInt(rawSort, 10000),
      imageHash: hashImageValue(flyer.imageUrl),
    };
  });
  return {
    ...prev,
    flyersInitialized: true,
    flyers: nextMap,
    updatedAt: new Date().toISOString(),
  };
}

function countSortChanges(
  ids: string[],
  assigned: number[],
  baselineMap: Record<string, { sortOrder: number }>
): number {
  let diff = 0;
  for (let i = 0; i < ids.length; i += 1) {
    const base = baselineMap[ids[i]];
    if (!base || base.sortOrder !== assigned[i]) diff += 1;
  }
  return diff;
}

function spaceFreshList(count: number, maxSortOrder: number): number[] {
  if (count === 0) return [];
  const step = Math.max(
    1,
    Math.min(DEFAULT_SORT_STEP, Math.floor(maxSortOrder / (count + 1)))
  );
  const result = new Array<number>(count);
  for (let i = 0; i < count; i += 1) {
    const val = (i + 1) * step;
    result[i] = val <= maxSortOrder ? val : Math.min(maxSortOrder, i);
  }
  // Guarantee strictly increasing if near ceiling
  if (result[count - 1] > maxSortOrder || (count > 1 && result[count - 1] <= result[count - 2])) {
    for (let i = 0; i < count; i += 1) {
      result[i] = Math.min(maxSortOrder, i);
    }
  }
  return result;
}

function allocateWindow(
  out: number[],
  startIdx: number,
  endIdx: number,
  lowerBound: number,
  upperBound: number,
  maxSortOrder: number
): void {
  const k = endIdx - startIdx + 1;
  if (k <= 0) return;

  const isStartEdge = lowerBound < 0;
  const isEndEdge = upperBound > maxSortOrder;
  const minVal = isStartEdge ? 0 : lowerBound + 1;
  const maxVal = isEndEdge ? maxSortOrder : upperBound - 1;
  const available = maxVal - minVal + 1;

  if (isStartEdge && isEndEdge) {
    const fresh = spaceFreshList(k, maxSortOrder);
    for (let j = 0; j < k; j += 1) out[startIdx + j] = fresh[j];
    return;
  }

  if (isStartEdge) {
    // Place near upperBound using midpoint halving for k=1 so repeated top-inserts stay 1 write each.
    if (k === 1) {
      out[startIdx] = Math.max(0, Math.floor(upperBound / 2));
      return;
    }
    if (upperBound >= (k + 1) * DEFAULT_SORT_STEP) {
      for (let j = 0; j < k; j += 1) {
        out[startIdx + j] = upperBound - (k - j) * DEFAULT_SORT_STEP;
      }
      return;
    }
    for (let j = 0; j < k; j += 1) {
      out[startIdx + j] = Math.floor(((j + 1) * upperBound) / (k + 1));
    }
    return;
  }

  if (isEndEdge) {
    if (maxSortOrder - lowerBound >= k * DEFAULT_SORT_STEP) {
      for (let j = 0; j < k; j += 1) {
        out[startIdx + j] = lowerBound + (j + 1) * DEFAULT_SORT_STEP;
      }
      return;
    }
    const span = maxSortOrder - lowerBound;
    for (let j = 0; j < k; j += 1) {
      out[startIdx + j] = lowerBound + Math.floor(((j + 1) * (span + 1)) / (k + 1));
    }
    // Enforce strict monotonicity and ceiling safety
    for (let j = 0; j < k; j += 1) {
      const floor = j === 0 ? lowerBound + 1 : out[startIdx + j - 1] + 1;
      const ceil = maxSortOrder - (k - 1 - j);
      out[startIdx + j] = Math.max(floor, Math.min(ceil, out[startIdx + j]));
    }
    return;
  }

  // Interior gap strictly inside (lowerBound, upperBound)
  if (available >= k) {
    const gap = upperBound - lowerBound;
    for (let j = 0; j < k; j += 1) {
      out[startIdx + j] = lowerBound + Math.floor(((j + 1) * gap) / (k + 1));
    }
    for (let j = 0; j < k; j += 1) {
      const floor = j === 0 ? lowerBound + 1 : out[startIdx + j - 1] + 1;
      const ceil = upperBound - 1 - (k - 1 - j);
      out[startIdx + j] = Math.max(floor, Math.min(ceil, out[startIdx + j]));
    }
  }
}

/**
 * Computes strictly increasing integer sortOrders in [0, maxSortOrder] while changing
 * the minimum possible number of documents relative to baselineMap.
 * - Unchanged order (sparse or dense): 0 writes.
 * - Single move or top/middle/bottom insert in a sparse list: 1 write.
 * - Adjacent swap in a legacy dense list: 2 writes.
 */
export function allocateMinimalSortOrders(
  ids: string[],
  baselineMap: Record<string, { sortOrder: number }>,
  maxSortOrder: number
): number[] {
  const n = ids.length;
  if (n === 0) return [];

  // Build list of anchored items (existing in baselineMap with valid integer sortOrders)
  const existingSort: Array<number | null> = ids.map((id) => {
    const base = baselineMap[id];
    if (!base || typeof base.sortOrder !== 'number' || !Number.isFinite(base.sortOrder)) {
      return null;
    }
    return clampInt(base.sortOrder, maxSortOrder);
  });

  // Fast path 1: all items exist and are already strictly increasing -> 0 writes!
  let allAnchored = true;
  let strictlyIncreasing = true;
  for (let i = 0; i < n; i += 1) {
    const s = existingSort[i];
    if (s === null) {
      allAnchored = false;
      strictlyIncreasing = false;
    } else if (i > 0) {
      const prev = existingSort[i - 1];
      if (prev === null || s <= prev) strictlyIncreasing = false;
    }
  }
  if (allAnchored && strictlyIncreasing) {
    return existingSort as number[];
  }

  // Compute Longest Strictly Increasing Subsequence (LIS) over anchored items
  const anchoredIndices: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (existingSort[i] !== null) anchoredIndices.push(i);
  }

  if (anchoredIndices.length === 0) {
    return spaceFreshList(n, maxSortOrder);
  }

  // Patience sorting O(m log m) for strictly increasing sortOrder values
  const tailsIdx: number[] = []; // positions in anchoredIndices
  const prevLink = new Array<number>(anchoredIndices.length).fill(-1);

  for (let a = 0; a < anchoredIndices.length; a += 1) {
    const val = existingSort[anchoredIndices[a]] as number;
    let lo = 0;
    let hi = tailsIdx.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const midVal = existingSort[anchoredIndices[tailsIdx[mid]]] as number;
      if (midVal < val) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prevLink[a] = tailsIdx[lo - 1];
    tailsIdx[lo] = a;
  }

  const isAnchor = new Array<boolean>(n).fill(false);
  let cur = tailsIdx[tailsIdx.length - 1];
  while (cur !== -1) {
    isAnchor[anchoredIndices[cur]] = true;
    cur = prevLink[cur];
  }

  // Start output with anchor sortOrders; resolve any non-anchor runs with minimal outward expansion
  const out = new Array<number>(n).fill(0);
  const anchorPositions: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (isAnchor[i]) {
      out[i] = existingSort[i] as number;
      anchorPositions.push(i);
    }
  }

  const activeAnchors = new Set<number>(anchorPositions);

  // Repeatedly find contiguous non-anchor runs and expand outward only when no integer gap fits
  let i = 0;
  while (i < n) {
    if (activeAnchors.has(i)) {
      i += 1;
      continue;
    }
    let start = i;
    let end = i;
    while (end + 1 < n && !activeAnchors.has(end + 1)) end += 1;

    // Expand window left/right only as little as needed until strictly increasing integers fit
    while (true) {
      const leftAnchorIdx = start - 1;
      const rightAnchorIdx = end + 1;
      const lowerBound = leftAnchorIdx >= 0 ? out[leftAnchorIdx] : -1;
      const upperBound = rightAnchorIdx < n ? out[rightAnchorIdx] : maxSortOrder + 1;
      const minVal = lowerBound < 0 ? 0 : lowerBound + 1;
      const maxVal = upperBound > maxSortOrder ? maxSortOrder : upperBound - 1;
      const k = end - start + 1;

      if (maxVal - minVal + 1 >= k) {
        allocateWindow(out, start, end, lowerBound, upperBound, maxSortOrder);
        break;
      }

      // Need more room: expand whichever side is still available and keeps fewer anchors touched
      const canExpandLeft = leftAnchorIdx >= 0;
      const canExpandRight = rightAnchorIdx < n;
      if (!canExpandLeft && !canExpandRight) {
        // Extreme fallback: list length exceeds maxSortOrder (impossible under Firestore rules)
        for (let j = 0; j < n; j += 1) out[j] = clampInt(j, maxSortOrder);
        return out;
      }

      if (canExpandLeft && canExpandRight) {
        // Prefer expanding right when near floor (0) or left when near ceiling
        const leftGap =
          leftAnchorIdx >= 1 ? out[leftAnchorIdx] - out[leftAnchorIdx - 1] : out[leftAnchorIdx] + 1;
        const rightGap =
          rightAnchorIdx + 1 < n
            ? out[rightAnchorIdx + 1] - out[rightAnchorIdx]
            : maxSortOrder + 1 - out[rightAnchorIdx];
        if (rightGap >= leftGap) {
          activeAnchors.delete(rightAnchorIdx);
          end = rightAnchorIdx;
        } else {
          activeAnchors.delete(leftAnchorIdx);
          start = leftAnchorIdx;
        }
      } else if (canExpandRight) {
        activeAnchors.delete(rightAnchorIdx);
        end = rightAnchorIdx;
      } else {
        activeAnchors.delete(leftAnchorIdx);
        start = leftAnchorIdx;
      }
    }

    i = end + 1;
  }

  // Optimal 2-element swap fallback for legacy dense lists (e.g., swapping #0 and #1 gives 2 writes instead of re-spacing)
  if (allAnchored) {
    const vals = existingSort as number[];
    const uniqueCount = new Set(vals).size;
    if (uniqueCount === n) {
      const sorted = [...vals].sort((a, b) => a - b);
      const diffIndices: number[] = [];
      for (let idx = 0; idx < n; idx += 1) {
        if (vals[idx] !== sorted[idx]) diffIndices.push(idx);
        if (diffIndices.length > 2) break;
      }
      if (diffIndices.length === 2) {
        const lisChanges = countSortChanges(ids, out, baselineMap);
        if (lisChanges > 2) {
          return sorted;
        }
      }
    }
  }

  return out;
}

export function recordPendingDeletes(
  prev: PendingDeletes,
  kind: 'categories' | 'products' | 'flyers',
  ids: string[]
): PendingDeletes {
  if (ids.length === 0) return prev;
  const cleaned = ids.map((id) =>
    ensureSyncId(id, kind === 'categories' ? 'cat' : kind === 'products' ? 'prod' : 'flyer')
  );
  const nextSet = new Set([...prev[kind], ...cleaned]);
  return {
    ...prev,
    [kind]: Array.from(nextSet),
  };
}

export function removePendingDeletes(
  prev: PendingDeletes,
  kind: 'categories' | 'products' | 'flyers',
  ids: string[]
): PendingDeletes {
  if (ids.length === 0 || prev[kind].length === 0) return prev;
  const drop = new Set(
    ids.map((id) =>
      ensureSyncId(id, kind === 'categories' ? 'cat' : kind === 'products' ? 'prod' : 'flyer')
    )
  );
  const next = prev[kind].filter((id) => !drop.has(id));
  if (next.length === prev[kind].length) return prev;
  return {
    ...prev,
    [kind]: next,
  };
}

export interface SeparatedImageWrite {
  productId: string;
  imageBase64: string;
  imageHash: string;
}

export type SyncOp =
  | {
      key: 'settings:store';
      type: 'settings_set';
      hash: string;
      settings: StoreSettings;
    }
  | {
      key: string;
      type: 'cat_create' | 'cat_update';
      id: string;
      hash: string;
      sortOrder: number;
      createdAt?: string;
      category: Category;
    }
  | {
      key: string;
      type: 'cat_sort';
      id: string;
      hash: string;
      sortOrder: number;
    }
  | {
      key: string;
      type: 'cat_delete';
      id: string;
    }
  | {
      key: string;
      type: 'prod_create' | 'prod_update';
      id: string;
      hash: string;
      sortOrder: number;
      createdAt?: string;
      product: Product;
      /** When true on prod_update, imageUrl is strictly omitted from the Firestore patch */
      skipImageField?: boolean;
      /** Exact list of changed field keys for true partial updates on prod_update */
      changedFields?: string[];
      /** Optional write to /productImages/{productId} when a separated product's image is created/updated */
      separatedImageWrite?: SeparatedImageWrite;
    }
  | {
      key: string;
      type: 'prod_sort';
      id: string;
      hash: string;
      sortOrder: number;
    }
  | {
      key: string;
      type: 'prod_delete';
      id: string;
    }
  | {
      key: string;
      type: 'flyer_create' | 'flyer_update';
      id: string;
      hash: string;
      sortOrder: number;
      flyer: OfferFlyer;
      skipImageField?: boolean;
    }
  | {
      key: string;
      type: 'flyer_sort';
      id: string;
      hash: string;
      sortOrder: number;
    }
  | {
      key: string;
      type: 'flyer_delete';
      id: string;
    };

export interface DeltaPlanCounts {
  added: number;
  updated: number;
  sortOnly: number;
  deleted: number;
  skipped: number;
  totalWrites: number;
}

export interface DeltaPlan {
  ops: SyncOp[];
  counts: DeltaPlanCounts;
  /** Strictly ordered phases to satisfy Firestore existence rules */
  phases: {
    headers: SyncOp[];
    flyers: SyncOp[];
    products: SyncOp[];
    productDeletes: SyncOp[];
    flyerDeletes: SyncOp[];
    categoryDeletes: SyncOp[];
  };
}

export function computeDeltaPlan(params: {
  baseline: CloudBaseline;
  settings: StoreSettings;
  categories: Category[];
  products: Product[];
  flyers: OfferFlyer[];
  pendingDeletes?: PendingDeletes;
  retryOnlyKeys?: string[] | null;
}): DeltaPlan {
  const {
    baseline,
    settings,
    categories,
    products,
    flyers,
    pendingDeletes = createEmptyPendingDeletes(),
    retryOnlyKeys = null,
  } = params;

  const filterKeys =
    retryOnlyKeys && retryOnlyKeys.length > 0 ? new Set(retryOnlyKeys) : null;

  const headers: SyncOp[] = [];
  const flyerWrites: SyncOp[] = [];
  const productWrites: SyncOp[] = [];
  const productDeletes: SyncOp[] = [];
  const flyerDeletes: SyncOp[] = [];
  const categoryDeletes: SyncOp[] = [];

  const counts: DeltaPlanCounts = {
    added: 0,
    updated: 0,
    sortOnly: 0,
    deleted: 0,
    skipped: 0,
    totalWrites: 0,
  };

  // 1. Settings
  const settingsHash = hashSettings(settings);
  const settingsOp: SyncOp = {
    key: 'settings:store',
    type: 'settings_set',
    hash: settingsHash,
    settings,
  };
  if (baseline.settingsInitialized && baseline.settingsHash === settingsHash) {
    counts.skipped += 1;
  } else if (!filterKeys || filterKeys.has(settingsOp.key)) {
    headers.push(settingsOp);
    if (baseline.settingsInitialized && baseline.settingsHash !== null) {
      counts.updated += 1;
    } else {
      counts.added += 1;
    }
  } else {
    counts.skipped += 1;
  }

  // 2. Categories (minimal sparse sortOrder allocation)
  const catIds = categories.map((cat) => ensureSyncId(cat.id, 'cat'));
  const catSortOrders = allocateMinimalSortOrders(catIds, baseline.categories, 10000);
  const activeCatIds = new Set<string>();
  categories.forEach((cat, idx) => {
    const id = catIds[idx];
    activeCatIds.add(id);
    const sortOrder = catSortOrders[idx];
    const h = hashCategory(cat);
    const base = baseline.categories[id];
    const key = `categories:${id}`;

    if (!base) {
      if (filterKeys && !filterKeys.has(key)) {
        counts.skipped += 1;
        return;
      }
      headers.push({
        key,
        type: 'cat_create',
        id,
        hash: h,
        sortOrder,
        createdAt: cat.createdAt,
        category: cat,
      });
      counts.added += 1;
    } else if (base.hash !== h) {
      if (filterKeys && !filterKeys.has(key)) {
        counts.skipped += 1;
        return;
      }
      headers.push({
        key,
        type: 'cat_update',
        id,
        hash: h,
        sortOrder,
        createdAt: base.createdAt ?? cat.createdAt,
        category: base.createdAt ? { ...cat, createdAt: base.createdAt } : cat,
      });
      counts.updated += 1;
    } else if (base.sortOrder !== sortOrder) {
      if (filterKeys && !filterKeys.has(key)) {
        counts.skipped += 1;
        return;
      }
      headers.push({
        key,
        type: 'cat_sort',
        id,
        hash: h,
        sortOrder,
      });
      counts.sortOnly += 1;
    } else {
      counts.skipped += 1;
    }
  });

  // 3. Flyers (minimal sparse sortOrder allocation)
  const flyerIds = flyers.map((flyer) => ensureSyncId(flyer.id, 'flyer'));
  const flyerSortOrders = allocateMinimalSortOrders(flyerIds, baseline.flyers, 10000);
  const activeFlyerIds = new Set<string>();
  flyers.forEach((flyer, idx) => {
    const id = flyerIds[idx];
    activeFlyerIds.add(id);
    const sortOrder = flyerSortOrders[idx];
    const h = hashFlyer(flyer);
    const base = baseline.flyers[id];
    const key = `flyers:${id}`;

    if (!base) {
      if (filterKeys && !filterKeys.has(key)) {
        counts.skipped += 1;
        return;
      }
      flyerWrites.push({
        key,
        type: 'flyer_create',
        id,
        hash: h,
        sortOrder,
        flyer,
      });
      counts.added += 1;
    } else if (base.hash !== h) {
      if (filterKeys && !filterKeys.has(key)) {
        counts.skipped += 1;
        return;
      }
      const imgHash = hashImageValue(flyer.imageUrl);
      const imageUnchanged = Boolean(base.imageHash && base.imageHash === imgHash);
      flyerWrites.push({
        key,
        type: 'flyer_update',
        id,
        hash: h,
        sortOrder,
        flyer,
        skipImageField: imageUnchanged,
      });
      counts.updated += 1;
    } else if (base.sortOrder !== sortOrder) {
      if (filterKeys && !filterKeys.has(key)) {
        counts.skipped += 1;
        return;
      }
      flyerWrites.push({
        key,
        type: 'flyer_sort',
        id,
        hash: h,
        sortOrder,
      });
      counts.sortOnly += 1;
    } else {
      counts.skipped += 1;
    }
  });

  // 4. Products (ensure categoryId maps to an existing local category if any exist)
  const firstCategoryId =
    categories.length > 0 ? ensureSyncId(categories[0].id, 'cat') : '';
  const prodIds = products.map((prod) => ensureSyncId(prod.id, 'prod'));
  const prodSortOrders = allocateMinimalSortOrders(prodIds, baseline.products, 100000);
  const activeProdIds = new Set<string>();
  products.forEach((prod, idx) => {
    const id = prodIds[idx];
    activeProdIds.add(id);
    const rawCatId = ensureSyncId(prod.categoryId, 'cat');
    const safeCatId = activeCatIds.has(rawCatId) ? rawCatId : firstCategoryId || rawCatId;
    const normalizedProd =
      safeCatId === prod.categoryId ? prod : { ...prod, categoryId: safeCatId };
    const sortOrder = prodSortOrders[idx];
    const h = hashProduct(normalizedProd);
    const base = baseline.products[id];
    const key = `products:${id}`;

    const hasImageRef =
      typeof normalizedProd.imageRef === 'string' && normalizedProd.imageRef.trim().length > 0;
    const cleanImageRef = hasImageRef ? ensureSyncId(normalizedProd.imageRef!.trim(), 'prod') : '';
    const trimmedImg = typeof normalizedProd.imageUrl === 'string' ? normalizedProd.imageUrl.trim() : '';
    const isBase64Img = trimmedImg.startsWith('data:image/');
    const imgHash = hashImageValue(trimmedImg);
    const declaredHash =
      typeof normalizedProd.imageHash === 'string' &&
      /^[a-fA-F0-9]{1,64}$/.test(normalizedProd.imageHash.trim())
        ? normalizedProd.imageHash.trim()
        : '';

    if (!base) {
      if (filterKeys && !filterKeys.has(key)) {
        counts.skipped += 1;
        return;
      }
      if (hasImageRef && isBase64Img) {
        const separatedProd: Product = {
          ...normalizedProd,
          imageRef: cleanImageRef,
          imageHash: imgHash,
          imageUrl: '',
        };
        productWrites.push({
          key,
          type: 'prod_create',
          id,
          hash: hashProduct(separatedProd),
          sortOrder,
          createdAt: separatedProd.createdAt,
          product: separatedProd,
          skipImageField: false,
          separatedImageWrite: {
            productId: cleanImageRef,
            imageBase64: trimmedImg,
            imageHash: imgHash,
          },
        });
      } else {
        productWrites.push({
          key,
          type: 'prod_create',
          id,
          hash: h,
          sortOrder,
          createdAt: normalizedProd.createdAt,
          product: normalizedProd,
        });
      }
      counts.added += 1;
    } else if (base.hash !== h) {
      if (filterKeys && !filterKeys.has(key)) {
        counts.skipped += 1;
        return;
      }

      const isSeparatedUnchanged =
        hasImageRef &&
        declaredHash.length > 0 &&
        (!trimmedImg || imgHash === declaredHash) &&
        (!base.imageHash || base.imageHash === declaredHash);

      const isSeparatedNewImage =
        hasImageRef &&
        isBase64Img &&
        !isSeparatedUnchanged &&
        imgHash !== base.imageHash;

      let effectiveProduct: Product = base.createdAt
        ? { ...normalizedProd, createdAt: base.createdAt }
        : normalizedProd;
      let separatedImageWrite: SeparatedImageWrite | undefined;
      let skipImageField = false;

      if (isSeparatedUnchanged) {
        effectiveProduct = { ...effectiveProduct, imageRef: cleanImageRef, imageUrl: '' };
        skipImageField = true;
      } else if (isSeparatedNewImage) {
        effectiveProduct = {
          ...effectiveProduct,
          imageRef: cleanImageRef,
          imageHash: imgHash,
          imageUrl: '',
        };
        separatedImageWrite = {
          productId: cleanImageRef,
          imageBase64: trimmedImg,
          imageHash: imgHash,
        };
        // Only write imageUrl: '' if cloud previously held a non-empty inline URL
        skipImageField = base.imageUrlEmpty === true;
      } else {
        const legacyImageUnchanged = Boolean(base.imageHash && base.imageHash === imgHash);
        skipImageField = legacyImageUnchanged;
      }

      const effectiveHash = isSeparatedNewImage ? hashProduct(effectiveProduct) : h;
      let changedFields: string[] | undefined;
      if (base.meta) {
        const nextMeta = extractProductMetaForBaseline(effectiveProduct);
        const diffSet = new Set(diffCanonicalMetaFields(base.meta, nextMeta));
        if (!skipImageField) diffSet.add('imageUrl');
        if (base.sortOrder !== sortOrder) diffSet.add('sortOrder');
        changedFields = Array.from(diffSet).sort();
      }

      productWrites.push({
        key,
        type: 'prod_update',
        id,
        hash: effectiveHash,
        sortOrder,
        createdAt: base.createdAt ?? normalizedProd.createdAt,
        product: effectiveProduct,
        skipImageField,
        changedFields,
        separatedImageWrite,
      });
      counts.updated += 1;
    } else if (base.sortOrder !== sortOrder) {
      if (filterKeys && !filterKeys.has(key)) {
        counts.skipped += 1;
        return;
      }
      productWrites.push({
        key,
        type: 'prod_sort',
        id,
        hash: h,
        sortOrder,
      });
      counts.sortOnly += 1;
    } else {
      counts.skipped += 1;
    }
  });

  // 5. Deletes (only send delete once per deleted ID that actually exists in cloud baseline,
  //    or explicit pendingDeletes if that collection's baseline hasn't been initialized yet).
  const candidateProdDeletes = new Set<string>();
  if (baseline.productsInitialized) {
    Object.keys(baseline.products).forEach((id) => {
      if (!activeProdIds.has(id)) candidateProdDeletes.add(id);
    });
  } else {
    pendingDeletes.products.forEach((id) => {
      const safe = ensureSyncId(id, 'prod');
      if (!activeProdIds.has(safe)) candidateProdDeletes.add(safe);
    });
  }
  candidateProdDeletes.forEach((id) => {
    const key = `products:${id}`;
    if (filterKeys && !filterKeys.has(key)) return;
    productDeletes.push({
      key,
      type: 'prod_delete',
      id,
    });
    counts.deleted += 1;
  });

  const candidateFlyerDeletes = new Set<string>();
  if (baseline.flyersInitialized) {
    Object.keys(baseline.flyers).forEach((id) => {
      if (!activeFlyerIds.has(id)) candidateFlyerDeletes.add(id);
    });
  } else {
    pendingDeletes.flyers.forEach((id) => {
      const safe = ensureSyncId(id, 'flyer');
      if (!activeFlyerIds.has(safe)) candidateFlyerDeletes.add(safe);
    });
  }
  candidateFlyerDeletes.forEach((id) => {
    const key = `flyers:${id}`;
    if (filterKeys && !filterKeys.has(key)) return;
    flyerDeletes.push({
      key,
      type: 'flyer_delete',
      id,
    });
    counts.deleted += 1;
  });

  const candidateCatDeletes = new Set<string>();
  if (baseline.categoriesInitialized) {
    Object.keys(baseline.categories).forEach((id) => {
      if (!activeCatIds.has(id)) candidateCatDeletes.add(id);
    });
  } else {
    pendingDeletes.categories.forEach((id) => {
      const safe = ensureSyncId(id, 'cat');
      if (!activeCatIds.has(safe)) candidateCatDeletes.add(safe);
    });
  }
  candidateCatDeletes.forEach((id) => {
    const key = `categories:${id}`;
    if (filterKeys && !filterKeys.has(key)) return;
    categoryDeletes.push({ key, type: 'cat_delete', id });
    counts.deleted += 1;
  });

  const ops: SyncOp[] = [
    ...headers,
    ...flyerWrites,
    ...productWrites,
    ...productDeletes,
    ...flyerDeletes,
    ...categoryDeletes,
  ];
  counts.totalWrites = ops.length;

  return {
    ops,
    counts,
    phases: {
      headers,
      flyers: flyerWrites,
      products: productWrites,
      productDeletes,
      flyerDeletes,
      categoryDeletes,
    },
  };
}

/**
 * Advances the local cloud baseline and prunes pending deletes strictly for the
 * operations that actually succeeded, so partial failures never re-send committed ops.
 */
export function applySucceededOpsToState(
  prev: DeltaSyncState,
  succeededOps: SyncOp[]
): DeltaSyncState {
  if (succeededOps.length === 0) return prev;

  const nextBaseline: CloudBaseline = {
    ...prev.baseline,
    categories: { ...prev.baseline.categories },
    products: { ...prev.baseline.products },
    flyers: { ...prev.baseline.flyers },
    updatedAt: new Date().toISOString(),
  };

  const succeededKeys = new Set<string>();
  const deletedCats: string[] = [];
  const deletedProds: string[] = [];
  const deletedFlyers: string[] = [];

  for (const op of succeededOps) {
    succeededKeys.add(op.key);
    switch (op.type) {
      case 'settings_set':
        nextBaseline.settingsInitialized = true;
        nextBaseline.settingsHash = op.hash;
        break;
      case 'cat_create':
      case 'cat_update':
        nextBaseline.categories[op.id] = {
          hash: op.hash,
          sortOrder: op.sortOrder,
          createdAt: op.createdAt ?? nextBaseline.categories[op.id]?.createdAt,
        };
        break;
      case 'cat_sort':
        if (nextBaseline.categories[op.id]) {
          nextBaseline.categories[op.id] = {
            ...nextBaseline.categories[op.id],
            hash: op.hash,
            sortOrder: op.sortOrder,
          };
        }
        break;
      case 'cat_delete':
        delete nextBaseline.categories[op.id];
        deletedCats.push(op.id);
        break;
      case 'prod_create':
      case 'prod_update': {
        const trimmedUrl =
          typeof op.product.imageUrl === 'string' ? op.product.imageUrl.trim() : '';
        const hasDeclaredHash =
          typeof op.product.imageHash === 'string' &&
          /^[a-fA-F0-9]{1,64}$/.test(op.product.imageHash.trim());
        nextBaseline.products[op.id] = {
          hash: op.hash,
          sortOrder: op.sortOrder,
          createdAt: op.createdAt ?? nextBaseline.products[op.id]?.createdAt,
          imageHash: hasDeclaredHash
            ? op.product.imageHash!.trim()
            : op.skipImageField
              ? nextBaseline.products[op.id]?.imageHash ?? hashImageValue(trimmedUrl)
              : hashImageValue(trimmedUrl),
          imageUrlEmpty: op.skipImageField
            ? nextBaseline.products[op.id]?.imageUrlEmpty ?? !trimmedUrl
            : !trimmedUrl,
          meta: extractProductMetaForBaseline(op.product),
        };
        break;
      }
      case 'prod_sort':
        if (nextBaseline.products[op.id]) {
          nextBaseline.products[op.id] = {
            ...nextBaseline.products[op.id],
            hash: op.hash,
            sortOrder: op.sortOrder,
          };
        }
        break;
      case 'prod_delete':
        delete nextBaseline.products[op.id];
        deletedProds.push(op.id);
        break;
      case 'flyer_create':
      case 'flyer_update':
        nextBaseline.flyers[op.id] = {
          hash: op.hash,
          sortOrder: op.sortOrder,
          imageHash: op.skipImageField
            ? nextBaseline.flyers[op.id]?.imageHash ?? hashImageValue(op.flyer.imageUrl)
            : hashImageValue(op.flyer.imageUrl),
        };
        break;
      case 'flyer_sort':
        if (nextBaseline.flyers[op.id]) {
          nextBaseline.flyers[op.id] = {
            ...nextBaseline.flyers[op.id],
            hash: op.hash,
            sortOrder: op.sortOrder,
          };
        }
        break;
      case 'flyer_delete':
        delete nextBaseline.flyers[op.id];
        deletedFlyers.push(op.id);
        break;
    }
  }

  let nextDeletes = prev.pendingDeletes;
  if (deletedCats.length > 0) nextDeletes = removePendingDeletes(nextDeletes, 'categories', deletedCats);
  if (deletedProds.length > 0) nextDeletes = removePendingDeletes(nextDeletes, 'products', deletedProds);
  if (deletedFlyers.length > 0) nextDeletes = removePendingDeletes(nextDeletes, 'flyers', deletedFlyers);

  return {
    ...prev,
    baseline: nextBaseline,
    pendingDeletes: nextDeletes,
    failedKeys: prev.failedKeys.filter((k) => !succeededKeys.has(k)),
  };
}
