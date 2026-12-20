import { useEffect } from 'react';
import { X, Calendar, Globe, Scale, Tag, Layers, MapPin } from 'lucide-react';
import type { Product } from '../types';
import {
  formatArabicDate,
  formatPrice,
  getDiscountPercent,
} from '../utils/storage';
import { ProductImage } from './ProductImage';

interface ProductDetailModalProps {
  product: Product | null;
  categoryName: string;
  currency: string;
  offerWindowText?: string;
  onClose: () => void;
}

export function ProductDetailModal({
  product,
  categoryName,
  currency,
  offerWindowText,
  onClose,
}: ProductDetailModalProps) {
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
    exclusiveBranches.length === 0
      ? { label: 'توفر العرض', value: 'في جميع الفروع', Icon: MapPin }
      : null,
    product.unit ? { label: 'الوحدة', value: product.unit, Icon: Tag } : null,
    product.weight ? { label: 'الوزن / الحجم', value: product.weight, Icon: Scale } : null,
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
                <div className="flex items-baseline gap-1.5">
                  <span className="font-display text-3xl sm:text-4xl font-extrabold text-[#C60000] tabular-nums">
                    {formatPrice(product.price)}
                  </span>
                  <span className="text-sm font-bold text-[#1E0303]">{currency}</span>
                  {product.unit && (
                    <span className="text-xs text-[#7D6660] mr-1">/ {product.unit}</span>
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
                {product.unit && (
                  <p className="text-xs text-[#7D6660]">الوحدة: {product.unit}</p>
                )}
              </div>
            )}
          </div>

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

          {/* Close Action */}
          <div className="mt-auto pt-2">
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
