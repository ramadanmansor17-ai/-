import { ChevronLeft, ChevronRight, GripVertical, Heart, MapPin, Pencil, Share2 } from 'lucide-react';
import type { Product } from '../types';
import {
  formatBranchAvailabilityLabel,
  formatPrice,
  formatShortArabicDate,
  getDiscountPercent,
  getProductStatus,
} from '../utils/storage';
import { buildProductWhatsAppUrl } from '../utils/smartSearch';
import {
  formatCountPhrase,
  formatSellingUnitWithCount,
  getEffectiveSellingUnitCount,
  isSubKiloOffer,
  isValidSellingMethod,
} from '../utils/sellingMethod';
import { ProductImage } from './ProductImage';
import { ProductOfferCountdown } from './OfferCountdown';

interface ProductCardProps {
  product: Product;
  categoryName: string;
  currency: string;
  storeName?: string;
  publicUrl?: string;
  isFavorite?: boolean;
  onToggleFavorite?: (productId: string) => void;
  suggestionBadge?: string;
  similarityPercent?: number;
  onSelect: (product: Product) => void;
  onQuickEdit?: (product: Product) => void;
  isReorderMode?: boolean;
  reorderPosition?: number;
  canMovePrev?: boolean;
  canMoveNext?: boolean;
  onMovePrev?: () => void;
  onMoveNext?: () => void;
  isDragOver?: boolean;
  onDragStart?: () => void;
  onDragOver?: () => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
}

export function ProductCard({
  product,
  categoryName,
  currency,
  storeName = 'عمران مول',
  publicUrl,
  isFavorite = false,
  onToggleFavorite,
  suggestionBadge,
  similarityPercent,
  onSelect,
  onQuickEdit,
  isReorderMode = false,
  reorderPosition,
  canMovePrev = false,
  canMoveNext = false,
  onMovePrev,
  onMoveNext,
  isDragOver = false,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: ProductCardProps) {
  const hasValidPrice = product.price > 0;
  const discount = hasValidPrice ? getDiscountPercent(product.price, product.oldPrice) : null;
  const tagLabel = discount
    ? `خصم ${discount}%`
    : !hasValidPrice
      ? 'السعر قريباً'
      : product.isSpecialOffer
        ? 'عرض خاص'
        : product.isNew
          ? 'جديد'
          : null;
  const tagClass =
    !hasValidPrice
      ? 'bg-amber-600 text-white'
      : discount || product.isSpecialOffer
        ? 'bg-[#B80000] text-white'
        : 'bg-[#4D8B1E] text-white';

  const adminStatus = onQuickEdit ? getProductStatus(product) : 'active';
  const adminStatusMeta =
    adminStatus === 'expired'
      ? { label: 'منتهي العرض (لا يظهر للزبائن)', className: 'bg-[#1E0303]/90 text-[#FDE047]' }
      : adminStatus === 'hidden'
        ? { label: 'مخفي عن الزبائن', className: 'bg-slate-800/90 text-white' }
        : adminStatus === 'upcoming'
          ? { label: 'مجدول لاحقاً', className: 'bg-[#0369A1]/90 text-white' }
          : null;

  return (
    <article
      draggable={isReorderMode}
      onDragStart={isReorderMode ? onDragStart : undefined}
      onDragOver={
        isReorderMode
          ? (e) => {
              e.preventDefault();
              onDragOver?.();
            }
          : undefined
      }
      onDrop={
        isReorderMode
          ? (e) => {
              e.preventDefault();
              onDrop?.();
            }
          : undefined
      }
      onDragEnd={isReorderMode ? onDragEnd : undefined}
      onClick={() => onSelect(product)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(product);
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={`عرض تفاصيل ${product.name}`}
      className={`group flex h-full flex-col overflow-hidden rounded-xl border bg-white text-right transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C60000] ${
        isReorderMode
          ? isDragOver
            ? 'border-2 border-[#B80000] ring-2 ring-[#B80000]/30 shadow-lg cursor-grabbing scale-[1.01]'
            : 'border-dashed border-[#B80000]/60 shadow-sm cursor-grab'
          : 'border-[#E6DDD5] hover:-translate-y-0.5 hover:border-[#C60000]/40 hover:shadow-[0_14px_30px_-14px_rgba(122,4,4,0.2)] cursor-pointer'
      }`}
    >
      {/* Image Container — 4:3 uniform studio backdrop */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#F3F6FB]">
        <ProductImage
          src={product.imageUrl}
          alt={product.name}
          fallbackKind={product.fallbackKind}
          className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
        />
        {tagLabel && (
          <span className={`absolute top-3 right-3 rounded-md px-2.5 py-1 text-[11px] font-bold leading-none shadow-xs ${tagClass}`}>
            {tagLabel}
          </span>
        )}
        {adminStatusMeta && (
          <span
            className={`absolute right-3 z-10 rounded-md px-2 py-1 text-[10px] font-bold leading-none shadow-xs backdrop-blur-xs ${
              tagLabel ? 'top-10' : 'top-3'
            } ${adminStatusMeta.className}`}
          >
            {adminStatusMeta.label}
          </span>
        )}
        {(suggestionBadge || typeof similarityPercent === 'number') && (
          <div className="absolute bottom-2.5 right-2.5 z-10 flex flex-wrap items-center gap-1">
            {suggestionBadge && (
              <span className="rounded-md bg-[#0369A1]/92 px-2 py-0.5 text-[10px] font-bold leading-tight text-white shadow-xs backdrop-blur-xs">
                {suggestionBadge}
              </span>
            )}
            {typeof similarityPercent === 'number' && (
              <span className="rounded-md bg-[#1E0303]/85 px-1.5 py-0.5 text-[10px] font-bold leading-tight text-[#FDE047] tabular-nums shadow-xs">
                تشابه ~{similarityPercent}%
              </span>
            )}
          </div>
        )}
        {!isReorderMode && (onToggleFavorite || !onQuickEdit) && (
          <div
            className={`absolute left-2.5 z-10 flex items-center gap-1.5 ${
              onQuickEdit ? 'bottom-2.5' : 'top-2.5'
            }`}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {onToggleFavorite && (
              <button
                type="button"
                onClick={() => onToggleFavorite(product.id)}
                aria-label={isFavorite ? `إزالة ${product.name} من المفضلة` : `إضافة ${product.name} للمفضلة`}
                title={isFavorite ? 'إزالة من المفضلة' : 'إضافة للمفضلة'}
                className={`flex h-8 w-8 items-center justify-center rounded-full border shadow-sm backdrop-blur-xs transition-colors cursor-pointer ${
                  isFavorite
                    ? 'border-[#B80000] bg-[#B80000] text-white'
                    : 'border-white/70 bg-white/90 text-[#523E3A] hover:border-[#B80000] hover:text-[#B80000]'
                }`}
              >
                <Heart className={`h-3.5 w-3.5 ${isFavorite ? 'fill-current' : ''}`} />
              </button>
            )}
            <a
              href={buildProductWhatsAppUrl(product, currency, storeName, publicUrl)}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`مشاركة ${product.name} عبر واتساب`}
              title="مشاركة عبر واتساب"
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/70 bg-white/90 text-[#15803D] shadow-sm backdrop-blur-xs transition-colors hover:border-[#25D366] hover:bg-[#25D366] hover:text-white"
            >
              <Share2 className="h-3.5 w-3.5" />
            </a>
          </div>
        )}
        {onQuickEdit && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickEdit(product);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
              }
            }}
            aria-label={`تعديل ${product.name}`}
            title={`تعديل ${product.name}`}
            className="absolute top-3 left-3 z-10 inline-flex items-center gap-1 rounded-md bg-[#1E0303]/85 px-2 py-1.5 text-[11px] font-bold leading-none text-white shadow-sm backdrop-blur-xs transition-colors hover:bg-[#B80000] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FDE047]"
          >
            <Pencil className="h-3 w-3" />
            <span>تعديل</span>
          </button>
        )}
        {isReorderMode && (onMovePrev || onMoveNext) && (
          <div
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className="absolute inset-x-2.5 bottom-2.5 z-10 flex items-center justify-between gap-2 rounded-lg bg-[#1E0303]/88 px-2 py-1.5 text-white shadow-md backdrop-blur-xs"
          >
            <button
              type="button"
              disabled={!canMovePrev}
              onClick={onMovePrev}
              aria-label={`تقديم ${product.name}`}
              title="تقديم للأمام"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-white/15 hover:bg-[#B80000] disabled:opacity-30 disabled:hover:bg-white/15 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FDE047] select-none tabular-nums">
              <GripVertical className="h-3.5 w-3.5" />
              {reorderPosition ? `#${reorderPosition} · رتّب` : 'اسحب أو رتّب'}
            </span>
            <button
              type="button"
              disabled={!canMoveNext}
              onClick={onMoveNext}
              aria-label={`تأخير ${product.name}`}
              title="تأخير للخلف"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-white/15 hover:bg-[#B80000] disabled:opacity-30 disabled:hover:bg-white/15 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="flex flex-1 flex-col p-4 sm:p-5">
        {/* Quiet unboxed metadata line + branch availability indicator */}
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <p className="text-xs text-[#7D6660] truncate">
            {categoryName}
            {product.brand ? ` · ${product.brand}` : ''}
          </p>
          {product.availableBranches && product.availableBranches.length > 0 ? (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] sm:text-[11px] font-bold leading-tight text-amber-900 shrink-0"
              title={`العرض متوفر فقط في: ${product.availableBranches.join('، ')}`}
            >
              <MapPin className="h-3 w-3 shrink-0 text-amber-700" />
              <span className="truncate max-w-[160px]">
                {formatBranchAvailabilityLabel(product.availableBranches)}
              </span>
            </span>
          ) : (
            <span
              className="inline-flex items-center gap-1 rounded-md border border-[#CFE3CC] bg-[#F1F8EF] px-1.5 py-0.5 text-[10px] sm:text-[11px] font-semibold leading-tight text-[#2F6112] shrink-0"
              title="هذا العرض متوفر في جميع فروع عمران مول"
            >
              <MapPin className="h-3 w-3 shrink-0 text-[#4D8B1E]" />
              <span>في جميع الفروع</span>
            </span>
          )}
        </div>

        {/* Product Name */}
        <h3 className="mb-3 line-clamp-2 text-[15px] sm:text-base font-bold leading-snug text-[#1E0303] group-hover:text-[#B80000] transition-colors">
          {product.name}
        </h3>

        {/* Price + Quantity Tag + Per-Product Countdown aligned at bottom */}
        <div className="mt-auto space-y-2.5 border-t border-[#F3ECE6] pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {(() => {
              const effectiveUnitCount = getEffectiveSellingUnitCount(product);
              const hideMethod = Boolean(product.hideSellingMethodFromCustomer);
              const unitBadgeText = isValidSellingMethod(product.sellingMethod)
                ? isSubKiloOffer(product.sellingMethod, product.priceBaseGrams)
                  ? hideMethod
                    ? ''
                    : `${product.priceBaseGrams} غرام`
                  : formatSellingUnitWithCount(
                      product.sellingMethod,
                      product.customSellingUnit,
                      effectiveUnitCount,
                      hideMethod,
                      product.sellingUnitCountLabel
                    )
                : !hideMethod
                  ? product.unit?.trim() || product.weight?.trim() || ''
                  : formatCountPhrase(effectiveUnitCount, product.sellingUnitCountLabel);

              return hasValidPrice ? (
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-display text-xl sm:text-[22px] font-extrabold text-[#C60000] tabular-nums leading-none">
                      {formatPrice(product.price)}
                    </span>
                    <span className="text-xs font-bold text-[#523E3A]">{currency}</span>
                    {product.oldPrice && product.oldPrice > product.price && (
                      <span className="text-xs text-[#9E8B85] line-through tabular-nums">
                        {formatPrice(product.oldPrice)}
                      </span>
                    )}
                  </div>
                  {unitBadgeText && (
                    <span
                      className="inline-flex items-center rounded-md bg-[#1E0303] px-2 py-1 text-[11px] font-bold leading-none text-[#FDE047] shadow-2xs whitespace-nowrap shrink-0 tabular-nums"
                      title={effectiveUnitCount ? 'طريقة البيع والعدد في العرض' : 'طريقة بيع المنتج'}
                    >
                      {unitBadgeText}
                    </span>
                  )}
                  {isValidSellingMethod(product.sellingMethod) && product.weight?.trim() && (
                    <span
                      className="inline-flex items-center rounded-md border border-[#E6DDD5] bg-[#FAF6F2] px-2 py-1 text-[10px] font-bold leading-none text-[#523E3A] whitespace-nowrap shrink-0 tabular-nums"
                      title="وزن أو حجم العبوة الثابت"
                    >
                      {product.weight.trim()}
                    </span>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-amber-700">
                    السعر قيد التحديد
                  </span>
                  {unitBadgeText && (
                    <span className="inline-flex items-center rounded-md bg-[#F3ECE6] px-2 py-1 text-[11px] font-bold leading-none text-[#1E0303] whitespace-nowrap shrink-0 tabular-nums">
                      {unitBadgeText}
                    </span>
                  )}
                  {isValidSellingMethod(product.sellingMethod) && product.weight?.trim() && (
                    <span className="inline-flex items-center rounded-md border border-[#E6DDD5] bg-white px-2 py-1 text-[10px] font-bold leading-none text-[#523E3A] whitespace-nowrap shrink-0 tabular-nums">
                      {product.weight.trim()}
                    </span>
                  )}
                </div>
              );
            })()}

            {product.offerEndDate ? (
              product.offerEndDate === '2026-12-20' ? (
                <span
                  className="text-[11px] font-semibold text-[#7D6660] whitespace-nowrap shrink-0 tabular-nums"
                  title="وقت العرض: من 19/12 يوم السبت إلى 20/12 مساء يوم الأحد"
                >
                  19/12 – 20/12 مساءً
                </span>
              ) : (
                <span className="text-[11px] text-[#7D6660] whitespace-nowrap shrink-0 tabular-nums">
                  حتى {formatShortArabicDate(product.offerEndDate)}
                </span>
              )
            ) : (
              <span className="text-[11px] font-semibold text-[#4D8B1E] whitespace-nowrap shrink-0">
                التفاصيل
              </span>
            )}
          </div>

          {(product.offerEndDate || product.offerStartDate) && (
            <ProductOfferCountdown
              offerStartDate={product.offerStartDate}
              offerEndDate={product.offerEndDate}
              variant="card"
            />
          )}
        </div>
      </div>
    </article>
  );
}
