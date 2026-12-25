import { useEffect, useState } from 'react';
import { X, Calendar, Globe, Scale, Tag, Layers, MapPin, Heart, Share2, Plus, Minus, Award } from 'lucide-react';
import type { Product } from '../types';
import {
  formatArabicDate,
  formatPrice,
  getDiscountPercent,
} from '../utils/storage';
import {
  buildProductWhatsAppUrl,
  type RankedProductMatch,
} from '../utils/smartSearch';
import {
  formatCartQuantityDisplay,
  formatCountPhrase,
  formatQuantityWithSellingUnit,
  formatRawQuantityNumber,
  formatSellingUnitWithCount,
  getDefaultQuantityForMethod,
  getEffectiveSellingMethodMeta,
  getEffectiveSellingUnitCount,
  getEffectiveUnitPrice,
  getSellingMethodDisplayLabel,
  getSellingUnitLabel,
  isSubKiloOffer,
  validateQuantityForMethod,
} from '../utils/sellingMethod';
import { ProductImage } from './ProductImage';
import { ProductOfferCountdown } from './OfferCountdown';

interface ProductDetailModalProps {
  product: Product | null;
  categoryName: string;
  currency: string;
  storeName?: string;
  publicUrl?: string;
  isFavorite?: boolean;
  onToggleFavorite?: (productId: string) => void;
  onAddToShoppingList?: (product: Product, quantity?: number) => void;
  relatedMatches?: RankedProductMatch[];
  onSelectProduct?: (product: Product) => void;
  offerWindowText?: string;
  onClose: () => void;
}

export function ProductDetailModal({
  product,
  categoryName,
  currency,
  storeName = 'عمران مول',
  publicUrl,
  isFavorite = false,
  onToggleFavorite,
  onAddToShoppingList,
  relatedMatches = [],
  onSelectProduct,
  offerWindowText,
  onClose,
}: ProductDetailModalProps) {
  const defaultQtyForProduct = (p: Product | null) =>
    p
      ? formatRawQuantityNumber(getDefaultQuantityForMethod(p.sellingMethod, p.priceBaseGrams))
      : '1';

  const [qtyText, setQtyText] = useState(() => defaultQtyForProduct(product));
  const [qtyError, setQtyError] = useState<string | null>(null);

  useEffect(() => {
    setQtyText(defaultQtyForProduct(product));
    setQtyError(null);
  }, [product?.id, product?.sellingMethod, product?.priceBaseGrams]);

  useEffect(() => {
    if (!product) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [product, onClose]);

  if (!product) return null;

  const hideMethod = Boolean(product.hideSellingMethodFromCustomer);
  const subKiloOffer = isSubKiloOffer(product.sellingMethod, product.priceBaseGrams);
  const effectiveUnitCount = getEffectiveSellingUnitCount(product);
  const countPhrase = formatCountPhrase(effectiveUnitCount, product.sellingUnitCountLabel);
  const methodMeta = getEffectiveSellingMethodMeta(product.sellingMethod, product.priceBaseGrams);
  const sellingUnitLabel = getSellingUnitLabel(product.sellingMethod, product.customSellingUnit);
  const unitWithCountLabel = formatSellingUnitWithCount(
    product.sellingMethod,
    product.customSellingUnit,
    effectiveUnitCount,
    hideMethod,
    product.sellingUnitCountLabel
  );
  const sellingByLabel = getSellingMethodDisplayLabel(
    product.sellingMethod,
    product.customSellingUnit
  );
  const effectiveUnitPrice = getEffectiveUnitPrice(
    product.price,
    product.sellingMethod,
    product.priceBaseGrams
  );
  const validation = validateQuantityForMethod(
    qtyText,
    product.sellingMethod,
    product.customSellingUnit,
    { priceBaseGrams: product.priceBaseGrams, hideSellingMethod: hideMethod }
  );
  const defaultQtyNumber = getDefaultQuantityForMethod(
    product.sellingMethod,
    product.priceBaseGrams
  );
  const selectedQty = validation.valid ? validation.value : defaultQtyNumber;
  const lineSubtotal =
    validation.valid && effectiveUnitPrice > 0
      ? Math.round(effectiveUnitPrice * validation.value * 1000) / 1000
      : 0;

  const adjustQty = (delta: number) => {
    const base = validation.valid ? validation.value : selectedQty;
    const rawNext = methodMeta.allowsDecimals
      ? Math.round((base + delta) * 1000) / 1000
      : Math.trunc(base + delta);
    const clamped = Math.min(methodMeta.max, Math.max(methodMeta.min, rawNext));
    setQtyText(formatRawQuantityNumber(clamped));
    setQtyError(null);
  };

  const handleQtyChange = (nextVal: string) => {
    setQtyText(nextVal);
    if (!nextVal.trim()) {
      setQtyError(null);
      return;
    }
    const check = validateQuantityForMethod(
      nextVal,
      product.sellingMethod,
      product.customSellingUnit,
      { priceBaseGrams: product.priceBaseGrams, hideSellingMethod: hideMethod }
    );
    setQtyError(check.valid ? null : check.error || null);
  };

  const exclusiveBranches =
    product.availableBranches && product.availableBranches.length > 0
      ? product.availableBranches
      : [];
  const discount = getDiscountPercent(product.price, product.oldPrice);
  const isCurrentWeekendSale =
    product.offerEndDate === '2026-12-20' &&
    (!product.offerStartDate || product.offerStartDate === '2026-12-19');
  const metadataRows = [
    { label: 'القسم', value: categoryName, Icon: Layers },
    !hideMethod ? { label: 'طريقة البيع', value: sellingByLabel, Icon: Tag } : null,
    countPhrase
      ? {
          label: 'العدد في العرض',
          value: countPhrase,
          Icon: Tag,
        }
      : null,
    subKiloOffer
      ? {
          label: 'سعر العرض حسب الوزن',
          value: `${formatPrice(product.price)} ${currency} / ${product.priceBaseGrams} غرام${
            !hideMethod ? ` (الكيلو: ${formatPrice(effectiveUnitPrice)} ${currency})` : ''
          }`,
          Icon: Scale,
        }
      : null,
    product.weight ? { label: 'وزن / حجم العبوة', value: product.weight, Icon: Scale } : null,
    product.brand ? { label: 'العلامة التجارية', value: product.brand, Icon: Award } : null,
    exclusiveBranches.length === 0
      ? { label: 'توفر العرض', value: 'في جميع الفروع', Icon: MapPin }
      : null,
    product.unit && product.unit.trim() !== (product.weight || '').trim()
      ? { label: 'وصف العبوة / العرض', value: product.unit, Icon: Tag }
      : null,
    product.origin ? { label: 'بلد المنشأ', value: product.origin, Icon: Globe } : null,
    isCurrentWeekendSale
      ? {
          label: 'وقت العرض',
          value: offerWindowText || 'من 19/12 يوم السبت إلى 20/12 مساء يوم الأحد',
          Icon: Calendar,
        }
      : null,
    !isCurrentWeekendSale && product.offerStartDate
      ? { label: 'بداية العرض', value: formatArabicDate(product.offerStartDate), Icon: Calendar }
      : null,
    !isCurrentWeekendSale && product.offerEndDate
      ? { label: 'انتهاء العرض', value: formatArabicDate(product.offerEndDate), Icon: Calendar }
      : null,
  ].filter(Boolean) as Array<{ label: string; value: string; Icon: typeof Tag }>;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:items-center sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-detail-title"
    >
      <div
        className="relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl md:grid md:grid-cols-12"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق التفاصيل"
          className="absolute top-3 left-3 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#1E0303] border border-[#E6DDD5] shadow-sm transition-colors hover:bg-[#7A0404] hover:text-white cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Image Column */}
        <div className="relative bg-[#F3F6FB] md:col-span-5 md:flex md:items-center">
          <div className="aspect-[4/3] w-full md:aspect-auto md:h-full">
            <ProductImage
              src={product.imageUrl}
              alt={product.name}
              fallbackKind={product.fallbackKind}
              className="h-full w-full"
            />
          </div>
          {discount && (
            <span className="absolute top-3 right-3 rounded-md bg-[#B80000] px-3 py-1 text-xs font-bold text-white shadow-xs">
              وفر {discount}%
            </span>
          )}
        </div>

        {/* Details Column */}
        <div className="flex flex-1 flex-col overflow-y-auto p-5 sm:p-7 md:col-span-7">
          <div className="mb-2 flex items-center gap-2 text-xs text-[#7D6660]">
            <span>{categoryName}</span>
            {product.isSpecialOffer && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#C60000]">عرض خاص</span>
              </>
            )}
            {product.isNew && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#4D8B1E]">وصل حديثاً</span>
              </>
            )}
          </div>

          <h2
            id="product-detail-title"
            className="font-display text-xl sm:text-2xl font-bold leading-snug text-[#1E0303] mb-4"
          >
            {product.name}
          </h2>

          {/* Prominent Price Block */}
          <div className="mb-5 flex flex-wrap items-baseline gap-3 border-y border-[#F3ECE6] py-4">
            {product.price > 0 ? (
              <>
                <div className="flex flex-wrap items-baseline gap-1.5">
                  <span className="font-display text-3xl sm:text-4xl font-extrabold text-[#C60000] tabular-nums">
                    {formatPrice(product.price)}
                  </span>
                  <span className="text-sm font-bold text-[#1E0303]">{currency}</span>
                  {subKiloOffer ? (
                    <span className="text-xs font-bold text-[#0369A1] mr-1 tabular-nums">
                      / {product.priceBaseGrams} غرام
                      {!hideMethod && ` (الكيلو: ${formatPrice(effectiveUnitPrice)} ${currency})`}
                    </span>
                  ) : (
                    unitWithCountLabel && (
                      <span className="text-xs font-bold text-[#523E3A] mr-1 tabular-nums">
                        / {unitWithCountLabel}
                      </span>
                    )
                  )}
                </div>
                {product.oldPrice && product.oldPrice > product.price && (
                  <span className="text-base text-[#9E8B85] line-through tabular-nums">
                    {formatPrice(product.oldPrice)} {currency}
                  </span>
                )}
              </>
            ) : (
              <div className="space-y-0.5">
                <p className="font-display text-xl font-extrabold text-amber-700">
                  السعر قيد التحديد
                </p>
                {unitWithCountLabel && (
                  <p className="text-xs text-[#7D6660] tabular-nums">الوحدة: {unitWithCountLabel}</p>
                )}
              </div>
            )}
          </div>

          {/* Per-Product Live Offer Countdown */}
          {(product.offerEndDate || product.offerStartDate) && (
            <ProductOfferCountdown
              offerStartDate={product.offerStartDate}
              offerEndDate={product.offerEndDate}
              variant="detail"
              className="mb-5"
            />
          )}

          {/* Exclusive Branch Warning Callout */}
          {exclusiveBranches.length > 0 && (
            <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-amber-950">
              <MapPin className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
              <div className="text-xs sm:text-sm leading-5">
                <span className="font-extrabold">عرض خاص بفرع محدد فقط: </span>
                <span className="font-semibold">
                  متوفر في {exclusiveBranches.join('، ')} فقط وليس في جميع الأفرع.
                </span>
              </div>
            </div>
          )}

          {/* Metadata rows */}
          <div className="mb-5 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            {metadataRows.map(({ label, value, Icon }) => (
              <div key={label} className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs text-[#7D6660]">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-[#8F0303]" />
                  <span>{label}</span>
                </div>
                <p className="font-semibold text-[#1E0303] tabular-nums">{value}</p>
              </div>
            ))}
          </div>

          {/* Long Description */}
          {product.description && product.description.trim().length > 0 && (
            <div className="mb-6 border-t border-[#F3ECE6] pt-4">
              <h3 className="text-sm font-bold text-[#1E0303] mb-2">تفاصيل ومواصفات الصنف</h3>
              <p className="text-sm leading-7 text-[#523E3A] whitespace-pre-line">
                {product.description}
              </p>
            </div>
          )}

          {/* Related / Alternative Products */}
          {relatedMatches.length > 0 && onSelectProduct && (
            <div className="mb-5 border-t border-[#F3ECE6] pt-4 space-y-2.5">
              <h3 className="text-xs sm:text-sm font-bold text-[#1E0303]">
                منتجات مشابهة وبدائل مقترحة
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {relatedMatches.slice(0, 4).map(({ product: alt, reason }) => (
                  <button
                    key={alt.id}
                    type="button"
                    onClick={() => onSelectProduct(alt)}
                    className="flex items-center gap-2 rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] p-2 text-right transition-colors hover:border-[#B80000] hover:bg-white cursor-pointer"
                  >
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-[#F3F6FB] border border-[#E6DDD5]">
                      <ProductImage
                        src={alt.imageUrl}
                        alt={alt.name}
                        fallbackKind={alt.fallbackKind}
                        className="h-full w-full"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-bold text-[#1E0303]">{alt.name}</p>
                      <p className="text-[10px] text-[#0369A1] font-semibold truncate">{reason}</p>
                      <p className="text-[11px] font-extrabold text-[#C60000] tabular-nums">
                        {alt.price > 0 ? `${formatPrice(alt.price)} ${currency}` : 'قيد التحديد'}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="mt-auto space-y-2.5 pt-2">
            {onAddToShoppingList && (
              <div className="rounded-xl border border-[#CFE3CC] bg-[#F5FAF4] p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-extrabold text-[#1E0303]">
                      {hideMethod
                        ? 'الكمية المطلوبة'
                        : methodMeta.allowsDecimals
                          ? `الكمية المطلوبة (${sellingByLabel})`
                          : `العدد المطلوب (${sellingByLabel})`}
                    </p>
                    <p className="text-[11px] text-[#523E3A]">
                      {hideMethod
                        ? subKiloOffer
                          ? `تبدأ الكمية من ${defaultQtyNumber} (${product.priceBaseGrams} غرام) ويمكنك الزيادة تدريجياً`
                          : methodMeta.allowsDecimals
                            ? 'يمكنك تعديل الكمية بالزيادة أو النقصان حسب حاجتك'
                            : 'يُطلب هذا الصنف بأعداد صحيحة فقط'
                        : subKiloOffer
                          ? `تبدأ الكمية من ${defaultQtyNumber} كغم (${product.priceBaseGrams} غرام) ويمكنك الزيادة بالكيلو · سعر الكيلو ${formatPrice(effectiveUnitPrice)} ${currency}`
                          : methodMeta.allowsDecimals
                            ? `يمكنك إدخال أوزان أو كميات عشرية مثل 0.5 أو 1.25 ${sellingUnitLabel}`
                            : methodMeta.value === 'gram'
                              ? 'يرجى اختيار أو إدخال الوزن بالغرام كعدد صحيح (مثل 250 أو 500)'
                              : `يباع ${sellingByLabel} بأعداد صحيحة فقط (يُمنع إدخال الكسور)`}
                      {product.weight ? ` · العبوة: ${product.weight}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center gap-1.5" dir="ltr">
                      <button
                        type="button"
                        onClick={() => adjustQty(-methodMeta.step)}
                        aria-label="تقليل الكمية"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#CFE3CC] bg-white text-[#1E0303] hover:bg-[#4D8B1E] hover:text-white cursor-pointer"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="text"
                        inputMode={methodMeta.allowsDecimals ? 'decimal' : 'numeric'}
                        value={qtyText}
                        onChange={(e) => handleQtyChange(e.target.value)}
                        onBlur={() => {
                          if (!qtyText.trim()) {
                            setQtyText(defaultQtyForProduct(product));
                            setQtyError(null);
                          }
                        }}
                        aria-label={hideMethod ? 'الكمية' : `الكمية (${sellingUnitLabel})`}
                        className={`h-8 w-16 rounded-lg border bg-white px-2 text-center text-sm font-extrabold tabular-nums focus:outline-none ${
                          qtyError
                            ? 'border-[#B80000] text-[#B80000] focus:border-[#B80000]'
                            : 'border-[#CFE3CC] text-[#1E0303] focus:border-[#4D8B1E]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => adjustQty(methodMeta.step)}
                        aria-label="زيادة الكمية"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#CFE3CC] bg-white text-[#1E0303] hover:bg-[#4D8B1E] hover:text-white cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {unitWithCountLabel && (
                      <span className="text-xs font-extrabold text-[#1E0303] tabular-nums">
                        {unitWithCountLabel}
                        {effectiveUnitCount && selectedQty > 1 && !hideMethod
                          ? ` (الإجمالي: ${formatQuantityWithSellingUnit(
                              selectedQty * effectiveUnitCount,
                              product.sellingMethod,
                              product.customSellingUnit
                            )})`
                          : effectiveUnitCount && selectedQty > 1 && hideMethod
                            ? ` (الإجمالي: ${selectedQty * effectiveUnitCount})`
                            : ''}
                      </span>
                    )}
                  </div>
                </div>

                {qtyError && (
                  <p
                    role="alert"
                    className="rounded-lg border border-[#B80000]/30 bg-[#FDF0F0] px-2.5 py-1.5 text-[11px] font-bold text-[#9E0000]"
                  >
                    {qtyError}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {methodMeta.presets.map((preset) => {
                      const active =
                        validation.valid && Math.abs(validation.value - preset.value) < 0.001;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => {
                            setQtyText(formatRawQuantityNumber(preset.value));
                            setQtyError(null);
                          }}
                          className={`rounded-md border px-2 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                            active
                              ? 'border-[#4D8B1E] bg-[#4D8B1E] text-white'
                              : 'border-[#CFE3CC] bg-white text-[#2F6112] hover:bg-[#E7F4E4]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                  {lineSubtotal > 0 && (
                    <p className="text-xs font-extrabold text-[#C60000] tabular-nums">
                      الناتج: {formatPrice(lineSubtotal)} {currency}
                    </p>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={() => onToggleFavorite(product.id)}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs font-bold transition-colors cursor-pointer ${
                    isFavorite
                      ? 'border-[#B80000] bg-[#B80000] text-white'
                      : 'border-[#E6DDD5] bg-white text-[#1E0303] hover:border-[#B80000] hover:text-[#B80000]'
                  }`}
                >
                  <Heart className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />
                  <span>{isFavorite ? 'في المفضلة' : 'أضف للمفضلة'}</span>
                </button>
              )}
              {onAddToShoppingList && (
                <button
                  type="button"
                  onClick={() => {
                    const check = validateQuantityForMethod(
                      qtyText,
                      product.sellingMethod,
                      product.customSellingUnit,
                      { priceBaseGrams: product.priceBaseGrams, hideSellingMethod: hideMethod }
                    );
                    if (!check.valid) {
                      setQtyError(check.error || 'الكمية غير متوافقة مع طريقة بيع المنتج.');
                      return;
                    }
                    onAddToShoppingList(product, check.value);
                    setQtyText(defaultQtyForProduct(product));
                    setQtyError(null);
                  }}
                  disabled={!validation.valid}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#4D8B1E] bg-[#4D8B1E] px-3 py-2.5 text-xs font-bold text-white hover:brightness-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>
                    {validation.valid
                      ? `أضف ${formatCartQuantityDisplay(
                          validation.value,
                          product.sellingMethod,
                          product.customSellingUnit,
                          effectiveUnitCount,
                          hideMethod,
                          product.sellingUnitCountLabel
                        )}`
                      : 'تحقق من الكمية'}
                  </span>
                </button>
              )}
              <a
                href={buildProductWhatsAppUrl(product, currency, storeName, publicUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-2.5 text-xs font-bold text-white hover:brightness-95"
              >
                <Share2 className="h-4 w-4" />
                <span>مشاركة واتساب</span>
              </a>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-lg bg-[#2B0404] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#7A0404] cursor-pointer"
            >
              إغلاق والعودة للعروض
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
