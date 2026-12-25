import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
} from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';
import { hashString64, ensureSyncId } from './deltaSync';
import { storage } from './firebase';
import {
  idbGetUploadedImageCache,
  idbPutUploadedImageCache,
} from './localIndexedDb';

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_PRODUCT_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_FLYER_IMAGE_BYTES = 5 * 1024 * 1024;

export interface StorageUploadResult {
  url: string;
  path: string;
  contentHash: string;
  reusedFromCache: boolean;
}

export interface StorageAvailabilityResult {
  available: boolean;
  reason?: string;
  code?: 'bucket_missing' | 'permission_denied' | 'network' | 'unknown';
}

export function isDataUrlImage(url: string | undefined | null): boolean {
  return typeof url === 'string' && /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(url.trim());
}

export function isOwnFirebaseStorageUrl(url: string | undefined | null): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  const bucket = firebaseConfig.storageBucket;
  if (!bucket) return false;
  return (
    trimmed.startsWith(`https://firebasestorage.googleapis.com/v0/b/${bucket}/o/`) ||
    trimmed.startsWith(`https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket)}/o/`)
  );
}

/**
 * Extracts the Storage object path from one of this project's download URLs.
 * Returns null for external URLs, /assets/* paths, or data URLs so we never delete foreign files.
 */
export function extractOwnStoragePathFromUrl(url: string | undefined | null): string | null {
  if (!isOwnFirebaseStorageUrl(url)) return null;
  const trimmed = (url as string).trim();
  const marker = '/o/';
  const start = trimmed.indexOf(marker);
  if (start === -1) return null;
  const rest = trimmed.slice(start + marker.length);
  const queryIdx = rest.indexOf('?');
  const encodedPath = queryIdx === -1 ? rest : rest.slice(0, queryIdx);
  if (!encodedPath) return null;
  try {
    const decoded = decodeURIComponent(encodedPath);
    if (decoded.startsWith('products/') || decoded.startsWith('flyers/')) {
      return decoded;
    }
    return null;
  } catch {
    return null;
  }
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string; ext: string } {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    dataUrl.trim()
  );
  if (!match) {
    throw new Error('صيغة الصورة غير مدعومة للرفع إلى Storage.');
  }
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
    throw new Error('صيغة الصورة يجب أن تكون JPG أو PNG أو WebP.');
  }
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const b64 = match[2].replace(/\s+/g, '');

  const binary =
    typeof atob === 'function'
      ? atob(b64)
      : Buffer.from(b64, 'base64').toString('binary');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { blob: new Blob([bytes], { type: mimeType }), mimeType, ext };
}

export function isStorageBucketNotFoundError(err: unknown): boolean {
  const code = (err as { code?: string })?.code || '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    code === 'storage/bucket-not-found' ||
    msg.includes('storage/bucket-not-found') ||
    msg.includes('Not Found') ||
    msg.includes('404')
  );
}

export function formatStorageErrorArabic(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (isStorageBucketNotFoundError(err)) {
    return 'خدمة Firebase Storage غير مفعّلة بعد على هذا المشروع. فعّلها من Firebase Console ← Storage ← Get Started (خطة Blaze)، ثم أعد المحاولة. تم الاحتفاظ بالصور الحالية محلياً دون أي فقدان.';
  }
  if (code === 'storage/unauthorized') {
    return 'لا تملك صلاحية رفع الصور إلى Firebase Storage. تأكد من ربط حساب Google للمالك ونشر ملف storage.rules.';
  }
  if (code === 'storage/quota-exceeded') {
    return 'تم تجاوز حصة Firebase Storage اليومية. تم الاحتفاظ بالصور محلياً.';
  }
  if (code === 'storage/retry-limit-exceeded' || code === 'storage/canceled') {
    return 'انقطع الاتصال أثناء رفع الصورة. تم الاحتفاظ بها محلياً ويمكنك إعادة المحاولة.';
  }
  return err instanceof Error ? err.message : 'تعذر رفع الصورة إلى Firebase Storage.';
}

/**
 * Lightweight read-only probe checking whether the project's Storage bucket is active.
 * Never performs any write or upload.
 */
export async function probeFirebaseStorageAvailability(): Promise<StorageAvailabilityResult> {
  const bucket = firebaseConfig.storageBucket;
  const apiKey = firebaseConfig.apiKey;
  if (!bucket || !apiKey) {
    return {
      available: false,
      code: 'bucket_missing',
      reason: 'إعدادات storageBucket غير موجودة في firebase-applet-config.json.',
    };
  }
  try {
    const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
      bucket
    )}/o?maxResults=1&key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url);
    if (res.status === 404) {
      return {
        available: false,
        code: 'bucket_missing',
        reason:
          'خدمة Firebase Storage غير مفعّلة بعد على المشروع axial-respect-96t0w (404). افتح Firebase Console ← Storage ← Get Started لتفعيلها، وتبقى صورك الحالية محفوظة بالكامل دون فقدان.',
      };
    }
    if (res.status === 200 || res.status === 403) {
      // 403 means bucket EXISTS and security rules are active (public listing is properly blocked!)
      return { available: true };
    }
    return {
      available: false,
      code: 'unknown',
      reason: `استجاب Firebase Storage بحالة غير متوقعة (${res.status}).`,
    };
  } catch {
    return {
      available: false,
      code: 'network',
      reason: 'تعذر الوصول إلى Firebase Storage بسبب انقطاع الإنترنت.',
    };
  }
}

/**
 * Uploads a compressed Base64 data URL image to Firebase Storage under an immutable
 * versioned path (`products/{id}/{ts}-{hash}.{ext}` or `flyers/{id}/{ts}-{hash}.{ext}`).
 * Checks IndexedDB uploadCache first so identical images are never re-uploaded.
 */
export async function uploadImageDataUrlToStorage(
  kind: 'products' | 'flyers',
  itemId: string,
  dataUrl: string
): Promise<StorageUploadResult> {
  const trimmed = dataUrl.trim();
  const contentHash = hashString64(trimmed);

  // Deduplicate identical images already uploaded in a previous sync
  const cached = await idbGetUploadedImageCache(contentHash);
  if (cached && cached.url && isOwnFirebaseStorageUrl(cached.url)) {
    return {
      url: cached.url,
      path: cached.path,
      contentHash,
      reusedFromCache: true,
    };
  }

  const { blob, mimeType, ext } = dataUrlToBlob(trimmed);
  const maxBytes = kind === 'products' ? MAX_PRODUCT_IMAGE_BYTES : MAX_FLYER_IMAGE_BYTES;
  if (blob.size > maxBytes) {
    throw new Error(
      `حجم الصورة (${Math.round(blob.size / 1024)} KB) يتجاوز الحد المسموح (${Math.round(
        maxBytes / 1024
      )} KB).`
    );
  }

  const safeId = ensureSyncId(itemId, kind === 'products' ? 'prod' : 'flyer');
  const fileName = `${Date.now()}-${contentHash}.${ext}`;
  const objectPath = `${kind}/${safeId}/${fileName}`;
  const storageRef = ref(storage, objectPath);

  await uploadBytes(storageRef, blob, {
    contentType: mimeType,
    cacheControl: 'public,max-age=31536000,immutable',
    customMetadata: {
      itemId: safeId,
      contentHash,
    },
  });

  const downloadUrl = await getDownloadURL(storageRef);

  await idbPutUploadedImageCache({
    contentHash,
    url: downloadUrl,
    path: objectPath,
    sizeBytes: blob.size,
    uploadedAt: new Date().toISOString(),
  });

  return {
    url: downloadUrl,
    path: objectPath,
    contentHash,
    reusedFromCache: false,
  };
}

/**
 * Safely deletes an old Firebase Storage object strictly AFTER the new image URL
 * has been committed to Firestore (or after the product/flyer doc was deleted).
 * Never throws on `object-not-found` and never touches external or /assets URLs.
 */
export async function deleteStorageImageByUrl(url: string | undefined | null): Promise<boolean> {
  const path = extractOwnStoragePathFromUrl(url);
  if (!path) return false;
  try {
    await deleteObject(ref(storage, path));
    return true;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'storage/object-not-found') return false;
    console.warn('Could not delete old Storage image:', path, code || err);
    return false;
  }
}

export function getFirebaseStorageConsoleUrl(): string {
  return `https://console.firebase.google.com/project/${firebaseConfig.projectId}/storage`;
}
