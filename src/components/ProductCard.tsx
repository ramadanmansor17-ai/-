import { ChevronLeft, ChevronRight, GripVertical, MapPin, Pencil } from 'lucide-react';
import type { Product } from '../types';
import {
  formatBranchAvailabilityLabel,
  formatPrice,
  formatShortArabicDate,
  getDiscountPercent,
} from '../utils/storage';
import { ProductImage } from './ProductImage';

interface ProductCardProps {
  product: Product;
  categoryName: string;
  currency: string;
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

        {/* Price + Quantity Tag aligned at bottom */}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[#F3ECE6] pt-3">
          {hasValidPrice ? (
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
              {(product.unit?.trim() || product.weight?.trim()) && (
                <span
                  className="inline-flex items-center rounded-md bg-[#1E0303] px-2 py-1 text-[11px] font-bold leading-none text-[#FDE047] shadow-2xs whitespace-nowrap shrink-0 tabular-nums"
                  title="الكمية / الوحدة"
                >
                  {product.unit?.trim() || product.weight?.trim()}
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-amber-700">
                السعر قيد التحديد
              </span>
              {(product.unit?.trim() || product.weight?.trim()) && (
                <span className="inline-flex items-center rounded-md bg-[#F3ECE6] px-2 py-1 text-[11px] font-bold leading-none text-[#523E3A] whitespace-nowrap shrink-0 tabular-nums">
                  {product.unit?.trim() || product.weight?.trim()}
                </span>
              )}
            </div>
          )}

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
      </div>
    </article>
  );
}
