import type {
  CatalogBackup,
  Category,
  OfferFlyer,
  Product,
  ProductStatus,
  StoreSettings,
} from '../types';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_SETTINGS,
  INITIAL_PRODUCTS,
  OFFER_FLYERS,
} from '../data/seed';
import { getReviewedSellingMethod } from '../data/sellingMethodsSeed';
import { isValidSellingMethod } from './sellingMethod';

const STORAGE_KEYS = {
  products: 'emran_mall_products_v8',
  categories: 'emran_mall_categories_v7',
  legacyCategoriesV6: 'emran_mall_categories_v6',
  legacyCategoriesV5: 'emran_mall_categories_v5',
  legacyCategoriesV4: 'emran_mall_categories_v4',
  flyers: 'emran_mall_flyers_v2',
  settings: 'emran_mall_settings_v3',
  adminSession: 'emran_mall_admin_unlocked_v1',
} as const;

const FIXED_ADMIN_SALT = 'emran-mall-fixed-salt-v1';
const FIXED_ADMIN_HASH = '681d2eb1a0770a7eb6847a1257a79b6241598601b4d549a92a4177e50e588d3c';

export function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function safeRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeWrite<T>(key: string, value: T): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function loadProducts(): Product[] {
  const stored = safeRead<Product[] | null>(STORAGE_KEYS.products, null);
  if (Array.isArray(stored)) {
    return stored.map((product) => {
      if (isValidSellingMethod(product.sellingMethod)) return product;
      const reviewed = getReviewedSellingMethod(product.id);
      return reviewed ? { ...product, sellingMethod: reviewed } : product;
    });
  }
  return INITIAL_PRODUCTS;
}

export function saveProducts(products: Product[]): boolean {
  return safeWrite(STORAGE_KEYS.products, products);
}

function ensureSpecialCategoryFirst(list: Category[]): Category[] {
  const specialDef = DEFAULT_CATEGORIES.find((c) => c.id === 'cat-special');
  if (!specialDef) return list;
  const exists = list.some(
    (c) => c.id === specialDef.id || c.name.trim() === specialDef.name.trim()
  );
  if (exists) return list;
  return [specialDef, ...list];
}

export function isSpecialOffersCategory(cat: Pick<Category, 'id' | 'name'>): boolean {
  const normName = cat.name.trim();
  return cat.id === 'cat-special' || normName === 'العروض الخاصة';
}

export function isProduceCategory(cat: Pick<Category, 'id' | 'name'>): boolean {
  const normName = cat.name.trim();
  return (
    cat.id === 'cat-produce' ||
    normName === 'الخضار والفواكه' ||
    normName === 'خضار وفواكه'
  );
}

export function isAllowedCategoryWhenClosed(cat: Pick<Category, 'id' | 'name'>): boolean {
  return isSpecialOffersCategory(cat) || isProduceCategory(cat);
}

export function loadCategories(): Category[] {
  const stored = safeRead<Category[] | null>(STORAGE_KEYS.categories, null);
  if (Array.isArray(stored) && stored.length > 0) {
    const withSpecial = ensureSpecialCategoryFirst(stored);
    if (withSpecial.length !== stored.length) {
      safeWrite(STORAGE_KEYS.categories, withSpecial);
    }
    return withSpecial;
  }

  const legacy =
    safeRead<Category[] | null>(STORAGE_KEYS.legacyCategoriesV6, null) ??
    safeRead<Category[] | null>(STORAGE_KEYS.legacyCategoriesV5, null) ??
    safeRead<Category[] | null>(STORAGE_KEYS.legacyCategoriesV4, null);
  if (Array.isArray(legacy) && legacy.length > 0) {
    const ensureIds = ['cat-frozen', 'cat-rice-sugar', 'cat-oils', 'cat-juices', 'cat-pantry'];
    const migrated = [...legacy];
    for (const id of ensureIds) {
      const def = DEFAULT_CATEGORIES.find((c) => c.id === id);
      if (!def) continue;
      const exists = migrated.some(
        (c) => c.id === def.id || c.name.trim() === def.name.trim()
      );
      if (!exists) migrated.push(def);
    }
    const withSpecial = ensureSpecialCategoryFirst(migrated);
    safeWrite(STORAGE_KEYS.categories, withSpecial);
    return withSpecial;
  }

  return DEFAULT_CATEGORIES;
}

export function saveCategories(categories: Category[]): boolean {
  return safeWrite(STORAGE_KEYS.categories, categories);
}

export function loadFlyers(): OfferFlyer[] {
  const stored = safeRead<OfferFlyer[] | null>(STORAGE_KEYS.flyers, null);
  return Array.isArray(stored) && stored.length > 0 ? stored : OFFER_FLYERS;
}

export function saveFlyers(flyers: OfferFlyer[]): boolean {
  return safeWrite(STORAGE_KEYS.flyers, flyers);
}

export function isPrivatePreviewUrl(url?: string): boolean {
  if (!url || !url.trim()) return true;
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.includes('ais-dev-') ||
    trimmed.includes('ais-pre-') ||
    trimmed.includes('emran-mall.example.com') ||
    trimmed.includes('localhost') ||
    trimmed.includes('127.0.0.1')
  );
}

export function resolvePublicStoreUrl(storedUrl?: string): string {
  const cleaned = typeof storedUrl === 'string' ? storedUrl.trim() : '';
  const currentUrl =
    typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';

  // Keep a valid public URL saved by the owner
  if (cleaned && !isPrivatePreviewUrl(cleaned)) {
    return cleaned;
  }

  // When running on the real published site, automatically replace any stale preview link
  if (currentUrl && !isPrivatePreviewUrl(currentUrl)) {
    return currentUrl;
  }

  return cleaned || currentUrl || DEFAULT_SETTINGS.publicUrl;
}

export function loadSettings(): StoreSettings {
  const stored = safeRead<Partial<StoreSettings> | null>(STORAGE_KEYS.settings, null);
  if (!stored) return DEFAULT_SETTINGS;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    publicUrl: resolvePublicStoreUrl(stored.publicUrl),
  };
}

export function saveSettings(settings: StoreSettings): boolean {
  return safeWrite(STORAGE_KEYS.settings, settings);
}

export function isAdminSessionUnlocked(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEYS.adminSession) === '1';
  } catch {
    return false;
  }
}

export function setAdminSessionUnlocked(unlocked: boolean): void {
  try {
    if (unlocked) {
      sessionStorage.setItem(STORAGE_KEYS.adminSession, '1');
    } else {
      sessionStorage.removeItem(STORAGE_KEYS.adminSession);
    }
  } catch {
    // ignore storage errors
  }
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyFixedAdminPassword(password: string): Promise<boolean> {
  const candidate = await sha256Hex(`${FIXED_ADMIN_SALT}:${password.trim()}`);
  return candidate === FIXED_ADMIN_HASH;
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getProductStatus(product: Product): ProductStatus {
  if (!product.isActive) return 'hidden';
  const today = getTodayISO();
  if (product.offerEndDate && product.offerEndDate < today) {
    return 'expired';
  }
  if (product.offerStartDate && product.offerStartDate > today) {
    return 'upcoming';
  }
  return 'active';
}

export function formatPrice(amount: number): string {
  if (!Number.isFinite(amount)) return '0';
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

export function formatArabicDate(isoDate?: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    return isoDate;
  }
}

export function formatShortArabicDate(isoDate?: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      day: 'numeric',
      month: 'short',
    }).format(date);
  } catch {
    return isoDate;
  }
}

export function getDiscountPercent(price: number, oldPrice?: number): number | null {
  if (!oldPrice || oldPrice <= price || oldPrice <= 0) return null;
  return Math.round(((oldPrice - price) / oldPrice) * 100);
}

export function normalizeBranchName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function normalizeBranchList(list?: unknown, maxCount = 20): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const cleaned = normalizeBranchName(raw);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function formatBranchAvailabilityLabel(branches?: string[]): string {
  const list = normalizeBranchList(branches, 10);
  if (list.length === 0) return 'جميع الأفرع';
  if (list.length === 1) return `${list[0]} فقط`;
  return `${list.join('، ')} فقط`;
}

export function collectKnownBranches(settingsBranches?: string[], products: Product[] = []): string[] {
  const combined: string[] = [];
  if (Array.isArray(settingsBranches)) combined.push(...settingsBranches);
  for (const p of products) {
    if (Array.isArray(p.availableBranches)) {
      combined.push(...p.availableBranches);
    }
  }
  return normalizeBranchList(combined, 20);
}

export function normalizeSavedCountLabel(label: string): string {
  return label.replace(/\s+/g, ' ').trim().slice(0, 60);
}

export function normalizeSavedCountLabels(list?: unknown, maxCount = 30): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    if (typeof raw !== 'string') continue;
    const cleaned = normalizeSavedCountLabel(raw);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= maxCount) break;
  }
  return out;
}

export function collectKnownCountLabels(
  settingsLabels?: string[],
  products: Product[] = []
): string[] {
  const combined: string[] = [];
  if (Array.isArray(settingsLabels)) combined.push(...settingsLabels);
  for (const p of products) {
    if (typeof p.sellingUnitCountLabel === 'string' && p.sellingUnitCountLabel.trim()) {
      combined.push(p.sellingUnitCountLabel);
    }
  }
  return normalizeSavedCountLabels(combined, 30);
}

/**
 * Compresses an uploaded photo from phone gallery/desktop into a crisp WebP/JPEG data URL
 * so images persist reliably inside localStorage.
 */
export function compressImageFile(
  file: File,
  maxDimension = 1080,
  quality = 0.88,
  maxDataUrlLength = 285000
): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('يرجى اختيار ملف صورة صالح (JPG أو PNG أو WebP).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الصورة المختارة.'));
    reader.onload = () => {
      const src = reader.result as string;
      const img = new Image();
      img.onerror = () => reject(new Error('تعذر معالجة ملف الصورة.'));
      img.onload = () => {
        const renderAt = (maxDim: number, q: number): string => {
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('تعذر ضغط الصورة في هذا المتصفح.');
          }
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          const webp = canvas.toDataURL('image/webp', q);
          return webp.startsWith('data:image/webp')
            ? webp
            : canvas.toDataURL('image/jpeg', q);
        };

        try {
          let result = renderAt(maxDimension, quality);
          let currentQuality = quality;
          let currentDim = maxDimension;
          // Preserve maximum crispness while staying safely below the cloud field limit
          while (result.length > maxDataUrlLength && (currentQuality > 0.6 || currentDim > 800)) {
            if (currentQuality > 0.62) {
              currentQuality = Math.max(0.58, Number((currentQuality - 0.08).toFixed(2)));
            } else {
              currentDim = Math.max(760, Math.round(currentDim * 0.85));
            }
            result = renderAt(currentDim, currentQuality);
          }
          resolve(result);
        } catch (err) {
          reject(err instanceof Error ? err : new Error('تعذر معالجة ملف الصورة.'));
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export function exportCatalogBackup(
  categories: Category[],
  products: Product[],
  settings: StoreSettings
): void {
  const backup: CatalogBackup = {
    version: 1,
    exportedAt: new Date().toISOString(),
    categories,
    products,
    settings,
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `emran-mall-backup-${getTodayISO()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseCatalogBackup(rawText: string): CatalogBackup {
  const parsed = JSON.parse(rawText) as Partial<CatalogBackup>;
  if (!Array.isArray(parsed.categories) || !Array.isArray(parsed.products)) {
    throw new Error('ملف النسخة الاحتياطية غير صالح أو ينقصه بيانات المنتجات والأقسام.');
  }
  const validCategories = parsed.categories.filter(
    (c): c is Category => typeof c?.id === 'string' && typeof c?.name === 'string'
  );
  const validProducts = parsed.products.filter(
    (p): p is Product =>
      typeof p?.id === 'string' &&
      typeof p?.name === 'string' &&
      typeof p?.price === 'number' &&
      Number.isFinite(p.price)
  );
  if (validCategories.length === 0) {
    throw new Error('يجب أن تحتوي النسخة الاحتياطية على قسم واحد على الأقل.');
  }
  return {
    version: 1,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    categories: validCategories,
    products: validProducts,
    settings: {
      ...DEFAULT_SETTINGS,
      ...(parsed.settings ?? {}),
    },
  };
}
