import type { ReactNode } from 'react';

interface WinterSnowButtonProps {
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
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

export function WinterSnowButton({ onClick, icon, children, className = '' }: WinterSnowButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`emran-cta-glow relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-xl border border-[#BAE6FD]/70 bg-gradient-to-l from-[#0284C7] via-[#0369A1] to-[#1E3A8A] px-5 py-2.5 sm:px-6 sm:py-3 text-sm sm:text-base font-extrabold text-white transition-transform duration-200 hover:-translate-y-0.5 hover:brightness-110 active:scale-[0.98] cursor-pointer whitespace-nowrap ${className}`}
    >
      <ButtonSnowOverlay />
      <span className="relative flex items-center text-[#FDE047] shrink-0">{icon}</span>
      <span className="relative drop-shadow-[0_1px_2px_rgba(12,35,64,0.55)]">{children}</span>
    </button>
  );
}
