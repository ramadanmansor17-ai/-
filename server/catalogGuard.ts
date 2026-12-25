import fs from 'node:fs';
import path from 'node:path';
import type { Category, OfferFlyer, Product, SellingMethod, StoreSettings } from '../src/types.ts';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_SETTINGS,
  INITIAL_PRODUCTS,
  OFFER_FLYERS,
} from '../src/data/seed.ts';
import {
  getEffectiveUnitPrice,
  isValidSellingMethod,
  normalizePriceBaseGrams,
  validateQuantityForMethod,
} from '../src/utils/sellingMethod.ts';
import { getProductOfferCountdownSnapshot } from '../src/utils/offerTimer.ts';
import { appendSecurityLog, pushSecurityAlert, saveBackupSnapshot } from './securityStore.ts';

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig {
  try {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirebaseAppletConfig>;
    return {
      projectId: parsed.projectId || '',
      apiKey: parsed.apiKey || '',
      firestoreDatabaseId: parsed.firestoreDatabaseId || '(default)',
    };
  } catch {
    return { projectId: '', apiKey: '', firestoreDatabaseId: '(default)' };
  }
}

export const FIREBASE_CONFIG = loadFirebaseConfig();
export const OWNER_ADMIN_EMAIL = 'ramadanmansor17@gmail.com';
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

interface CatalogSnapshotState {
  categories: Category[];
  products: Product[];
  flyers: OfferFlyer[];
  settings: StoreSettings;
  lastSyncedAt: string;
  source: 'seed' | 'firestore' | 'admin-sync';
}

const catalogState: CatalogSnapshotState = {
  categories: [...DEFAULT_CATEGORIES],
  products: [...INITIAL_PRODUCTS],
  flyers: [...OFFER_FLYERS],
  settings: { ...DEFAULT_SETTINGS },
  lastSyncedAt: new Date(0).toISOString(),
  source: 'seed',
};

let lastFirestoreFetchMs = 0;
let autoBackupIntervalStarted = false;

function decodeFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const obj = val as Record<string, unknown>;
  if ('stringValue' in obj) return obj.stringValue;
  if ('booleanValue' in obj) return obj.booleanValue;
  if ('integerValue' in obj) return Number(obj.integerValue);
  if ('doubleValue' in obj) return Number(obj.doubleValue);
  if ('timestampValue' in obj) return obj.timestampValue;
  if ('nullValue' in obj) return null;
  if ('arrayValue' in obj && obj.arrayValue && typeof obj.arrayValue === 'object') {
    const arr = (obj.arrayValue as { values?: unknown[] }).values;
    return Array.isArray(arr) ? arr.map(decodeFirestoreValue).filter((v) => v !== undefined) : [];
  }
  if ('mapValue' in obj && obj.mapValue && typeof obj.mapValue === 'object') {
    const fields = (obj.mapValue as { fields?: Record<string, unknown> }).fields;
    if (!fields) return {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDocument(doc: unknown): Record<string, unknown> | null {
  if (!doc || typeof doc !== 'object') return null;
  const d = doc as { name?: string; fields?: Record<string, unknown> };
  if (!d.fields) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(d.fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  if (!out.id && typeof d.name === 'string') {
    const parts = d.name.split('/');
    out.id = parts[parts.length - 1];
  }
  return out;
}

async function runFirestoreQuery(
  base: string,
  collectionId: string,
  maxDocs: number
): Promise<{ ok: true; docs: unknown[] } | { ok: false }> {
  try {
    const res = await fetch(`${base}:runQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          orderBy: [{ field: { fieldPath: 'sortOrder' }, direction: 'ASCENDING' }],
          limit: maxDocs,
        },
      }),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) {
      return { ok: false };
    }
    const rows = (await res.json()) as Array<{ document?: unknown }>;
    if (!Array.isArray(rows)) {
      return { ok: false };
    }
    const docs = rows.map((row) => row?.document).filter((doc) => doc !== undefined);
    return { ok: true, docs };
  } catch {
    return { ok: false };
  }
}

export async function refreshCatalogFromFirestore(force = false): Promise<boolean> {
  if (!FIREBASE_CONFIG.projectId) return false;
  const now = Date.now();
  if (!force && now - lastFirestoreFetchMs < 30_000) {
    return true;
  }
  lastFirestoreFetchMs = now;

  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    FIREBASE_CONFIG.projectId
  )}/databases/${encodeURIComponent(FIREBASE_CONFIG.firestoreDatabaseId)}/documents`;

  try {
    const settingsRes = await fetch(`${base}/settings/store`, {
      signal: AbortSignal.timeout(6000),
    });
    let hasCloudSettingsDoc = false;
    if (settingsRes.ok) {
      const docJson = await settingsRes.json();
      const decoded = decodeFirestoreDocument(docJson);
      if (decoded) {
        hasCloudSettingsDoc = true;
        catalogState.settings = {
          ...DEFAULT_SETTINGS,
          ...(decoded as Partial<StoreSettings>),
        };
      }
    }

    const [catsResult, prodsResult, flyersResult] = await Promise.all([
      runFirestoreQuery(base, 'categories', 200),
      runFirestoreQuery(base, 'products', 400),
      runFirestoreQuery(base, 'flyers', 100),
    ]);

    if (catsResult.ok) {
      const list = catsResult.docs
        .map(decodeFirestoreDocument)
        .filter((x): x is Record<string, unknown> => x !== null)
        .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
        .map((d) => ({
          id: String(d.id ?? ''),
          name: String(d.name ?? ''),
          isHidden: Boolean(d.isHidden),
          createdAt: String(d.createdAt ?? ''),
        }))
        .filter((c) => c.id && c.name);
      if (list.length > 0 || (hasCloudSettingsDoc && !catalogState.settings.isStoreClosed)) {
        catalogState.categories = list;
      }
    }

    if (prodsResult.ok) {
      const list = prodsResult.docs
        .map(decodeFirestoreDocument)
        .filter((x): x is Record<string, unknown> => x !== null)
        .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
        .map((d) => ({
          id: String(d.id ?? ''),
          imageUrl: String(d.imageUrl ?? ''),
          fallbackKind: d.fallbackKind as Product['fallbackKind'],
          name: String(d.name ?? ''),
          price: typeof d.price === 'number' && Number.isFinite(d.price) ? d.price : 0,
          oldPrice: typeof d.oldPrice === 'number' && Number.isFinite(d.oldPrice) ? d.oldPrice : undefined,
          categoryId: String(d.categoryId ?? ''),
          sellingMethod: isValidSellingMethod(d.sellingMethod) ? d.sellingMethod : undefined,
          customSellingUnit:
            typeof d.customSellingUnit === 'string' ? d.customSellingUnit : undefined,
          hideSellingMethodFromCustomer: Boolean(d.hideSellingMethodFromCustomer),
          priceBaseGrams:
            typeof d.priceBaseGrams === 'number' ? d.priceBaseGrams : undefined,
          sellingUnitCount:
            typeof d.sellingUnitCount === 'number' ? d.sellingUnitCount : undefined,
          sellingUnitCountLabel:
            typeof d.sellingUnitCountLabel === 'string' ? d.sellingUnitCountLabel : undefined,
          unit: typeof d.unit === 'string' ? d.unit : undefined,
          description: typeof d.description === 'string' ? d.description : undefined,
          origin: typeof d.origin === 'string' ? d.origin : undefined,
          weight: typeof d.weight === 'string' ? d.weight : undefined,
          offerStartDate: typeof d.offerStartDate === 'string' ? d.offerStartDate : undefined,
          offerEndDate: typeof d.offerEndDate === 'string' ? d.offerEndDate : undefined,
          availableBranches: Array.isArray(d.availableBranches)
            ? d.availableBranches.filter((b): b is string => typeof b === 'string')
            : undefined,
          brand: typeof d.brand === 'string' ? d.brand : undefined,
          hideFromSearch: Boolean(d.hideFromSearch),
          isActive: Boolean(d.isActive),
          isSpecialOffer: Boolean(d.isSpecialOffer),
          isNew: Boolean(d.isNew),
          needsDetails: Boolean(d.needsDetails),
          createdAt: String(d.createdAt ?? ''),
          updatedAt: String(d.updatedAt ?? ''),
        }))
        .filter((p) => p.id && p.name);

      if (list.length > 0 || (hasCloudSettingsDoc && !catalogState.settings.isStoreClosed)) {
        catalogState.products = list;
        catalogState.source = 'firestore';
        catalogState.lastSyncedAt = new Date().toISOString();
      }
    }

    if (flyersResult.ok) {
      const list = flyersResult.docs
        .map(decodeFirestoreDocument)
        .filter((x): x is Record<string, unknown> => x !== null)
        .sort((a, b) => Number(a.sortOrder ?? 0) - Number(b.sortOrder ?? 0))
        .map((d) => ({
          id: String(d.id ?? ''),
          imageUrl: String(d.imageUrl ?? ''),
          title: String(d.title ?? ''),
          subtitle: String(d.subtitle ?? ''),
          categoryId: typeof d.categoryId === 'string' ? d.categoryId : undefined,
        }))
        .filter((f) => f.id && f.title);
      catalogState.flyers = list;
    }

    return true;
  } catch {
    return false;
  }
}

export function getAuthoritativeCatalogSnapshot(): CatalogSnapshotState {
  return {
    ...catalogState,
    categories: [...catalogState.categories],
    products: [...catalogState.products],
    flyers: [...catalogState.flyers],
    settings: { ...catalogState.settings },
  };
}

export function applyAdminCatalogSnapshot(input: {
  categories?: unknown[];
  products?: unknown[];
  flyers?: unknown[];
  settings?: Record<string, unknown>;
}): void {
  if (Array.isArray(input.categories) && input.categories.length > 0) {
    const validCats = input.categories.filter(
      (c): c is Category =>
        Boolean(c) &&
        typeof (c as Category).id === 'string' &&
        ID_PATTERN.test((c as Category).id) &&
        typeof (c as Category).name === 'string'
    );
    if (validCats.length > 0) {
      catalogState.categories = validCats;
    }
  }

  if (Array.isArray(input.products)) {
    const existingImgById = new Map(catalogState.products.map((p) => [p.id, p.imageUrl]));
    const validProds = input.products
      .filter(
        (p): p is Product =>
          Boolean(p) &&
          typeof (p as Product).id === 'string' &&
          ID_PATTERN.test((p as Product).id) &&
          typeof (p as Product).name === 'string' &&
          typeof (p as Product).price === 'number' &&
          Number.isFinite((p as Product).price) &&
          (p as Product).price >= 0
      )
      .map((p) => ({
        ...p,
        imageUrl: p.imageUrl || existingImgById.get(p.id) || '',
      }));
    catalogState.products = validProds;
  }

  if (Array.isArray(input.flyers)) {
    const existingFlyerImgById = new Map(catalogState.flyers.map((f) => [f.id, f.imageUrl]));
    const validFlyers = input.flyers
      .filter(
        (f): f is OfferFlyer =>
          Boolean(f) &&
          typeof (f as OfferFlyer).id === 'string' &&
          ID_PATTERN.test((f as OfferFlyer).id) &&
          typeof (f as OfferFlyer).title === 'string'
      )
      .map((f) => ({
        ...f,
        imageUrl: f.imageUrl || existingFlyerImgById.get(f.id) || '',
      }));
    catalogState.flyers = validFlyers;
  }

  if (input.settings && typeof input.settings === 'object') {
    catalogState.settings = {
      ...DEFAULT_SETTINGS,
      ...(input.settings as Partial<StoreSettings>),
    };
  }

  catalogState.lastSyncedAt = new Date().toISOString();
  catalogState.source = 'admin-sync';
}

export interface AssistantCatalogItem {
  id: string;
  name: string;
  price: number;
  oldPrice?: number;
  unit?: string;
  weight?: string;
  brand?: string;
  category: string;
  isSpecialOffer?: boolean;
  isNew?: boolean;
  availableBranches?: string[];
}

/**
 * Prevents catalog/price poisoning against the Smart Assistant endpoint:
 * - Drops any item ID not present in the server's authoritative catalog (never trusts client-fabricated items).
 * - Excludes inactive products or products inside hidden categories.
 * - Uses ONLY authoritative server fields (name, price, oldPrice, unit, weight, brand, category, offers, branches).
 * - Logs and raises a security alert on fabricated items or tampered attributes.
 */
export function enforceAuthoritativeAssistantCatalog(
  rawItems: AssistantCatalogItem[],
  ip: string
): {
  items: AssistantCatalogItem[];
  tamperingDetected: boolean;
  droppedFakeCount: number;
  overriddenCount: number;
} {
  const byId = new Map(catalogState.products.map((p) => [p.id, p]));
  const catById = new Map(catalogState.categories.map((c) => [c.id, c.name]));
  const hiddenCatIds = new Set(
    catalogState.categories.filter((c) => Boolean(c.isHidden)).map((c) => c.id)
  );

  let tamperingDetected = false;
  let droppedFakeCount = 0;
  let overriddenCount = 0;
  const seenIds = new Set<string>();
  const verified: AssistantCatalogItem[] = [];

  for (const item of rawItems) {
    const authProd = byId.get(item.id);
    if (!authProd) {
      // Strictly reject and drop any product not found in the authoritative server catalog
      tamperingDetected = true;
      droppedFakeCount += 1;
      continue;
    }

    if (
      !authProd.isActive ||
      authProd.hideFromSearch ||
      hiddenCatIds.has(authProd.categoryId) ||
      !isProductOfferActiveNow(authProd, Date.now())
    ) {
      continue;
    }

    if (seenIds.has(authProd.id)) {
      continue;
    }
    seenIds.add(authProd.id);

    const serverCategory = catById.get(authProd.categoryId) || 'متنوع';
    const priceChanged = Math.abs((item.price ?? 0) - authProd.price) > 0.01;
    const oldPriceChanged =
      item.oldPrice !== undefined &&
      Math.abs(item.oldPrice - (authProd.oldPrice ?? 0)) > 0.01;
    const nameChanged = Boolean(item.name && item.name.trim() !== authProd.name.trim());
    const specialChanged =
      item.isSpecialOffer !== undefined && Boolean(item.isSpecialOffer) !== Boolean(authProd.isSpecialOffer);
    const branchesChanged =
      Array.isArray(item.availableBranches) &&
      JSON.stringify([...item.availableBranches].sort()) !==
        JSON.stringify([...(authProd.availableBranches ?? [])].sort());
    const categoryChanged =
      Boolean(item.category && item.category.trim() !== serverCategory.trim());

    if (priceChanged || oldPriceChanged || nameChanged || specialChanged || branchesChanged || categoryChanged) {
      tamperingDetected = true;
      overriddenCount += 1;
    }

    // Use exclusively authoritative server attributes (never fall back to client values)
    verified.push({
      id: authProd.id,
      name: authProd.name,
      price: authProd.price,
      oldPrice: authProd.oldPrice,
      unit: authProd.unit,
      weight: authProd.weight,
      brand: authProd.brand,
      category: serverCategory,
      isSpecialOffer: authProd.isSpecialOffer,
      isNew: authProd.isNew,
      availableBranches: authProd.availableBranches ? [...authProd.availableBranches] : undefined,
    });
  }

  if (tamperingDetected) {
    appendSecurityLog({
      category: 'cart_guard',
      action: droppedFakeCount > 0 ? 'assistant_fake_product_dropped' : 'assistant_price_tamper_blocked',
      actor: 'visitor',
      ip,
      severity: 'critical',
      details: `رُصد تلاعب بكتالوج المساعد الذكي: أُسقط ${droppedFakeCount} منتج غير موجود، وصُحّحت بيانات ${overriddenCount} منتج من الخادم.`,
    });
    pushSecurityAlert({
      severity: droppedFakeCount > 0 ? 'critical' : 'warning',
      category: 'price_tampering',
      ip,
      title: droppedFakeCount > 0 ? 'محاولة حقن منتجات وهمية في المساعد الذكي' : 'محاولة تلاعب بسعر/بيانات منتج في المساعد الذكي',
      message: `تم إسقاط ${droppedFakeCount} منتج وهمي وتصحيح ${overriddenCount} منتج بالاعتماد على بيانات الخادم الموثوقة فقط.`,
    });
  }

  return { items: verified, tamperingDetected, droppedFakeCount, overriddenCount };
}

export interface ServerCartItemInput {
  id: string;
  productId?: string;
  label?: string;
  quantity?: unknown;
  clientPrice?: unknown;
  sellingMethod?: unknown;
  customSellingUnit?: unknown;
  checked?: boolean;
}

export interface VerifiedCartLine {
  id: string;
  productId?: string;
  label: string;
  available: boolean;
  reason?: string;
  sellingMethod: SellingMethod;
  quantity: number;
  serverUnitPrice: number;
  serverLineTotal: number;
  priceTampered: boolean;
}

export interface ServerCartValidationResult {
  valid: boolean;
  storeClosed: boolean;
  currency: string;
  serverTotal: number;
  activeItemsCount: number;
  tamperedItemsCount: number;
  items: VerifiedCartLine[];
  warnings: string[];
}

function isProductOfferActiveNow(prod: Product, nowMs: number): boolean {
  if (!prod.isActive) return false;
  if (!prod.offerStartDate && !prod.offerEndDate) return true;
  const snap = getProductOfferCountdownSnapshot(prod.offerStartDate, prod.offerEndDate, nowMs);
  return snap.phase === 'active' || snap.phase === 'unscheduled';
}

export function validateCartOnServer(params: {
  rawItems: unknown;
  ip: string;
}): ServerCartValidationResult {
  const { rawItems, ip } = params;
  const nowMs = Date.now();
  const prodMap = new Map(catalogState.products.map((p) => [p.id, p]));
  const hiddenCatIds = new Set(
    catalogState.categories.filter((c) => Boolean(c.isHidden)).map((c) => c.id)
  );
  const storeClosed = Boolean(catalogState.settings.isStoreClosed);
  const currency = catalogState.settings.currency || 'JD';

  if (!Array.isArray(rawItems)) {
    return {
      valid: false,
      storeClosed,
      currency,
      serverTotal: 0,
      activeItemsCount: 0,
      tamperedItemsCount: 0,
      items: [],
      warnings: ['صيغة بيانات عربة التسوق غير صالحة.'],
    };
  }

  const lines: VerifiedCartLine[] = [];
  const warnings: string[] = [];
  let serverTotal = 0;
  let activeItemsCount = 0;
  let tamperedItemsCount = 0;

  for (const raw of rawItems.slice(0, 100)) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 128) : '';
    const productId = typeof obj.productId === 'string' ? obj.productId.trim().slice(0, 128) : '';
    const labelRaw = typeof obj.label === 'string' ? obj.label.trim().slice(0, 200) : '';
    const checked = Boolean(obj.checked);
    const clientPrice =
      typeof obj.clientPrice === 'number' && Number.isFinite(obj.clientPrice)
        ? obj.clientPrice
        : undefined;

    if (!id) continue;

    if (productId) {
      if (!ID_PATTERN.test(productId)) {
        tamperedItemsCount += 1;
        warnings.push(`معرّف منتج مشبوه تم رفضه: ${productId.slice(0, 24)}`);
        continue;
      }

      const prod = prodMap.get(productId);
      if (!prod) {
        lines.push({
          id,
          productId,
          label: labelRaw || 'منتج غير متوفر',
          available: false,
          reason: 'المنتج غير موجود في قاعدة البيانات الحالية.',
          sellingMethod: 'piece',
          quantity: 1,
          serverUnitPrice: 0,
          serverLineTotal: 0,
          priceTampered: false,
        });
        continue;
      }

      const catHidden = hiddenCatIds.has(prod.categoryId);
      const offerActive = isProductOfferActiveNow(prod, nowMs);
      const available = !storeClosed && !catHidden && offerActive;

      const method: SellingMethod = isValidSellingMethod(prod.sellingMethod)
        ? prod.sellingMethod
        : 'piece';
      const priceBaseGrams =
        method === 'kg' ? normalizePriceBaseGrams(prod.priceBaseGrams) : undefined;
      const customUnit = method === 'other' ? prod.customSellingUnit : undefined;

      const qtyCheck = validateQuantityForMethod(
        typeof obj.quantity === 'number' || typeof obj.quantity === 'string' ? obj.quantity : 1,
        method,
        customUnit,
        { priceBaseGrams, hideSellingMethod: prod.hideSellingMethodFromCustomer }
      );

      const safeQty = qtyCheck.valid ? qtyCheck.value : 1;
      if (!qtyCheck.valid && qtyCheck.error) {
        warnings.push(`${prod.name}: ${qtyCheck.error}`);
      }

      const serverUnitPrice = getEffectiveUnitPrice(prod.price, method, priceBaseGrams);
      const lineTotal = available && serverUnitPrice > 0
        ? Math.round(serverUnitPrice * safeQty * 100) / 100
        : 0;

      const priceTampered =
        clientPrice !== undefined &&
        Math.abs(clientPrice - serverUnitPrice) > 0.02;

      if (priceTampered) {
        tamperedItemsCount += 1;
        warnings.push(`تم تصحيح سعر «${prod.name}» وفق تسعيرة الخادم الرسمية (${serverUnitPrice} ${currency}).`);
      }

      if (!checked && available) {
        serverTotal = Math.round((serverTotal + lineTotal) * 100) / 100;
        activeItemsCount += 1;
      }

      lines.push({
        id,
        productId,
        label: prod.name,
        available,
        reason: !available
          ? storeClosed
            ? 'المتجر مقفل حالياً'
            : 'انتهى العرض أو تم إخفاء المنتج'
          : undefined,
        sellingMethod: method,
        quantity: safeQty,
        serverUnitPrice,
        serverLineTotal: lineTotal,
        priceTampered,
      });
    } else {
      // Manual / unlinked shopping list note — never trusts clientPrice for total
      const method: SellingMethod = isValidSellingMethod(obj.sellingMethod)
        ? obj.sellingMethod
        : 'piece';
      const qtyCheck = validateQuantityForMethod(
        typeof obj.quantity === 'number' || typeof obj.quantity === 'string' ? obj.quantity : 1,
        method,
        typeof obj.customSellingUnit === 'string' ? obj.customSellingUnit : undefined
      );
      if (clientPrice !== undefined && clientPrice > 0) {
        tamperedItemsCount += 1;
      }
      lines.push({
        id,
        label: labelRaw || 'صنف يدوي',
        available: true,
        sellingMethod: method,
        quantity: qtyCheck.valid ? qtyCheck.value : 1,
        serverUnitPrice: 0,
        serverLineTotal: 0,
        priceTampered: Boolean(clientPrice && clientPrice > 0),
      });
    }
  }

  if (tamperedItemsCount > 0) {
    appendSecurityLog({
      category: 'cart_guard',
      action: 'cart_price_tamper_detected',
      actor: 'visitor',
      ip,
      severity: 'critical',
      details: `رُصدت ${tamperedItemsCount} حالة تعديل سعر غير مطابقة للخادم داخل عربة التسوق وتم فرض السعر الرسمي.`,
    });
    pushSecurityAlert({
      severity: 'warning',
      category: 'cart_tampering',
      ip,
      title: 'محاولة التلاعب بأسعار السلة',
      message: `تم اكتشاف وتصحيح ${tamperedItemsCount} سعر غير مطابق للسجل الرسمي في السلة.`,
    });
  }

  return {
    valid: true,
    storeClosed,
    currency,
    serverTotal,
    activeItemsCount,
    tamperedItemsCount,
    items: lines,
    warnings,
  };
}

export function createCatalogBackupNow(
  trigger: 'auto' | 'manual' | 'pre-restore',
  ip?: string,
  analytics?: {
    dailyVisits?: unknown[];
    searchStats?: unknown[];
    searchQueries?: unknown[];
    productSearches?: unknown[];
    securityLogs?: unknown[];
  }
) {
  return saveBackupSnapshot({
    trigger,
    categories: catalogState.categories,
    products: catalogState.products,
    flyers: catalogState.flyers,
    settings: catalogState.settings as unknown as Record<string, unknown>,
    analytics,
    ip,
  });
}

export function startAutoBackupScheduler(): void {
  if (autoBackupIntervalStarted) return;
  autoBackupIntervalStarted = true;

  // Sync catalog from Firestore on boot, then create initial snapshot
  void refreshCatalogFromFirestore(true).then(() => {
    try {
      createCatalogBackupNow('auto', '127.0.0.1');
    } catch {
      // ignore disk backup error on boot
    }
  });

  // Automated regular backups every 6 hours + catalog refresh
  const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
  const timer = setInterval(() => {
    void refreshCatalogFromFirestore(true).then(() => {
      try {
        createCatalogBackupNow('auto', '127.0.0.1');
      } catch {
        // ignore scheduled backup failure
      }
    });
  }, SIX_HOURS_MS);
  timer.unref();
}
