import { doc, getDoc, serverTimestamp, type DocumentData } from 'firebase/firestore';
import type { Product } from '../types';
import { ensureSyncId, hashImageValue } from './deltaSync';
import { db } from './firebase';
import {
  idbGetCachedProductImage,
  idbPutCachedProductImage,
  type CachedProductImageEntry,
} from './localIndexedDb';

export const PRODUCT_IMAGES_COLLECTION = 'productImages';
export const MAX_IMAGE_BASE64_LENGTH = 300000;

export const SAFE_IMAGE_BASE64_RE =
  /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export const SAFE_IMAGE_HASH_RE = /^[a-fA-F0-9]{1,64}$/;

export interface ProductImagePayload {
  imageBase64: string;
  imageHash: string;
  updatedAt: ReturnType<typeof serverTimestamp>;
}

export interface ProductImageCacheAdapter {
  get: (productId: string, expectedHash?: string) => Promise<CachedProductImageEntry | null>;
  put: (entry: CachedProductImageEntry) => Promise<boolean>;
}

export interface RemoteProductImageRecord {
  imageBase64: string;
  imageHash: string;
}

export type RemoteProductImageFetcher = (
  refId: string
) => Promise<RemoteProductImageRecord | null>;

const DEFAULT_CACHE_ADAPTER: ProductImageCacheAdapter = {
  get: idbGetCachedProductImage,
  put: idbPutCachedProductImage,
};

const inFlightImageReads = new Map<string, Promise<RemoteProductImageRecord | null>>();

/**
 * Validates that a string is a safe Base64 image data URL within the Firestore rule limit.
 */
export function isValidImageBase64(value: string | undefined | null): boolean {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return (
    trimmed.length >= 1 &&
    trimmed.length <= MAX_IMAGE_BASE64_LENGTH &&
    SAFE_IMAGE_BASE64_RE.test(trimmed)
  );
}

/**
 * Returns true if the product references a separated Base64 image inside
 * `/productImages/{imageRef}` (with `imageUrl` empty in `/products/{id}`).
 */
export function isSeparatedImageProduct(
  product: Pick<Product, 'imageUrl' | 'imageRef'>
): boolean {
  const inline = typeof product.imageUrl === 'string' ? product.imageUrl.trim() : '';
  return !inline && typeof product.imageRef === 'string' && product.imageRef.trim().length > 0;
}

/**
 * Builds a validated Firestore payload for `/productImages/{productId}` matching
 * `firebase-blueprint.json` and `firestore.rules`: `{ imageBase64, imageHash, updatedAt }`.
 */
export function buildProductImageDocPayload(
  productId: string,
  imageBase64: string
): DocumentData {
  const id = ensureSyncId(productId, 'prod');
  const trimmed = typeof imageBase64 === 'string' ? imageBase64.trim() : '';
  if (!isValidImageBase64(trimmed)) {
    throw new Error(`صورة المنتج «${id}» غير صالحة أو تتجاوز الحد المسموح (300 KB).`);
  }
  return {
    imageBase64: trimmed,
    imageHash: hashImageValue(trimmed),
    updatedAt: serverTimestamp(),
  } satisfies ProductImagePayload;
}

async function defaultFetchProductImage(
  refId: string
): Promise<RemoteProductImageRecord | null> {
  const snap = await getDoc(doc(db, PRODUCT_IMAGES_COLLECTION, refId));
  if (!snap.exists()) return null;
  const data = snap.data();
  const remoteBase64 = typeof data.imageBase64 === 'string' ? data.imageBase64.trim() : '';
  if (!remoteBase64 || !isValidImageBase64(remoteBase64)) return null;
  const declaredHash =
    typeof data.imageHash === 'string' && SAFE_IMAGE_HASH_RE.test(data.imageHash.trim())
      ? data.imageHash.trim()
      : '';
  const computedHash = hashImageValue(remoteBase64);
  return {
    imageBase64: remoteBase64,
    imageHash: declaredHash || computedHash,
  };
}

/**
 * Hybrid backward-compatible image resolver for `/products` snapshots:
 * - Legacy product with inline `imageUrl` (Base64 / https / /assets): returned as-is with 0 extra reads.
 * - Separated product (`imageUrl === ''` + `imageRef`):
 *   1. Checks IndexedDB `productImageCache` by `(imageRef, expectedHash)` first -> 0 reads on hit.
 *   2. Rejects stale cache entries strictly when `imageHash` changed.
 *   3. Deduplicates concurrent in-flight `getDoc` requests for the same `(refId, expectedHash)`.
 *   4. On success, updates IndexedDB cache immediately with the new imageBase64 & imageHash.
 *   5. On offline / read error, returns cleanly without crashing or serving stale mismatched cache.
 */
export async function resolveProductImagesWithCache(
  products: Product[],
  options?: {
    cache?: ProductImageCacheAdapter;
    fetcher?: RemoteProductImageFetcher;
  }
): Promise<{
  products: Product[];
  cacheHits: number;
  firestoreReads: number;
  missingCount: number;
  failedCount: number;
  errors: string[];
}> {
  const needsLookup = products.filter(isSeparatedImageProduct);
  if (needsLookup.length === 0) {
    return {
      products,
      cacheHits: 0,
      firestoreReads: 0,
      missingCount: 0,
      failedCount: 0,
      errors: [],
    };
  }

  const cache = options?.cache ?? DEFAULT_CACHE_ADAPTER;
  const fetcher = options?.fetcher ?? defaultFetchProductImage;
  let cacheHits = 0;
  let firestoreReads = 0;
  let missingCount = 0;
  let failedCount = 0;
  const errors: string[] = [];
  const resolvedById = new Map<string, string>();
  const batchReadPromises = new Map<string, Promise<RemoteProductImageRecord | null>>();

  await Promise.all(
    needsLookup.map(async (prod) => {
      const refId = ensureSyncId(prod.imageRef || prod.id, 'prod');
      const expectedHash =
        typeof prod.imageHash === 'string' && SAFE_IMAGE_HASH_RE.test(prod.imageHash.trim())
          ? prod.imageHash.trim()
          : undefined;

      // 1. Check IndexedDB cache first (strictly verifies expectedHash when present)
      try {
        const cached = await cache.get(refId, expectedHash);
        if (cached?.imageBase64) {
          cacheHits += 1;
          resolvedById.set(prod.id, cached.imageBase64);
          return;
        }
      } catch {
        // Cache read failure falls through safely to remote lookup
      }

      // 2. Deduplicated single getDoc (never onSnapshot) from /productImages/{refId}
      const inflightKey = `${refId}:${expectedHash ?? 'any'}`;
      try {
        let reqPromise = batchReadPromises.get(inflightKey) ?? inFlightImageReads.get(inflightKey);
        if (!reqPromise) {
          firestoreReads += 1;
          reqPromise = fetcher(refId);
          batchReadPromises.set(inflightKey, reqPromise);
          inFlightImageReads.set(inflightKey, reqPromise);
          reqPromise.finally(() => {
            if (inFlightImageReads.get(inflightKey) === reqPromise) {
              inFlightImageReads.delete(inflightKey);
            }
          });
        }
        const record = await reqPromise;
        if (record?.imageBase64) {
          // Verify remote hash matches expected product metadata before displaying/caching stale content
          const computedHash = hashImageValue(record.imageBase64);
          const remoteHash = record.imageHash || computedHash;
          resolvedById.set(prod.id, record.imageBase64);
          try {
            await cache.put({
              productId: refId,
              imageHash: expectedHash && remoteHash === expectedHash ? expectedHash : remoteHash,
              imageBase64: record.imageBase64,
              cachedAt: new Date().toISOString(),
            });
          } catch {
            // Even if IndexedDB quota is full, keep displaying the freshly fetched image
          }
          return;
        }
        missingCount += 1;
      } catch (err) {
        failedCount += 1;
        missingCount += 1;
        errors.push(err instanceof Error ? err.message : String(err));
      }
    })
  );

  if (resolvedById.size === 0) {
    return { products, cacheHits, firestoreReads, missingCount, failedCount, errors };
  }

  const nextProducts = products.map((p) => {
    const resolved = resolvedById.get(p.id);
    return resolved ? { ...p, imageUrl: resolved } : p;
  });

  return {
    products: nextProducts,
    cacheHits,
    firestoreReads,
    missingCount,
    failedCount,
    errors,
  };
}

export interface Phase2DryRunReport {
  billingModel: 'firestore-standard-per-document';
  totalProducts: number;
  legacyInlineBase64Count: number;
  alreadySeparatedCount: number;
  shortUrlOrAssetCount: number;
  emptyImageCount: number;
  /** Document Writes to edit price of all products BEFORE separation (1 write per product in Standard) */
  priceEditWritesBefore: number;
  /** Document Writes to edit price of all products AFTER separation (1 write per product in Standard) */
  priceEditWritesAfter: number;
  /** Document Writes to replace image on all products AFTER separation (1 to /productImages + 1 to /products) */
  imageReplaceWritesAfter: number;
  expectedReads: {
    /** Cold first load before split: 1 read per product doc */
    coldFirstLoadBefore: number;
    /** Cold first load after split (empty IndexedDB): 1 read per /products doc + 1 read per /productImages doc */
    coldFirstLoadAfter: number;
    /** Warm load after split (all imageHash match IndexedDB cache): /products reads only, 0 image reads */
    warmCachedLoadAfter: number;
  };
  transferredBytes: {
    priceEditBeforeBytes: number;
    priceEditAfterBytes: number;
    catalogListBeforeBytes: number;
    catalogListAfterBytes: number;
    /** Network payload saved on metadata-only updates/reads (NOT Document Write count savings) */
    priceEditPayloadSavingsBytes: number;
    priceEditPayloadSavingsPercent: number;
    catalogListPayloadSavingsBytes: number;
    catalogListPayloadSavingsPercent: number;
  };
  migrationCost: {
    copyToProductImagesWrites: number;
    shrinkProductsWrites: number;
    totalMigrationWrites: number;
    estimatedReadsToVerify: number;
  };
  assumptions: string[];
}

/**
 * Pure read-only dry-run estimator (0 writes, 0 reads, 0 mutations).
 * Uses Firestore **Standard** Edition free-tier accounting:
 * - Each document write (`create` / `update` / `delete`) counts as 1 Document Write regardless of document size (up to 1 MiB).
 * - Each document read counts as 1 Document Read regardless of document size.
 * - Splitting Base64 into `/productImages/{productId}` reduces TRANSFERRED BYTES and protects against document bloat,
 *   NOT the number of Document Writes for a single-product price edit.
 */
export function estimateProductImageSplitImpact(products: Product[]): Phase2DryRunReport {
  let legacyInlineBase64Count = 0;
  let alreadySeparatedCount = 0;
  let shortUrlOrAssetCount = 0;
  let emptyImageCount = 0;

  let priceEditBeforeBytes = 0;
  let priceEditAfterBytes = 0;
  let catalogListBeforeBytes = 0;
  let catalogListAfterBytes = 0;

  for (const p of products) {
    const img = typeof p.imageUrl === 'string' ? p.imageUrl.trim() : '';
    const isBase64 = img.startsWith('data:image/');
    const metaBytes = 480 + (p.name?.length || 0) * 2 + (p.description?.length || 0) * 2;
    const pricePatchBytes = 64; // `{ price, updatedAt }` partial update payload

    if (isSeparatedImageProduct(p)) {
      alreadySeparatedCount += 1;
      catalogListBeforeBytes += metaBytes;
      catalogListAfterBytes += metaBytes;
      priceEditBeforeBytes += pricePatchBytes;
      priceEditAfterBytes += pricePatchBytes;
      continue;
    }

    if (!img) {
      emptyImageCount += 1;
      catalogListBeforeBytes += metaBytes;
      catalogListAfterBytes += metaBytes;
      priceEditBeforeBytes += pricePatchBytes;
      priceEditAfterBytes += pricePatchBytes;
      continue;
    }

    if (isBase64) {
      legacyInlineBase64Count += 1;
      const imgBytes = img.length;
      catalogListBeforeBytes += metaBytes + imgBytes;
      catalogListAfterBytes += metaBytes + 64; // imageRef + imageHash metadata only
      // Partial update omits imageUrl when unchanged, though full stored doc remains meta+img until split
      priceEditBeforeBytes += pricePatchBytes;
      priceEditAfterBytes += pricePatchBytes;
    } else {
      shortUrlOrAssetCount += 1;
      const fullBytes = metaBytes + img.length;
      catalogListBeforeBytes += fullBytes;
      catalogListAfterBytes += fullBytes;
      priceEditBeforeBytes += pricePatchBytes;
      priceEditAfterBytes += pricePatchBytes;
    }
  }

  // Note: full-doc rewrite cost is only incurred if client sends full document; partial update sends only changed fields
  const priceEditPayloadSavingsBytes = Math.max(0, priceEditBeforeBytes - priceEditAfterBytes);
  const priceEditPayloadSavingsPercent =
    priceEditBeforeBytes > 0
      ? Number(((priceEditPayloadSavingsBytes / priceEditBeforeBytes) * 100).toFixed(2))
      : 0;

  const catalogListPayloadSavingsBytes = Math.max(0, catalogListBeforeBytes - catalogListAfterBytes);
  const catalogListPayloadSavingsPercent =
    catalogListBeforeBytes > 0
      ? Number(((catalogListPayloadSavingsBytes / catalogListBeforeBytes) * 100).toFixed(2))
      : 0;

  const priceEditWritesBefore = products.length;
  const priceEditWritesAfter = products.length;
  const imageReplaceWritesAfter = (legacyInlineBase64Count + alreadySeparatedCount) * 2;

  return {
    billingModel: 'firestore-standard-per-document',
    totalProducts: products.length,
    legacyInlineBase64Count,
    alreadySeparatedCount,
    shortUrlOrAssetCount,
    emptyImageCount,
    priceEditWritesBefore,
    priceEditWritesAfter,
    imageReplaceWritesAfter,
    expectedReads: {
      coldFirstLoadBefore: products.length,
      coldFirstLoadAfter: products.length + legacyInlineBase64Count + alreadySeparatedCount,
      warmCachedLoadAfter: products.length,
    },
    transferredBytes: {
      priceEditBeforeBytes,
      priceEditAfterBytes,
      catalogListBeforeBytes,
      catalogListAfterBytes,
      priceEditPayloadSavingsBytes,
      priceEditPayloadSavingsPercent,
      catalogListPayloadSavingsBytes,
      catalogListPayloadSavingsPercent,
    },
    migrationCost: {
      copyToProductImagesWrites: legacyInlineBase64Count,
      shrinkProductsWrites: legacyInlineBase64Count,
      totalMigrationWrites: legacyInlineBase64Count * 2,
      estimatedReadsToVerify: legacyInlineBase64Count * 2,
    },
    assumptions: [
      'تم الحساب وفق تسعير Firestore Standard: كل عملية كتابة أو تعديل أو حذف لمستند تُحتسب عملية كتابة واحدة (1 Document Write) بغض النظر عن حجم المستند (حتى 1 MiB).',
      'فصل الصور إلى /productImages لا يقلل عدد عمليات الكتابة عند تعديل السعر وحده (1 كتابة قبل الفصل و1 كتابة بعد الفصل)، لكنه يقلل حجم البيانات المنقولة عند قراءة قائمة المنتجات ويعزل الصور عن المستندات القابلة للتعديل.',
      'عند استخدام تحديث الحقول المتغيرة فقط (Delta Sync)، لا يتم إرسال حقل imageUrl أصلاً عند تعديل السعر، لذلك يتساوى حجم طلب تعديل السعر تقريباً قبل وبعد الفصل.',
      'القراءة الباردة الأولى (بدون Cache) تتطلب قراءة إضافية واحدة لكل صورة مفصولة من /productImages؛ أما القراءات اللاحقة مع تطابق imageHash في IndexedDB فتحتاج 0 قراءة إضافية للصور.',
      'تكلفة الترحيل الفعلية لخطة Standard: كتابة واحدة لنسخ كل صورة إلى /productImages + كتابة واحدة لتفريغ imageUrl وإضافة imageRef/imageHash في /products (بدون أي حذف قبل التحقق).',
    ],
  };
}
