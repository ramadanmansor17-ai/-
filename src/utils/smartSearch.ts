import type { Category, ImageSearchAnalysis, Product, SellingMethod } from '../types';
import { formatPrice } from './storage';
import {
  coerceQuantityForMethod,
  formatCartQuantityDisplay,
  formatCountPhrase,
  formatRawQuantityNumber,
  formatSellingUnitWithCount,
  getDefaultQuantityForMethod,
  getEffectiveSellingUnitCount,
  getEffectiveUnitPrice,
  isBundleCountApplicable,
  isSubKiloOffer,
  isValidSellingMethod,
  normalizeDigitsString,
  normalizePriceBaseGrams,
  normalizeSellingUnitCount,
  normalizeSellingUnitCountLabel,
} from './sellingMethod';

const RECENT_SEARCHES_KEY = 'emran_mall_recent_searches_v1';
const FAVORITES_KEY = 'emran_mall_favorites_v1';
const SHOPPING_LIST_KEY = 'emran_mall_shopping_list_v1';
const MAX_RECENT_SEARCHES = 10;

export interface ShoppingListItem {
  id: string;
  label: string;
  productId?: string;
  price?: number;
  /** Explicit selling method — strictly independent from packageWeight */
  sellingMethod?: SellingMethod;
  /** Custom unit label when sellingMethod === 'other' */
  customSellingUnit?: string;
  /** When true, hides the selling method label from customer views */
  hideSellingMethodFromCustomer?: boolean;
  /** Sub-kilo base gram weight (1..999) when sellingMethod === 'kg' and offer price is for < 1 kg */
  priceBaseGrams?: number;
  /** Bundle unit count (2..999) when offer price covers multiple units of sellingMethod */
  sellingUnitCount?: number;
  /** Optional custom wording displayed alongside the unit count */
  sellingUnitCountLabel?: string;
  /** Fixed package weight or volume displayed for customer info (e.g. 3.5 كغم, 1 لتر) */
  packageWeight?: string;
  /** Optional legacy unit text */
  unit?: string;
  quantity?: number;
  imageUrl?: string;
  fallbackKind?: Product['fallbackKind'];
  checked: boolean;
  addedAt: string;
}

export function resolveItemSellingMethod(
  item: Pick<
    ShoppingListItem,
    | 'sellingMethod'
    | 'customSellingUnit'
    | 'hideSellingMethodFromCustomer'
    | 'priceBaseGrams'
    | 'sellingUnitCount'
    | 'sellingUnitCountLabel'
    | 'unit'
  >,
  linkedProduct?: Product
): {
  sellingMethod: SellingMethod;
  customSellingUnit?: string;
  priceBaseGrams?: number;
  sellingUnitCount?: number;
  sellingUnitCountLabel?: string;
  hideSellingMethodFromCustomer: boolean;
} {
  const hideSellingMethodFromCustomer = Boolean(
    linkedProduct?.hideSellingMethodFromCustomer ?? item.hideSellingMethodFromCustomer
  );
  if (linkedProduct && isValidSellingMethod(linkedProduct.sellingMethod)) {
    const method = linkedProduct.sellingMethod;
    return {
      sellingMethod: method,
      customSellingUnit: method === 'other' ? linkedProduct.customSellingUnit : undefined,
      priceBaseGrams:
        method === 'kg'
          ? normalizePriceBaseGrams(linkedProduct.priceBaseGrams ?? item.priceBaseGrams)
          : undefined,
      sellingUnitCount: getEffectiveSellingUnitCount({
        sellingUnitCount: linkedProduct.sellingUnitCount ?? item.sellingUnitCount,
        sellingMethod: method,
        unit: linkedProduct.unit ?? item.unit,
      }),
      sellingUnitCountLabel: isBundleCountApplicable(method)
        ? normalizeSellingUnitCountLabel(
            linkedProduct.sellingUnitCountLabel ?? item.sellingUnitCountLabel
          )
        : undefined,
      hideSellingMethodFromCustomer,
    };
  }
  if (isValidSellingMethod(item.sellingMethod)) {
    return {
      sellingMethod: item.sellingMethod,
      customSellingUnit: item.sellingMethod === 'other' ? item.customSellingUnit : undefined,
      priceBaseGrams:
        item.sellingMethod === 'kg' ? normalizePriceBaseGrams(item.priceBaseGrams) : undefined,
      sellingUnitCount: getEffectiveSellingUnitCount({
        sellingUnitCount: item.sellingUnitCount,
        sellingMethod: item.sellingMethod,
        unit: item.unit,
      }),
      sellingUnitCountLabel: isBundleCountApplicable(item.sellingMethod)
        ? normalizeSellingUnitCountLabel(item.sellingUnitCountLabel)
        : undefined,
      hideSellingMethodFromCustomer,
    };
  }
  // Safe discrete default — NEVER infers selling method from name or package weight.
  return {
    sellingMethod: 'piece',
    sellingUnitCount: getEffectiveSellingUnitCount({
      sellingUnitCount: item.sellingUnitCount,
      sellingMethod: 'piece',
      unit: item.unit,
    }),
    sellingUnitCountLabel: normalizeSellingUnitCountLabel(item.sellingUnitCountLabel),
    hideSellingMethodFromCustomer,
  };
}

export function getEffectiveShoppingUnitPrice(
  item: Pick<ShoppingListItem, 'price' | 'sellingMethod' | 'priceBaseGrams'>,
  linkedProduct?: Product
): number {
  if (linkedProduct && linkedProduct.price > 0) {
    const method = isValidSellingMethod(linkedProduct.sellingMethod)
      ? linkedProduct.sellingMethod
      : item.sellingMethod;
    const baseGrams =
      method === 'kg'
        ? normalizePriceBaseGrams(linkedProduct.priceBaseGrams ?? item.priceBaseGrams)
        : undefined;
    return getEffectiveUnitPrice(linkedProduct.price, method, baseGrams);
  }
  return item.price && item.price > 0 ? item.price : 0;
}

export function parseFlexibleQuantity(raw: string | number): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 1000) / 1000 : 1;
  }
  const normalized = normalizeDigitsString(raw);
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 1000) / 1000 : 1;
}

export function getShoppingItemQuantity(
  item: Pick<ShoppingListItem, 'quantity' | 'sellingMethod' | 'priceBaseGrams'>,
  overrideMethod?: SellingMethod,
  overridePriceBaseGrams?: number
): number {
  const method = overrideMethod ?? item.sellingMethod;
  const baseGrams = overridePriceBaseGrams ?? item.priceBaseGrams;
  if (item.quantity === undefined) {
    return getDefaultQuantityForMethod(method, baseGrams);
  }
  return coerceQuantityForMethod(item.quantity, method, baseGrams);
}

export function getShoppingItemTotal(
  item: Pick<ShoppingListItem, 'price' | 'quantity' | 'sellingMethod' | 'priceBaseGrams'>,
  overrideMethod?: SellingMethod,
  linkedProduct?: Product
): number {
  const unitPrice = getEffectiveShoppingUnitPrice(item, linkedProduct);
  if (unitPrice <= 0) return 0;
  const baseGrams =
    (overrideMethod ?? item.sellingMethod) === 'kg'
      ? normalizePriceBaseGrams(linkedProduct?.priceBaseGrams ?? item.priceBaseGrams)
      : undefined;
  return Math.round(unitPrice * getShoppingItemQuantity(item, overrideMethod, baseGrams) * 1000) / 1000;
}

export interface RankedProductMatch {
  product: Product;
  score: number;
  matchPercent: number;
  reason: string;
  isFuzzy?: boolean;
}

export interface ParsedNaturalQuery {
  originalQuery: string;
  cleanQuery: string;
  hasNaturalIntent: boolean;
  intentLabels: string[];
  sortOverride?: 'price-asc' | 'price-desc';
  maxPrice?: number;
  minPrice?: number;
  onlySpecial?: boolean;
  onlyDiscounted?: boolean;
  onlyNew?: boolean;
  suggestedCategoryId?: string;
}

export interface SearchFilterState {
  minPrice: string;
  maxPrice: string;
  brand: string;
  onlyDiscounted: boolean;
  onlyNew: boolean;
  onlyAvailablePriced: boolean;
  onlyFavorites: boolean;
}

export const EMPTY_SEARCH_FILTERS: SearchFilterState = {
  minPrice: '',
  maxPrice: '',
  brand: 'all',
  onlyDiscounted: false,
  onlyNew: false,
  onlyAvailablePriced: false,
  onlyFavorites: false,
};

// ==================== ARABIC NORMALIZATION & SYNONYMS ====================

const EASTERN_DIGIT_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function normalizeArabic(input: string): string {
  if (!input) return '';
  let text = input
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // remove tashkeel & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/[٠-٩]/g, (d) => EASTERN_DIGIT_MAP[d] ?? d)
    .toLowerCase();

  // Strip punctuation while keeping Arabic/Latin letters, digits, spaces and decimal dots
  text = text.replace(/[^\p{L}\p{N}\s.]/gu, ' ');
  text = text.replace(/\s+/g, ' ').trim();
  return text;
}

function stripArabicPrefixes(token: string): string {
  if (token.length <= 3) return token;
  if (token.startsWith('وال') && token.length > 5) return token.slice(3);
  if (token.startsWith('بال') && token.length > 5) return token.slice(3);
  if (token.startsWith('كال') && token.length > 5) return token.slice(3);
  if (token.startsWith('لال') && token.length > 5) return token.slice(3);
  if (token.startsWith('ال') && token.length > 4) return token.slice(2);
  if ((token.startsWith('و') || token.startsWith('ب') || token.startsWith('ل') || token.startsWith('ف')) && token.length > 4) {
    return token.slice(1);
  }
  return token;
}

export function tokenizeArabic(input: string): string[] {
  const norm = normalizeArabic(input);
  if (!norm) return [];
  const raw = norm.split(' ').filter((t) => t.length >= 2 || /^\d+$/.test(t));
  return Array.from(new Set(raw));
}

/**
 * Bidirectional Arabic & Jordanian colloquial synonym groups.
 */
const SYNONYM_GROUPS: string[][] = [
  ['بندورة', 'طماطم', 'بنادوره', 'بندوره', 'صلصة بندورة', 'رب البندورة', 'tomato'],
  ['لبن', 'زبادي', 'روب', 'رايب', 'يوجرت', 'لبنه', 'لبنة', 'yogurt'],
  ['دجاج', 'فروج', 'فراخ', 'جاج', 'صدور دجاج', 'chicken'],
  ['بطاطا', 'بطاطس', 'شيبس بطاطا', 'potato'],
  ['أرز', 'رز', 'تمن', 'بسمتي', 'rice'],
  ['خروف', 'ضان', 'غنم', 'روماني', 'نعيمي', 'عواس', 'خاروف', 'lamb', 'sheep'],
  ['لحم', 'لحوم', 'لحمه', 'عجل', 'بقر', 'مفروم', 'ستيك', 'كباب', 'meat', 'beef'],
  ['جدي', 'ماعز', 'سخله', 'goat'],
  ['سمك', 'أسماك', 'تونة', 'تونه', 'سردين', 'سلمون', 'فيليه', 'fish', 'tuna'],
  ['زيت زيتون', 'زيتون', 'زيت بلدي', 'olive oil'],
  ['زيت', 'زيت قلي', 'زيت طبخ', 'ذرة', 'دوار الشمس', 'كانولا', 'oil'],
  ['منظف', 'منظفات', 'مسحوق غسيل', 'صابون غسيل', 'غسالات', 'غسيل', 'تايد', 'اريال', 'برسيل', 'جل غسيل', 'فانيش', 'كلور', 'ديتول', 'detergent', 'cleaner'],
  ['سائل جلي', 'جلي', 'فيري', 'بريل', 'صحون', 'مواعين', 'dish'],
  ['جبن', 'جبنة', 'جبنه', 'أجبان', 'اجبان', 'قشقوان', 'موزاريلا', 'فيتا', 'حلوم', 'مثلثات', 'كيري', 'بوك', 'cheese'],
  ['حليب', 'لبن سائل', 'نيدو', 'مراعي', 'حليب مجفف', 'milk'],
  ['خبز', 'عيش', 'توست', 'صمون', 'كماج', 'bread'],
  ['معكرونة', 'مكرونة', 'مكرونه', 'باستا', 'اسباجيتي', 'نودلز', 'اندومي', 'pasta'],
  ['سكر', 'شكر', 'sugar'],
  ['شاي', 'ليبتون', 'غزالين', 'كبوس', 'tea'],
  ['قهوة', 'قهوه', 'بن', 'نسكافيه', 'اسبريسو', 'عميد', 'coffee'],
  ['بيض', 'طبق بيض', 'بيضة', 'egg'],
  ['مياه', 'ماء', 'مي', 'ميه', 'قارورة', 'water'],
  ['عصير', 'عصائر', 'مشروب', 'مشروبات', 'شراب', 'بيبسي', 'كولا', 'سفن', 'ميرندا', 'فانتا', 'juice', 'soda'],
  ['حلو', 'حلويات', 'شوكولاتة', 'شوكولاته', 'بسكوت', 'بسكويت', 'ويفر', 'كيك', 'توفي', 'سنيكرز', 'جالكسي', 'chocolate', 'candy'],
  ['شيبس', 'مقرمشات', 'سناكس', 'بزر', 'تسالي', 'chips'],
  ['مكسرات', 'فستق', 'لوز', 'كاجو', 'جوز', 'فول سوداني', 'بندق', 'nuts'],
  ['خضار', 'خضروات', 'خيار', 'كوسا', 'باذنجان', 'بصل', 'ثوم', 'جزر', 'فلفل', 'خس', 'ليمون', 'بقدونس', 'vegetables'],
  ['فواكه', 'فاكهة', 'تفاح', 'موز', 'برتقال', 'عنب', 'رمان', 'مندلينا', 'كيوي', 'بطيخ', 'شمام', 'فراولة', 'fruits'],
  ['مناديل', 'فاين', 'محارم', 'ورق تواليت', 'ورق مطبخ', 'تواليت', 'تنشيف', 'فوط', 'tissue'],
  ['شامبو', 'بلسم', 'شاور', 'استحمام', 'صابون', 'دوف', 'معجون اسنان', 'فرشاة', 'مزيل عرق', 'shampoo', 'soap'],
  ['حفاضات', 'فوط اطفال', 'بامبرز', 'بيبي', 'اطفال', 'diapers'],
  ['معلبات', 'فول', 'حمص', 'بازيلا', 'فاصوليا', 'ذرة معلبة', 'مرتديلا', 'لانشون', 'canned'],
  ['طحين', 'دقيق', 'سميد', 'نشا', 'خميرة', 'flour'],
  ['سمنة', 'سمن', 'زبدة', 'زبده', 'مارجرين', 'ghee', 'butter'],
  ['قشطة', 'قيمر', 'كريمة', 'cream'],
  ['طحينة', 'طحينيه', 'حلاوة', 'مربى', 'عسل', 'نوتيلا', 'شوكولا دهن', 'honey', 'jam'],
  ['كاتشب', 'مايونيز', 'خردل', 'خل', 'صويا', 'صلصة', 'صوص', 'sauce'],
  ['تمر', 'تمور', 'عجوة', 'تين', 'زبيب', 'مشمش', 'مكسرات وفواكه مجففة', 'dates'],
  ['ملح', 'بهارات', 'توابل', 'كمون', 'فلفل اسود', 'كركم', 'قرفة', 'هيل', 'ماجي', 'مرقة', 'spices'],
  ['قلاية', 'طنجرة', 'أدوات منزلية', 'اكواب', 'صحون', 'مطبخ', 'قصدير', 'نايلون', 'اكياس نفايات', 'اكياس'],
];

const SYNONYM_LOOKUP = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
  const normalizedGroup = Array.from(new Set(group.map((term) => normalizeArabic(term)).filter(Boolean)));
  for (const term of normalizedGroup) {
    const existing = SYNONYM_LOOKUP.get(term) ?? [];
    const merged = Array.from(new Set([...existing, ...normalizedGroup]));
    SYNONYM_LOOKUP.set(term, merged);
    const stem = stripArabicPrefixes(term);
    if (stem !== term) {
      const stemExisting = SYNONYM_LOOKUP.get(stem) ?? [];
      SYNONYM_LOOKUP.set(stem, Array.from(new Set([...stemExisting, ...normalizedGroup])));
    }
  }
}

export function expandSynonyms(token: string): string[] {
  const norm = normalizeArabic(token);
  const stem = stripArabicPrefixes(norm);
  const direct = SYNONYM_LOOKUP.get(norm) ?? [];
  const stemmed = stem !== norm ? SYNONYM_LOOKUP.get(stem) ?? [] : [];
  return Array.from(new Set([norm, stem, ...direct, ...stemmed].filter(Boolean)));
}

// ==================== EDIT DISTANCE (TYPO TOLERANCE) ====================

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const alen = a.length;
  const blen = b.length;
  if (alen === 0) return blen;
  if (blen === 0) return alen;
  if (Math.abs(alen - blen) > 2) return 99;

  const prev = new Array<number>(blen + 1);
  const curr = new Array<number>(blen + 1);
  for (let j = 0; j <= blen; j += 1) prev[j] = j;

  for (let i = 1; i <= alen; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    let minInRow = curr[0];
    for (let j = 1; j <= blen; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (curr[j] < minInRow) minInRow = curr[j];
    }
    if (minInRow > 2) return 99;
    for (let j = 0; j <= blen; j += 1) prev[j] = curr[j];
  }
  return prev[blen];
}

function getMaxAllowedTypos(wordLength: number): number {
  if (wordLength <= 2) return 0;
  if (wordLength <= 5) return 1;
  return 2;
}

// ==================== NATURAL LANGUAGE QUERY PARSER ====================

const FILLER_PHRASES = [
  'هل يوجد عندكم',
  'هل عندكم',
  'هل يوجد',
  'ما هي',
  'شو هي',
  'اعرض لي',
  'ورجيني',
  'ابحث عن',
  'بدي اشتري',
  'اريد ان اشتري',
  'اريد',
  'بدي',
  'ابي',
  'عايز',
  'عندكم',
  'ممكن',
  'لو سمحت',
  'من فضلك',
  'الموجودة',
  'الموجوده',
  'المتوفرة',
  'المتوفره',
  'اليوم',
  'حاليا',
  'في المول',
  'عمران مول',
  'المنتجات التي',
  'منتجات',
  'اصناف',
  'انواع',
  'نوع',
  'سعرها',
  'اسعارها',
  'سعر',
  'اشياء',
  'حاجات',
  'للبيع',
  'قائمة',
];

const ARABIC_WORD_NUMBERS: Record<string, number> = {
  نص: 0.5,
  نصف: 0.5,
  ربع: 0.25,
  دينار: 1,
  دينارين: 2,
  ليرة: 1,
  ليره: 1,
  ليرتين: 2,
  واحد: 1,
  اثنين: 2,
  تنين: 2,
  ثلاث: 3,
  ثلاثة: 3,
  تلات: 3,
  اربع: 4,
  اربعة: 4,
  خمس: 5,
  خمسة: 5,
  ست: 6,
  ستة: 6,
  سبع: 7,
  سبعة: 7,
  ثمان: 8,
  ثمانية: 8,
  تسع: 9,
  تسعة: 9,
  عشر: 10,
  عشرة: 10,
  عشرين: 20,
  خمسين: 50,
};

const CATEGORY_HINT_RULES: Array<{ keywords: string[]; categoryTerms: string[] }> = [
  { keywords: ['لحوم', 'لحمه', 'لحم', 'خروف', 'دجاج', 'فروج', 'دواجن'], categoryTerms: ['لحوم', 'دواجن', 'دجاج'] },
  { keywords: ['اجبان', 'جبن', 'جبنه', 'البان', 'لبن', 'حليب', 'زبادي'], categoryTerms: ['البان', 'اجبان', 'مبرد'] },
  { keywords: ['تنظيف', 'منظف', 'منظفات', 'غسيل', 'غسالات', 'صابون'], categoryTerms: ['منظف', 'تنظيف', 'غسيل', 'ورق'] },
  { keywords: ['خضار', 'خضروات', 'بندوره', 'طماطم', 'بطاطا', 'خيار'], categoryTerms: ['خضار', 'فواك'] },
  { keywords: ['فواكه', 'فاكهه', 'تفاح', 'موز', 'برتقال'], categoryTerms: ['خضار', 'فواك'] },
  { keywords: ['معلبات', 'فول', 'حمص', 'تونه', 'تونة'], categoryTerms: ['معلب'] },
  { keywords: ['مشروبات', 'عصير', 'عصائر', 'بيبسي', 'ماء', 'مياه'], categoryTerms: ['مشروب', 'عصير'] },
  { keywords: ['حلويات', 'شوكولاته', 'بسكوت', 'كيك', 'شيبس'], categoryTerms: ['حلوي', 'شوكو', 'بسكو', 'شيبس'] },
  { keywords: ['مكسرات', 'فستق', 'لوز', 'كاجو', 'بزر'], categoryTerms: ['مكسر', 'تمور', 'تسالي'] },
  { keywords: ['تموين', 'تموينيه', 'ارز', 'رز', 'سكر', 'زيت', 'طحين', 'معكرونه'], categoryTerms: ['تموين', 'بقال', 'ارز', 'زيت'] },
  { keywords: ['شخصيه', 'شامبو', 'استحمام', 'معجون', 'حفاضات'], categoryTerms: ['عناي', 'شخصي', 'تجميل'] },
  { keywords: ['منزليه', 'مطبخ', 'ادوات', 'بلاستيك', 'قصدير'], categoryTerms: ['منزل', 'ادوات', 'مطبخ'] },
];

export function parseNaturalLanguageQuery(
  rawQuery: string,
  categories: Category[]
): ParsedNaturalQuery {
  const originalQuery = rawQuery.trim();
  const norm = normalizeArabic(originalQuery);
  const result: ParsedNaturalQuery = {
    originalQuery,
    cleanQuery: norm,
    hasNaturalIntent: false,
    intentLabels: [],
  };
  if (!norm) return result;

  let working = norm;

  // 1. Cheapest / Most expensive intent
  if (/(ارخص|الارخص|اقل سعر|اوفر|ارخص سعر)/.test(working)) {
    result.sortOverride = 'price-asc';
    result.hasNaturalIntent = true;
    result.intentLabels.push('الأرخص أولاً');
    working = working.replace(/(ارخص|الارخص|اقل سعر|اوفر|ارخص سعر)/g, ' ');
  } else if (/(اغلي|الاغلي|اعلي سعر)/.test(working)) {
    result.sortOverride = 'price-desc';
    result.hasNaturalIntent = true;
    result.intentLabels.push('الأعلى سعراً أولاً');
    working = working.replace(/(اغلي|الاغلي|اعلي سعر)/g, ' ');
  }

  // 2. Price ceiling (e.g. "اقل من دينارين", "تحت 5 دنانير", "بحدود 3")
  const maxNumericMatch = working.match(/(?:اقل من|تحت|بحدود|لا يزيد عن|ارخص من|من)\s*(\d+(?:\.\d+)?)\s*(?:دينار|دنانير|ليره|ليرة|jd)?/);
  if (maxNumericMatch) {
    const val = Number(maxNumericMatch[1]);
    if (Number.isFinite(val) && val > 0) {
      result.maxPrice = val;
      result.hasNaturalIntent = true;
      result.intentLabels.push(`السعر ≤ ${formatPrice(val)}`);
      working = working.replace(maxNumericMatch[0], ' ');
    }
  } else {
    const maxWordMatch = working.match(/(?:اقل من|تحت|بحدود|ارخص من)\s*(دينار ونص|دينارين|دينار|ليرتين|ليره|نصف|نص|ثلاثه|ثلاث|تلات|اربعه|اربع|خمسه|خمس|سته|ست|سبعه|سبع|ثمانيه|ثمان|تسعه|تسع|عشره|عشر|عشرين|خمسين)(?:\s*(?:دينار|دنانير|ليره))?/);
    if (maxWordMatch) {
      const phrase = maxWordMatch[1];
      const val = phrase === 'دينار ونص' ? 1.5 : ARABIC_WORD_NUMBERS[phrase];
      if (val && val > 0) {
        result.maxPrice = val;
        result.hasNaturalIntent = true;
        result.intentLabels.push(`السعر ≤ ${formatPrice(val)}`);
        working = working.replace(maxWordMatch[0], ' ');
      }
    }
  }

  // 3. Price floor (e.g. "اكثر من 5", "فوق 10")
  const minNumericMatch = working.match(/(?:اكثر من|فوق|اغلي من|اعلي من)\s*(\d+(?:\.\d+)?)\s*(?:دينار|دنانير|ليره|jd)?/);
  if (minNumericMatch) {
    const val = Number(minNumericMatch[1]);
    if (Number.isFinite(val) && val >= 0) {
      result.minPrice = val;
      result.hasNaturalIntent = true;
      result.intentLabels.push(`السعر ≥ ${formatPrice(val)}`);
      working = working.replace(minNumericMatch[0], ' ');
    }
  }

  // 4. Special / Discounted / New flags
  if (/(مخفض|مخفضه|خصم|خصومات|تخفيض|تخفيضات)/.test(working)) {
    result.onlyDiscounted = true;
    result.hasNaturalIntent = true;
    result.intentLabels.push('المخفضة فقط');
    working = working.replace(/(مخفض|مخفضه|خصم|خصومات|تخفيض|تخفيضات)/g, ' ');
  }
  if (/(عرض خاص|عروض خاصه|عروض مميزه)/.test(working)) {
    result.onlySpecial = true;
    result.hasNaturalIntent = true;
    result.intentLabels.push('عروض خاصة');
    working = working.replace(/(عرض خاص|عروض خاصه|عروض مميزه)/g, ' ');
  }
  if (/(جديد|جديده|الجديده|وصل حديثا|المضافه حديثا|حديثا)/.test(working)) {
    result.onlyNew = true;
    result.hasNaturalIntent = true;
    result.intentLabels.push('الجديدة فقط');
    working = working.replace(/(جديد|جديده|الجديده|وصل حديثا|المضافه حديثا|حديثا)/g, ' ');
  }
  if (/(?:^|\s)(عروض|العروض|عرض)(?:\s|$)/.test(working)) {
    working = working.replace(/(?:^|\s)(عروض|العروض|عرض)(?:\s|$)/g, ' ');
  }

  // 5. Category intent inference (only sets suggestedCategoryId as boost/hint)
  for (const rule of CATEGORY_HINT_RULES) {
    if (rule.keywords.some((kw) => working.includes(normalizeArabic(kw)))) {
      const matchedCat = categories.find((cat) => {
        const cn = normalizeArabic(cat.name);
        return rule.categoryTerms.some((term) => cn.includes(normalizeArabic(term)));
      });
      if (matchedCat) {
        result.suggestedCategoryId = matchedCat.id;
        break;
      }
    }
  }

  // 6. Strip filler / conversational words so core product name stays sharp
  for (const phrase of FILLER_PHRASES) {
    const np = normalizeArabic(phrase);
    if (!np) continue;
    const escaped = np.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    working = working.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, 'g'), ' ');
  }
  // Remove standalone question words / currency leftovers
  working = working.replace(/(^|\s)(في|من|على|علي|عن|مع|او|و|ما|شو|هل|ايش|كم|يلي|اللي|دينار|دنانير|ليره|ليرة|jd)(?=\s|$)/g, ' ');
  working = working.replace(/\s+/g, ' ').trim();

  // Keep original normalized string if stripping removed everything while no price/filter intent was detected
  result.cleanQuery = working || (result.hasNaturalIntent ? '' : norm);
  return result;
}

// ==================== PRODUCT INDEXING & RANKING ====================

function buildSearchableText(product: Product, categoryName: string) {
  const nameNorm = normalizeArabic(product.name);
  const brandNorm = normalizeArabic(product.brand || '');
  const categoryNorm = normalizeArabic(categoryName);
  const aliasesNorm = (product.aliases ?? []).map((a) => normalizeArabic(a)).filter(Boolean);
  const descNorm = normalizeArabic(
    [product.description, product.origin, product.unit, product.weight, (product.availableBranches ?? []).join(' ')]
      .filter(Boolean)
      .join(' ')
  );
  const fullNorm = [nameNorm, brandNorm, ...aliasesNorm, categoryNorm, descNorm].filter(Boolean).join(' ');
  const fullTokens = Array.from(new Set(tokenizeArabic(fullNorm)));
  const fullStems = Array.from(new Set(fullTokens.map(stripArabicPrefixes)));
  const nameTokens = Array.from(new Set(tokenizeArabic([nameNorm, brandNorm, ...aliasesNorm].join(' '))));
  const nameStems = Array.from(new Set(nameTokens.map(stripArabicPrefixes)));

  return {
    nameNorm,
    brandNorm,
    categoryNorm,
    aliasesNorm,
    descNorm,
    fullNorm,
    fullTokens,
    fullStems,
    nameTokens,
    nameStems,
  };
}

export function extractAvailableBrands(products: Product[]): string[] {
  const set = new Set<string>();
  products.forEach((p) => {
    const b = p.brand?.trim();
    if (b) set.add(b);
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'ar'));
}

export function matchesSmartFilters(
  product: Product,
  filters: SearchFilterState,
  favoriteIds: Set<string>
): boolean {
  if (filters.onlyFavorites && !favoriteIds.has(product.id)) return false;
  if (filters.onlyNew && !product.isNew) return false;
  if (filters.onlyDiscounted && !(product.oldPrice && product.price > 0 && product.oldPrice > product.price)) {
    return false;
  }
  if (filters.onlyAvailablePriced && product.price <= 0) return false;
  if (filters.brand !== 'all' && (product.brand?.trim() || '') !== filters.brand) return false;

  const minP = filters.minPrice.trim() ? Number(filters.minPrice) : undefined;
  const maxP = filters.maxPrice.trim() ? Number(filters.maxPrice) : undefined;
  if (minP !== undefined && Number.isFinite(minP)) {
    if (product.price <= 0 || product.price < minP) return false;
  }
  if (maxP !== undefined && Number.isFinite(maxP)) {
    if (product.price <= 0 || product.price > maxP) return false;
  }
  return true;
}

export function hasActiveSmartFilters(filters: SearchFilterState): boolean {
  return Boolean(
    filters.minPrice.trim() ||
      filters.maxPrice.trim() ||
      filters.brand !== 'all' ||
      filters.onlyDiscounted ||
      filters.onlyNew ||
      filters.onlyAvailablePriced ||
      filters.onlyFavorites
  );
}

/**
 * Relevance-ranked Arabic smart search supporting:
 * - Instant partial / full matching
 * - Synonyms & colloquial names (بندورة↔طماطم، لبن↔زبادي، دجاج↔فروج...)
 * - Simple typo tolerance via Levenshtein edit distance
 * - Brand, aliases, category, unit, weight, description matching
 */
export function rankSearchResults(
  products: Product[],
  rawQuery: string,
  categoryMap: Map<string, string>,
  options?: { suggestedCategoryId?: string }
): RankedProductMatch[] {
  const cleanNorm = normalizeArabic(rawQuery);
  if (!cleanNorm) {
    return products
      .filter((p) => !p.hideFromSearch)
      .map((p) => ({
        product: p,
        score: options?.suggestedCategoryId && p.categoryId === options.suggestedCategoryId ? 50 : 10,
        matchPercent: 100,
        reason: 'مطابق للفلتر',
      }));
  }

  const queryTokens = tokenizeArabic(cleanNorm);
  if (queryTokens.length === 0) return [];

  const results: RankedProductMatch[] = [];

  for (const product of products) {
    if (product.hideFromSearch) continue;
    const catName = categoryMap.get(product.categoryId) || '';
    const idx = buildSearchableText(product, catName);

    let score = 0;
    let matchedTokenCount = 0;
    let usedFuzzy = false;
    let usedSynonym = false;
    let reason = 'مطابق للبحث';

    // Exact full phrase bonuses
    if (idx.nameNorm === cleanNorm) {
      score += 180;
      reason = 'تطابق تام بالاسم';
    } else if (idx.nameNorm.startsWith(cleanNorm)) {
      score += 125;
      reason = 'مطابق لبداية الاسم';
    } else if (idx.nameNorm.includes(cleanNorm)) {
      score += 95;
      reason = 'مطابق في اسم المنتج';
    } else if (idx.aliasesNorm.some((a) => a === cleanNorm || a.includes(cleanNorm))) {
      score += 90;
      reason = 'مطابق لاسم بديل/شعبي';
    } else if (idx.brandNorm && idx.brandNorm.includes(cleanNorm)) {
      score += 85;
      reason = 'مطابق للعلامة التجارية';
    } else if (idx.categoryNorm.includes(cleanNorm)) {
      score += 65;
      reason = `في قسم ${catName}`;
    } else if (idx.descNorm.includes(cleanNorm)) {
      score += 40;
      reason = 'مطابق في الوصف';
    }

    // Token-by-token matching with synonyms + stemming + typo tolerance
    for (const qToken of queryTokens) {
      const qStem = stripArabicPrefixes(qToken);
      const synonyms = expandSynonyms(qToken);
      let tokenMatched = false;

      if (idx.nameNorm.includes(qToken) || idx.nameStems.includes(qStem)) {
        score += 45;
        tokenMatched = true;
      } else if (idx.brandNorm && idx.brandNorm.includes(qToken)) {
        score += 38;
        tokenMatched = true;
        if (reason === 'مطابق للبحث') reason = 'مطابق للعلامة التجارية';
      } else if (idx.aliasesNorm.some((a) => a.includes(qToken))) {
        score += 42;
        tokenMatched = true;
        if (reason === 'مطابق للبحث') reason = 'اسم شعبي مطابق';
      } else if (idx.categoryNorm.includes(qToken) || normalizeArabic(catName).includes(qStem)) {
        score += 28;
        tokenMatched = true;
        if (reason === 'مطابق للبحث') reason = `من قسم ${catName}`;
      } else if (idx.descNorm.includes(qToken) || idx.fullStems.includes(qStem)) {
        score += 22;
        tokenMatched = true;
      } else {
        // Synonym match
        const synHit = synonyms.some((syn) => {
          if (syn === qToken || syn === qStem || syn.length < 2) return false;
          return idx.nameNorm.includes(syn) || idx.aliasesNorm.some((a) => a.includes(syn)) || idx.categoryNorm.includes(syn) || idx.fullTokens.includes(syn);
        });
        if (synHit) {
          score += 34;
          tokenMatched = true;
          usedSynonym = true;
          if (reason === 'مطابق للبحث') reason = 'تطابق بالمرادف';
        } else {
          // Typo tolerance via edit distance
          const maxEdits = getMaxAllowedTypos(qToken.length);
          if (maxEdits > 0) {
            const fuzzyHitName = idx.nameTokens.some(
              (nt) => Math.abs(nt.length - qToken.length) <= maxEdits && levenshteinDistance(qToken, nt) <= maxEdits
            );
            const fuzzyHitAll = !fuzzyHitName && idx.fullTokens.some(
              (ft) => Math.abs(ft.length - qToken.length) <= maxEdits && levenshteinDistance(qToken, ft) <= maxEdits
            );
            if (fuzzyHitName || fuzzyHitAll) {
              score += fuzzyHitName ? 26 : 16;
              tokenMatched = true;
              usedFuzzy = true;
              if (reason === 'مطابق للبحث') reason = 'تطابق تقريبي (تصحيح إملائي)';
            }
          }
        }
      }

      if (tokenMatched) matchedTokenCount += 1;
    }

    if (matchedTokenCount === 0 && score === 0) continue;

    // Require strong coverage on multi-word queries
    const coverage = matchedTokenCount / queryTokens.length;
    if (queryTokens.length >= 2 && coverage < 0.5 && score < 70) continue;

    if (options?.suggestedCategoryId && product.categoryId === options.suggestedCategoryId) {
      score += 12;
    }
    if (product.isSpecialOffer) score += 3;
    if (product.oldPrice && product.oldPrice > product.price) score += 3;
    if (product.price > 0) score += 2;

    const rawPct = Math.round(
      Math.min(
        99,
        Math.max(
          42,
          coverage * 62 + (score >= 120 ? 37 : score >= 85 ? 28 : score >= 50 ? 18 : 8) - (usedFuzzy ? 8 : 0) - (usedSynonym ? 3 : 0)
        )
      )
    );

    results.push({
      product,
      score,
      matchPercent: rawPct,
      reason,
      isFuzzy: usedFuzzy,
    });
  }

  return results.sort((a, b) => b.score - a.score);
}

// ==================== ALTERNATIVE & SIMILAR PRODUCT SUGGESTIONS ====================

/**
 * Recommends real Emran Mall alternatives when an exact product isn't found
 * or to show similar options. Never invents products or claims exact match.
 */
export function suggestAlternatives(
  allProducts: Product[],
  rawQuery: string,
  categoryMap: Map<string, string>,
  categories: Category[],
  options?: {
    excludeIds?: Set<string>;
    seedProduct?: Product;
    suggestedCategoryId?: string;
    limit?: number;
  }
): RankedProductMatch[] {
  const limit = options?.limit ?? 8;
  const excludeIds = new Set(options?.excludeIds ?? []);
  const seed = options?.seedProduct;
  if (seed) excludeIds.add(seed.id);

  const normQuery = normalizeArabic(rawQuery);
  const queryTokens = tokenizeArabic(normQuery);
  const expandedQueryTerms = Array.from(
    new Set(queryTokens.flatMap((t) => expandSynonyms(t)))
  );

  // Determine target category hint from query or seed product
  let inferredCategoryId = options?.suggestedCategoryId || seed?.categoryId || '';
  if (!inferredCategoryId && expandedQueryTerms.length > 0) {
    let bestCatHits = 0;
    for (const cat of categories) {
      const catNorm = normalizeArabic(cat.name);
      let hits = 0;
      for (const term of expandedQueryTerms) {
        if (term.length >= 2 && catNorm.includes(term)) hits += 2;
      }
      // Also check hint rules
      for (const rule of CATEGORY_HINT_RULES) {
        if (rule.keywords.some((k) => normQuery.includes(normalizeArabic(k)))) {
          if (rule.categoryTerms.some((ct) => catNorm.includes(normalizeArabic(ct)))) {
            hits += 3;
          }
        }
      }
      if (hits > bestCatHits) {
        bestCatHits = hits;
        inferredCategoryId = cat.id;
      }
    }
  }

  const seedTokens = seed
    ? Array.from(
        new Set(
          tokenizeArabic([seed.name, seed.brand, ...(seed.aliases ?? [])].filter(Boolean).join(' '))
        )
      )
    : [];
  const seedBrandNorm = normalizeArabic(seed?.brand || '');
  const seedWeightNorm = normalizeArabic(seed?.weight || seed?.unit || '');
  const explicitRelatedIds = new Set(seed?.relatedProductIds ?? []);

  const candidates: RankedProductMatch[] = [];

  for (const product of allProducts) {
    if (excludeIds.has(product.id) || product.hideFromSearch) continue;
    const catName = categoryMap.get(product.categoryId) || '';
    const idx = buildSearchableText(product, catName);
    let score = 0;
    let reason = 'بديل مقترح';

    if (explicitRelatedIds.has(product.id)) {
      score += 90;
      reason = 'بديل مرتبط مقترح';
    }

    if (inferredCategoryId && product.categoryId === inferredCategoryId) {
      score += 50;
      if (reason === 'بديل مقترح') reason = 'من نفس القسم';
    }

    if (seedBrandNorm && idx.brandNorm && idx.brandNorm === seedBrandNorm) {
      score += 34;
      if (reason === 'بديل مقترح' || reason === 'من نفس القسم') reason = 'نفس العلامة التجارية';
    }

    // Shared tokens with query synonyms
    if (expandedQueryTerms.length > 0) {
      let termHits = 0;
      for (const term of expandedQueryTerms) {
        if (term.length < 2) continue;
        if (idx.nameNorm.includes(term) || idx.categoryNorm.includes(term)) {
          termHits += 1;
        }
      }
      if (termHits > 0) {
        score += Math.min(45, termHits * 16);
        if (reason === 'بديل مقترح') reason = 'منتج مشابه';
      }
    }

    // Fuzzy similarity against query tokens
    if (queryTokens.length > 0) {
      const fuzzyHits = queryTokens.filter((qt) =>
        idx.nameTokens.some((nt) => Math.abs(nt.length - qt.length) <= 2 && levenshteinDistance(qt, nt) <= 2)
      ).length;
      if (fuzzyHits > 0) {
        score += fuzzyHits * 14;
        if (reason === 'بديل مقترح') reason = 'منتج مشابه بالاسم';
      }
    }

    // Shared tokens with seed product
    if (seedTokens.length > 0) {
      const sharedSeed = seedTokens.filter(
        (st) => st.length >= 3 && (idx.nameNorm.includes(st) || idx.aliasesNorm.some((a) => a.includes(st)))
      ).length;
      if (sharedSeed > 0) {
        score += sharedSeed * 18;
        if (reason === 'بديل مقترح' || reason === 'من نفس القسم') reason = 'منتج مشابه';
      }
    }

    // Similar weight/unit bonus
    const prodWeightNorm = normalizeArabic(product.weight || product.unit || '');
    if (seedWeightNorm && prodWeightNorm && seedWeightNorm === prodWeightNorm) {
      score += 10;
    }

    // Price proximity bonus for seed product
    if (seed && seed.price > 0 && product.price > 0) {
      const diffRatio = Math.abs(seed.price - product.price) / Math.max(seed.price, product.price);
      if (diffRatio <= 0.35) score += 10;
    }

    if (score < 14) continue;
    if (product.isSpecialOffer) score += 4;
    if (product.price > 0) score += 2;

    const similarityPercent = Math.round(Math.min(92, Math.max(38, 35 + score * 0.62)));
    candidates.push({
      product,
      score,
      matchPercent: similarityPercent,
      reason,
    });
  }

  return candidates.sort((a, b) => b.score - a.score).slice(0, limit);
}

// ==================== IMAGE SEARCH MATCHING ====================

export function matchProductsByImageAnalysis(
  products: Product[],
  analysis: ImageSearchAnalysis,
  categoryMap: Map<string, string>,
  categories: Category[]
): RankedProductMatch[] {
  const combinedTerms = Array.from(
    new Set(
      [analysis.detectedName, analysis.brand, ...analysis.keywords]
        .filter(Boolean)
        .flatMap((part) => tokenizeArabic(part))
    )
  );
  const expanded = Array.from(
    new Set(combinedTerms.flatMap((t) => expandSynonyms(t)))
  );
  const detectedNorm = normalizeArabic(analysis.detectedName);
  const brandNorm = normalizeArabic(analysis.brand);
  const catHintNorm = normalizeArabic(analysis.categoryHint);

  const hintCategoryId = categories.find((c) => {
    const cn = normalizeArabic(c.name);
    return catHintNorm && (cn.includes(catHintNorm) || catHintNorm.includes(cn));
  })?.id;

  const scored: RankedProductMatch[] = [];

  for (const product of products) {
    if (product.hideFromSearch) continue;
    const catName = categoryMap.get(product.categoryId) || '';
    const idx = buildSearchableText(product, catName);

    let score = 0;
    let reason = 'منتج مشابه للصورة';

    if (detectedNorm && idx.nameNorm.includes(detectedNorm)) {
      score += 75;
      reason = 'تطابق عالٍ مع الصورة';
    }
    if (brandNorm && (idx.brandNorm.includes(brandNorm) || idx.nameNorm.includes(brandNorm))) {
      score += 45;
      reason = 'نفس العلامة التجارية الظاهرة';
    }
    if (hintCategoryId && product.categoryId === hintCategoryId) {
      score += 22;
      if (score < 40) reason = 'من نفس القسم المتوقع';
    }

    let kwHits = 0;
    for (const term of expanded) {
      if (term.length < 2) continue;
      if (idx.nameNorm.includes(term) || idx.aliasesNorm.some((a) => a.includes(term))) {
        kwHits += 1;
      } else if (idx.descNorm.includes(term)) {
        kwHits += 0.5;
      }
    }
    if (kwHits > 0) {
      score += Math.min(55, kwHits * 14);
      if (kwHits >= 2 && score >= 45 && reason === 'منتج مشابه للصورة') {
        reason = 'تشابه قوي في النوع والاسم';
      }
    }

    if (score < 20) continue;

    const confidenceFactor = analysis.confidence > 0 ? Math.max(0.65, analysis.confidence / 100) : 0.8;
    const similarityPercent = Math.round(
      Math.min(96, Math.max(35, (30 + score * 0.58) * confidenceFactor + 12))
    );

    scored.push({
      product,
      score,
      matchPercent: similarityPercent,
      reason,
    });
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, 12);
}

// ==================== WHATSAPP SHARE HELPER ====================

export function buildProductWhatsAppUrl(
  product: Product,
  currency: string,
  storeName: string,
  publicUrl?: string
): string {
  const hideMethod = Boolean(product.hideSellingMethodFromCustomer);
  const subKilo = isSubKiloOffer(product.sellingMethod, product.priceBaseGrams);
  const unitCount = getEffectiveSellingUnitCount(product);
  const unitCountLabel =
    !product.sellingMethod || isBundleCountApplicable(product.sellingMethod)
      ? normalizeSellingUnitCountLabel(product.sellingUnitCountLabel)
      : undefined;
  const fallbackCountPhrase = formatCountPhrase(unitCount, unitCountLabel);
  const unitNote = subKilo
    ? ` / ${product.priceBaseGrams} غرام`
    : isValidSellingMethod(product.sellingMethod)
      ? (() => {
          const text = formatSellingUnitWithCount(
            product.sellingMethod,
            product.customSellingUnit,
            unitCount,
            hideMethod,
            unitCountLabel
          );
          return text ? ` / ${text}` : '';
        })()
      : !hideMethod && product.unit
        ? ` / ${product.unit}`
        : fallbackCountPhrase
          ? ` / ${fallbackCountPhrase}`
          : '';
  const lines = [
    `🛒 عرض من ${storeName}:`,
    `• ${product.name}`,
    product.price > 0
      ? `• السعر: ${formatPrice(product.price)} ${currency}${unitNote}`
      : '• السعر: قيد التحديد',
  ];
  if (product.oldPrice && product.oldPrice > product.price) {
    lines.push(`• السعر قبل العرض: ${formatPrice(product.oldPrice)} ${currency}`);
  }
  if (product.weight) {
    lines.push(`• الحجم / الوزن: ${product.weight}`);
  }
  if (product.availableBranches && product.availableBranches.length > 0) {
    lines.push(`• متوفر في: ${product.availableBranches.join('، ')}`);
  }
  if (publicUrl) {
    lines.push(`🔗 تصفح العروض: ${publicUrl}`);
  }
  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function buildShoppingListWhatsAppUrl(
  items: ShoppingListItem[],
  currency: string,
  storeName: string,
  productMap?: Map<string, Product>,
  serverValidation?: {
    valid: boolean;
    currency: string;
    serverTotal: number;
    items: Array<{
      id: string;
      available: boolean;
      quantity: number;
      serverUnitPrice: number;
      serverLineTotal: number;
    }>;
  } | null
): string {
  const active = items.filter((i) => !i.checked);
  const source = active.length > 0 ? active : items;
  const serverLineMap = new Map(
    (serverValidation?.valid ? serverValidation.items : []).map((line) => [line.id, line])
  );
  const useServerPricing = Boolean(serverValidation?.valid);
  const activeCurrency = useServerPricing && serverValidation?.currency ? serverValidation.currency : currency;
  let total = 0;
  const lines = [`📝 قائمة مشترياتي من ${storeName}:`];
  source.forEach((it, i) => {
    const linked = it.productId ? productMap?.get(it.productId) : undefined;
    const verifiedLine = serverLineMap.get(it.id);
    const {
      sellingMethod,
      customSellingUnit,
      priceBaseGrams,
      sellingUnitCount,
      sellingUnitCountLabel,
      hideSellingMethodFromCustomer,
    } = resolveItemSellingMethod(it, linked);
    const qty = verifiedLine
      ? verifiedLine.quantity
      : getShoppingItemQuantity(it, sellingMethod, priceBaseGrams);
    const qtyText = formatCartQuantityDisplay(
      qty,
      sellingMethod,
      customSellingUnit,
      sellingUnitCount,
      hideSellingMethodFromCustomer,
      sellingUnitCountLabel
    );
    const unitPrice = verifiedLine
      ? verifiedLine.serverUnitPrice
      : getEffectiveShoppingUnitPrice(it, linked);
    const lineTotal = verifiedLine
      ? verifiedLine.serverLineTotal
      : getShoppingItemTotal(it, sellingMethod, linked);
    total += lineTotal;
    const pkgWeight = it.packageWeight || linked?.weight;
    const weightNote = pkgWeight ? ` (العبوة: ${pkgWeight})` : '';
    const availabilityNote = verifiedLine && !verifiedLine.available ? ' [غير متوفر حالياً]' : '';
    const priceNote =
      lineTotal > 0
        ? qty !== 1
          ? ` — ${qtyText} × ${formatPrice(unitPrice)} = ${formatPrice(lineTotal)} ${activeCurrency}`
          : ` — ${qtyText} (${formatPrice(lineTotal)} ${activeCurrency})`
        : ` — ${qtyText}`;
    lines.push(`${i + 1}. ${it.label}${weightNote}${priceNote}${availabilityNote}`);
  });
  const finalTotal = useServerPricing && serverValidation ? serverValidation.serverTotal : total;
  if (finalTotal > 0) {
    lines.push(
      `${useServerPricing ? 'الإجمالي المعتمد من الخادم' : 'الإجمالي التقريبي'}: ${formatPrice(finalTotal)} ${activeCurrency}`
    );
  }
  return `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
}

// ==================== LOCAL STORAGE PERSISTENCE ====================

export function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, MAX_RECENT_SEARCHES)
      : [];
  } catch {
    return [];
  }
}

export function pushRecentSearch(query: string): string[] {
  const clean = query.trim().slice(0, 80);
  if (clean.length < 2) return loadRecentSearches();
  const norm = normalizeArabic(clean);
  const next = [
    clean,
    ...loadRecentSearches().filter((item) => normalizeArabic(item) !== norm),
  ].slice(0, MAX_RECENT_SEARCHES);
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export function clearRecentSearches(): void {
  try {
    localStorage.removeItem(RECENT_SEARCHES_KEY);
  } catch {
    // ignore
  }
}

export function loadFavoriteIds(): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFavoriteIds(ids: string[]): void {
  try {
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(ids.slice(0, 200)));
  } catch {
    // ignore
  }
}

export function loadShoppingList(): ShoppingListItem[] {
  try {
    const raw = localStorage.getItem(SHOPPING_LIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed
          .filter(
            (x): x is ShoppingListItem =>
              Boolean(x && typeof x.id === 'string' && typeof x.label === 'string')
          )
          .map((item) => {
            const safeMethod: SellingMethod = isValidSellingMethod(item.sellingMethod)
              ? item.sellingMethod
              : 'piece';
            const baseGrams =
              safeMethod === 'kg' ? normalizePriceBaseGrams(item.priceBaseGrams) : undefined;
            const unitCount = isBundleCountApplicable(safeMethod)
              ? normalizeSellingUnitCount(item.sellingUnitCount)
              : undefined;
            const unitCountLabel = isBundleCountApplicable(safeMethod)
              ? normalizeSellingUnitCountLabel(item.sellingUnitCountLabel)
              : undefined;
            return {
              ...item,
              sellingMethod: isValidSellingMethod(item.sellingMethod)
                ? item.sellingMethod
                : undefined,
              priceBaseGrams: baseGrams,
              sellingUnitCount: unitCount,
              sellingUnitCountLabel: unitCountLabel,
              quantity: coerceQuantityForMethod(
                item.quantity ?? getDefaultQuantityForMethod(safeMethod, baseGrams),
                safeMethod,
                baseGrams
              ),
            };
          })
      : [];
  } catch {
    return [];
  }
}

export function saveShoppingList(items: ShoppingListItem[]): void {
  try {
    localStorage.setItem(SHOPPING_LIST_KEY, JSON.stringify(items.slice(0, 100)));
  } catch {
    // ignore
  }
}

/**
 * Compresses a customer-selected image in-browser for transient visual search.
 * Never uploaded to Firestore or persisted on the server.
 */
export async function prepareImageForVisualSearch(file: File): Promise<{
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  previewUrl: string;
}> {
  const mime = (file.type || '').toLowerCase();
  const lowerName = (file.name || '').toLowerCase();
  const allowedMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
  const isBlockedExt = /\.(svg|html?|php|phtml|js|mjs|cjs|exe|dll|bat|cmd|sh)$/i.test(lowerName);
  const hasAllowedExt = /\.(jpe?g|png|webp)$/i.test(lowerName);
  if (isBlockedExt || (!allowedMimes.has(mime) && !(mime === '' && hasAllowedExt))) {
    throw new Error('يُسمح فقط باختيار صور بصيغة JPG أو PNG أو WebP.');
  }
  if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
    throw new Error('حجم الصورة يتجاوز الحد الأقصى المسموح به (5 ميجابايت).');
  }
  const maxDim = 900;
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذّر قراءة الصورة المختارة.'));
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        reject(new Error('ملف الصورة غير صالح.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('تعذّر معالجة الصورة. جرّب صورة بصيغة JPG أو PNG.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('تعذّر ضغط الصورة في هذا المتصفح.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const base64 = compressedDataUrl.replace(/^data:image\/jpeg;base64,/, '');
        resolve({
          base64,
          mimeType: 'image/jpeg',
          previewUrl: compressedDataUrl,
        });
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}
