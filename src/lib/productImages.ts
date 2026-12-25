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
  if (!declaredHash || declaredHash.toLowerCase() !== computedHash.toLowerCase()) {
    throw new Error(`بصمة الصورة في /${PRODUCT_IMAGES_COLLECTION}/${refId} غير مطابقة لمحتواها الفعلي.`);
  }
  return {
    imageBase64: remoteBase64,
    imageHash: declaredHash,
  };
}

function hashesMatch(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function isSafeFallbackUrl(url: string | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 300000) return false;
  return (
    isValidImageBase64(trimmed) ||
    /^\/assets\/[a-zA-Z0-9_./-]+$/.test(trimmed) ||
    /^https?:\/\/[^\s<>"']+$/.test(trimmed)
  );
}

/**
 * Hybrid backward-compatible image resolver for `/products` snapshots:
 * - Legacy product with inline `imageUrl` (Base64 / https / /assets): returned as-is with 0 extra reads.
 * - Separated product (`imageUrl === ''` + `imageRef`):
 *   1. Checks IndexedDB `productImageCache` by `(imageRef, expectedHash)` and verifies actual computed Base64 hash.
 *   2. Rejects stale or tampered cache entries strictly when hashes mismatch.
 *   3. Deduplicates concurrent in-flight `getDoc` requests for the same `(refId, expectedHash)` with safe error handling.
 *   4. Computes actual hash of fetched `imageBase64` and verifies it matches BOTH `product.imageHash` (when present)
 *      AND `productImages.imageHash`. Mismatched images are strictly rejected and NEVER cached.
 *   5. On offline / read / verification error, preserves only a valid legacy fallback (if supplied) or keeps `''`
 *      so the storefront renders its safe fallback illustration without crashing or leaking unhandled rejections.
 */
export async function resolveProductImagesWithCache(
  products: Product[],
  options?: {
    cache?: ProductImageCacheAdapter;
    fetcher?: RemoteProductImageFetcher;
    /** Optional map of known valid legacy imageUrls per productId used strictly on verification/offline failure */
    legacyFallbacks?: Record<string, string>;
  }
): Promise<{
  products: Product[];
  cacheHits: number;
  firestoreReads: number;
  missingCount: number;
  failedCount: number;
  hashMismatchCount: number;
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
      hashMismatchCount: 0,
      errors: [],
    };
  }

  const cache = options?.cache ?? DEFAULT_CACHE_ADAPTER;
  const fetcher = options?.fetcher ?? defaultFetchProductImage;
  const legacyFallbacks = options?.legacyFallbacks;
  let cacheHits = 0;
  let firestoreReads = 0;
  let missingCount = 0;
  let failedCount = 0;
  let hashMismatchCount = 0;
  const errors: string[] = [];
  const resolvedById = new Map<string, string>();
  const batchReadPromises = new Map<string, Promise<RemoteProductImageRecord | null>>();

  const applyLegacyFallbackIfValid = (productId: string) => {
    const candidate = legacyFallbacks?.[productId];
    if (isSafeFallbackUrl(candidate)) {
      resolvedById.set(productId, candidate!.trim());
    }
  };

  await Promise.all(
    needsLookup.map(async (prod) => {
      const refId = ensureSyncId(prod.imageRef || prod.id, 'prod');
      const expectedHash =
        typeof prod.imageHash === 'string' && SAFE_IMAGE_HASH_RE.test(prod.imageHash.trim())
          ? prod.imageHash.trim()
          : undefined;

      // 1. Check IndexedDB cache first (strictly verifies expectedHash AND actual content hash)
      try {
        const cached = await cache.get(refId, expectedHash);
        if (cached?.imageBase64 && isValidImageBase64(cached.imageBase64)) {
          const computedCachedHash = hashImageValue(cached.imageBase64);
          const cacheSelfValid = hashesMatch(computedCachedHash, cached.imageHash);
          const matchesProduct = !expectedHash || hashesMatch(computedCachedHash, expectedHash);
          if (cacheSelfValid && matchesProduct) {
            cacheHits += 1;
            resolvedById.set(prod.id, cached.imageBase64);
            return;
          }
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
          // Attach .catch() on cleanup chain so rejected concurrent promises never emit unhandledRejection
          void reqPromise
            .finally(() => {
              if (inFlightImageReads.get(inflightKey) === reqPromise) {
                inFlightImageReads.delete(inflightKey);
              }
            })
            .catch(() => undefined);
        }

        const record = await reqPromise;
        if (!record?.imageBase64 || !isValidImageBase64(record.imageBase64)) {
          missingCount += 1;
          applyLegacyFallbackIfValid(prod.id);
          return;
        }

        const computedHash = hashImageValue(record.imageBase64);
        const docHash =
          typeof record.imageHash === 'string' && SAFE_IMAGE_HASH_RE.test(record.imageHash.trim())
            ? record.imageHash.trim()
            : '';

        // Strictly require:
        // (a) productImages.imageHash exists and matches computed hash of imageBase64
        // (b) if product.imageHash exists, it matches BOTH computed hash AND productImages.imageHash
        if (!docHash || !hashesMatch(computedHash, docHash)) {
          hashMismatchCount += 1;
          failedCount += 1;
          missingCount += 1;
          errors.push(`imageHash mismatch in /${PRODUCT_IMAGES_COLLECTION}/${refId} (content vs image doc).`);
          applyLegacyFallbackIfValid(prod.id);
          return;
        }

        if (expectedHash && (!hashesMatch(computedHash, expectedHash) || !hashesMatch(docHash, expectedHash))) {
          hashMismatchCount += 1;
          failedCount += 1;
          missingCount += 1;
          errors.push(`imageHash mismatch for product ${prod.id} (expected ${expectedHash}, got ${computedHash}).`);
          applyLegacyFallbackIfValid(prod.id);
          return;
        }

        // Hash verified — safe to display and cache immediately
        resolvedById.set(prod.id, record.imageBase64);
        try {
          await cache.put({
            productId: refId,
            imageHash: expectedHash ?? docHash,
            imageBase64: record.imageBase64,
            cachedAt: new Date().toISOString(),
          });
        } catch {
          // Even if IndexedDB quota is full, keep displaying the verified image
        }
      } catch (err) {
        failedCount += 1;
        missingCount += 1;
        errors.push(err instanceof Error ? err.message : String(err));
        applyLegacyFallbackIfValid(prod.id);
      }
    })
  );

  if (resolvedById.size === 0) {
    return {
      products,
      cacheHits,
      firestoreReads,
      missingCount,
      failedCount,
      hashMismatchCount,
      errors,
    };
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
    hashMismatchCount,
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
  documentReads: {
    coldFirstLoadBefore: number;
    coldFirstLoadAfter: number;
    warmCachedLoadAfter: number;
    priceEditReadsBefore: number;
    priceEditReadsAfter: number;
  };
  documentWrites: {
    priceEditWritesBefore: number;
    priceEditWritesAfter: number;
    priceEditWriteCountSavings: number;
    imageReplaceWritesBefore: number;
    imageReplaceWritesAfter: number;
  };
  documentDeletes: {
    priceEditDeletes: number;
    imageReplaceDeletes: number;
    safeMigrationDeletesBeforeVerify: number;
  };
  transferredBytes: {
    priceEditBeforeBytes: number;
    priceEditAfterBytes: number;
    catalogListBeforeBytes: number;
    catalogListAfterBytes: number;
    priceEditPayloadSavingsBytes: number;
    priceEditPayloadSavingsPercent: number;
    catalogListPayloadSavingsBytes: number;
    catalogListPayloadSavingsPercent: number;
  };
  storageBytes: {
    productsCollectionBytesBefore: number;
    productsCollectionBytesAfter: number;
    productImagesCollectionBytesAfter: number;
    totalStorageBytesBefore: number;
    totalStorageBytesAfter: number;
    metadataOverheadBytes: number;
  };
  migrationCost: {
    copyToProductImagesWrites: number;
    shrinkProductsWrites: number;
    totalMigrationWrites: number;
    estimatedReadsToVerify: number;
    migrationDeletes: number;
  };
  /** Convenience top-level aliases kept for backwards compatibility with existing callers/tests */
  priceEditWritesBefore: number;
  priceEditWritesAfter: number;
  imageReplaceWritesAfter: number;
  expectedReads: {
    coldFirstLoadBefore: number;
    coldFirstLoadAfter: number;
    warmCachedLoadAfter: number;
  };
  assumptions: string[];
}

/**
 * Pure read-only dry-run estimator (0 writes, 0 reads, 0 deletes, 0 mutations).
 * Uses Firestore **Standard** Edition free-tier accounting:
 * - Each document write (`create` / `update` / `delete`) counts as 1 Document Write regardless of document size (up to 1 MiB).
 * - Each document read counts as 1 Document Read regardless of document size.
 * - Splitting Base64 into `/productImages/{productId}` reduces TRANSFERRED BYTES on catalog reads and
 *   isolates editable metadata docs from image blobs — it does NOT reduce Document Write count for price edits.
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

  let productsCollectionBytesBefore = 0;
  let productsCollectionBytesAfter = 0;
  let productImagesCollectionBytesAfter = 0;

  for (const p of products) {
    const img = typeof p.imageUrl === 'string' ? p.imageUrl.trim() : '';
    const isBase64 = img.startsWith('data:image/');
    const metaBytes = 480 + (p.name?.length || 0) * 2 + (p.description?.length || 0) * 2;
    const pricePatchBytes = 64; // `{ price, updatedAt }` partial update payload
    const refMetaOverhead = 64; // `imageRef` + `imageHash` on /products
    const imageDocMetaOverhead = 96; // `imageHash` + `updatedAt` on /productImages

    if (isSeparatedImageProduct(p)) {
      alreadySeparatedCount += 1;
      catalogListBeforeBytes += metaBytes + refMetaOverhead;
      catalogListAfterBytes += metaBytes + refMetaOverhead;
      productsCollectionBytesBefore += metaBytes + refMetaOverhead;
      productsCollectionBytesAfter += metaBytes + refMetaOverhead;
      priceEditBeforeBytes += pricePatchBytes;
      priceEditAfterBytes += pricePatchBytes;
      continue;
    }

    if (!img) {
      emptyImageCount += 1;
      catalogListBeforeBytes += metaBytes;
      catalogListAfterBytes += metaBytes;
      productsCollectionBytesBefore += metaBytes;
      productsCollectionBytesAfter += metaBytes;
      priceEditBeforeBytes += pricePatchBytes;
      priceEditAfterBytes += pricePatchBytes;
      continue;
    }

    if (isBase64) {
      legacyInlineBase64Count += 1;
      const imgBytes = img.length;
      catalogListBeforeBytes += metaBytes + imgBytes;
      catalogListAfterBytes += metaBytes + refMetaOverhead;
      productsCollectionBytesBefore += metaBytes + imgBytes;
      productsCollectionBytesAfter += metaBytes + refMetaOverhead;
      productImagesCollectionBytesAfter += imgBytes + imageDocMetaOverhead;
      priceEditBeforeBytes += pricePatchBytes;
      priceEditAfterBytes += pricePatchBytes;
    } else {
      shortUrlOrAssetCount += 1;
      const fullBytes = metaBytes + img.length;
      catalogListBeforeBytes += fullBytes;
      catalogListAfterBytes += fullBytes;
      productsCollectionBytesBefore += fullBytes;
      productsCollectionBytesAfter += fullBytes;
      priceEditBeforeBytes += pricePatchBytes;
      priceEditAfterBytes += pricePatchBytes;
    }
  }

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

  const totalStorageBytesBefore = productsCollectionBytesBefore;
  const totalStorageBytesAfter = productsCollectionBytesAfter + productImagesCollectionBytesAfter;
  const metadataOverheadBytes = Math.max(0, totalStorageBytesAfter - totalStorageBytesBefore);

  const priceEditWritesBefore = products.length;
  const priceEditWritesAfter = products.length;
  const imageReplaceWritesBefore = legacyInlineBase64Count + alreadySeparatedCount;
  const imageReplaceWritesAfter = (legacyInlineBase64Count + alreadySeparatedCount) * 2;
  const expectedReads = {
    coldFirstLoadBefore: products.length,
    coldFirstLoadAfter: products.length + legacyInlineBase64Count + alreadySeparatedCount,
    warmCachedLoadAfter: products.length,
  };

  return {
    billingModel: 'firestore-standard-per-document',
    totalProducts: products.length,
    legacyInlineBase64Count,
    alreadySeparatedCount,
    shortUrlOrAssetCount,
    emptyImageCount,
    documentReads: {
      ...expectedReads,
      priceEditReadsBefore: 0,
      priceEditReadsAfter: 0,
    },
    documentWrites: {
      priceEditWritesBefore,
      priceEditWritesAfter,
      priceEditWriteCountSavings: 0,
      imageReplaceWritesBefore,
      imageReplaceWritesAfter,
    },
    documentDeletes: {
      priceEditDeletes: 0,
      imageReplaceDeletes: 0,
      safeMigrationDeletesBeforeVerify: 0,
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
    storageBytes: {
      productsCollectionBytesBefore,
      productsCollectionBytesAfter,
      productImagesCollectionBytesAfter,
      totalStorageBytesBefore,
      totalStorageBytesAfter,
      metadataOverheadBytes,
    },
    migrationCost: {
      copyToProductImagesWrites: legacyInlineBase64Count,
      shrinkProductsWrites: legacyInlineBase64Count,
      totalMigrationWrites: legacyInlineBase64Count * 2,
      estimatedReadsToVerify: legacyInlineBase64Count * 2,
      migrationDeletes: 0,
    },
    priceEditWritesBefore,
    priceEditWritesAfter,
    imageReplaceWritesAfter,
    expectedReads,
    assumptions: [
      'تم الحساب وفق تسعير Firestore Standard: كل عملية كتابة أو تحديث أو حذف لمستند تُحتسب عملية كتابة واحدة (1 Document Write) بغض النظر عن حجم المستند (حتى 1 MiB) — لا يُستخدم 1 KiB كوحدة كتابة.',
      'تعديل السعر وحده يستهلك 1 كتابة قبل الفصل و1 كتابة بعد الفصل (لا يوجد توفير في عدد عمليات الكتابة ما دام عدد المستندات المعدلة نفسه).',
      'مع Delta Sync، طلب تعديل السعر يرسل الحقول المتغيرة فقط دون Base64 سواء قبل الفصل أو بعده، بينما يتحقق التوفير الكبير في حجم البيانات المنقولة عند قراءة قائمة المنتجات (catalog list).',
      'حجم التخزين الإجمالي يزيد هامشياً بعد الفصل بسبب حقول الربط (imageRef/imageHash/updatedAt)، لكن حجم مستندات /products نفسها ينخفض بشكل كبير جداً.',
      'القراءة الباردة الأولى (بلا Cache) تضيف قراءة واحدة لكل صورة مفصولة من /productImages؛ أما القراءات اللاحقة عند تطابق imageHash في IndexedDB فتحتاج 0 قراءة إضافية للصور.',
      'استبدال صورة منتج مفصول يتطلب كتابتين (1 على /productImages و1 لتحديث imageHash على /products) و0 عملية حذف.',
      'الترحيل الآمن لخطة Standard: كتابة واحدة لنسخ كل صورة إلى /productImages + كتابة واحدة لتفريغ imageUrl وإضافة imageRef/imageHash في /products، مع 0 عمليات حذف قبل التحقق الكامل.',
    ],
  };
}
