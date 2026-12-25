import type { ReactNode } from 'react';

interface WinterSnowButtonProps {
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
  tone?: 'deep' | 'frost';
  className?: string;
}

const SNOW_FLAKES = [
  { left: 'left-[10%]', size: 'h-1.5 w-1.5', opacity: 'bg-white/95', duration: '2.2s', delay: '0s' },
  { left: 'left-[26%]', size: 'h-1 w-1', opacity: 'bg-white/90', duration: '2.7s', delay: '0.6s' },
  { left: 'left-[44%]', size: 'h-1.5 w-1.5', opacity: 'bg-white', duration: '2.4s', delay: '1.1s' },
  { left: 'left-[61%]', size: 'h-1 w-1', opacity: 'bg-white/90', duration: '2.9s', delay: '0.3s' },
  { left: 'left-[77%]', size: 'h-1.5 w-1.5', opacity: 'bg-white/95', duration: '2.3s', delay: '1.4s' },
  { left: 'left-[91%]', size: 'h-1 w-1', opacity: 'bg-white/85', duration: '2.6s', delay: '0.9s' },
] as const;

export function ButtonSnowOverlay() {
  return (
    <>
      {/* Soft frosted snow cap on the top edge */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-2.5">
        <svg viewBox="0 0 200 12" preserveAspectRatio="none" className="block h-full w-full">
          <path
            d="M0,0 L200,0 L200,4 C182,10 165,2 146,8 C128,12 108,3 88,7 C68,11 48,2 28,8 C14,11 6,5 0,6 Z"
            fill="rgba(255,255,255,0.92)"
          />
        </svg>
      </span>

      {/* Animated falling snowflakes over the button */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {SNOW_FLAKES.map((flake, idx) => (
          <span
            key={idx}
            className={`emran-btn-snow absolute top-0 ${flake.left} ${flake.size} rounded-full ${flake.opacity}`}
            style={{ animationDuration: flake.duration, animationDelay: flake.delay }}
          />
        ))}
      </span>
    </>
  );
}

/**
 * Crystalline frosted ice-refraction overlay ("انكسار ثلج") with faceted glass shards,
 * crisp edge frost lines, subtle prism highlights, and animated specular light sweep.
 */
export function IceRefractionOverlay() {
  return (
    <>
      {/* Faceted crystal ice shards & fracture refraction lines */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <svg
          viewBox="0 0 240 64"
          preserveAspectRatio="none"
          className="h-full w-full"
        >
          {/* Translucent glacier facets catching light at differing angles */}
          <polygon points="0,0 74,0 44,44 0,32" fill="rgba(255,255,255,0.68)" />
          <polygon points="74,0 132,0 98,38 44,44" fill="rgba(224,242,254,0.52)" />
          <polygon points="132,0 202,0 166,40 98,38" fill="rgba(255,255,255,0.42)" />
          <polygon points="202,0 240,0 240,36 166,40" fill="rgba(186,230,253,0.44)" />
          <polygon points="0,32 44,44 26,64 0,64" fill="rgba(186,230,253,0.46)" />
          <polygon points="44,44 98,38 118,64 26,64" fill="rgba(255,255,255,0.48)" />
          <polygon points="98,38 166,40 194,64 118,64" fill="rgba(224,242,254,0.38)" />
          <polygon points="166,40 240,36 240,64 194,64" fill="rgba(255,255,255,0.58)" />

          {/* Crisp ice-crystal fracture lines (refraction edges) */}
          <path
            d="M74,0 L44,44 L26,64 M44,44 L98,38 L132,0 M98,38 L118,64 M98,38 L166,40 L202,0 M166,40 L194,64 M166,40 L240,36 M0,32 L44,44"
            fill="none"
            stroke="rgba(255,255,255,0.88)"
            strokeWidth="0.9"
          />
          <path
            d="M75,0 L45,45 L99,39 L167,41"
            fill="none"
            stroke="rgba(125,211,252,0.52)"
            strokeWidth="0.8"
          />
        </svg>

        {/* Prismatic light sweep refracting across the crystal facets */}
        <span
          className="emran-ice-shimmer absolute inset-y-0 w-16 bg-gradient-to-r from-transparent via-white/85 to-sky-100/40"
        />

        {/* Delicate snow particles & crystal glints */}
        {SNOW_FLAKES.map((flake, idx) => (
          <span
            key={idx}
            className={`emran-btn-snow absolute top-0 ${flake.left} ${flake.size} rounded-full bg-white shadow-[0_0_4px_rgba(125,211,252,0.85)]`}
            style={{ animationDuration: flake.duration, animationDelay: flake.delay }}
          />
        ))}
      </span>

      {/* Soft snow rim on top edge */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-2">
        <svg viewBox="0 0 200 10" preserveAspectRatio="none" className="block h-full w-full">
          <path
            d="M0,0 L200,0 L200,3 C182,8 165,2 146,7 C128,10 108,3 88,6 C68,9 48,2 28,7 C14,9 6,4 0,5 Z"
            fill="rgba(255,255,255,0.95)"
          />
        </svg>
      </span>
    </>
  );
}

export const FROST_BUTTON_SURFACE_CLASS =
  'emran-frost-glow border border-[#93C5FD]/85 bg-gradient-to-br from-[#FFFFFF] via-[#E8F4FD] to-[#CBE7FC] text-[#0C2D48] hover:brightness-[1.03]';

export function WinterSnowButton({
  onClick,
  icon,
  children,
  tone = 'deep',
  className = '',
}: WinterSnowButtonProps) {
  const isFrost = tone === 'frost';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-xl px-5 py-2.5 sm:px-6 sm:py-3 text-sm sm:text-base font-extrabold transition-transform duration-200 hover:-translate-y-0.5 active:scale-[0.98] cursor-pointer whitespace-nowrap ${
        isFrost
          ? FROST_BUTTON_SURFACE_CLASS
          : 'emran-cta-glow border border-[#BAE6FD]/70 bg-gradient-to-l from-[#0284C7] via-[#0369A1] to-[#1E3A8A] text-white hover:brightness-110'
      } ${className}`}
    >
      {isFrost ? <IceRefractionOverlay /> : <ButtonSnowOverlay />}
      <span
        className={`relative flex items-center shrink-0 ${
          isFrost ? 'text-[#0369A1]' : 'text-[#FDE047]'
        }`}
      >
        {icon}
      </span>
      <span
        className={`relative ${
          isFrost
            ? 'drop-shadow-[0_1px_0_rgba(255,255,255,0.9)]'
            : 'drop-shadow-[0_1px_2px_rgba(12,35,64,0.55)]'
        }`}
      >
        {children}
      </span>
    </button>
  );
}
