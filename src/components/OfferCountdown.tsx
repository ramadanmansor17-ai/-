import { useEffect, useMemo, useState } from 'react';
import { Clock, Flame } from 'lucide-react';
import { getOfferCountdownSnapshot, padTimerUnit } from '../utils/offerTimer';

interface OfferCountdownProps {
  startAt?: string;
  endAt?: string;
  variant?: 'hero' | 'admin';
  className?: string;
}

export function OfferCountdown({
  startAt,
  endAt,
  variant = 'hero',
  className = '',
}: OfferCountdownProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const snapshot = useMemo(
    () => getOfferCountdownSnapshot(startAt, endAt, nowMs),
    [startAt, endAt, nowMs]
  );

  // If no valid end time is configured (and not counting down to a start time), hide gracefully on hero
  const hasCountdownTarget =
    snapshot.phase === 'upcoming' ||
    (snapshot.phase === 'active' && snapshot.endMs !== null);

  if (variant === 'hero' && snapshot.phase === 'unscheduled') {
    return null;
  }

  if (variant === 'hero' && snapshot.phase === 'active' && snapshot.endMs === null) {
    return null;
  }

  const isHero = variant === 'hero';

  if (snapshot.phase === 'ended') {
    return (
      <div
        role="timer"
        aria-live="polite"
        className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs sm:text-sm font-bold ${
          isHero
            ? 'border-white/25 bg-[#1E0303]/60 text-white/90 backdrop-blur-xs'
            : 'border-[#E6DDD5] bg-[#FAF6F2] text-[#7D6660]'
        } ${className}`}
      >
        <Clock className="h-4 w-4 shrink-0" />
        <span>انتهى وقت هذا العرض</span>
      </div>
    );
  }

  if (!hasCountdownTarget) {
    return (
      <div
        className={`inline-flex items-center gap-2 rounded-xl border border-dashed border-[#D6C9BE] bg-[#FAF6F2] px-3.5 py-2 text-xs font-semibold text-[#7D6660] ${className}`}
      >
        <Clock className="h-4 w-4 shrink-0" />
        <span>أدخل تاريخ ووقت بداية ونهاية العرض لعرض المؤقت التنازلي</span>
      </div>
    );
  }

  const headingLabel =
    snapshot.phase === 'upcoming'
      ? 'يبدأ العرض خلال'
      : snapshot.isUrgent
      ? 'سارع! ينتهي العرض خلال'
      : 'ينتهي العرض خلال';

  const units = [
    { key: 'days', value: padTimerUnit(snapshot.days), label: 'يوم' },
    { key: 'hours', value: padTimerUnit(snapshot.hours), label: 'ساعة' },
    { key: 'minutes', value: padTimerUnit(snapshot.minutes), label: 'دقيقة' },
    { key: 'seconds', value: padTimerUnit(snapshot.seconds), label: 'ثانية' },
  ];

  return (
    <div
      role="timer"
      aria-live="off"
      aria-label={`${headingLabel} ${snapshot.days} يوم و${snapshot.hours} ساعة و${snapshot.minutes} دقيقة و${snapshot.seconds} ثانية`}
      className={`inline-flex max-w-full flex-col gap-2 rounded-2xl border px-3 sm:px-4 py-3 ${
        isHero
          ? snapshot.isUrgent
            ? 'border-[#FDE047]/80 bg-[#2B0404]/75 text-white backdrop-blur-md shadow-[0_14px_34px_-12px_rgba(30,3,3,0.85)]'
            : 'border-[#FDE047]/45 bg-[#1E0303]/62 text-white backdrop-blur-md shadow-[0_14px_32px_-12px_rgba(30,3,3,0.75)]'
          : snapshot.phase === 'upcoming'
          ? 'border-amber-400/60 bg-amber-50 text-[#1E0303]'
          : 'border-[#B80000]/25 bg-[#FDF0F0] text-[#1E0303]'
      } ${className}`}
    >
      <div className="flex items-center gap-2 text-xs font-extrabold">
        {snapshot.isUrgent ? (
          <Flame className={`h-3.5 w-3.5 shrink-0 ${isHero ? 'text-[#FDE047]' : 'text-[#B80000]'}`} />
        ) : (
          <Clock className={`h-3.5 w-3.5 shrink-0 ${isHero ? 'text-[#FDE047]' : 'text-[#B80000]'}`} />
        )}
        <span className={isHero ? 'text-[#FEF3C7]' : 'text-[#7A0404]'}>{headingLabel}</span>
        {snapshot.phase === 'active' && (
          <span
            className={`mr-auto h-2 w-2 rounded-full animate-pulse ${
              isHero ? 'bg-[#FDE047]' : 'bg-[#B80000]'
            }`}
            aria-hidden="true"
          />
        )}
      </div>

      {/* Explicit RTL order: يوم : ساعة : دقيقة : ثانية */}
      <div className="flex items-center justify-center gap-1 sm:gap-2">
        {units.map((unit, idx) => (
          <div key={unit.key} className="flex items-center gap-1 sm:gap-2">
            <div
              className={`min-w-[48px] sm:min-w-[64px] rounded-xl border px-2 sm:px-2.5 py-2 text-center ${
                isHero
                  ? 'border-white/20 bg-white/12'
                  : 'border-[#E6DDD5] bg-white shadow-2xs'
              }`}
            >
              <div
                dir="ltr"
                className={`font-display text-xl sm:text-[26px] font-extrabold leading-none tabular-nums ${
                  unit.key === 'seconds'
                    ? isHero
                      ? 'text-[#FDE047]'
                      : 'text-[#B80000]'
                    : isHero
                    ? 'text-white'
                    : 'text-[#1E0303]'
                }`}
              >
                {unit.value}
              </div>
              <div
                className={`mt-1 text-[10px] sm:text-[11px] font-bold leading-none ${
                  isHero ? 'text-white/85' : 'text-[#7D6660]'
                }`}
              >
                {unit.label}
              </div>
            </div>

            {idx < units.length - 1 && (
              <span
                aria-hidden="true"
                className={`font-display text-lg sm:text-2xl font-extrabold -mt-3 ${
                  isHero ? 'text-[#FDE047]/90' : 'text-[#B80000]'
                }`}
              >
                :
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
