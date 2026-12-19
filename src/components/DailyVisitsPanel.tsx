import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, Calendar, RefreshCw, ShieldCheck, TrendingUp, Users } from 'lucide-react';
import type { DailyVisit } from '../types';
import { fetchDailyVisits } from '../lib/storeSync';
import { getTodayISO } from '../utils/storage';

interface DailyVisitsPanelProps {
  isCloudAdmin: boolean;
  isConnectingCloud: boolean;
  onConnectOwnerGoogle: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

function getDateKeyOffset(daysAgo: number): string {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatArabicWeekday(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  try {
    return new Intl.DateTimeFormat('ar-EG', { weekday: 'long' }).format(date);
  } catch {
    return '';
  }
}

function formatCompactDate(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return isoDate;
  const date = new Date(parts[0], parts[1] - 1, parts[2]);
  try {
    return new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short' }).format(date);
  } catch {
    return isoDate;
  }
}

export function DailyVisitsPanel({
  isCloudAdmin,
  isConnectingCloud,
  onConnectOwnerGoogle,
  onNotify,
}: DailyVisitsPanelProps) {
  const [rangeDays, setRangeDays] = useState<7 | 14 | 30>(14);
  const [visits, setVisits] = useState<DailyVisit[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadVisits = useCallback(
    async (showToast = false) => {
      if (!isCloudAdmin) return;
      setLoading(true);
      setLoadError(null);
      try {
        const list = await fetchDailyVisits(60);
        setVisits(list);
        setHasLoaded(true);
        if (showToast) {
          onNotify('تم تحديث إحصائيات الزيارات.');
        }
      } catch {
        setLoadError('تعذّر تحميل إحصائيات الزيارات الآن. يرجى المحاولة مرة أخرى.');
      } finally {
        setLoading(false);
      }
    },
    [isCloudAdmin, onNotify]
  );

  useEffect(() => {
    if (!isCloudAdmin) return;
    void loadVisits(false);
  }, [isCloudAdmin, loadVisits]);

  const todayKey = getTodayISO();
  const yesterdayKey = getDateKeyOffset(1);

  const visitMap = useMemo(() => {
    const map = new Map<string, number>();
    visits.forEach((v) => map.set(v.date, v.count));
    return map;
  }, [visits]);

  const todayCount = visitMap.get(todayKey) ?? 0;
  const yesterdayCount = visitMap.get(yesterdayKey) ?? 0;

  // Build continuous day series (newest -> oldest for table, oldest -> newest for chart)
  const seriesNewestFirst = useMemo(() => {
    const rows: Array<{ date: string; count: number; isToday: boolean; isYesterday: boolean }> = [];
    for (let i = 0; i < rangeDays; i += 1) {
      const key = getDateKeyOffset(i);
      rows.push({
        date: key,
        count: visitMap.get(key) ?? 0,
        isToday: i === 0,
        isYesterday: i === 1,
      });
    }
    return rows;
  }, [rangeDays, visitMap]);

  const seriesOldestFirst = useMemo(() => [...seriesNewestFirst].reverse(), [seriesNewestFirst]);

  const totalInRange = useMemo(
    () => seriesNewestFirst.reduce((sum, item) => sum + item.count, 0),
    [seriesNewestFirst]
  );
  const averagePerDay = useMemo(
    () => (rangeDays > 0 ? Math.round((totalInRange / rangeDays) * 10) / 10 : 0),
    [totalInRange, rangeDays]
  );
  const maxDayCount = useMemo(
    () => Math.max(1, ...seriesNewestFirst.map((item) => item.count)),
    [seriesNewestFirst]
  );
  const allTimeLoadedTotal = useMemo(
    () => visits.reduce((sum, item) => sum + item.count, 0),
    [visits]
  );

  if (!isCloudAdmin) {
    return (
      <section className="rounded-2xl border border-amber-400/60 bg-amber-50 p-6 sm:p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-amber-500 text-white">
          <BarChart3 className="h-6 w-6" />
        </div>
        <h2 className="font-display text-lg font-extrabold text-[#1E0303]">
          عدد الزيارات اليومية محمي لصاحب المتجر فقط
        </h2>
        <p className="mx-auto mt-2 max-w-md text-xs sm:text-sm leading-6 text-[#523E3A]">
          اضغط على الزر التالي لتأكيد حساب Google للمالك وعرض إحصائيات عدد الزيارات لكل يوم مباشرة من السحابة.
        </p>
        <button
          type="button"
          disabled={isConnectingCloud}
          onClick={() => void onConnectOwnerGoogle()}
          className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E0303] px-6 py-3 text-sm font-bold text-white hover:bg-[#B80000] disabled:opacity-60 cursor-pointer"
        >
          <ShieldCheck className="h-4 w-4 text-[#FDE047]" />
          <span>{isConnectingCloud ? 'جارٍ الاتصال...' : 'ربط حساب Google للمالك'}</span>
        </button>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-extrabold text-[#1E0303]">
            إحصائيات الزيارات اليومية
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm text-[#7D6660]">
            يُحتسب كل جهاز كزيارة واحدة يومياً (دون احتساب تصفح المدير أو تكرار تحديث الصفحة).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#E6DDD5] bg-white p-0.5">
            {([7, 14, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setRangeDays(days)}
                className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  rangeDays === days
                    ? 'bg-[#B80000] text-white'
                    : 'text-[#523E3A] hover:text-[#1E0303]'
                }`}
              >
                آخر {days} يوم
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadVisits(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6DDD5] bg-white px-3.5 py-2 text-xs font-bold text-[#1E0303] hover:border-[#B80000] hover:text-[#B80000] disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
        </div>
      </div>

      {loadError && (
        <div className="rounded-xl border border-[#B80000]/30 bg-[#FDF0F0] px-4 py-3 text-xs sm:text-sm font-semibold text-[#7A0404]">
          {loadError}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#B80000]/25 bg-[#FDF6F6] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#7A0404]">
            <span>زيارات اليوم</span>
            <Users className="h-4 w-4 text-[#B80000]" />
          </div>
          <p className="font-display mt-2 text-2xl sm:text-3xl font-extrabold text-[#B80000] tabular-nums">
            {todayCount}
          </p>
          <p className="mt-1 text-[11px] text-[#7D6660] tabular-nums">{todayKey}</p>
        </div>

        <div className="rounded-xl border border-[#E6DDD5] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#523E3A]">
            <span>زيارات أمس</span>
            <Calendar className="h-4 w-4 text-[#7D6660]" />
          </div>
          <p className="font-display mt-2 text-2xl sm:text-3xl font-extrabold text-[#1E0303] tabular-nums">
            {yesterdayCount}
          </p>
          <p className="mt-1 text-[11px] text-[#7D6660] tabular-nums">{yesterdayKey}</p>
        </div>

        <div className="rounded-xl border border-[#E6DDD5] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#523E3A]">
            <span>إجمالي آخر {rangeDays} يوم</span>
            <BarChart3 className="h-4 w-4 text-[#4D8B1E]" />
          </div>
          <p className="font-display mt-2 text-2xl sm:text-3xl font-extrabold text-[#4D8B1E] tabular-nums">
            {totalInRange}
          </p>
          <p className="mt-1 text-[11px] text-[#7D6660] tabular-nums">
            المسجّل إجمالاً: {allTimeLoadedTotal}
          </p>
        </div>

        <div className="rounded-xl border border-[#E6DDD5] bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#523E3A]">
            <span>المعدل اليومي</span>
            <TrendingUp className="h-4 w-4 text-[#7D6660]" />
          </div>
          <p className="font-display mt-2 text-2xl sm:text-3xl font-extrabold text-[#1E0303] tabular-nums">
            {averagePerDay}
          </p>
          <p className="mt-1 text-[11px] text-[#7D6660]">زيارة في اليوم</p>
        </div>
      </div>

      {/* Visual Bar Chart */}
      <div className="rounded-2xl border border-[#E6DDD5] bg-white p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#1E0303]">
            توزيع الزيارات لآخر {rangeDays} يوم
          </h3>
          <span className="text-xs text-[#7D6660] tabular-nums">
            أعلى يوم: {Math.max(0, ...seriesNewestFirst.map((d) => d.count))} زيارة
          </span>
        </div>

        {!hasLoaded && loading ? (
          <div className="flex h-44 items-center justify-center">
            <div className="h-7 w-7 animate-spin rounded-full border-3 border-[#E6DDD5] border-t-[#B80000]" />
          </div>
        ) : (
          <div className="overflow-x-auto no-scrollbar pb-1">
            <div
              className={`flex h-48 items-end gap-1.5 sm:gap-2 pt-6 ${
                rangeDays === 30 ? 'min-w-[680px]' : rangeDays === 14 ? 'min-w-[460px]' : 'w-full'
              }`}
            >
              {seriesOldestFirst.map((day) => {
                const heightPct = day.count > 0 ? Math.max(8, Math.round((day.count / maxDayCount) * 100)) : 2;
                return (
                  <div
                    key={day.date}
                    className="flex flex-1 min-w-0 flex-col items-center gap-1.5 h-full justify-end group"
                    title={`${day.date}: ${day.count} زيارة`}
                  >
                    <span className="text-[11px] font-bold text-[#1E0303] tabular-nums leading-none">
                      {day.count > 0 ? day.count : ''}
                    </span>
                    <div className="relative flex w-full flex-1 items-end justify-center">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full max-w-[34px] rounded-t-md transition-all duration-200 ${
                          day.isToday
                            ? 'bg-[#B80000]'
                            : day.count > 0
                              ? 'bg-[#2B0404]/80 group-hover:bg-[#B80000]'
                              : 'bg-[#EDE5DE]'
                        }`}
                      />
                    </div>
                    <span
                      className={`text-[10px] leading-none whitespace-nowrap tabular-nums ${
                        day.isToday ? 'font-extrabold text-[#B80000]' : 'text-[#7D6660]'
                      }`}
                    >
                      {day.isToday ? 'اليوم' : formatCompactDate(day.date)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Daily Breakdown Table */}
      <div className="overflow-hidden rounded-2xl border border-[#E6DDD5] bg-white">
        <div className="border-b border-[#F3ECE6] bg-[#FCF9F6] px-5 py-3 text-xs font-bold text-[#7D6660] flex items-center justify-between">
          <span>سجل الزيارات لكل يوم</span>
          <span className="font-normal tabular-nums">{rangeDays} يوماً</span>
        </div>

        <div className="divide-y divide-[#F3ECE6]">
          {seriesNewestFirst.map((day) => {
            const pct = totalInRange > 0 ? Math.round((day.count / totalInRange) * 100) : 0;
            return (
              <div
                key={day.date}
                className={`flex items-center justify-between gap-4 px-5 py-3 text-sm ${
                  day.isToday ? 'bg-[#FDF6F6]' : 'hover:bg-[#FCF9F6]'
                }`}
              >
                <div className="min-w-0">
                  <p className={`font-bold ${day.isToday ? 'text-[#B80000]' : 'text-[#1E0303]'}`}>
                    {day.isToday
                      ? `اليوم (${formatArabicWeekday(day.date)})`
                      : day.isYesterday
                        ? `أمس (${formatArabicWeekday(day.date)})`
                        : formatArabicWeekday(day.date)}
                  </p>
                  <p className="text-xs text-[#7D6660] tabular-nums">{day.date}</p>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="hidden sm:block w-28 h-2 overflow-hidden rounded-full bg-[#F3ECE6]">
                    <div
                      style={{ width: `${day.count > 0 ? Math.max(4, Math.round((day.count / maxDayCount) * 100)) : 0}%` }}
                      className={`h-full rounded-full ${day.isToday ? 'bg-[#B80000]' : 'bg-[#2B0404]/75'}`}
                    />
                  </div>
                  <div className="text-left min-w-[76px]">
                    <span className="font-display text-base font-extrabold text-[#1E0303] tabular-nums">
                      {day.count}
                    </span>{' '}
                    <span className="text-xs text-[#7D6660]">
                      {day.count === 1 ? 'زيارة' : 'زيارات'}
                    </span>
                    {totalInRange > 0 && (
                      <p className="text-[10px] text-[#9E8B85] tabular-nums">{pct}%</p>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
