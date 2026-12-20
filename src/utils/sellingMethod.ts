import type { SellingMethod } from '../types';

export interface SellingMethodMeta {
  value: SellingMethod;
  /** Admin form option label */
  optionLabel: string;
  /** Badge / metadata description, e.g. بالكيس */
  byLabel: string;
  /** Short singular unit label shown beside quantity */
  unitLabel: string;
  /** Whether fractional quantities are allowed in shopping list / cart */
  allowsDecimals: boolean;
  /** Step increment for +/- buttons */
  step: number;
  /** Minimum valid quantity */
  min: number;
  /** Maximum valid quantity */
  max: number;
  /** Quick-select chips */
  presets: Array<{ value: number; label: string }>;
}

export const SELLING_METHOD_VALUES: readonly SellingMethod[] = [
  'piece',
  'bag',
  'pack',
  'carton',
  'cup',
  'sack',
  'tin',
  'can',
  'shrink',
  'bottle',
  'kg',
  'gram',
  'liter',
  'meter',
  'other',
] as const;

export const SELLING_METHOD_SET = new Set<string>(SELLING_METHOD_VALUES);

export const SELLING_METHOD_OPTIONS: SellingMethodMeta[] = [
  {
    value: 'piece',
    optionLabel: 'بالقطعة أو الحبة',
    byLabel: 'بالقطعة أو الحبة',
    unitLabel: 'حبة',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
  {
    value: 'bag',
    optionLabel: 'بالكيس',
    byLabel: 'بالكيس',
    unitLabel: 'كيس',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
  {
    value: 'pack',
    optionLabel: 'بالعبوة',
    byLabel: 'بالعبوة',
    unitLabel: 'عبوة',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
  {
    value: 'carton',
    optionLabel: 'بالكرتونة',
    byLabel: 'بالكرتونة',
    unitLabel: 'كرتونة',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
  {
    value: 'cup',
    optionLabel: 'بالكاسة',
    byLabel: 'بالكاسة',
    unitLabel: 'كاسة',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
  {
    value: 'sack',
    optionLabel: 'بالشوال',
    byLabel: 'بالشوال',
    unitLabel: 'شوال',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
  {
    value: 'tin',
    optionLabel: 'بالتنكة',
    byLabel: 'بالتنكة',
    unitLabel: 'تنكة',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
  {
    value: 'can',
    optionLabel: 'بالعلبة',
    byLabel: 'بالعلبة',
    unitLabel: 'علبة',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
  {
    value: 'shrink',
    optionLabel: 'بالشرنك',
    byLabel: 'بالشرنك',
    unitLabel: 'شرنك',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
  {
    value: 'bottle',
    optionLabel: 'بالقارورة',
    byLabel: 'بالقارورة',
    unitLabel: 'قارورة',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
  {
    value: 'kg',
    optionLabel: 'بالكيلوغرام',
    byLabel: 'بالكيلوغرام',
    unitLabel: 'كغم',
    allowsDecimals: true,
    step: 0.25,
    min: 0.25,
    max: 999,
    presets: [
      { value: 0.25, label: '0.25' },
      { value: 0.5, label: '0.5' },
      { value: 1, label: '1' },
      { value: 1.25, label: '1.25' },
      { value: 1.5, label: '1.5' },
      { value: 2, label: '2' },
    ],
  },
  {
    value: 'gram',
    optionLabel: 'بالغرام',
    byLabel: 'بالغرام',
    unitLabel: 'غرام',
    allowsDecimals: false,
    step: 50,
    min: 50,
    max: 50000,
    presets: [
      { value: 100, label: '100' },
      { value: 250, label: '250' },
      { value: 500, label: '500' },
      { value: 750, label: '750' },
      { value: 1000, label: '1000' },
    ],
  },
  {
    value: 'liter',
    optionLabel: 'باللتر',
    byLabel: 'باللتر',
    unitLabel: 'لتر',
    allowsDecimals: true,
    step: 0.25,
    min: 0.25,
    max: 999,
    presets: [
      { value: 0.5, label: '0.5' },
      { value: 1, label: '1' },
      { value: 1.5, label: '1.5' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
    ],
  },
  {
    value: 'meter',
    optionLabel: 'بالمتر',
    byLabel: 'بالمتر',
    unitLabel: 'متر',
    allowsDecimals: true,
    step: 0.25,
    min: 0.25,
    max: 999,
    presets: [
      { value: 0.5, label: '0.5' },
      { value: 1, label: '1' },
      { value: 1.5, label: '1.5' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
    ],
  },
  {
    value: 'other',
    optionLabel: 'وحدة أخرى (تحديد الاسم)',
    byLabel: 'بوحدة مخصصة',
    unitLabel: 'وحدة',
    allowsDecimals: false,
    step: 1,
    min: 1,
    max: 999,
    presets: [
      { value: 1, label: '1' },
      { value: 2, label: '2' },
      { value: 3, label: '3' },
      { value: 4, label: '4' },
      { value: 5, label: '5' },
    ],
  },
];

const META_BY_METHOD = new Map<SellingMethod, SellingMethodMeta>(
  SELLING_METHOD_OPTIONS.map((opt) => [opt.value, opt])
);

const ARABIC_DIGIT_MAP: Record<string, string> = {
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
  '٫': '.',
  '،': '.',
  ',': '.',
};

export function isValidSellingMethod(value: unknown): value is SellingMethod {
  return typeof value === 'string' && SELLING_METHOD_SET.has(value);
}

/**
 * Resolves the SellingMethod meta purely from the explicit stored field.
 * NEVER infers from product name, package weight, or legacy unit text.
 */
export function getSellingMethodMeta(method?: SellingMethod): SellingMethodMeta {
  if (method && META_BY_METHOD.has(method)) {
    return META_BY_METHOD.get(method)!;
  }
  return META_BY_METHOD.get('piece')!;
}

export function getSellingUnitLabel(method?: SellingMethod, customSellingUnit?: string): string {
  const safeMethod: SellingMethod = method && META_BY_METHOD.has(method) ? method : 'piece';
  if (safeMethod === 'other') {
    const trimmed = (customSellingUnit || '').trim();
    return trimmed || 'وحدة';
  }
  return META_BY_METHOD.get(safeMethod)!.unitLabel;
}

export function getSellingMethodDisplayLabel(
  method?: SellingMethod,
  customSellingUnit?: string
): string {
  const safeMethod: SellingMethod = method && META_BY_METHOD.has(method) ? method : 'piece';
  if (safeMethod === 'other') {
    const trimmed = (customSellingUnit || '').trim();
    return trimmed ? `بـ ${trimmed}` : 'وحدة مخصصة';
  }
  return META_BY_METHOD.get(safeMethod)!.byLabel;
}

export function allowsFractionalQuantity(method?: SellingMethod): boolean {
  return getSellingMethodMeta(method).allowsDecimals;
}

export function formatRawQuantityNumber(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) return '1';
  const rounded = Math.round(qty * 1000) / 1000;
  return rounded.toString();
}

export function normalizePriceBaseGrams(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  const rounded = Math.round(raw);
  return rounded >= 1 && rounded <= 999 ? rounded : undefined;
}

export function isSubKiloOffer(method?: SellingMethod, priceBaseGrams?: number): boolean {
  return method === 'kg' && normalizePriceBaseGrams(priceBaseGrams) !== undefined;
}

export function isBundleCountApplicable(method?: SellingMethod): boolean {
  const safeMethod: SellingMethod = method && META_BY_METHOD.has(method) ? method : 'piece';
  const meta = getSellingMethodMeta(safeMethod);
  return !meta.allowsDecimals && safeMethod !== 'gram';
}

export function normalizeSellingUnitCount(raw: unknown): number | undefined {
  let num = Number.NaN;
  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'string') {
    const cleaned = normalizeDigitsString(raw);
    if (!cleaned || !/^\d+$/.test(cleaned)) return undefined;
    num = Number.parseInt(cleaned, 10);
  }
  if (!Number.isFinite(num)) return undefined;
  const rounded = Math.round(num);
  return rounded >= 2 && rounded <= 999 ? rounded : undefined;
}

const DISCRETE_COUNT_UNIT_PATTERN =
  /^([0-9]+)\s*(?:قطع|قطعة|حبة|حبات|كيس|أكياس|اكياس|عبوة|عبوات|علبة|علب|كاسة|كاسات|قارورة|قوارير|كرتونة|كراتين|شوال|شوالات|تنكة|تنكات|شرنك|شرنكات)$/;

export function parseCountFromLegacyUnit(unit?: string): number | undefined {
  if (!unit || typeof unit !== 'string') return undefined;
  const normalized = normalizeDigitsString(unit).replace(/\s+/g, ' ').trim();
  if (!normalized) return undefined;

  const countPrefixMatch = normalized.match(/^عدد\s*([0-9]+)$/);
  if (countPrefixMatch) {
    return normalizeSellingUnitCount(Number.parseInt(countPrefixMatch[1], 10));
  }

  if (/^[0-9]+$/.test(normalized)) {
    return normalizeSellingUnitCount(Number.parseInt(normalized, 10));
  }

  const unitMatch = normalized.match(DISCRETE_COUNT_UNIT_PATTERN);
  if (unitMatch) {
    return normalizeSellingUnitCount(Number.parseInt(unitMatch[1], 10));
  }

  return undefined;
}

export function getEffectiveSellingUnitCount(input: {
  sellingUnitCount?: number;
  sellingMethod?: SellingMethod;
  unit?: string;
}): number | undefined {
  if (input.sellingMethod && !isBundleCountApplicable(input.sellingMethod)) {
    return undefined;
  }
  const explicit = normalizeSellingUnitCount(input.sellingUnitCount);
  if (explicit !== undefined) return explicit;
  return parseCountFromLegacyUnit(input.unit);
}

export function normalizeSellingUnitCountLabel(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 60);
  return cleaned.length > 0 ? cleaned : undefined;
}

export function formatCountPhrase(unitCount?: number, customCountLabel?: string): string {
  const count = normalizeSellingUnitCount(unitCount);
  const custom = normalizeSellingUnitCountLabel(customCountLabel);
  if (count && custom) {
    if (/^عدد\b/.test(custom) || /[0-9٠-٩]/.test(custom)) {
      return custom;
    }
    return `عدد ${count} ${custom}`;
  }
  if (count) {
    return `عدد ${count}`;
  }
  if (custom) {
    return custom;
  }
  return '';
}

export function formatSellingUnitWithCount(
  method?: SellingMethod,
  customSellingUnit?: string,
  unitCount?: number,
  hideMethod = false,
  customCountLabel?: string
): string {
  const countPhrase = formatCountPhrase(unitCount, customCountLabel);
  if (hideMethod) {
    return countPhrase;
  }
  const unitLabel = getSellingUnitLabel(method, customSellingUnit);
  if (countPhrase && isBundleCountApplicable(method)) {
    return `${unitLabel} · ${countPhrase}`;
  }
  return unitLabel;
}

/**
 * Computes the effective price per selling unit:
 * - For normal products: product.price directly.
 * - For sub-kilo offers sold by kg (e.g. candy priced at 1.25 JD per 250g):
 *   returns the full 1 kg price (e.g. 1.25 * (1000 / 250) = 5.00 JD/kg).
 */
export function getEffectiveUnitPrice(
  listedPrice: number,
  method?: SellingMethod,
  priceBaseGrams?: number
): number {
  if (!Number.isFinite(listedPrice) || listedPrice <= 0) return 0;
  const subGrams = method === 'kg' ? normalizePriceBaseGrams(priceBaseGrams) : undefined;
  if (!subGrams) return listedPrice;
  return Math.round(listedPrice * (1000 / subGrams) * 1000) / 1000;
}

export function getEffectiveSellingMethodMeta(
  method?: SellingMethod,
  priceBaseGrams?: number
): SellingMethodMeta {
  const base = getSellingMethodMeta(method);
  const subGrams = method === 'kg' ? normalizePriceBaseGrams(priceBaseGrams) : undefined;
  if (!subGrams) return base;

  const initialKg = Math.max(0.05, Math.round((subGrams / 1000) * 1000) / 1000);
  const step = subGrams % 250 === 0 ? 0.25 : 0.1;
  const min = subGrams < 250 ? initialKg : 0.25;

  const presetValues =
    subGrams % 250 === 0
      ? [0.25, 0.5, 0.75, 1, 1.5, 2]
      : Array.from(new Set([initialKg, 0.25, 0.5, 1, 1.5, 2])).sort((a, b) => a - b);

  return {
    ...base,
    step,
    min,
    presets: presetValues.map((value) => ({
      value,
      label: formatRawQuantityNumber(value),
    })),
  };
}

export function getDefaultQuantityForMethod(
  method?: SellingMethod,
  priceBaseGrams?: number
): number {
  if (method === 'gram') return 250;
  const subGrams = method === 'kg' ? normalizePriceBaseGrams(priceBaseGrams) : undefined;
  if (subGrams) {
    return Math.max(0.05, Math.round((subGrams / 1000) * 1000) / 1000);
  }
  return 1;
}

export function formatQuantityWithSellingUnit(
  qty: number,
  method?: SellingMethod,
  customSellingUnit?: string
): string {
  const safeMethod: SellingMethod = method && META_BY_METHOD.has(method) ? method : 'piece';
  const cleanQty = Math.round(qty * 1000) / 1000;
  const numStr = cleanQty.toString();

  if (safeMethod === 'bag') {
    if (cleanQty >= 3 && cleanQty <= 10 && Number.isInteger(cleanQty)) {
      return `${numStr} أكياس`;
    }
    return `${numStr} كيس`;
  }
  if (safeMethod === 'pack') {
    if (cleanQty >= 3 && cleanQty <= 10 && Number.isInteger(cleanQty)) {
      return `${numStr} عبوات`;
    }
    return `${numStr} عبوة`;
  }
  if (safeMethod === 'piece') {
    if (cleanQty >= 3 && cleanQty <= 10 && Number.isInteger(cleanQty)) {
      return `${numStr} حبات`;
    }
    return `${numStr} حبة`;
  }
  if (safeMethod === 'carton') {
    if (cleanQty >= 3 && cleanQty <= 10 && Number.isInteger(cleanQty)) {
      return `${numStr} كراتين`;
    }
    return `${numStr} كرتونة`;
  }
  if (safeMethod === 'cup') {
    if (cleanQty >= 3 && cleanQty <= 10 && Number.isInteger(cleanQty)) {
      return `${numStr} كاسات`;
    }
    return `${numStr} كاسة`;
  }
  if (safeMethod === 'sack') {
    if (cleanQty >= 3 && cleanQty <= 10 && Number.isInteger(cleanQty)) {
      return `${numStr} شوالات`;
    }
    return `${numStr} شوال`;
  }
  if (safeMethod === 'tin') {
    if (cleanQty >= 3 && cleanQty <= 10 && Number.isInteger(cleanQty)) {
      return `${numStr} تنكات`;
    }
    return `${numStr} تنكة`;
  }
  if (safeMethod === 'can') {
    if (cleanQty >= 3 && cleanQty <= 10 && Number.isInteger(cleanQty)) {
      return `${numStr} علب`;
    }
    return `${numStr} علبة`;
  }
  if (safeMethod === 'shrink') {
    if (cleanQty >= 3 && cleanQty <= 10 && Number.isInteger(cleanQty)) {
      return `${numStr} شرنكات`;
    }
    return `${numStr} شرنك`;
  }
  if (safeMethod === 'bottle') {
    if (cleanQty >= 3 && cleanQty <= 10 && Number.isInteger(cleanQty)) {
      return `${numStr} قوارير`;
    }
    return `${numStr} قارورة`;
  }
  return `${numStr} ${getSellingUnitLabel(safeMethod, customSellingUnit)}`;
}

export function formatCartQuantityDisplay(
  qty: number,
  method?: SellingMethod,
  customSellingUnit?: string,
  unitCount?: number,
  hideMethod = false,
  customCountLabel?: string
): string {
  const applicable = isBundleCountApplicable(method);
  const count = applicable ? normalizeSellingUnitCount(unitCount) : undefined;
  const countPhrase = applicable ? formatCountPhrase(count, customCountLabel) : '';
  const cleanQty = Math.round(qty * 1000) / 1000;
  const qtyStr = formatRawQuantityNumber(cleanQty);

  if (hideMethod) {
    if (!countPhrase) return qtyStr;
    if (cleanQty <= 1) return countPhrase;
    return count
      ? `${qtyStr} × (${countPhrase} = ${cleanQty * count})`
      : `${qtyStr} × (${countPhrase})`;
  }

  if (!countPhrase) {
    return formatQuantityWithSellingUnit(cleanQty, method, customSellingUnit);
  }

  const unitLabel = getSellingUnitLabel(method, customSellingUnit);
  if (cleanQty <= 1) {
    return `${unitLabel} · ${countPhrase}`;
  }
  if (count) {
    const totalUnits = formatQuantityWithSellingUnit(
      cleanQty * count,
      method,
      customSellingUnit
    );
    return `${qtyStr} × (${unitLabel} · ${countPhrase} = ${totalUnits})`;
  }
  return `${qtyStr} × (${unitLabel} · ${countPhrase})`;
}

export function normalizeDigitsString(raw: string): string {
  return raw.trim().replace(/[٠-٩٫،,]/g, (ch) => ARABIC_DIGIT_MAP[ch] ?? ch);
}

export interface QuantityValidationResult {
  valid: boolean;
  value: number;
  error?: string;
}

/**
 * Strictly validates a user-entered quantity against the product's explicit SellingMethod.
 * Rejects fractional quantities on discrete items (piece, bag, pack, carton, gram, other, etc.)
 * and never coerces silently when returning validation feedback.
 */
export function validateQuantityForMethod(
  raw: string | number,
  method?: SellingMethod,
  customSellingUnit?: string,
  options?: { priceBaseGrams?: number; hideSellingMethod?: boolean }
): QuantityValidationResult {
  const meta = getEffectiveSellingMethodMeta(method, options?.priceBaseGrams);
  const unitLabel = getSellingUnitLabel(method, customSellingUnit);
  const byLabel = getSellingMethodDisplayLabel(method, customSellingUnit);
  const hideMethod = Boolean(options?.hideSellingMethod);

  const numeric =
    typeof raw === 'number'
      ? raw
      : (() => {
          const cleaned = normalizeDigitsString(raw);
          if (!cleaned) return Number.NaN;
          if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return Number.NaN;
          return Number.parseFloat(cleaned);
        })();

  if (!Number.isFinite(numeric)) {
    return {
      valid: false,
      value: getDefaultQuantityForMethod(method, options?.priceBaseGrams),
      error: hideMethod
        ? 'يرجى إدخال كمية رقمية صحيحة.'
        : `يرجى إدخال كمية رقمية صحيحة (${byLabel}).`,
    };
  }

  if (numeric <= 0) {
    return {
      valid: false,
      value: meta.min,
      error: hideMethod
        ? `الكمية يجب أن تكون أكبر من صفر (${meta.min} على الأقل).`
        : `الكمية يجب أن تكون أكبر من صفر (${meta.min} ${unitLabel} على الأقل).`,
    };
  }

  if (numeric > meta.max) {
    return {
      valid: false,
      value: meta.max,
      error: hideMethod
        ? `الحد الأقصى للكمية هو ${meta.max}.`
        : `الحد الأقصى للكمية هو ${meta.max} ${unitLabel}.`,
    };
  }

  if (!meta.allowsDecimals && !Number.isInteger(numeric)) {
    return {
      valid: false,
      value: Math.max(meta.min, Math.round(numeric)),
      error:
        meta.value === 'gram'
          ? 'يرجى إدخال الوزن بالغرام كعدد صحيح (مثال: 250 أو 500 غرام).'
          : hideMethod
            ? 'هذا الصنف يُطلب بأعداد صحيحة فقط (1، 2، 3...).'
            : `هذا المنتج يباع ${byLabel} فقط — لا يسمح بالكسور. يرجى إدخال عدد صحيح (1، 2، 3...).`,
    };
  }

  const rounded = meta.allowsDecimals ? Math.round(numeric * 1000) / 1000 : Math.trunc(numeric);
  if (meta.allowsDecimals && rounded < meta.min) {
    return {
      valid: false,
      value: meta.min,
      error: hideMethod
        ? `أقل كمية مسموحة هي ${meta.min}.`
        : `أقل كمية مسموحة هي ${meta.min} ${unitLabel}.`,
    };
  }

  return {
    valid: true,
    value: rounded,
  };
}

/**
 * Coerces a stored quantity to always conform to the product's explicit SellingMethod.
 * Used when reading legacy localStorage items or incrementing quantities safely.
 */
export function coerceQuantityForMethod(
  raw: number,
  method?: SellingMethod,
  priceBaseGrams?: number
): number {
  const meta = getEffectiveSellingMethodMeta(method, priceBaseGrams);
  if (!Number.isFinite(raw) || raw <= 0) {
    return getDefaultQuantityForMethod(method, priceBaseGrams);
  }
  const clamped = Math.min(meta.max, raw);
  if (!meta.allowsDecimals) {
    return Math.max(meta.min, Math.round(clamped));
  }
  return Math.max(meta.min, Math.round(clamped * 1000) / 1000);
}
