import { useEffect, useState } from 'react';
import {
  Package,
  ShoppingBasket,
  Sparkles,
  Tag,
  Droplets,
  Beef,
  Apple,
  Milk,
  Wheat,
  CupSoda,
  Cookie,
  Nut,
  HeartPulse,
  Home,
} from 'lucide-react';
import type { Product } from '../types';

interface ProductImageProps {
  src?: string;
  alt: string;
  fallbackKind?: Product['fallbackKind'];
  className?: string;
  fit?: 'contain' | 'cover';
}

const FALLBACK_LABELS: Record<
  NonNullable<Product['fallbackKind']>,
  { label: string; Icon: typeof Package }
> = {
  meat: { label: 'اللحوم والدواجن', Icon: Beef },
  produce: { label: 'الخضار والفواكه', Icon: Apple },
  dairy: { label: 'الألبان والأجبان', Icon: Milk },
  pantry: { label: 'المواد التموينية', Icon: Wheat },
  canned: { label: 'معلبات مختارة', Icon: Package },
  detergent: { label: 'منظفات وعناية', Icon: Droplets },
  beverage: { label: 'المشروبات', Icon: CupSoda },
  sweets: { label: 'الحلويات والسكاكر', Icon: Cookie },
  nuts: { label: 'المكسرات والتمور', Icon: Nut },
  personal: { label: 'العناية الشخصية', Icon: HeartPulse },
  household: { label: 'مستلزمات المنزل', Icon: Home },
  special: { label: 'عرض خاص', Icon: Tag },
};

export function ProductImage({
  src,
  alt,
  fallbackKind,
  className = '',
  fit = 'contain',
}: ProductImageProps) {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  const showFallback = !src || src.trim() === '' || hasError;

  if (showFallback) {
    const meta = fallbackKind
      ? FALLBACK_LABELS[fallbackKind]
      : { label: 'صنف عمران مول', Icon: ShoppingBasket };
    const Icon = meta.Icon;

    return (
      <div
        className={`relative flex flex-col items-center justify-center bg-[#F4ECE4] text-[#1E0303] select-none overflow-hidden ${className}`}
        role="img"
        aria-label={alt}
      >
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(198,0,0,0.08),transparent_55%),radial-gradient(circle_at_bottom_left,rgba(77,139,30,0.07),transparent_50%)]" />
        <div className="relative z-10 flex flex-col items-center gap-2.5 px-4 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white border border-[#E6DDD5] text-[#C60000] shadow-xs">
            {fallbackKind === 'special' ? (
              <Sparkles className="h-6 w-6 stroke-[1.6]" />
            ) : (
              <Icon className="h-6 w-6 stroke-[1.6]" />
            )}
          </div>
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-[#523E3A]">{meta.label}</p>
            <p className="text-[11px] text-[#7D6660]">صورة الصنف قريباً</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={`${fit === 'contain' ? 'object-contain bg-[#F3F6FB]' : 'object-cover bg-[#F7F3EF]'} ${className}`}
      loading="lazy"
      decoding="async"
    />
  );
}
