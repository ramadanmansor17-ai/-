import { hashImageValue } from '../src/lib/deltaSync.ts';
import type { CachedProductImageEntry } from '../src/lib/localIndexedDb.ts';
import {
  buildProductImageDocPayload,
  estimateProductImageSplitImpact,
  isValidImageBase64,
  resolveProductImagesWithCache,
  type ProductImageCacheAdapter,
  type RemoteProductImageRecord,
} from '../src/lib/productImages.ts';
import type { Product } from '../src/types.ts';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`ASSERTION_FAILED: ${msg}`);
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`ASSERTION_FAILED: ${msg} (expected ${String(expected)}, got ${String(actual)})`);
  }
}

function makeBase64(fillChar: string, len = 274000): string {
  const prefix = 'data:image/jpeg;base64,';
  return prefix + fillChar.repeat(len - prefix.length);
}

function createMemoryCache(seed?: Record<string, CachedProductImageEntry>): {
  cache: ProductImageCacheAdapter;
  map: Map<string, CachedProductImageEntry>;
} {
  const map = new Map<string, CachedProductImageEntry>(Object.entries(seed ?? {}));
  return {
    map,
    cache: {
      get: async (productId: string, expectedHash?: string) => {
        const entry = map.get(productId);
        if (!entry) return null;
        if (expectedHash && entry.imageHash.toLowerCase() !== expectedHash.toLowerCase()) {
          return null;
        }
        return entry;
      },
      put: async (entry: CachedProductImageEntry) => {
        map.set(entry.productId, entry);
        return true;
      },
    },
  };
}

async function runTests(): Promise<void> {
  const imgA = makeBase64('A');
  const imgB = makeBase64('B');
  const imgC = makeBase64('C');
  const hashA = hashImageValue(imgA);
  const hashB = hashImageValue(imgB);
  const hashC = hashImageValue(imgC);

  const legacyProd: Product = {
    id: 'prod-legacy',
    name: 'أرز بسمتي',
    price: 5.5,
    categoryId: 'cat-1',
    imageUrl: imgA,
    isActive: true,
    isSpecialOffer: false,
    isNew: false,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  };

  const sepProd: Product = {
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

  // 1. Base64 validation & payload builder
  assert(isValidImageBase64(imgA), 'Valid JPEG Base64 should pass');
  assert(!isValidImageBase64('https://example.com/a.jpg'), 'HTTP URL must fail Base64 check');
  assert(!isValidImageBase64(makeBase64('D', 300500)), 'Oversized Base64 (>300KB) must fail');

  const payload = buildProductImageDocPayload('prod-sep', imgA);
  const payloadKeys = Object.keys(payload).sort().join(',');
  assertEqual(payloadKeys, 'imageBase64,imageHash,updatedAt', 'Exact /productImages keys required');
  assertEqual(payload.imageHash, hashA, 'Payload imageHash must match computed hash');
  console.log('PASS: Base64 validation & buildProductImageDocPayload schema');

  // 2. Legacy product = 0 reads & untouched
  {
    const { cache } = createMemoryCache();
    let reads = 0;
    const res = await resolveProductImagesWithCache([legacyProd], {
      cache,
      fetcher: async () => {
        reads += 1;
        return null;
      },
    });
    assertEqual(reads, 0, 'Legacy must perform 0 remote reads');
    assertEqual(res.firestoreReads, 0, 'Reported reads must be 0');
    assertEqual(res.products[0].imageUrl, imgA, 'Legacy inline image must stay untouched');
    console.log('PASS: Legacy inline product = 0 extra reads');
  }

  // 3. Cold separated fetch = 1 read & caches verified image
  {
    const { cache, map } = createMemoryCache();
    const res = await resolveProductImagesWithCache([sepProd], {
      cache,
      fetcher: async () => ({ imageBase64: imgA, imageHash: hashA }),
    });
    assertEqual(res.firestoreReads, 1, 'Cold fetch = 1 read');
    assertEqual(res.cacheHits, 0, 'Cold fetch = 0 cache hits');
    assertEqual(res.hashMismatchCount, 0, 'Verified image has 0 mismatches');
    assertEqual(res.products[0].imageUrl, imgA, 'Hydrated image must match');
    assertEqual(map.get('prod-sep')?.imageHash, hashA, 'Image must be cached with verified hash');
    console.log('PASS: Cold separated fetch = 1 read & cached');
  }

  // 4. Warm cache hit with matching computed hash = 0 reads
  {
    const { cache } = createMemoryCache({
      'prod-sep': { productId: 'prod-sep', imageHash: hashA.toUpperCase(), imageBase64: imgA, cachedAt: '' },
    });
    const res = await resolveProductImagesWithCache([sepProd], {
      cache,
      fetcher: async () => {
        throw new Error('Should not fetch on valid cache hit');
      },
    });
    assertEqual(res.firestoreReads, 0, 'Warm cache hit = 0 reads');
    assertEqual(res.cacheHits, 1, 'Warm cache hit = 1 hit');
    assertEqual(res.products[0].imageUrl, imgA, 'Cached image returned');
    console.log('PASS: Warm cache hit (case-insensitive hash) = 0 reads');
  }

  // 5. Corrupted IndexedDB cache (stored imageHash claims hashA, actual bytes are imgB) MUST be rejected
  {
    const { cache, map } = createMemoryCache({
      'prod-sep': { productId: 'prod-sep', imageHash: hashA, imageBase64: imgB, cachedAt: '' },
    });
    const res = await resolveProductImagesWithCache([sepProd], {
      cache,
      fetcher: async () => ({ imageBase64: imgA, imageHash: hashA }),
    });
    assertEqual(res.cacheHits, 0, 'Corrupted cache MUST NOT count as hit');
    assertEqual(res.firestoreReads, 1, 'Must refetch valid image from remote');
    assertEqual(res.products[0].imageUrl, imgA, 'Must return verified remote image');
    assertEqual(map.get('prod-sep')?.imageBase64, imgA, 'Cache must be repaired with verified image');
    console.log('PASS: Corrupted IndexedDB cache rejected & repaired');
  }

  // 6. Remote image mismatch against product.imageHash (imgB returned when product expects hashA) MUST be rejected & NEVER cached
  {
    const { cache, map } = createMemoryCache();
    const res = await resolveProductImagesWithCache([sepProd], {
      cache,
      fetcher: async () => ({ imageBase64: imgB, imageHash: hashB }),
    });
    assertEqual(res.hashMismatchCount, 1, 'Mismatch against product.imageHash must increment hashMismatchCount');
    assertEqual(res.failedCount, 1, 'Mismatch must increment failedCount');
    assertEqual(res.products[0].imageUrl, '', 'Mismatched image MUST NOT be returned');
    assert(!map.has('prod-sep'), 'Mismatched image MUST NOT be saved to IndexedDB');
    console.log('PASS: Remote image mismatch vs product.imageHash rejected & not cached');
  }

  // 7. Remote productImages doc internal mismatch (doc.imageHash claims hashA, actual bytes are imgC) MUST be rejected & NEVER overwrite good cache
  {
    const { cache, map } = createMemoryCache({
      'prod-sep': { productId: 'prod-sep', imageHash: hashA, imageBase64: imgA, cachedAt: '' },
    });
    const updatedProd = { ...sepProd, imageHash: hashB };
    const res = await resolveProductImagesWithCache([updatedProd], {
      cache,
      fetcher: async () => ({ imageBase64: imgC, imageHash: hashB }),
    });
    assertEqual(res.hashMismatchCount, 1, 'Doc internal hash mismatch must be rejected');
    assertEqual(res.products[0].imageUrl, '', 'Tampered image MUST NOT be displayed');
    assertEqual(map.get('prod-sep')?.imageBase64, imgA, 'Existing valid cache entry must NOT be overwritten by unverified image');
    console.log('PASS: Remote doc internal hash mismatch rejected without overwriting valid cache');
  }

  // 8. Legacy fallback used ONLY if supplied and valid on mismatch/offline error
  {
    const { cache } = createMemoryCache();
    const res = await resolveProductImagesWithCache([sepProd], {
      cache,
      fetcher: async () => {
        throw new Error('offline');
      },
      legacyFallbacks: { 'prod-sep': '/assets/safe-fallback.webp' },
    });
    assertEqual(res.failedCount, 1, 'Offline error counted');
    assertEqual(res.products[0].imageUrl, '/assets/safe-fallback.webp', 'Valid legacy fallback applied safely');
    console.log('PASS: Safe legacy fallback applied on offline error');
  }

  // 9. Concurrent duplicate requests deduplicated & rejected promise never leaks unhandledRejection
  {
    const { cache } = createMemoryCache();
    let fetchCalls = 0;
    const rejectingFetcher = async (): Promise<RemoteProductImageRecord | null> => {
      fetchCalls += 1;
      await new Promise((r) => setTimeout(r, 10));
      throw new Error('network-down');
    };
    const [r1, r2] = await Promise.all([
      resolveProductImagesWithCache([sepProd], { cache, fetcher: rejectingFetcher }),
      resolveProductImagesWithCache([sepProd], { cache, fetcher: rejectingFetcher }),
    ]);
    assertEqual(fetchCalls, 1, 'Concurrent failing requests must deduplicate to 1');
    assertEqual(r1.failedCount, 1, 'Caller 1 receives handled error');
    assertEqual(r2.failedCount, 1, 'Caller 2 receives handled error');
    assertEqual(r1.products[0].imageUrl, '', 'No broken image leaked');
    console.log('PASS: Concurrent duplicate failing requests deduplicated & safely handled');
  }

  // 10. Hash change online fetches new image and replaces cache; offline rejects stale cache
  {
    const { cache, map } = createMemoryCache({
      'prod-sep': { productId: 'prod-sep', imageHash: hashA, imageBase64: imgA, cachedAt: '' },
    });
    const updatedProd = { ...sepProd, imageHash: hashB };
    const rOffline = await resolveProductImagesWithCache([updatedProd], {
      cache,
      fetcher: async () => {
        throw new Error('offline');
      },
    });
    assertEqual(rOffline.cacheHits, 0, 'Offline stale cache MUST NOT be served on hash change');
    assertEqual(rOffline.products[0].imageUrl, '', 'Stale image blocked offline');

    const rOnline = await resolveProductImagesWithCache([updatedProd], {
      cache,
      fetcher: async () => ({ imageBase64: imgB, imageHash: hashB }),
    });
    assertEqual(rOnline.firestoreReads, 1, 'Online hash change fetches 1 doc');
    assertEqual(rOnline.products[0].imageUrl, imgB, 'New verified image displayed');
    assertEqual(map.get('prod-sep')?.imageHash, hashB, 'Cache updated to new hash');
    console.log('PASS: Hash change blocks stale cache offline and updates cache online');
  }

  // 11. Firestore Standard estimator verification
  {
    const report = estimateProductImageSplitImpact([legacyProd, sepProd]);
    assertEqual(report.billingModel, 'firestore-standard-per-document', 'Must use Standard billing model');
    assertEqual(report.documentWrites.priceEditWritesBefore, 2, '2 docs = 2 writes before');
    assertEqual(report.documentWrites.priceEditWritesAfter, 2, '2 docs = 2 writes after');
    assertEqual(report.documentWrites.priceEditWriteCountSavings, 0, 'Must NOT claim price edit write-count savings');
    assertEqual(report.documentReads.coldFirstLoadBefore, 2, 'Cold reads before = 2');
    assertEqual(report.documentReads.coldFirstLoadAfter, 4, 'Cold reads after = 4');
    assertEqual(report.documentReads.warmCachedLoadAfter, 2, 'Warm reads after = 2');
    assertEqual(report.documentDeletes.priceEditDeletes, 0, 'Price edit deletes = 0');
    assertEqual(report.documentDeletes.imageReplaceDeletes, 0, 'Image replace deletes = 0');
    assertEqual(report.documentDeletes.safeMigrationDeletesBeforeVerify, 0, 'Safe migration deletes before verify = 0');
    assert(report.storageBytes.totalStorageBytesAfter >= report.storageBytes.totalStorageBytesBefore, 'Total storage includes metadata overhead');
    assert(report.storageBytes.productsCollectionBytesAfter < report.storageBytes.productsCollectionBytesBefore, '/products storage must shrink dramatically');
    assert(report.transferredBytes.catalogListPayloadSavingsBytes > 270000, 'Catalog list payload savings expected');
    assertEqual(report.migrationCost.totalMigrationWrites, 2, 'Migration writes = 2 per legacy Base64 doc');
    assertEqual(report.migrationCost.migrationDeletes, 0, 'Migration deletes = 0');
    assert(!JSON.stringify(report).includes('99.27'), 'Must not contain old 99.27% WU claim');
    console.log('PASS: estimateProductImageSplitImpact (Firestore Standard) verified');
  }

  console.log('ALL_IMAGE_UNIT_TESTS_PASSED');
}

void runTests().catch((err) => {
  console.error(err);
  throw err;
});
