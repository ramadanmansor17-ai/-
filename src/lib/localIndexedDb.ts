import type { Category, OfferFlyer, Product, StoreSettings } from '../types';

const IDB_NAME = 'emran_mall_local_v1';
const IDB_VERSION = 2;

const STORE_CATALOG = 'catalog';
const STORE_UPLOAD_CACHE = 'uploadCache';
const STORE_MIGRATION_BACKUPS = 'migrationBackups';
const STORE_PRODUCT_IMAGE_CACHE = 'productImageCache';

export interface CachedProductImageEntry {
  productId: string;
  imageHash: string;
  imageUrl: string;
  cachedAt: string;
}

export interface UploadedImageCacheEntry {
  contentHash: string;
  url: string;
  path: string;
  sizeBytes: number;
  uploadedAt: string;
}

export interface ImageMigrationBackupEntry {
  /** Unique key: `${kind}:${itemId}` */
  id: string;
  kind: 'products' | 'flyers';
  itemId: string;
  originalImageUrl: string;
  migratedUrl: string;
  migratedPath: string;
  migratedAt: string;
  status: 'migrated' | 'rolled_back';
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
        if (!db.objectStoreNames.contains(STORE_UPLOAD_CACHE)) {
          db.createObjectStore(STORE_UPLOAD_CACHE, { keyPath: 'contentHash' });
        }
        if (!db.objectStoreNames.contains(STORE_MIGRATION_BACKUPS)) {
          db.createObjectStore(STORE_MIGRATION_BACKUPS, { keyPath: 'id' });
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

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openLocalDb();
  if (!db) return [];
  return new Promise<T[]>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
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

// ==================== Uploaded Image Deduplication Cache ====================

export async function idbGetUploadedImageCache(
  contentHash: string
): Promise<UploadedImageCacheEntry | null> {
  if (!contentHash) return null;
  return idbGet<UploadedImageCacheEntry>(STORE_UPLOAD_CACHE, contentHash);
}

export async function idbPutUploadedImageCache(
  entry: UploadedImageCacheEntry
): Promise<boolean> {
  return idbPut(STORE_UPLOAD_CACHE, entry);
}

export async function idbDeleteUploadedImageCache(contentHash: string): Promise<boolean> {
  if (!contentHash) return false;
  return idbDelete(STORE_UPLOAD_CACHE, contentHash);
}

// ==================== Separated /productImages Cache (Read Units Saver) ====================

export async function idbGetCachedProductImage(
  productId: string,
  expectedHash?: string
): Promise<CachedProductImageEntry | null> {
  if (!productId) return null;
  const entry = await idbGet<CachedProductImageEntry>(STORE_PRODUCT_IMAGE_CACHE, productId);
  if (!entry || !entry.imageUrl) return null;
  if (expectedHash && entry.imageHash !== expectedHash) return null;
  return entry;
}

export async function idbPutCachedProductImage(
  entry: CachedProductImageEntry
): Promise<boolean> {
  if (!entry.productId || !entry.imageUrl) return false;
  return idbPut(STORE_PRODUCT_IMAGE_CACHE, entry);
}

export async function idbDeleteCachedProductImage(productId: string): Promise<boolean> {
  if (!productId) return false;
  return idbDelete(STORE_PRODUCT_IMAGE_CACHE, productId);
}

// ==================== Migration Rollback Backups ====================

export async function idbSaveMigrationBackup(
  entry: ImageMigrationBackupEntry
): Promise<boolean> {
  return idbPut(STORE_MIGRATION_BACKUPS, entry);
}

export async function idbListMigrationBackups(): Promise<ImageMigrationBackupEntry[]> {
  return idbGetAll<ImageMigrationBackupEntry>(STORE_MIGRATION_BACKUPS);
}

export async function idbGetMigrationBackup(
  kind: 'products' | 'flyers',
  itemId: string
): Promise<ImageMigrationBackupEntry | null> {
  return idbGet<ImageMigrationBackupEntry>(STORE_MIGRATION_BACKUPS, `${kind}:${itemId}`);
}

export async function idbDeleteMigrationBackup(
  kind: 'products' | 'flyers',
  itemId: string
): Promise<boolean> {
  return idbDelete(STORE_MIGRATION_BACKUPS, `${kind}:${itemId}`);
}

export async function idbClearMigrationBackups(): Promise<boolean> {
  const db = await openLocalDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_MIGRATION_BACKUPS, 'readwrite');
      const req = tx.objectStore(STORE_MIGRATION_BACKUPS).clear();
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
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
