import type { Category, OfferFlyer, Product, StoreSettings } from '../types';

const IDB_NAME = 'emran_mall_local_v1';
const IDB_VERSION = 3;

const STORE_CATALOG = 'catalog';
const STORE_PRODUCT_IMAGE_CACHE = 'productImageCache';

export interface CachedProductImageEntry {
  productId: string;
  imageHash: string;
  imageBase64: string;
  cachedAt: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function isIndexedDbSupported(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openLocalDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbSupported()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CATALOG)) {
          db.createObjectStore(STORE_CATALOG);
        }
        if (!db.objectStoreNames.contains(STORE_PRODUCT_IMAGE_CACHE)) {
          db.createObjectStore(STORE_PRODUCT_IMAGE_CACHE, { keyPath: 'productId' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => {
        resolve(null);
      };
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

async function idbGet<T>(storeName: string, key: IDBValidKey): Promise<T | null> {
  const db = await openLocalDb();
  if (!db) return null;
  return new Promise<T | null>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut<T>(storeName: string, value: T, key?: IDBValidKey): Promise<boolean> {
  const db = await openLocalDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = key !== undefined ? store.put(value, key) : store.put(value);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

async function idbDelete(storeName: string, key: IDBValidKey): Promise<boolean> {
  const db = await openLocalDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const req = store.delete(key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

// ==================== Catalog Persistence (Full Base64 Safe) ====================

export async function idbSaveProducts(products: Product[]): Promise<boolean> {
  return idbPut(STORE_CATALOG, products, 'products');
}

export async function idbLoadProducts(): Promise<Product[] | null> {
  const res = await idbGet<Product[]>(STORE_CATALOG, 'products');
  return Array.isArray(res) ? res : null;
}

export async function idbSaveFlyers(flyers: OfferFlyer[]): Promise<boolean> {
  return idbPut(STORE_CATALOG, flyers, 'flyers');
}

export async function idbLoadFlyers(): Promise<OfferFlyer[] | null> {
  const res = await idbGet<OfferFlyer[]>(STORE_CATALOG, 'flyers');
  return Array.isArray(res) ? res : null;
}

export async function idbSaveCategories(categories: Category[]): Promise<boolean> {
  return idbPut(STORE_CATALOG, categories, 'categories');
}

export async function idbLoadCategories(): Promise<Category[] | null> {
  const res = await idbGet<Category[]>(STORE_CATALOG, 'categories');
  return Array.isArray(res) ? res : null;
}

export async function idbSaveSettings(settings: StoreSettings): Promise<boolean> {
  return idbPut(STORE_CATALOG, settings, 'settings');
}

export async function idbLoadSettings(): Promise<StoreSettings | null> {
  return idbGet<StoreSettings>(STORE_CATALOG, 'settings');
}

// ==================== Separated /productImages Cache (Hash-Verified) ====================

/**
 * Reads a cached separated image from IndexedDB.
 * When `expectedHash` is provided, a mismatched cache entry is strictly rejected
 * (returns `null`) so a stale image is never displayed after an update.
 */
export async function idbGetCachedProductImage(
  productId: string,
  expectedHash?: string
): Promise<CachedProductImageEntry | null> {
  if (!productId) return null;
  const entry = await idbGet<CachedProductImageEntry & { imageUrl?: string }>(
    STORE_PRODUCT_IMAGE_CACHE,
    productId
  );
  if (!entry) return null;
  const imageBase64 =
    typeof entry.imageBase64 === 'string' && entry.imageBase64.trim()
      ? entry.imageBase64.trim()
      : '';
  if (!imageBase64) return null;
  const cachedHash = typeof entry.imageHash === 'string' ? entry.imageHash.trim() : '';
  if (!cachedHash) return null;
  if (expectedHash && cachedHash.toLowerCase() !== expectedHash.trim().toLowerCase()) {
    return null;
  }
  return {
    productId: entry.productId,
    imageHash: cachedHash,
    imageBase64,
    cachedAt: entry.cachedAt,
  };
}

export async function idbPutCachedProductImage(
  entry: CachedProductImageEntry
): Promise<boolean> {
  if (!entry.productId || !entry.imageBase64 || !entry.imageHash) return false;
  return idbPut(STORE_PRODUCT_IMAGE_CACHE, entry);
}

export async function idbDeleteCachedProductImage(productId: string): Promise<boolean> {
  if (!productId) return false;
  return idbDelete(STORE_PRODUCT_IMAGE_CACHE, productId);
}

// ==================== Local Storage Quota Check Helper ====================

export async function getIndexedDbUsageEstimate(): Promise<{
  supported: boolean;
  usageBytes?: number;
  quotaBytes?: number;
}> {
  if (!isIndexedDbSupported()) return { supported: false };
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      return {
        supported: true,
        usageBytes: est.usage,
        quotaBytes: est.quota,
      };
    }
  } catch {
    // ignore
  }
  return { supported: true };
}
