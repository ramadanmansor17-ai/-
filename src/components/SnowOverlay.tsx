import { Snowflake } from 'lucide-react';

interface FlakeSpec {
  left: string;
  size: number;
  duration: number;
  delay: number;
  opacity: number;
  isStar?: boolean;
  drift?: boolean;
}

const FLAKES: FlakeSpec[] = [
  { left: '3%', size: 15, duration: 11, delay: -2, opacity: 0.55, isStar: true, drift: true },
  { left: '8%', size: 6, duration: 9, delay: -5, opacity: 0.7 },
  { left: '14%', size: 10, duration: 13, delay: -1, opacity: 0.45, drift: true },
  { left: '20%', size: 5, duration: 8, delay: -7, opacity: 0.65 },
  { left: '26%', size: 18, duration: 15, delay: -4, opacity: 0.38, isStar: true, drift: true },
  { left: '33%', size: 7, duration: 10, delay: -9, opacity: 0.6 },
  { left: '39%', size: 4, duration: 7.5, delay: -3, opacity: 0.55 },
  { left: '46%', size: 13, duration: 14, delay: -8, opacity: 0.42, isStar: true },
  { left: '52%', size: 6, duration: 9.5, delay: -2, opacity: 0.65, drift: true },
  { left: '58%', size: 9, duration: 12, delay: -6, opacity: 0.48 },
  { left: '64%', size: 16, duration: 13.5, delay: -10, opacity: 0.4, isStar: true, drift: true },
  { left: '70%', size: 5, duration: 8.5, delay: -1, opacity: 0.7 },
  { left: '76%', size: 12, duration: 11.5, delay: -5, opacity: 0.5, isStar: true },
  { left: '82%', size: 7, duration: 10.5, delay: -8, opacity: 0.58, drift: true },
  { left: '88%', size: 14, duration: 14.5, delay: -3, opacity: 0.44, isStar: true },
  { left: '94%', size: 6, duration: 9, delay: -6, opacity: 0.62, drift: true },
];

const STATIC_SPARKLES = [
  { top: '14%', left: '12%', size: 18, opacity: 0.28 },
  { top: '28%', left: '42%', size: 12, opacity: 0.2 },
  { top: '18%', left: '68%', size: 22, opacity: 0.24 },
  { top: '62%', left: '22%', size: 14, opacity: 0.18 },
  { top: '54%', left: '56%', size: 16, opacity: 0.2 },
  { top: '22%', left: '89%', size: 20, opacity: 0.26 },
];

/**
 * Lightweight, GPU-composited drifting snowfall and frosty bokeh overlay
 * inspired by the Emran Big Sale winter flyers.
 */
export function SnowOverlay({ subtle = false }: { subtle?: boolean }) {
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
      aria-hidden="true"
    >
      {/* Subtle twinkling static snowflakes mirroring the flyer backdrop */}
      {STATIC_SPARKLES.map((s, idx) => (
        <span
          key={`sparkle-${idx}`}
          className="absolute text-white emran-snow-twinkle"
          style={{
            top: s.top,
            left: s.left,
            opacity: subtle ? s.opacity * 0.7 : s.opacity,
            animationDelay: `${idx * 0.9}s`,
          }}
        >
          <Snowflake style={{ width: s.size, height: s.size }} strokeWidth={1.6} />
        </span>
      ))}

      {/* Gently falling flakes */}
      {FLAKES.map((f, idx) => (
        <span
          key={`flake-${idx}`}
          className={`absolute -top-6 text-white ${
            f.drift ? 'emran-snow-fall-drift' : 'emran-snow-fall'
          }`}
          style={{
            left: f.left,
            opacity: subtle ? f.opacity * 0.65 : f.opacity,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
          }}
        >
          {f.isStar ? (
            <Snowflake style={{ width: f.size, height: f.size }} strokeWidth={1.8} />
          ) : (
            <span
              className="block rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.85)]"
              style={{ width: f.size, height: f.size }}
            />
          )}
        </span>
      ))}

      {/* Soft winter snow bokeh spots */}
      <div className="absolute top-6 right-[14%] h-2 w-2 rounded-full bg-white/45 blur-[1px]" />
      <div className="absolute top-20 right-[32%] h-3 w-3 rounded-full bg-white/30 blur-[1.5px]" />
      <div className="absolute top-12 left-[28%] h-2.5 w-2.5 rounded-full bg-white/35 blur-[1px]" />
      <div className="absolute bottom-20 left-[18%] h-3.5 w-3.5 rounded-full bg-white/25 blur-[2px]" />
      <div className="absolute bottom-24 right-[44%] h-2 w-2 rounded-full bg-white/40 blur-[1px]" />
    </div>
  );
}
