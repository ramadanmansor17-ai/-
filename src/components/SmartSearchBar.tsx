import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  Camera,
  Clock,
  Image as ImageIcon,
  Loader2,
  Mic,
  MicOff,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
  AlertCircle,
} from 'lucide-react';
import type { Category, ImageSearchAnalysis, Product, SearchChannel } from '../types';
import { formatPrice } from '../utils/storage';
import {
  clearRecentSearches,
  loadRecentSearches,
  matchProductsByImageAnalysis,
  prepareImageForVisualSearch,
  pushRecentSearch,
  rankSearchResults,
  type RankedProductMatch,
} from '../utils/smartSearch';
import {
  formatCountPhrase,
  formatSellingUnitWithCount,
  getEffectiveSellingUnitCount,
  isValidSellingMethod,
} from '../utils/sellingMethod';
import { ProductImage } from './ProductImage';

interface SmartSearchBarProps {
  value: string;
  onChange: (value: string, channel?: SearchChannel) => void;
  onSubmitSearch: (query: string, channel: SearchChannel) => void;
  products: Product[];
  categories: Category[];
  categoryMap: Map<string, string>;
  currency: string;
  onSelectProduct: (product: Product, fromSearch?: boolean) => void;
  onImageSearchResults: (results: {
    analysis: ImageSearchAnalysis;
    matches: RankedProductMatch[];
    previewUrl: string;
  }) => void;
  onChannelUsed: (channel: SearchChannel) => void;
  isImageModalOpen: boolean;
  onSetImageModalOpen: (open: boolean) => void;
  placeholder?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<{
    isFinal: boolean;
    [index: number]: { transcript: string };
  }>;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionInstance) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as new () => SpeechRecognitionInstance) : null;
}

export function SmartSearchBar({
  value,
  onChange,
  onSubmitSearch,
  products,
  categories,
  categoryMap,
  currency,
  onSelectProduct,
  onImageSearchResults,
  onChannelUsed,
  isImageModalOpen,
  onSetImageModalOpen,
  placeholder = 'ابحث بالاسم أو العلامة أو اسأل (مثال: أرخص زيت زيتون، بندورة، منظف غسيل)...',
}: SmartSearchBarProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const [isFocused, setIsFocused] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());

  // Voice search state
  const [isListening, setIsListening] = useState(false);
  const [voiceMessage, setVoiceMessage] = useState<{
    text: string;
    tone: 'info' | 'error';
  } | null>(null);
  const [voiceDraft, setVoiceDraft] = useState<string | null>(null);

  // Image search state
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [isAnalyzingImage, setIsAnalyzingImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [lastAnalysis, setLastAnalysis] = useState<ImageSearchAnalysis | null>(null);
  const [imageMatches, setImageMatches] = useState<RankedProductMatch[]>([]);

  // Close autocomplete dropdown on outside click
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsFocused(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  // Cleanup speech recognition on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
    };
  }, []);

  // Live autocomplete product suggestions (max 6)
  const liveSuggestions = useMemo(() => {
    if (value.trim().length < 2) return [];
    return rankSearchResults(products, value, categoryMap).slice(0, 6);
  }, [products, value, categoryMap]);

  const showDropdown =
    isFocused &&
    (liveSuggestions.length > 0 || (value.trim().length < 2 && recentSearches.length > 0));

  const commitSearchTerm = (term: string, channel: SearchChannel = 'text') => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches(pushRecentSearch(clean));
    onChange(clean, channel);
    onSubmitSearch(clean, channel);
    setIsFocused(false);
    setVoiceDraft(null);
  };

  const handleClearHistory = () => {
    clearRecentSearches();
    setRecentSearches([]);
  };

  // ==================== VOICE SEARCH ====================
  const handleToggleVoice = () => {
    setVoiceMessage(null);
    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      return;
    }

    const SpeechCtor = getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      setVoiceMessage({
        tone: 'error',
        text: 'متصفحك الحالي لا يدعم البحث الصوتي. جرّب فتح الموقع عبر متصفح Chrome أو Safari المحدّث، أو اكتب بحثك مباشرة.',
      });
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.lang = 'ar-JO';
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 2;

      let latestTranscript = '';

      recognition.onresult = (event) => {
        let interim = '';
        let finalText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = result[0]?.transcript || '';
          if (result.isFinal) finalText += text;
          else interim += text;
        }
        const combined = (finalText || interim).trim();
        if (combined) {
          latestTranscript = combined;
          onChange(combined, 'voice');
          setVoiceDraft(combined);
        }
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        const err = event.error;
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          setVoiceMessage({
            tone: 'error',
            text: 'لم يتم منح إذن الميكروفون. يرجى السماح للموقع باستخدام الميكروفون من إعدادات المتصفح.',
          });
        } else if (err === 'no-speech') {
          setVoiceMessage({
            tone: 'info',
            text: 'لم نتمكن من سماع أي صوت واضح. جرّب التحدث بوضوح أقرب للميكروفون.',
          });
        } else if (err === 'audio-capture') {
          setVoiceMessage({
            tone: 'error',
            text: 'تعذّر الوصول إلى الميكروفون في جهازك. تأكد من عدم استخدامه في تطبيق آخر.',
          });
        } else if (err === 'network') {
          setVoiceMessage({
            tone: 'error',
            text: 'تعذّر التعرف الصوتي بسبب مشكلة في الاتصال بالإنترنت. حاول مجدداً.',
          });
        } else if (err !== 'aborted') {
          setVoiceMessage({
            tone: 'info',
            text: 'لم يكن الصوت واضحاً بسبب الضوضاء. يمكنك تعديل النص أو إعادة المحاولة.',
          });
        }
      };

      recognition.onend = () => {
        setIsListening(false);
        if (latestTranscript.trim().length >= 2) {
          onChannelUsed('voice');
          setRecentSearches(pushRecentSearch(latestTranscript.trim()));
          onSubmitSearch(latestTranscript.trim(), 'voice');
          setVoiceMessage({
            tone: 'info',
            text: 'تم تحويل صوتك لنص وتنفيذ البحث — يمكنك تعديل النص أعلاه في أي وقت.',
          });
        }
      };

      recognitionRef.current = recognition;
      setVoiceDraft(null);
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      setVoiceMessage({
        tone: 'error',
        text: 'تعذّر تشغيل البحث الصوتي الآن. يرجى المحاولة مرة أخرى.',
      });
    }
  };

  // ==================== IMAGE SEARCH ====================
  const handleImageFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImageError(null);
    setLastAnalysis(null);
    setImageMatches([]);
    setIsAnalyzingImage(true);
    onSetImageModalOpen(true);

    try {
      const prepared = await prepareImageForVisualSearch(file);
      setImagePreviewUrl(prepared.previewUrl);

      const response = await fetch('/api/search/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: prepared.base64,
          mimeType: prepared.mimeType,
          categories: categories.map((c) => c.name),
        }),
      });

      const payload = (await response.json()) as ImageSearchAnalysis & { error?: string };
      if (!response.ok) {
        setImageError(
          payload.error || 'تعذّر تحليل الصورة حالياً. جرّب البحث النصي أو الصوتي.'
        );
        return;
      }

      onChannelUsed('image');
      setLastAnalysis(payload);
      const matches = matchProductsByImageAnalysis(products, payload, categoryMap, categories);
      setImageMatches(matches);
      if (payload.detectedName) {
        setRecentSearches(pushRecentSearch(payload.detectedName));
      }
      onImageSearchResults({
        analysis: payload,
        matches,
        previewUrl: prepared.previewUrl,
      });
    } catch (err) {
      setImageError(
        err instanceof Error
          ? err.message
          : 'حدث خطأ أثناء تحليل الصورة. تأكد من الاتصال بالإنترنت.'
      );
    } finally {
      setIsAnalyzingImage(false);
    }
  };

  const closeImageModal = () => {
    onSetImageModalOpen(false);
  };

  return (
    <div ref={containerRef} className="relative flex-1 max-w-2xl w-full">
      {/* Main Search Input Row */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          commitSearchTerm(value, 'text');
        }}
        className="flex items-center gap-1.5 sm:gap-2"
      >
        <div className="relative flex-1 min-w-0">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7D6660]" />
          <input
            type="search"
            value={value}
            onFocus={() => setIsFocused(true)}
            onChange={(e) => {
              onChange(e.target.value, 'text');
              setVoiceDraft(null);
            }}
            placeholder={placeholder}
            aria-label="البحث الذكي عن منتجات عمران مول"
            className="w-full rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] py-2.5 pr-9 pl-9 text-xs sm:text-sm text-[#1E0303] transition-all focus:border-[#C60000] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#C60000]/15"
          />
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('', 'text');
                setVoiceMessage(null);
                setVoiceDraft(null);
              }}
              aria-label="مسح البحث"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#7D6660] hover:bg-[#E6DDD5] hover:text-[#1E0303] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Voice Search Button */}
        <button
          type="button"
          onClick={handleToggleVoice}
          title={isListening ? 'إيقاف الاستماع' : 'البحث الصوتي بالعربية'}
          aria-label={isListening ? 'إيقاف الاستماع' : 'البحث الصوتي بالعربية'}
          className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition-all cursor-pointer ${
            isListening
              ? 'border-[#B80000] bg-[#B80000] text-white shadow-md animate-pulse'
              : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#B80000] hover:bg-[#FDF0F0] hover:text-[#B80000]'
          }`}
        >
          {isListening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        {/* Image Search Button */}
        <button
          type="button"
          onClick={() => onSetImageModalOpen(true)}
          title="البحث بالصورة (الكاميرا أو المعرض)"
          aria-label="البحث بالصورة"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E6DDD5] bg-white text-[#523E3A] transition-all hover:border-[#0284C7] hover:bg-[#F0F9FF] hover:text-[#0369A1] cursor-pointer"
        >
          <Camera className="h-4 w-4" />
        </button>
      </form>

      {/* Listening Indicator / Voice Feedback */}
      {isListening && (
        <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-[#B80000]/30 bg-[#FDF0F0] px-3 py-1.5 text-xs font-bold text-[#7A0404]">
          <span className="h-2 w-2 rounded-full bg-[#B80000] animate-ping" />
          <span>جارٍ الاستماع... تحدّث الآن (مثال: «أريد زيت زيتون» أو «أرخص أرز»)</span>
        </div>
      )}
      {!isListening && voiceMessage && (
        <div
          className={`mt-1.5 flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[11px] font-semibold ${
            voiceMessage.tone === 'error'
              ? 'border-amber-300 bg-amber-50 text-amber-900'
              : 'border-[#CFE3CC] bg-[#F1F8EF] text-[#2F6112]'
          }`}
        >
          <span>{voiceMessage.text}</span>
          <button
            type="button"
            onClick={() => setVoiceMessage(null)}
            aria-label="إغلاق الرسالة"
            className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {voiceDraft && !isListening && (
        <div className="sr-only" aria-live="polite">
          {voiceDraft}
        </div>
      )}

      {/* Live Autocomplete & Recent Searches Dropdown */}
      {showDropdown && (
        <div className="absolute inset-x-0 top-full z-40 mt-1.5 overflow-hidden rounded-2xl border border-[#E6DDD5] bg-white shadow-[0_20px_45px_-18px_rgba(30,3,3,0.3)]">
          {liveSuggestions.length > 0 ? (
            <div className="divide-y divide-[#F3ECE6]">
              <div className="flex items-center justify-between bg-[#FCF9F6] px-3.5 py-2 text-[11px] font-bold text-[#7D6660]">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5 text-[#B80000]" />
                  <span>اقتراحات فورية</span>
                </span>
                <button
                  type="button"
                  onClick={() => commitSearchTerm(value, 'text')}
                  className="text-[#B80000] hover:underline cursor-pointer"
                >
                  عرض كل النتائج
                </button>
              </div>
              {liveSuggestions.map(({ product, reason, isFuzzy }) => (
                <button
                  key={product.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setRecentSearches(pushRecentSearch(product.name));
                    setIsFocused(false);
                    onSelectProduct(product, true);
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-right transition-colors hover:bg-[#FAF6F2] cursor-pointer"
                >
                  <div className="h-11 w-14 shrink-0 overflow-hidden rounded-lg border border-[#E6DDD5] bg-[#F3F6FB]">
                    <ProductImage
                      src={product.imageUrl}
                      alt={product.name}
                      fallbackKind={product.fallbackKind}
                      className="h-full w-full"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs sm:text-sm font-bold text-[#1E0303]">
                      {product.name}
                    </p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#7D6660]">
                      <span>{categoryMap.get(product.categoryId) || 'متنوع'}</span>
                      {product.brand && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#523E3A]">{product.brand}</span>
                        </>
                      )}
                      {isFuzzy && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                          {reason}
                        </span>
                      )}
                    </p>
                  </div>
                  <div className="shrink-0 text-left">
                    {product.price > 0 ? (
                      <>
                        <p className="text-sm font-extrabold text-[#C60000] tabular-nums leading-none">
                          {formatPrice(product.price)}{' '}
                          <span className="text-[10px] text-[#523E3A]">{currency}</span>
                        </p>
                        {(() => {
                          const cnt = getEffectiveSellingUnitCount(product);
                          if (!cnt && !product.sellingUnitCountLabel) return null;
                          const label = isValidSellingMethod(product.sellingMethod)
                            ? formatSellingUnitWithCount(
                                product.sellingMethod,
                                product.customSellingUnit,
                                cnt,
                                Boolean(product.hideSellingMethodFromCustomer),
                                product.sellingUnitCountLabel
                              )
                            : formatCountPhrase(cnt, product.sellingUnitCountLabel);
                          if (!label) return null;
                          return (
                            <p className="mt-0.5 text-[10px] font-bold text-[#523E3A] tabular-nums">
                              {label}
                            </p>
                          );
                        })()}
                        {product.oldPrice && product.oldPrice > product.price && (
                          <p className="mt-0.5 text-[10px] text-[#9E8B85] line-through tabular-nums">
                            {formatPrice(product.oldPrice)}
                          </p>
                        )}
                      </>
                    ) : (
                      <span className="text-[11px] font-bold text-amber-700">قيد التحديد</span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          ) : recentSearches.length > 0 ? (
            <div className="p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-[#7D6660]">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  <span>آخر عمليات البحث</span>
                </span>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleClearHistory}
                  className="inline-flex items-center gap-1 text-[#B80000] hover:underline cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>مسح السجل</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {recentSearches.map((term) => (
                  <button
                    key={term}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => commitSearchTerm(term, 'text')}
                    className="rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-2.5 py-1 text-xs font-semibold text-[#1E0303] hover:border-[#B80000] hover:bg-[#FDF0F0] hover:text-[#B80000] cursor-pointer"
                  >
                    {term}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* Hidden File Inputs for Direct Camera & Gallery */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        onChange={handleImageFileSelected}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleImageFileSelected}
        className="hidden"
      />

      {/* Image Search Modal Sheet */}
      {isImageModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={closeImageModal}
          role="dialog"
          aria-modal="true"
          aria-label="البحث بالصورة في عمران مول"
        >
          <div
            className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[#E6DDD5] px-5 py-4">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F0F9FF] text-[#0369A1]">
                  <Camera className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#1E0303]">
                    البحث الذكي بالصورة
                  </h2>
                  <p className="text-[11px] text-[#7D6660]">
                    صوّر أي منتج أو اختر صورته لنبحث عن المطابق أو المشابه
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeImageModal}
                aria-label="إغلاق البحث بالصورة"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-[#523E3A] hover:bg-[#F3ECE6] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={isAnalyzingImage}
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#BAE6FD] bg-gradient-to-b from-[#0284C7] to-[#0369A1] px-4 py-4 text-sm font-bold text-white shadow-sm hover:brightness-110 disabled:opacity-60 cursor-pointer"
                >
                  <Camera className="h-6 w-6" />
                  <span>التقاط صورة بالكاميرا</span>
                </button>
                <button
                  type="button"
                  disabled={isAnalyzingImage}
                  onClick={() => galleryInputRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] px-4 py-4 text-sm font-bold text-[#1E0303] hover:border-[#B80000] hover:bg-[#FDF0F0] disabled:opacity-60 cursor-pointer"
                >
                  <Upload className="h-6 w-6 text-[#B80000]" />
                  <span>اختيار من المعرض</span>
                </button>
              </div>

              {/* Privacy Note */}
              <p className="rounded-lg border border-[#E6DDD5] bg-[#FCF9F6] px-3 py-2 text-[11px] leading-5 text-[#523E3A]">
                خصوصيتك محفوظة: تُحلَّل الصورة لحظياً للتعرف على نوع المنتج ولا يتم تخزين صور الزبائن في الموقع أو قاعدة البيانات.
              </p>

              {/* Preview & Analyzing */}
              {imagePreviewUrl && (
                <div className="flex items-center gap-3 rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] p-3">
                  <img
                    src={imagePreviewUrl}
                    alt="الصورة المرفوعة للبحث"
                    className="h-20 w-20 shrink-0 rounded-lg object-cover border border-[#E6DDD5]"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    {isAnalyzingImage ? (
                      <div className="flex items-center gap-2 text-sm font-bold text-[#0369A1]">
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>جارٍ تحليل الصورة ومطابقتها مع عروض عمران مول...</span>
                      </div>
                    ) : lastAnalysis ? (
                      <>
                        <p className="text-xs font-extrabold text-[#1E0303]">
                          {lastAnalysis.isProductImage && lastAnalysis.detectedName
                            ? `تم التعرف على: ${lastAnalysis.detectedName}`
                            : 'لم يتم تحديد منتج واضح في الصورة'}
                        </p>
                        {lastAnalysis.descriptionAr && (
                          <p className="text-[11px] text-[#523E3A] leading-5">
                            {lastAnalysis.descriptionAr}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {lastAnalysis.brand && (
                            <span className="rounded bg-[#1E0303] px-2 py-0.5 text-[10px] font-bold text-[#FDE047]">
                              {lastAnalysis.brand}
                            </span>
                          )}
                          {lastAnalysis.categoryHint && (
                            <span className="rounded bg-[#F3ECE6] px-2 py-0.5 text-[10px] font-semibold text-[#523E3A]">
                              {lastAnalysis.categoryHint}
                            </span>
                          )}
                          {lastAnalysis.confidence > 0 && (
                            <span className="rounded bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900 tabular-nums">
                              ثقة التحليل: {lastAnalysis.confidence}%
                            </span>
                          )}
                        </div>
                      </>
                    ) : null}
                  </div>
                </div>
              )}

              {/* Honest Error */}
              {imageError && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-950 leading-5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                  <span>{imageError}</span>
                </div>
              )}

              {/* Matched Results */}
              {!isAnalyzingImage && lastAnalysis && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs sm:text-sm font-extrabold text-[#1E0303]">
                      {imageMatches.length > 0
                        ? `منتجات مطابقة ومشابهة (${imageMatches.length})`
                        : 'لم نعثر على منتج مطابق تماماً حالياً'}
                    </h3>
                    {lastAnalysis.detectedName && (
                      <button
                        type="button"
                        onClick={() => {
                          commitSearchTerm(lastAnalysis.detectedName, 'image');
                          closeImageModal();
                        }}
                        className="text-xs font-bold text-[#B80000] hover:underline cursor-pointer"
                      >
                        عرض بالصفحة الرئيسية
                      </button>
                    )}
                  </div>

                  {imageMatches.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#D6C9BE] bg-[#FAF6F2] p-4 text-center text-xs text-[#523E3A]">
                      <ImageIcon className="mx-auto mb-1.5 h-6 w-6 text-[#9E8B85]" />
                      <p>
                        جرّب تصوير واجهة العبوة بوضوح، أو استخدم البحث النصي للبحث عن بدائل مشابهة.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#F3ECE6] rounded-xl border border-[#E6DDD5] overflow-hidden">
                      {imageMatches.map(({ product, matchPercent, reason }) => (
                        <button
                          key={product.id}
                          type="button"
                          onClick={() => {
                            closeImageModal();
                            onSelectProduct(product, true);
                          }}
                          className="flex w-full items-center gap-3 p-3 text-right hover:bg-[#FAF6F2] transition-colors cursor-pointer"
                        >
                          <div className="h-14 w-16 shrink-0 overflow-hidden rounded-lg border border-[#E6DDD5] bg-[#F3F6FB]">
                            <ProductImage
                              src={product.imageUrl}
                              alt={product.name}
                              fallbackKind={product.fallbackKind}
                              className="h-full w-full"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-xs sm:text-sm font-bold text-[#1E0303] line-clamp-1">
                              {product.name}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#7D6660]">
                              {categoryMap.get(product.categoryId) || 'متنوع'} · {reason}
                            </p>
                          </div>
                          <div className="shrink-0 text-left space-y-1">
                            <p className="text-sm font-extrabold text-[#C60000] tabular-nums leading-none">
                              {product.price > 0
                                ? `${formatPrice(product.price)} ${currency}`
                                : 'قيد التحديد'}
                            </p>
                            {(() => {
                              const cnt = getEffectiveSellingUnitCount(product);
                              if (!cnt && !product.sellingUnitCountLabel) return null;
                              const label = isValidSellingMethod(product.sellingMethod)
                                ? formatSellingUnitWithCount(
                                    product.sellingMethod,
                                    product.customSellingUnit,
                                    cnt,
                                    Boolean(product.hideSellingMethodFromCustomer),
                                    product.sellingUnitCountLabel
                                  )
                                : formatCountPhrase(cnt, product.sellingUnitCountLabel);
                              if (!label) return null;
                              return (
                                <p className="text-[10px] font-bold text-[#523E3A] tabular-nums">
                                  {label}
                                </p>
                              );
                            })()}
                            <span className="inline-block rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-900 tabular-nums">
                              تشابه ~{matchPercent}%
                            </span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
