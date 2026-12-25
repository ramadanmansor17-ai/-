import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import type { OfferFlyer, Product } from '../types';
import { db } from './firebase';
import {
  deleteStorageImageByUrl,
  extractOwnStoragePathFromUrl,
  formatStorageErrorArabic,
  isDataUrlImage,
  probeFirebaseStorageAvailability,
  uploadImageDataUrlToStorage,
} from './imageStorage';
import {
  idbListMigrationBackups,
  idbSaveMigrationBackup,
  type ImageMigrationBackupEntry,
} from './localIndexedDb';
import type { SyncOp } from './deltaSync';

export interface ImageMigrationProgress {
  totalFound: number;
  migrated: number;
  reusedFromCache: number;
  failed: number;
  remaining: number;
  stoppedReason?: string;
  bucketUnavailable?: boolean;
}

export interface MigratedItemResult {
  kind: 'products' | 'flyers';
  id: string;
  newUrl: string;
  originalUrl: string;
}

/**
 * Safely uploads any Base64 images found on `prod_create`/`prod_update`/`flyer_create`/`flyer_update`
 * ops BEFORE committing to Firestore.
 * - Unchanged images (`op.skipImageField === true`) are NEVER uploaded or rewritten.
 * - Already-migrated Storage URLs and /assets/* paths are untouched.
 * - If Storage bucket is not activated yet (404), fails gracefully with zero data loss.
 */
export async function prepareSyncOpsWithStorageUploads(
  ops: SyncOp[],
  options?: {
    onItemUploaded?: (item: MigratedItemResult) => void;
  }
): Promise<{
  ops: SyncOp[];
  uploadedCount: number;
  reusedCount: number;
  storageUnavailableMessage?: string;
  failedUploadKeys: Set<string>;
}> {
  const needsUpload = ops.filter(
    (op) =>
      ((op.type === 'prod_create' || (op.type === 'prod_update' && !op.skipImageField)) &&
        isDataUrlImage(op.product.imageUrl)) ||
      ((op.type === 'flyer_create' || (op.type === 'flyer_update' && !op.skipImageField)) &&
        isDataUrlImage(op.flyer.imageUrl))
  );

  if (needsUpload.length === 0) {
    return {
      ops,
      uploadedCount: 0,
      reusedCount: 0,
      failedUploadKeys: new Set(),
    };
  }

  // Probe Storage once before attempting uploads so we never burn time or fail repeatedly on 404
  const availability = await probeFirebaseStorageAvailability();
  if (!availability.available) {
    // Graceful fallback: keep original ops (or fail only if user explicitly triggers migration).
    return {
      ops,
      uploadedCount: 0,
      reusedCount: 0,
      storageUnavailableMessage: availability.reason,
      failedUploadKeys: new Set(),
    };
  }

  let uploadedCount = 0;
  let reusedCount = 0;
  const failedUploadKeys = new Set<string>();
  const nextOps: SyncOp[] = [];

  for (const op of ops) {
    if (
      (op.type === 'prod_create' || (op.type === 'prod_update' && !op.skipImageField)) &&
      isDataUrlImage(op.product.imageUrl)
    ) {
      const originalUrl = op.product.imageUrl;
      try {
        const res = await uploadImageDataUrlToStorage('products', op.id, originalUrl);
        if (res.reusedFromCache) reusedCount += 1;
        else uploadedCount += 1;
        await idbSaveMigrationBackup({
          id: `products:${op.id}`,
          kind: 'products',
          itemId: op.id,
          originalImageUrl: originalUrl,
          migratedUrl: res.url,
          migratedPath: res.path,
          migratedAt: new Date().toISOString(),
          status: 'migrated',
        });
        options?.onItemUploaded?.({
          kind: 'products',
          id: op.id,
          newUrl: res.url,
          originalUrl,
        });
        nextOps.push({
          ...op,
          product: { ...op.product, imageUrl: res.url },
        });
      } catch (err) {
        console.warn('Storage upload skipped for product:', op.id, formatStorageErrorArabic(err));
        failedUploadKeys.add(op.key);
        nextOps.push(op);
      }
      continue;
    }

    if (
      (op.type === 'flyer_create' || (op.type === 'flyer_update' && !op.skipImageField)) &&
      isDataUrlImage(op.flyer.imageUrl)
    ) {
      const originalUrl = op.flyer.imageUrl;
      try {
        const res = await uploadImageDataUrlToStorage('flyers', op.id, originalUrl);
        if (res.reusedFromCache) reusedCount += 1;
        else uploadedCount += 1;
        await idbSaveMigrationBackup({
          id: `flyers:${op.id}`,
          kind: 'flyers',
          itemId: op.id,
          originalImageUrl: originalUrl,
          migratedUrl: res.url,
          migratedPath: res.path,
          migratedAt: new Date().toISOString(),
          status: 'migrated',
        });
        options?.onItemUploaded?.({
          kind: 'flyers',
          id: op.id,
          newUrl: res.url,
          originalUrl,
        });
        nextOps.push({
          ...op,
          flyer: { ...op.flyer, imageUrl: res.url },
        });
      } catch (err) {
        console.warn('Storage upload skipped for flyer:', op.id, formatStorageErrorArabic(err));
        failedUploadKeys.add(op.key);
        nextOps.push(op);
      }
      continue;
    }

    nextOps.push(op);
  }

  return {
    ops: nextOps,
    uploadedCount,
    reusedCount,
    failedUploadKeys,
  };
}

/**
 * Deletes replaced or deleted Storage images STRICTLY AFTER their corresponding
 * Firestore batch commit has succeeded, and never deletes a URL still referenced
 * by any active product or flyer.
 */
export async function cleanupReplacedStorageImages(
  succeededOps: SyncOp[],
  activeProducts: Product[],
  activeFlyers: OfferFlyer[]
): Promise<number> {
  const stillReferenced = new Set<string>();
  for (const p of activeProducts) {
    if (p.imageUrl) stillReferenced.add(p.imageUrl.trim());
  }
  for (const f of activeFlyers) {
    if (f.imageUrl) stillReferenced.add(f.imageUrl.trim());
  }

  const urlsToDelete = new Set<string>();
  for (const op of succeededOps) {
    if (
      (op.type === 'prod_update' ||
        op.type === 'prod_delete' ||
        op.type === 'flyer_update' ||
        op.type === 'flyer_delete') &&
      op.previousImageUrl
    ) {
      const candidate = op.previousImageUrl.trim();
      if (!stillReferenced.has(candidate) && extractOwnStoragePathFromUrl(candidate)) {
        urlsToDelete.add(candidate);
      }
    }
  }

  let deleted = 0;
  for (const url of urlsToDelete) {
    const ok = await deleteStorageImageByUrl(url);
    if (ok) deleted += 1;
  }
  return deleted;
}

/**
 * Counts how many active products and flyers currently hold Base64 image payloads.
 */
export function countBase64Images(products: Product[], flyers: OfferFlyer[]): {
  productsCount: number;
  flyersCount: number;
  totalCount: number;
  estimatedBytes: number;
} {
  let productsCount = 0;
  let flyersCount = 0;
  let estimatedBytes = 0;
  for (const p of products) {
    if (isDataUrlImage(p.imageUrl)) {
      productsCount += 1;
      estimatedBytes += p.imageUrl.length;
    }
  }
  for (const f of flyers) {
    if (isDataUrlImage(f.imageUrl)) {
      flyersCount += 1;
      estimatedBytes += f.imageUrl.length;
    }
  }
  return {
    productsCount,
    flyersCount,
    totalCount: productsCount + flyersCount,
    estimatedBytes,
  };
}

/**
 * Gradually migrates Base64 images from Firestore documents to Firebase Storage
 * in small safe batches. Keeps full rollback backups in IndexedDB before switching
 * any item, and updates Firestore with `{ imageUrl: downloadUrl, updatedAt }` ONLY
 * after the Storage upload succeeds.
 */
export async function migrateBase64ImagesGradually(params: {
  products: Product[];
  flyers: OfferFlyer[];
  batchSize?: number;
  onItemMigrated: (item: MigratedItemResult) => void;
}): Promise<ImageMigrationProgress> {
  const { products, flyers, batchSize = 3, onItemMigrated } = params;

  const candidates: Array<{ kind: 'products' | 'flyers'; id: string; imageUrl: string }> = [];
  for (const p of products) {
    if (isDataUrlImage(p.imageUrl)) {
      candidates.push({ kind: 'products', id: p.id, imageUrl: p.imageUrl });
    }
  }
  for (const f of flyers) {
    if (isDataUrlImage(f.imageUrl)) {
      candidates.push({ kind: 'flyers', id: f.id, imageUrl: f.imageUrl });
    }
  }

  if (candidates.length === 0) {
    return {
      totalFound: 0,
      migrated: 0,
      reusedFromCache: 0,
      failed: 0,
      remaining: 0,
    };
  }

  // Verify Storage bucket is active before doing ANY upload or write
  const availability = await probeFirebaseStorageAvailability();
  if (!availability.available) {
    return {
      totalFound: candidates.length,
      migrated: 0,
      reusedFromCache: 0,
      failed: 0,
      remaining: candidates.length,
      bucketUnavailable: availability.code === 'bucket_missing',
      stoppedReason: availability.reason,
    };
  }

  const slice = candidates.slice(0, Math.max(1, batchSize));
  let migrated = 0;
  let reusedFromCache = 0;
  let failed = 0;
  let stoppedReason: string | undefined;

  for (const item of slice) {
    try {
      // 1. Upload image to Firebase Storage (deduplicated via IndexedDB uploadCache)
      const uploadRes = await uploadImageDataUrlToStorage(item.kind, item.id, item.imageUrl);
      if (uploadRes.reusedFromCache) reusedFromCache += 1;

      // 2. Save rollback backup locally BEFORE switching anything
      await idbSaveMigrationBackup({
        id: `${item.kind}:${item.id}`,
        kind: item.kind,
        itemId: item.id,
        originalImageUrl: item.imageUrl,
        migratedUrl: uploadRes.url,
        migratedPath: uploadRes.path,
        migratedAt: new Date().toISOString(),
        status: 'migrated',
      });

      // 3. Patch ONLY imageUrl + updatedAt in Firestore (never re-writes price/name/sortOrder)
      await updateDoc(doc(db, item.kind, item.id), {
        imageUrl: uploadRes.url,
        updatedAt: serverTimestamp(),
      });

      // 4. Switch local state & baseline ONLY after Firestore commit succeeds
      onItemMigrated({
        kind: item.kind,
        id: item.id,
        newUrl: uploadRes.url,
        originalUrl: item.imageUrl,
      });
      migrated += 1;
    } catch (err) {
      failed += 1;
      stoppedReason = formatStorageErrorArabic(err);
      break; // Fail-fast so partial errors never cascade or risk losing images
    }
  }

  return {
    totalFound: candidates.length,
    migrated,
    reusedFromCache,
    failed,
    remaining: Math.max(0, candidates.length - migrated),
    stoppedReason,
  };
}

export async function getActiveMigrationBackups(): Promise<ImageMigrationBackupEntry[]> {
  const all = await idbListMigrationBackups();
  return all.filter((b) => b.status === 'migrated' && Boolean(b.originalImageUrl));
}

export async function markMigrationBackupRolledBack(
  entry: ImageMigrationBackupEntry
): Promise<boolean> {
  return idbSaveMigrationBackup({
    ...entry,
    status: 'rolled_back',
  });
}
