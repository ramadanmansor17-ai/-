import { useMemo } from 'react';
import { Clock, Flame } from 'lucide-react';
import {
  getOfferCountdownSnapshot,
  getProductOfferCountdownSnapshot,
  padTimerUnit,
  useSharedSecondTick,
} from '../utils/offerTimer';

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
  const nowMs = useSharedSecondTick();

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

interface ProductOfferCountdownProps {
  offerStartDate?: string;
  offerEndDate?: string;
  variant?: 'card' | 'detail' | 'form-preview';
  className?: string;
}

export function ProductOfferCountdown({
  offerStartDate,
  offerEndDate,
  variant = 'card',
  className = '',
}: ProductOfferCountdownProps) {
  const hasScheduleInput = Boolean(offerStartDate?.trim() || offerEndDate?.trim());
  const nowMs = useSharedSecondTick(hasScheduleInput);

  const snapshot = useMemo(
    () => getProductOfferCountdownSnapshot(offerStartDate, offerEndDate, nowMs),
    [offerStartDate, offerEndDate, nowMs]
  );

  const hasCountdownTarget =
    snapshot.phase === 'upcoming' ||
    (snapshot.phase === 'active' && snapshot.endMs !== null);

  if (snapshot.phase === 'ended') {
    return (
      <div
        role="timer"
        aria-live="polite"
        className={`flex items-center justify-center gap-1.5 rounded-lg border border-[#E6DDD5] bg-[#F5EFEA] px-2.5 py-2 text-[11px] font-bold text-[#7D6660] ${className}`}
      >
        <Clock className="h-3.5 w-3.5 shrink-0" />
        <span>انتهى وقت عرض هذا الصنف</span>
      </div>
    );
  }

  if (!hasCountdownTarget) {
    if (variant === 'form-preview') {
      return (
        <div
          className={`flex items-center gap-2 rounded-lg border border-dashed border-[#D6C9BE] bg-white px-3 py-2 text-[11px] font-semibold text-[#7D6660] ${className}`}
        >
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>حدّد وقت انتهاء العرض لهذا الصنف ليظهر له عداد الأيام والساعات والدقائق والثواني</span>
        </div>
      );
    }
    return null;
  }

  const isDetail = variant === 'detail' || variant === 'form-preview';
  const headingLabel =
    snapshot.phase === 'upcoming'
      ? 'يبدأ عرض الصنف خلال'
      : snapshot.isUrgent
      ? 'سارع! ينتهي العرض خلال'
      : 'ينتهي العرض خلال';

  const units = [
    { key: 'days', value: padTimerUnit(snapshot.days), label: 'أيام' },
    { key: 'hours', value: padTimerUnit(snapshot.hours), label: 'ساعات' },
    { key: 'minutes', value: padTimerUnit(snapshot.minutes), label: 'دقائق' },
    { key: 'seconds', value: padTimerUnit(snapshot.seconds), label: 'ثواني' },
  ];

  return (
    <div
      role="timer"
      aria-live="off"
      aria-label={`${headingLabel} ${snapshot.days} أيام و${snapshot.hours} ساعات و${snapshot.minutes} دقائق و${snapshot.seconds} ثواني`}
      className={`w-full rounded-xl border transition-colors ${
        snapshot.phase === 'upcoming'
          ? 'border-amber-300/90 bg-amber-50/90 text-[#1E0303]'
          : snapshot.isUrgent
          ? 'border-[#B80000]/40 bg-[#FDF0F0] text-[#1E0303]'
          : 'border-[#E6DDD5] bg-[#FAF6F2] text-[#1E0303]'
      } ${isDetail ? 'px-3.5 py-2.5' : 'px-2.5 py-2'} ${className}`}
    >
      <div
        className={`flex items-center justify-between gap-1.5 font-extrabold ${
          isDetail ? 'mb-2 text-xs' : 'mb-1.5 text-[10px]'
        }`}
      >
        <div className="flex items-center gap-1 min-w-0">
          {snapshot.isUrgent ? (
            <Flame className={`${isDetail ? 'h-3.5 w-3.5' : 'h-3 w-3'} shrink-0 text-[#B80000]`} />
          ) : (
            <Clock
              className={`${isDetail ? 'h-3.5 w-3.5' : 'h-3 w-3'} shrink-0 ${
                snapshot.phase === 'upcoming' ? 'text-amber-700' : 'text-[#8F0303]'
              }`}
            />
          )}
          <span
            className={`truncate ${
              snapshot.phase === 'upcoming' ? 'text-amber-950' : 'text-[#7A0404]'
            }`}
          >
            {headingLabel}
          </span>
        </div>
        {snapshot.phase === 'active' && (
          <span
            className="h-1.5 w-1.5 rounded-full bg-[#B80000] animate-pulse shrink-0"
            aria-hidden="true"
          />
        )}
      </div>

      {/* Explicit RTL order: أيام : ساعات : دقائق : ثواني */}
      <div className={`flex items-center justify-between ${isDetail ? 'gap-1.5' : 'gap-1'}`}>
        {units.map((unit, idx) => (
          <div key={unit.key} className="contents">
            <div
              className={`min-w-0 flex-1 rounded-lg border bg-white text-center shadow-2xs ${
                snapshot.isUrgent ? 'border-[#B80000]/25' : 'border-[#E6DDD5]'
              } ${isDetail ? 'px-1.5 py-1.5' : 'px-1 py-1'}`}
            >
              <div
                dir="ltr"
                className={`font-display font-extrabold leading-none tabular-nums ${
                  isDetail ? 'text-base sm:text-lg' : 'text-[13px] sm:text-sm'
                } ${unit.key === 'seconds' ? 'text-[#B80000]' : 'text-[#1E0303]'}`}
              >
                {unit.value}
              </div>
              <div
                className={`mt-0.5 font-bold leading-none text-[#7D6660] ${
                  isDetail ? 'text-[10px]' : 'text-[9px]'
                }`}
              >
                {unit.label}
              </div>
            </div>

            {idx < units.length - 1 && (
              <span
                aria-hidden="true"
                className={`font-display font-extrabold shrink-0 -mt-2 ${
                  isDetail ? 'text-sm text-[#B80000]' : 'text-[11px] text-[#B80000]/75'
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
