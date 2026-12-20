import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  MessageSquare,
  Mic,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  AlertTriangle,
  Package,
} from 'lucide-react';
import type { DailySearchStats, ProductSearchStat, SearchQueryStat } from '../types';
import { fetchSearchAnalytics } from '../lib/storeSync';

interface SearchAnalyticsPanelProps {
  isCloudAdmin: boolean;
  isConnectingCloud: boolean;
  onConnectOwnerGoogle: () => Promise<void>;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

export function SearchAnalyticsPanel({
  isCloudAdmin,
  isConnectingCloud,
  onConnectOwnerGoogle,
  onNotify,
}: SearchAnalyticsPanelProps) {
  const [dailyStats, setDailyStats] = useState<DailySearchStats[]>([]);
  const [topQueries, setTopQueries] = useState<SearchQueryStat[]>([]);
  const [zeroResultQueries, setZeroResultQueries] = useState<SearchQueryStat[]>([]);
  const [topProducts, setTopProducts] = useState<ProductSearchStat[]>([]);
  const [loading, setLoading] = useState(false);

  const loadAnalytics = useCallback(async () => {
    if (!isCloudAdmin) return;
    setLoading(true);
    try {
      const data = await fetchSearchAnalytics();
      setDailyStats(data.dailyStats);
      setTopQueries(data.topQueries);
      setZeroResultQueries(data.zeroResultQueries);
      setTopProducts(data.topProducts);
    } catch {
      onNotify('تعذّر تحميل تحليلات البحث حالياً.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isCloudAdmin, onNotify]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const totals = useMemo(() => {
    return dailyStats.reduce(
      (acc, d) => ({
        text: acc.text + d.textCount,
        voice: acc.voice + d.voiceCount,
        image: acc.image + d.imageCount,
        assistant: acc.assistant + d.assistantCount,
      }),
      { text: 0, voice: 0, image: 0, assistant: 0 }
    );
  }, [dailyStats]);

  if (!isCloudAdmin) {
    return (
      <section className="rounded-2xl border border-amber-300 bg-amber-50 p-6 sm:p-8 text-center space-y-4">
        <ShieldCheck className="mx-auto h-10 w-10 text-amber-700" />
        <div className="space-y-1">
          <h2 className="font-display text-lg font-extrabold text-[#1E0303]">
            تحليلات البحث محمية للمالك فقط
          </h2>
          <p className="text-xs sm:text-sm text-[#523E3A] max-w-md mx-auto leading-6">
            اربط حساب Google الخاص بالمالك للاطلاع على إحصاءات البحث المجمّعة (الأكثر بحثاً، الكلمات بلا نتائج، استخدام البحث الصوتي وبالصور). لا يتم تخزين أي بيانات شخصية للزبائن.
          </p>
        </div>
        <button
          type="button"
          disabled={isConnectingCloud}
          onClick={() => void onConnectOwnerGoogle()}
          className="inline-flex items-center gap-2 rounded-xl bg-[#B80000] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#7A0404] disabled:opacity-60 cursor-pointer"
        >
          <span>{isConnectingCloud ? 'جارٍ الربط...' : 'ربط حساب Google للمالك'}</span>
        </button>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#1E0303]">
            تحليلات نظام البحث الذكي
          </h2>
          <p className="text-xs text-[#7D6660] mt-0.5">
            إحصاءات مجمّعة (آخر 30 يوماً) دون أي بيانات شخصية أو صور للزبائن.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAnalytics()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6DDD5] bg-white px-3.5 py-2 text-xs font-bold text-[#1E0303] hover:bg-[#FAF6F2] disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث الإحصاءات</span>
        </button>
      </div>

      {/* KPI Channel Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-[#7D6660]">
            <Search className="h-4 w-4 text-[#B80000]" />
            <span>البحث النصي</span>
          </div>
          <p className="font-display mt-2 text-2xl font-extrabold text-[#1E0303] tabular-nums">
            {totals.text}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-[#7D6660]">
            <Mic className="h-4 w-4 text-[#4D8B1E]" />
            <span>البحث الصوتي</span>
          </div>
          <p className="font-display mt-2 text-2xl font-extrabold text-[#4D8B1E] tabular-nums">
            {totals.voice}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-[#7D6660]">
            <Camera className="h-4 w-4 text-[#0369A1]" />
            <span>البحث بالصور</span>
          </div>
          <p className="font-display mt-2 text-2xl font-extrabold text-[#0369A1] tabular-nums">
            {totals.image}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
          <div className="flex items-center gap-2 text-xs text-[#7D6660]">
            <MessageSquare className="h-4 w-4 text-amber-700" />
            <span>مساعد عمران مول الذكي</span>
          </div>
          <p className="font-display mt-2 text-2xl font-extrabold text-amber-700 tabular-nums">
            {totals.assistant}
          </p>
        </div>
      </div>

      {/* Three Lists */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Top Queries */}
        <div className="rounded-xl border border-[#E6DDD5] bg-white overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[#F3ECE6] bg-[#FCF9F6] px-4 py-3">
            <TrendingUp className="h-4 w-4 text-[#B80000]" />
            <h3 className="text-sm font-extrabold text-[#1E0303]">أكثر العبارات بحثاً</h3>
          </div>
          {topQueries.length === 0 ? (
            <p className="p-5 text-center text-xs text-[#7D6660]">لا توجد عمليات بحث مسجلة بعد.</p>
          ) : (
            <div className="divide-y divide-[#F3ECE6]">
              {topQueries.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <span className="font-semibold text-[#1E0303] truncate">{item.query}</span>
                  <span className="shrink-0 rounded-md bg-[#F3ECE6] px-2 py-0.5 font-bold text-[#523E3A] tabular-nums">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Zero Result Queries */}
        <div className="rounded-xl border border-[#E6DDD5] bg-white overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[#F3ECE6] bg-[#FFF7F7] px-4 py-3">
            <AlertTriangle className="h-4 w-4 text-[#B80000]" />
            <h3 className="text-sm font-extrabold text-[#1E0303]">عبارات بلا نتائج مطابقة</h3>
          </div>
          {zeroResultQueries.length === 0 ? (
            <p className="p-5 text-center text-xs text-[#7D6660]">ممتاز! لا توجد عبارات مفقودة حالياً.</p>
          ) : (
            <div className="divide-y divide-[#F3ECE6]">
              {zeroResultQueries.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <span className="font-semibold text-[#7A0404] truncate">{item.query}</span>
                  <span className="shrink-0 rounded-md bg-[#FDF0F0] px-2 py-0.5 font-bold text-[#B80000] tabular-nums">
                    {item.zeroResultCount}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top Searched Products */}
        <div className="rounded-xl border border-[#E6DDD5] bg-white overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[#F3ECE6] bg-[#FCF9F6] px-4 py-3">
            <Package className="h-4 w-4 text-[#4D8B1E]" />
            <h3 className="text-sm font-extrabold text-[#1E0303]">المنتجات الأكثر اختياراً من البحث</h3>
          </div>
          {topProducts.length === 0 ? (
            <p className="p-5 text-center text-xs text-[#7D6660]">لا توجد نقرات بحث مسجلة بعد.</p>
          ) : (
            <div className="divide-y divide-[#F3ECE6]">
              {topProducts.map((item) => (
                <div key={item.productId} className="flex items-center justify-between gap-2 px-4 py-2.5 text-xs">
                  <span className="font-semibold text-[#1E0303] truncate">{item.name}</span>
                  <span className="shrink-0 rounded-md bg-[#F1F8EF] px-2 py-0.5 font-bold text-[#2F6112] tabular-nums">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
