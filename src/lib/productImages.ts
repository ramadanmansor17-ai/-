import { doc, getDoc, serverTimestamp, type DocumentData } from 'firebase/firestore';
import type { Product } from '../types';
import { ensureSyncId, hashImageValue } from './deltaSync';
import { db } from './firebase';
import {
  idbGetCachedProductImage,
  idbPutCachedProductImage,
} from './localIndexedDb';

const SAFE_IMAGE_URL_RE =
  /^(\/assets\/[a-zA-Z0-9_./-]+|https?:\/\/[^\s<>"']+|data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+)$/;

export const PRODUCT_IMAGES_COLLECTION = 'productImages';

export interface ProductImagePayload {
  id: string;
  imageUrl: string;
  imageHash: string;
  updatedAt: ReturnType<typeof serverTimestamp>;
}

/**
 * Returns true if the product already stores a separated Base64 image reference
 * inside `/productImages/{imageRef}` (with `imageUrl` omitted from `/products/{id}`).
 */
export function isSeparatedImageProduct(
  product: Pick<Product, 'imageUrl' | 'imageRef'>
): boolean {
  const inline = typeof product.imageUrl === 'string' ? product.imageUrl.trim() : '';
  return !inline && typeof product.imageRef === 'string' && product.imageRef.trim().length > 0;
}

/**
 * Builds a validated Firestore payload for `/productImages/{productId}`.
 * Phase 1 prepares this helper only; no live writes run until Stage 2 is explicitly approved.
 */
export function buildProductImageDocPayload(
  productId: string,
  imageUrl: string
): DocumentData {
  const id = ensureSyncId(productId, 'prod');
  const trimmed = typeof imageUrl === 'string' ? imageUrl.trim() : '';
  if (!trimmed || trimmed.length > 300000 || !SAFE_IMAGE_URL_RE.test(trimmed)) {
    throw new Error(`صورة المنتج «${id}» غير صالحة أو تتجاوز الحد المسموح (300 KB).`);
  }
  return {
    id,
    imageUrl: trimmed,
    imageHash: hashImageValue(trimmed),
    updatedAt: serverTimestamp(),
  } satisfies ProductImagePayload;
}

/**
 * Hybrid backward-compatible image resolver for `/products` snapshots:
 * - Legacy product with inline `imageUrl` (Base64 / https / /assets): returned as-is with 0 extra Firestore reads.
 * - Separated product (`imageUrl === ''` + `imageRef`): checks IndexedDB `productImageCache` by `(imageRef, imageHash)` first;
 *   only issues a one-time `getDoc` to `/productImages/{imageRef}` on cache miss or hash change.
 */
export async function resolveProductImagesWithCache(
  products: Product[]
): Promise<{
  products: Product[];
  cacheHits: number;
  firestoreReads: number;
  missingCount: number;
}> {
  const needsLookup = products.filter(isSeparatedImageProduct);
  if (needsLookup.length === 0) {
    return {
      products,
      cacheHits: 0,
      firestoreReads: 0,
      missingCount: 0,
    };
  }

  let cacheHits = 0;
  let firestoreReads = 0;
  let missingCount = 0;
  const resolvedById = new Map<string, string>();

  await Promise.all(
    needsLookup.map(async (prod) => {
      const refId = ensureSyncId(prod.imageRef || prod.id, 'prod');
      const expectedHash = typeof prod.imageHash === 'string' ? prod.imageHash.trim() : undefined;

      // 1. Check IndexedDB cache first -> 0 Firestore Read Units!
      const cached = await idbGetCachedProductImage(refId, expectedHash);
      if (cached?.imageUrl) {
        cacheHits += 1;
        resolvedById.set(prod.id, cached.imageUrl);
        return;
      }

      // 2. Fallback: single getDoc (never onSnapshot) from /productImages/{refId}
      try {
        firestoreReads += 1;
        const snap = await getDoc(doc(db, PRODUCT_IMAGES_COLLECTION, refId));
        if (snap.exists()) {
          const data = snap.data();
          const remoteUrl = typeof data.imageUrl === 'string' ? data.imageUrl.trim() : '';
          const remoteHash =
            typeof data.imageHash === 'string' && data.imageHash.trim()
              ? data.imageHash.trim()
              : hashImageValue(remoteUrl);
          if (remoteUrl) {
            resolvedById.set(prod.id, remoteUrl);
            void idbPutCachedProductImage({
              productId: refId,
              imageHash: remoteHash,
              imageUrl: remoteUrl,
              cachedAt: new Date().toISOString(),
            });
            return;
          }
        }
        missingCount += 1;
      } catch {
        missingCount += 1;
      }
    })
  );

  if (resolvedById.size === 0) {
    return { products, cacheHits, firestoreReads, missingCount };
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
  };
}

export interface Phase2DryRunReport {
  totalProducts: number;
  legacyInlineBase64Count: number;
  alreadySeparatedCount: number;
  shortUrlOrAssetCount: number;
  emptyImageCount: number;
  /** Estimated Enterprise Write Units for copying Base64 into /productImages (Stage 2A, no deletes) */
  stage2ACopyWriteUnits: number;
  /** Estimated Enterprise Write Units for clearing Base64 from /products (Stage 2B, after user approval) */
  stage2BShrinkWriteUnits: number;
  /** Estimated Write Units for editing ALL products' prices BEFORE separation */
  priceEditAllBeforeWU: number;
  /** Estimated Write Units for editing ALL products' prices AFTER separation */
  priceEditAllAfterWU: number;
  estimatedSavingsPercent: number;
}

/**
 * Pure read-only dry-run estimator (0 writes, 0 reads, 0 mutations).
 * Calculates exact Enterprise Edition Write Units (1 KiB per unit, max(old, new) on update).
 */
export function estimateProductImageSplitImpact(products: Product[]): Phase2DryRunReport {
  let legacyInlineBase64Count = 0;
  let alreadySeparatedCount = 0;
  let shortUrlOrAssetCount = 0;
  let emptyImageCount = 0;
  let stage2ACopyWriteUnits = 0;
  let stage2BShrinkWriteUnits = 0;
  let priceEditAllBeforeWU = 0;
  let priceEditAllAfterWU = 0;

  for (const p of products) {
    const img = typeof p.imageUrl === 'string' ? p.imageUrl.trim() : '';
    const isBase64 = img.startsWith('data:image/');
    const metaBytes = 480 + (p.name?.length || 0) * 2 + (p.description?.length || 0) * 2;
    const metaWU = Math.max(1, Math.ceil(metaBytes / 1024));

    if (isSeparatedImageProduct(p)) {
      alreadySeparatedCount += 1;
      priceEditAllBeforeWU += metaWU;
      priceEditAllAfterWU += metaWU;
      continue;
    }

    if (!img) {
      emptyImageCount += 1;
      priceEditAllBeforeWU += metaWU;
      priceEditAllAfterWU += metaWU;
      continue;
    }

    if (isBase64) {
      legacyInlineBase64Count += 1;
      const imgBytes = img.length;
      const fullBytes = metaBytes + imgBytes;
      const imgWU = Math.max(1, Math.ceil(imgBytes / 1024));
      const fullWU = Math.max(1, Math.ceil(fullBytes / 1024));
      stage2ACopyWriteUnits += imgWU;
      stage2BShrinkWriteUnits += fullWU; // Enterprise charges max(old, new) when emptying imageUrl
      priceEditAllBeforeWU += fullWU;
      priceEditAllAfterWU += metaWU;
    } else {
      shortUrlOrAssetCount += 1;
      const fullWU = Math.max(1, Math.ceil((metaBytes + img.length) / 1024));
      priceEditAllBeforeWU += fullWU;
      priceEditAllAfterWU += fullWU;
    }
  }

  const estimatedSavingsPercent =
    priceEditAllBeforeWU > 0
      ? Number((((priceEditAllBeforeWU - priceEditAllAfterWU) / priceEditAllBeforeWU) * 100).toFixed(2))
      : 0;

  return {
    totalProducts: products.length,
    legacyInlineBase64Count,
    alreadySeparatedCount,
    shortUrlOrAssetCount,
    emptyImageCount,
    stage2ACopyWriteUnits,
    stage2BShrinkWriteUnits,
    priceEditAllBeforeWU,
    priceEditAllAfterWU,
    estimatedSavingsPercent,
  };
}
