import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Bot,
  Check,
  Copy,
  ListChecks,
  Loader2,
  Minus,
  Plus,
  Send,
  Share2,
  ShoppingBag,
  Sparkles,
  Trash2,
  X,
  AlertCircle,
} from 'lucide-react';
import type {
  Product,
  SearchChannel,
  SellingMethod,
  ServerCartValidationResult,
} from '../types';
import { formatPrice } from '../utils/storage';
import { validateCartOnServerAPI } from '../lib/adminSecurityClient';
import {
  buildShoppingListWhatsAppUrl,
  getEffectiveShoppingUnitPrice,
  getShoppingItemQuantity,
  getShoppingItemTotal,
  resolveItemSellingMethod,
  type ShoppingListItem,
} from '../utils/smartSearch';
import {
  formatCartQuantityDisplay,
  formatCountPhrase,
  formatRawQuantityNumber,
  formatSellingUnitWithCount,
  getDefaultQuantityForMethod,
  getEffectiveSellingMethodMeta,
  getEffectiveSellingUnitCount,
  getEffectiveUnitPrice,
  getSellingMethodDisplayLabel,
  getSellingMethodMeta,
  getSellingUnitLabel,
  isSubKiloOffer,
  SELLING_METHOD_OPTIONS,
  validateQuantityForMethod,
} from '../utils/sellingMethod';
import { ProductImage } from './ProductImage';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  matchedProductIds?: string[];
  alternativeProductIds?: string[];
  shoppingListSuggestions?: string[];
  isError?: boolean;
}

interface SmartAssistantWidgetProps {
  isOpen: boolean;
  onToggleOpen: (open: boolean) => void;
  products: Product[];
  categoryMap: Map<string, string>;
  currency: string;
  storeName: string;
  shoppingList: ShoppingListItem[];
  onAddToShoppingList: (item: {
    label: string;
    product?: Product;
    quantity?: number;
    sellingMethod?: SellingMethod;
    customSellingUnit?: string;
  }) => void;
  onUpdateShoppingQuantity: (id: string, quantity: number) => void;
  onToggleShoppingItem: (id: string) => void;
  onRemoveShoppingItem: (id: string) => void;
  onClearShoppingList: () => void;
  onSelectProduct: (product: Product, fromSearch?: boolean) => void;
  onChannelUsed: (channel: SearchChannel) => void;
  onFallbackSearch: (query: string) => void;
}

const QUICK_PROMPTS = [
  'أريد أرخص زيت زيتون',
  'ما هي عروض اللحوم اليوم؟',
  'منتجات سعرها أقل من دينارين',
  'قارن لي أفضل عروض المنظفات',
  'اعرض لي العروض الجديدة',
];

export function SmartAssistantWidget({
  isOpen,
  onToggleOpen,
  products,
  categoryMap,
  currency,
  storeName,
  shoppingList,
  onAddToShoppingList,
  onUpdateShoppingQuantity,
  onToggleShoppingItem,
  onRemoveShoppingItem,
  onClearShoppingList,
  onSelectProduct,
  onChannelUsed,
  onFallbackSearch,
}: SmartAssistantWidgetProps) {
  const [activeTab, setActiveTab] = useState<'chat' | 'list'>('chat');
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [copiedList, setCopiedList] = useState(false);
  const [customListItem, setCustomListItem] = useState('');
  const [customListQty, setCustomListQty] = useState('1');
  const [customSellingMethod, setCustomSellingMethod] = useState<SellingMethod>('piece');
  const [customUnitName, setCustomUnitName] = useState('');
  const [customListError, setCustomListError] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `أهلاً بك في ${storeName}! اسألني عن أي منتج، أو اطلب أرخص الخيارات، أو قارن بين العروض، أو دعني أساعدك في تجهيز قائمة تسوقك بناءً على الأسعار المتوفرة حالياً فقط.`,
    },
  ]);

  const [serverCartValidation, setServerCartValidation] =
    useState<ServerCartValidationResult | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const productMap = new Map(products.map((p) => [p.id, p]));

  useEffect(() => {
    if (!isOpen || activeTab !== 'list' || shoppingList.length === 0) {
      if (shoppingList.length === 0) setServerCartValidation(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void validateCartOnServerAPI(shoppingList)
        .then((res) => {
          if (!cancelled) setServerCartValidation(res);
        })
        .catch(() => {
          // keep local computation if transient offline error occurs
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, activeTab, shoppingList]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'chat') return;
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, isOpen, activeTab]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onToggleOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onToggleOpen]);

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
    };

    const nextHistory = [...messages.filter((m) => !m.isError), userMsg]
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setIsSending(true);
    onChannelUsed('assistant');

    try {
      const catalogSnapshot = products
        .filter((p) => !p.hideFromSearch)
        .slice(0, 180)
        .map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
          oldPrice: p.oldPrice,
          unit: p.unit,
          weight: p.weight,
          brand: p.brand,
          category: categoryMap.get(p.categoryId) || 'متنوع',
          isSpecialOffer: p.isSpecialOffer,
          isNew: p.isNew,
          availableBranches: p.availableBranches,
        }));

      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          history: nextHistory,
          catalogSnapshot,
          currency,
        }),
      });

      const data = (await res.json()) as {
        reply?: string;
        matchedProductIds?: string[];
        alternativeProductIds?: string[];
        shoppingListSuggestions?: string[];
        error?: string;
      };

      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            text:
              data.error ||
              'تعذّر الوصول للمساعد الذكي حالياً. يمكنك استخدام البحث الذكي مباشرة للعثور على طلبك.',
            isError: true,
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: data.reply || 'إليك أقرب المنتجات المتوفرة حالياً في عمران مول.',
          matchedProductIds: data.matchedProductIds ?? [],
          alternativeProductIds: data.alternativeProductIds ?? [],
          shoppingListSuggestions: data.shoppingListSuggestions ?? [],
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          text: 'تعذّر الاتصال بالخادم حالياً. جرّب البحث النصي أو الصوتي مباشرة.',
          isError: true,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleCopyList = async () => {
    let activeTotal = 0;
    const lines = shoppingList.map((i, idx) => {
      const linked = i.productId ? productMap.get(i.productId) : undefined;
      const {
        sellingMethod,
        customSellingUnit,
        priceBaseGrams,
        sellingUnitCount,
        sellingUnitCountLabel,
        hideSellingMethodFromCustomer,
      } = resolveItemSellingMethod(i, linked);
      const qty = getShoppingItemQuantity(i, sellingMethod, priceBaseGrams);
      const qtyText = formatCartQuantityDisplay(
        qty,
        sellingMethod,
        customSellingUnit,
        sellingUnitCount,
        hideSellingMethodFromCustomer,
        sellingUnitCountLabel
      );
      const unitPrice = getEffectiveShoppingUnitPrice(i, linked);
      const lineTotal = getShoppingItemTotal(i, sellingMethod, linked);
      if (!i.checked) activeTotal += lineTotal;
      const pkgWeight = i.packageWeight || linked?.weight;
      const weightNote = pkgWeight ? ` (العبوة: ${pkgWeight})` : '';
      const priceNote =
        lineTotal > 0
          ? qty !== 1
            ? ` — ${qtyText} × ${formatPrice(unitPrice)} = ${formatPrice(lineTotal)} ${currency}`
            : ` — ${qtyText} (${formatPrice(lineTotal)} ${currency})`
          : ` — ${qtyText}`;
      return `${idx + 1}. ${i.checked ? '[✓] ' : ''}${i.label}${weightNote}${priceNote}`;
    });
    if (activeTotal > 0) {
      lines.push(`الإجمالي التقريبي للمتبقي: ${formatPrice(activeTotal)} ${currency}`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopiedList(true);
      window.setTimeout(() => setCopiedList(false), 2000);
    } catch {
      // ignore
    }
  };

  const shoppingTotal = shoppingList
    .filter((i) => !i.checked)
    .reduce((acc, i) => {
      const linked = i.productId ? productMap.get(i.productId) : undefined;
      const { sellingMethod } = resolveItemSellingMethod(i, linked);
      return acc + getShoppingItemTotal(i, sellingMethod, linked);
    }, 0);

  return (
    <>
      {/* Floating Trigger Button */}
      <button
        type="button"
        onClick={() => onToggleOpen(true)}
        aria-label="فتح مساعد عمران مول الذكي"
        className="print-hide fixed bottom-5 left-5 z-40 inline-flex items-center gap-2 rounded-full border border-[#FDE047]/60 bg-gradient-to-l from-[#B80000] via-[#8F0303] to-[#2B0404] px-4 py-3 text-xs sm:text-sm font-extrabold text-white shadow-[0_14px_30px_-10px_rgba(122,4,4,0.65)] transition-transform hover:scale-105 cursor-pointer"
      >
        <Sparkles className="h-4 w-4 text-[#FDE047]" />
        <span>مساعد عمران مول الذكي</span>
        {shoppingList.length > 0 && (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#FDE047] px-1.5 text-[10px] font-black text-[#1E0303] tabular-nums">
            {shoppingList.length}
          </span>
        )}
      </button>

      {/* Assistant Drawer / Modal */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[2px] sm:items-center sm:p-4"
          onClick={() => onToggleOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="مساعد عمران مول الذكي"
        >
          <div
            className="flex h-[88vh] sm:h-[650px] max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="bg-gradient-to-l from-[#B80000] via-[#8F0303] to-[#2B0404] px-5 py-4 text-white">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-[#FDE047]">
                    <Bot className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-base font-extrabold leading-tight">
                      مساعد {storeName} الذكي
                    </h2>
                    <p className="text-[11px] text-white/80">
                      معتمد على الأسعار والعروض الحقيقية المتوفرة حالياً فقط
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleOpen(false)}
                  aria-label="إغلاق المساعد"
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Sub-tabs */}
              <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-black/25 p-1">
                <button
                  type="button"
                  onClick={() => setActiveTab('chat')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    activeTab === 'chat'
                      ? 'bg-white text-[#8F0303]'
                      : 'text-white/85 hover:text-white'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>المحادثة الذكية</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('list')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    activeTab === 'list'
                      ? 'bg-white text-[#8F0303]'
                      : 'text-white/85 hover:text-white'
                  }`}
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  <span>قائمة المشتريات ({shoppingList.length})</span>
                </button>
              </div>
            </div>

            {activeTab === 'chat' ? (
              <>
                {/* Messages */}
                <div
                  ref={scrollRef}
                  className="flex-1 overflow-y-auto bg-[#FAF6F2] p-4 space-y-3"
                >
                  {messages.map((msg) => {
                    const matchedProducts = (msg.matchedProductIds ?? [])
                      .map((id) => productMap.get(id))
                      .filter((p): p is Product => Boolean(p));
                    const altProducts = (msg.alternativeProductIds ?? [])
                      .map((id) => productMap.get(id))
                      .filter((p): p is Product => Boolean(p));

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col gap-2 ${
                          msg.role === 'user' ? 'items-start' : 'items-end'
                        }`}
                      >
                        <div
                          className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm leading-6 whitespace-pre-line shadow-2xs ${
                            msg.role === 'user'
                              ? 'bg-[#2B0404] text-white rounded-br-sm'
                              : msg.isError
                                ? 'border border-amber-300 bg-amber-50 text-amber-950 rounded-bl-sm'
                                : 'border border-[#E6DDD5] bg-white text-[#1E0303] rounded-bl-sm'
                          }`}
                        >
                          {msg.isError && (
                            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-amber-800">
                              <AlertCircle className="h-3.5 w-3.5" />
                              <span>تنبيه</span>
                            </div>
                          )}
                          <p>{msg.text}</p>
                          {msg.isError && messages.length >= 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                const lastUser = [...messages]
                                  .reverse()
                                  .find((m) => m.role === 'user');
                                if (lastUser) {
                                  onFallbackSearch(lastUser.text);
                                  onToggleOpen(false);
                                }
                              }}
                              className="mt-2 inline-flex items-center gap-1 rounded-lg bg-[#B80000] px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                            >
                              جرّب البحث الذكي المباشر
                            </button>
                          )}
                        </div>

                        {matchedProducts.length > 0 && (
                          <div className="w-full space-y-1.5">
                            <p className="text-[11px] font-bold text-[#523E3A]">
                              منتجات مطابقة من عروض المول:
                            </p>
                            <div className="grid gap-1.5">
                              {matchedProducts.map((p) => (
                                <AssistantProductRow
                                  key={p.id}
                                  product={p}
                                  currency={currency}
                                  categoryName={categoryMap.get(p.categoryId) || 'متنوع'}
                                  onOpen={() => {
                                    onToggleOpen(false);
                                    onSelectProduct(p, true);
                                  }}
                                  onAdd={(qty) =>
                                    onAddToShoppingList({ label: p.name, product: p, quantity: qty })
                                  }
                                />
                              ))}
                            </div>
                          </div>
                        )}

                        {altProducts.length > 0 && (
                          <div className="w-full space-y-1.5">
                            <p className="text-[11px] font-bold text-sky-900">
                              بدائل مقترحة مشابهة:
                            </p>
                            <div className="grid gap-1.5">
                              {altProducts.map((p) => (
                                <AssistantProductRow
                                  key={p.id}
                                  product={p}
                                  currency={currency}
                                  categoryName={categoryMap.get(p.categoryId) || 'متنوع'}
                                  onOpen={() => {
                                    onToggleOpen(false);
                                    onSelectProduct(p, true);
                                  }}
                                  onAdd={(qty) =>
                                    onAddToShoppingList({ label: p.name, product: p, quantity: qty })
                                  }
                                />
                              ))}
                            </div>
                          </div>
                        )}

                        {msg.shoppingListSuggestions && msg.shoppingListSuggestions.length > 0 && (
                          <div className="w-full rounded-xl border border-[#E6DDD5] bg-white p-2.5 space-y-1.5">
                            <p className="text-[11px] font-bold text-[#4D8B1E]">
                              أضف إلى قائمة التسوق:
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {msg.shoppingListSuggestions.map((label) => (
                                <button
                                  key={label}
                                  type="button"
                                  onClick={() => onAddToShoppingList({ label })}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#CFE3CC] bg-[#F1F8EF] px-2.5 py-1 text-[11px] font-bold text-[#2F6112] hover:bg-[#4D8B1E] hover:text-white cursor-pointer"
                                >
                                  <Plus className="h-3 w-3" />
                                  <span>{label}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {isSending && (
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#7D6660] pr-1">
                      <Loader2 className="h-4 w-4 animate-spin text-[#B80000]" />
                      <span>جارٍ مراجعة عروض عمران مول والإجابة...</span>
                    </div>
                  )}

                  {messages.length <= 2 && (
                    <div className="pt-2 space-y-1.5">
                      <p className="text-[11px] font-bold text-[#7D6660]">أسئلة سريعة:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_PROMPTS.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => void sendMessage(q)}
                            className="rounded-lg border border-[#E6DDD5] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#1E0303] hover:border-[#B80000] hover:bg-[#FDF0F0] hover:text-[#B80000] cursor-pointer"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Chat Input */}
                <form
                  onSubmit={handleSubmit}
                  className="flex items-center gap-2 border-t border-[#E6DDD5] bg-white p-3"
                >
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="اكتب سؤالك هنا (مثال: أرخص أرز، عروض الدجاج)..."
                    className="flex-1 rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] px-3.5 py-2.5 text-xs sm:text-sm text-[#1E0303] focus:border-[#B80000] focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSending || !input.trim()}
                    aria-label="إرسال السؤال"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B80000] text-white hover:bg-[#7A0404] disabled:opacity-45 cursor-pointer"
                  >
                    <Send className="h-4 w-4 rotate-180" />
                  </button>
                </form>
              </>
            ) : (
              /* Shopping List Tab */
              <div className="flex flex-1 flex-col overflow-hidden bg-[#FAF6F2]">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setCustomListError(null);
                    if (!customListItem.trim()) return;
                    if (customSellingMethod === 'other' && !customUnitName.trim()) {
                      setCustomListError('يرجى كتابة اسم الوحدة المخصصة.');
                      return;
                    }
                    const check = validateQuantityForMethod(
                      customListQty,
                      customSellingMethod,
                      customUnitName
                    );
                    if (!check.valid) {
                      setCustomListError(check.error || 'الكمية غير متوافقة مع طريقة البيع.');
                      return;
                    }
                    onAddToShoppingList({
                      label: customListItem.trim(),
                      quantity: check.value,
                      sellingMethod: customSellingMethod,
                      customSellingUnit:
                        customSellingMethod === 'other' ? customUnitName.trim() : undefined,
                    });
                    setCustomListItem('');
                    setCustomListQty(customSellingMethod === 'gram' ? '250' : '1');
                    setCustomListError(null);
                  }}
                  className="border-b border-[#E6DDD5] bg-white p-3 space-y-2"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={customListItem}
                      onChange={(e) => setCustomListItem(e.target.value)}
                      placeholder="أضف صنفاً يدوياً..."
                      className="min-w-0 flex-1 rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] px-3 py-2 text-xs sm:text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#1E0303] px-3 py-2 text-xs font-bold text-white hover:bg-[#B80000] cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>إضافة</span>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      value={customSellingMethod}
                      onChange={(e) => {
                        const nextMethod = e.target.value as SellingMethod;
                        setCustomSellingMethod(nextMethod);
                        setCustomListQty(nextMethod === 'gram' ? '250' : '1');
                        setCustomListError(null);
                      }}
                      aria-label="طريقة بيع الصنف اليدوي"
                      className="rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-2 py-1.5 text-[11px] font-bold text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                    >
                      {SELLING_METHOD_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.optionLabel}
                        </option>
                      ))}
                    </select>

                    {customSellingMethod === 'other' && (
                      <input
                        type="text"
                        value={customUnitName}
                        onChange={(e) => {
                          setCustomUnitName(e.target.value);
                          setCustomListError(null);
                        }}
                        placeholder="اسم الوحدة (مثال: ربطة)"
                        className="w-28 rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-2 py-1.5 text-[11px] text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                      />
                    )}

                    <input
                      type="text"
                      inputMode={
                        getSellingMethodMeta(customSellingMethod).allowsDecimals
                          ? 'decimal'
                          : 'numeric'
                      }
                      value={customListQty}
                      onChange={(e) => {
                        setCustomListQty(e.target.value);
                        setCustomListError(null);
                      }}
                      placeholder="1"
                      aria-label="الكمية"
                      className="w-16 rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-2 py-1.5 text-center text-xs font-extrabold text-[#1E0303] tabular-nums focus:border-[#B80000] focus:outline-none"
                      dir="ltr"
                    />
                    <span className="text-[11px] font-semibold text-[#523E3A]">
                      {getSellingUnitLabel(customSellingMethod, customUnitName)}
                    </span>
                  </div>

                  {customListError && (
                    <p
                      role="alert"
                      className="rounded-lg border border-[#B80000]/30 bg-[#FDF0F0] px-2.5 py-1.5 text-[11px] font-bold text-[#9E0000]"
                    >
                      {customListError}
                    </p>
                  )}
                </form>

                <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                  {shoppingList.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#D6C9BE] bg-white p-8 text-center text-xs text-[#7D6660]">
                      <ListChecks className="mx-auto mb-2 h-8 w-8 text-[#9E8B85]" />
                      <p className="font-bold text-[#1E0303]">قائمة المشتريات فارغة حالياً</p>
                      <p className="mt-1">
                        أضف منتجات من صفحة التفاصيل أو من خلال مساعد عمران مول الذكي.
                      </p>
                    </div>
                  ) : (
                    shoppingList.map((item) => (
                      <ShoppingListItemRow
                        key={item.id}
                        item={item}
                        linkedProduct={item.productId ? productMap.get(item.productId) : undefined}
                        currency={currency}
                        onToggle={() => onToggleShoppingItem(item.id)}
                        onRemove={() => onRemoveShoppingItem(item.id)}
                        onUpdateQuantity={(qty) => onUpdateShoppingQuantity(item.id, qty)}
                        onOpenProduct={
                          item.productId && productMap.get(item.productId)
                            ? () => {
                                const prod = productMap.get(item.productId!);
                                if (prod) {
                                  onToggleOpen(false);
                                  onSelectProduct(prod, false);
                                }
                              }
                            : undefined
                        }
                      />
                    ))
                  )}
                </div>

                {shoppingList.length > 0 && (
                  <div className="border-t border-[#E6DDD5] bg-white p-3.5 space-y-2.5">
                    {serverCartValidation && serverCartValidation.warnings.length > 0 && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 space-y-0.5">
                        {serverCartValidation.warnings.slice(0, 3).map((w, idx) => (
                          <p key={idx}>{w}</p>
                        ))}
                      </div>
                    )}
                    {(serverCartValidation?.valid
                      ? serverCartValidation.serverTotal
                      : shoppingTotal) > 0 && (
                      <div className="flex items-center justify-between text-xs sm:text-sm">
                        <span className="font-semibold text-[#523E3A]">
                          الإجمالي {serverCartValidation?.valid ? 'المعتمد' : 'التقريبي'} للمتبقي:
                        </span>
                        <span className="font-display text-base font-extrabold text-[#C60000] tabular-nums">
                          {formatPrice(
                            serverCartValidation?.valid
                              ? serverCartValidation.serverTotal
                              : shoppingTotal
                          )}{' '}
                          {currency}
                        </span>
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-2">
                      <a
                        href={buildShoppingListWhatsAppUrl(
                          shoppingList,
                          currency,
                          storeName,
                          productMap,
                          serverCartValidation
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#25D366] px-3 py-2.5 text-xs font-extrabold text-white hover:brightness-95"
                      >
                        <Share2 className="h-4 w-4" />
                        <span>مشاركة عبر واتساب</span>
                      </a>
                      <button
                        type="button"
                        onClick={handleCopyList}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] px-2 py-2.5 text-xs font-bold text-[#1E0303] hover:bg-[#E6DDD5] cursor-pointer"
                      >
                        {copiedList ? <Check className="h-3.5 w-3.5 text-[#4D8B1E]" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedList ? 'نُسخت' : 'نسخ'}</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={onClearShoppingList}
                      className="w-full text-center text-[11px] font-semibold text-[#7D6660] hover:text-[#B80000] cursor-pointer"
                    >
                      مسح القائمة بالكامل
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function ShoppingListItemRow({
  item,
  linkedProduct,
  currency,
  onToggle,
  onRemove,
  onUpdateQuantity,
  onOpenProduct,
}: {
  item: ShoppingListItem;
  linkedProduct?: Product;
  currency: string;
  onToggle: () => void;
  onRemove: () => void;
  onUpdateQuantity: (quantity: number) => void;
  onOpenProduct?: () => void;
}) {
  const {
    sellingMethod,
    customSellingUnit,
    priceBaseGrams,
    sellingUnitCount,
    sellingUnitCountLabel,
    hideSellingMethodFromCustomer,
  } = resolveItemSellingMethod(item, linkedProduct);
  const subKiloOffer = isSubKiloOffer(sellingMethod, priceBaseGrams);
  const methodMeta = getEffectiveSellingMethodMeta(sellingMethod, priceBaseGrams);
  const unitLabel = getSellingUnitLabel(sellingMethod, customSellingUnit);
  const countPhrase = formatCountPhrase(sellingUnitCount, sellingUnitCountLabel);
  const unitWithCountLabel = formatSellingUnitWithCount(
    sellingMethod,
    customSellingUnit,
    sellingUnitCount,
    hideSellingMethodFromCustomer,
    sellingUnitCountLabel
  );
  const byLabel = getSellingMethodDisplayLabel(sellingMethod, customSellingUnit);
  const pkgWeight = item.packageWeight || linkedProduct?.weight;
  const effectiveUnitPrice = getEffectiveShoppingUnitPrice(item, linkedProduct);

  const qty = getShoppingItemQuantity(item, sellingMethod, priceBaseGrams);
  const [qtyText, setQtyText] = useState(formatRawQuantityNumber(qty));
  const [qtyError, setQtyError] = useState<string | null>(null);

  useEffect(() => {
    setQtyText(formatRawQuantityNumber(qty));
    setQtyError(null);
  }, [qty, sellingMethod, priceBaseGrams]);

  const lineTotal = getShoppingItemTotal(item, sellingMethod, linkedProduct);
  const imageSrc = item.imageUrl || linkedProduct?.imageUrl;
  const fallbackKind = item.fallbackKind || linkedProduct?.fallbackKind;
  const showProductThumb = Boolean(imageSrc || linkedProduct);

  const commitQty = (raw: string) => {
    if (!raw.trim()) {
      setQtyText(formatRawQuantityNumber(qty));
      setQtyError(null);
      return;
    }
    const check = validateQuantityForMethod(raw, sellingMethod, customSellingUnit, {
      priceBaseGrams,
      hideSellingMethod: hideSellingMethodFromCustomer,
    });
    if (!check.valid) {
      setQtyError(check.error || 'الكمية غير متوافقة مع طريقة بيع المنتج.');
      return;
    }
    setQtyError(null);
    setQtyText(formatRawQuantityNumber(check.value));
    if (Math.abs(check.value - qty) > 0.001) {
      onUpdateQuantity(check.value);
    }
  };

  const adjustQty = (delta: number) => {
    const rawNext = methodMeta.allowsDecimals
      ? Math.round((qty + delta) * 1000) / 1000
      : Math.trunc(qty + delta);
    const next = Math.min(methodMeta.max, Math.max(methodMeta.min, rawNext));
    setQtyText(formatRawQuantityNumber(next));
    setQtyError(null);
    onUpdateQuantity(next);
  };

  return (
    <div
      className={`rounded-xl border p-2.5 transition-colors ${
        item.checked
          ? 'border-[#E6DDD5] bg-[#F7F2EC]/80 opacity-80'
          : 'border-[#E6DDD5] bg-white shadow-2xs'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={onToggle}
          aria-label={item.checked ? 'إلغاء تحديد' : 'تحديد كمُشترى'}
          className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors cursor-pointer ${
            item.checked
              ? 'border-[#4D8B1E] bg-[#4D8B1E] text-white'
              : 'border-[#D6C9BE] bg-white'
          }`}
        >
          {item.checked && <Check className="h-3.5 w-3.5" />}
        </button>

        {/* Product Image Thumbnail */}
        {onOpenProduct ? (
          <button
            type="button"
            onClick={onOpenProduct}
            className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[#E6DDD5] bg-[#F3F6FB] cursor-pointer"
            aria-label={`عرض تفاصيل ${item.label}`}
          >
            {showProductThumb ? (
              <ProductImage
                src={imageSrc}
                alt={item.label}
                fallbackKind={fallbackKind}
                className="h-full w-full"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[#9E8B85]">
                <ShoppingBag className="h-5 w-5" />
              </div>
            )}
          </button>
        ) : (
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-[#E6DDD5] bg-[#FAF6F2]">
            {showProductThumb ? (
              <ProductImage
                src={imageSrc}
                alt={item.label}
                fallbackKind={fallbackKind}
                className="h-full w-full"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[#9E8B85]">
                <ShoppingBag className="h-5 w-5" />
              </div>
            )}
          </div>
        )}

        {/* Item Info */}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2">
            {onOpenProduct ? (
              <button
                type="button"
                onClick={onOpenProduct}
                className={`text-right text-xs sm:text-sm font-bold leading-snug line-clamp-2 cursor-pointer hover:text-[#B80000] ${
                  item.checked ? 'line-through text-[#9E8B85]' : 'text-[#1E0303]'
                }`}
              >
                {item.label}
              </button>
            ) : (
              <p
                className={`text-xs sm:text-sm font-bold leading-snug line-clamp-2 ${
                  item.checked ? 'line-through text-[#9E8B85]' : 'text-[#1E0303]'
                }`}
              >
                {item.label}
              </p>
            )}
            <button
              type="button"
              onClick={onRemove}
              aria-label={`حذف ${item.label}`}
              className="shrink-0 p-0.5 text-[#9E8B85] hover:text-[#B80000] cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>

          {(!hideSellingMethodFromCustomer || countPhrase || pkgWeight) && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              {!hideSellingMethodFromCustomer && (
                <span className="rounded bg-[#1E0303]/8 px-1.5 py-0.5 font-bold text-[#1E0303]">
                  يباع {byLabel}
                </span>
              )}
              {countPhrase && (
                <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 font-bold text-amber-900 tabular-nums">
                  {countPhrase}
                </span>
              )}
              {pkgWeight && (
                <span className="rounded border border-[#E6DDD5] bg-[#FAF6F2] px-1.5 py-0.5 font-semibold text-[#523E3A] tabular-nums">
                  العبوة: {pkgWeight}
                </span>
              )}
            </div>
          )}

          {effectiveUnitPrice > 0 && (
            <p className="text-[11px] font-semibold text-[#7D6660] tabular-nums">
              {subKiloOffer
                ? `${formatPrice(effectiveUnitPrice)} ${currency} / ${unitLabel}`
                : unitWithCountLabel
                  ? `${formatPrice(effectiveUnitPrice)} ${currency} / ${unitWithCountLabel}`
                  : `${formatPrice(effectiveUnitPrice)} ${currency}`}
              {subKiloOffer && linkedProduct && linkedProduct.price > 0
                ? ` (عرض ${priceBaseGrams} غرام بـ ${formatPrice(linkedProduct.price)} ${currency})`
                : ''}
            </p>
          )}
        </div>
      </div>

      {/* Quantity Stepper & Line Total */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#F3ECE6] pt-2">
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1" dir="ltr">
            <button
              type="button"
              onClick={() => adjustQty(-methodMeta.step)}
              aria-label={`تقليل كمية ${item.label}`}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] text-[#1E0303] hover:bg-[#B80000] hover:text-white cursor-pointer"
            >
              <Minus className="h-3 w-3" />
            </button>
            <input
              type="text"
              inputMode={methodMeta.allowsDecimals ? 'decimal' : 'numeric'}
              value={qtyText}
              onChange={(e) => {
                const nextVal = e.target.value;
                setQtyText(nextVal);
                if (!nextVal.trim()) {
                  setQtyError(null);
                  return;
                }
                const check = validateQuantityForMethod(
                  nextVal,
                  sellingMethod,
                  customSellingUnit,
                  { priceBaseGrams, hideSellingMethod: hideSellingMethodFromCustomer }
                );
                if (!check.valid) {
                  setQtyError(check.error || null);
                } else {
                  setQtyError(null);
                }
              }}
              onBlur={() => commitQty(qtyText)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              aria-label={
                hideSellingMethodFromCustomer
                  ? `كمية ${item.label}`
                  : `كمية ${item.label} (${unitLabel})`
              }
              className={`h-7 w-14 rounded-lg border bg-white px-1 text-center text-xs font-extrabold tabular-nums focus:outline-none ${
                qtyError
                  ? 'border-[#B80000] text-[#B80000] focus:border-[#B80000]'
                  : 'border-[#E6DDD5] text-[#1E0303] focus:border-[#B80000]'
              }`}
            />
            <button
              type="button"
              onClick={() => adjustQty(methodMeta.step)}
              aria-label={`زيادة كمية ${item.label}`}
              className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] text-[#1E0303] hover:bg-[#4D8B1E] hover:text-white cursor-pointer"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
          {(!hideSellingMethodFromCustomer || countPhrase) && (
            <span className="text-[11px] font-bold text-[#1E0303] tabular-nums">
              {formatCartQuantityDisplay(
                qty,
                sellingMethod,
                customSellingUnit,
                sellingUnitCount,
                hideSellingMethodFromCustomer,
                sellingUnitCountLabel
              )}
            </span>
          )}
        </div>

        {lineTotal > 0 ? (
          <div className="text-left tabular-nums">
            <span className="text-[10px] font-semibold text-[#7D6660] ml-1">الناتج:</span>
            <span className="text-xs sm:text-sm font-extrabold text-[#C60000]">
              {formatPrice(lineTotal)} {currency}
            </span>
          </div>
        ) : null}
      </div>

      {qtyError && (
        <p
          role="alert"
          className="mt-2 rounded-lg border border-[#B80000]/30 bg-[#FDF0F0] px-2.5 py-1.5 text-[10px] font-bold text-[#9E0000]"
        >
          {qtyError}
        </p>
      )}

      {/* Quick fractional/gram presets ONLY for weight/volume/length selling methods */}
      {(methodMeta.allowsDecimals || methodMeta.value === 'gram') && !item.checked && (
        <div className="mt-2 flex flex-wrap gap-1">
          {methodMeta.presets.map((preset) => {
            const active = Math.abs(qty - preset.value) < 0.001;
            return (
              <button
                key={preset.value}
                type="button"
                onClick={() => {
                  setQtyText(formatRawQuantityNumber(preset.value));
                  setQtyError(null);
                  onUpdateQuantity(preset.value);
                }}
                className={`rounded-md border px-2 py-0.5 text-[10px] font-bold transition-colors cursor-pointer ${
                  active
                    ? 'border-[#B80000] bg-[#B80000] text-white'
                    : 'border-[#E6DDD5] bg-[#FAF6F2] text-[#523E3A] hover:border-[#B80000] hover:text-[#B80000]'
                }`}
              >
                {hideSellingMethodFromCustomer ? preset.label : `${preset.label} ${unitLabel}`}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AssistantProductRow({
  product,
  categoryName,
  currency,
  onOpen,
  onAdd,
}: {
  product: Product;
  categoryName: string;
  currency: string;
  onOpen: () => void;
  onAdd: (quantity: number) => void;
}) {
  const hideMethod = Boolean(product.hideSellingMethodFromCustomer);
  const subKiloOffer = isSubKiloOffer(product.sellingMethod, product.priceBaseGrams);
  const effectiveUnitCount = getEffectiveSellingUnitCount(product);
  const methodMeta = getEffectiveSellingMethodMeta(product.sellingMethod, product.priceBaseGrams);
  const unitLabel = getSellingUnitLabel(product.sellingMethod, product.customSellingUnit);
  const unitWithCountLabel = formatSellingUnitWithCount(
    product.sellingMethod,
    product.customSellingUnit,
    effectiveUnitCount,
    hideMethod,
    product.sellingUnitCountLabel
  );
  const defaultQty = formatRawQuantityNumber(
    getDefaultQuantityForMethod(product.sellingMethod, product.priceBaseGrams)
  );
  const [qtyText, setQtyText] = useState(defaultQty);
  const [qtyError, setQtyError] = useState<string | null>(null);

  const effectiveUnitPrice = getEffectiveUnitPrice(
    product.price,
    product.sellingMethod,
    product.priceBaseGrams
  );

  const validation = validateQuantityForMethod(
    qtyText,
    product.sellingMethod,
    product.customSellingUnit,
    { priceBaseGrams: product.priceBaseGrams, hideSellingMethod: hideMethod }
  );
  const linePrice =
    validation.valid && effectiveUnitPrice > 0
      ? Math.round(effectiveUnitPrice * validation.value * 1000) / 1000
      : 0;

  const adjust = (delta: number) => {
    const base = validation.valid ? validation.value : methodMeta.min;
    const rawNext = methodMeta.allowsDecimals
      ? Math.round((base + delta) * 1000) / 1000
      : Math.trunc(base + delta);
    const next = Math.min(methodMeta.max, Math.max(methodMeta.min, rawNext));
    setQtyText(formatRawQuantityNumber(next));
    setQtyError(null);
  };

  return (
    <div className="rounded-xl border border-[#E6DDD5] bg-white p-2 shadow-2xs space-y-1.5">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={onOpen}
          className="flex min-w-0 flex-1 items-center gap-2.5 text-right cursor-pointer"
        >
          <div className="h-12 w-14 shrink-0 overflow-hidden rounded-lg bg-[#F3F6FB] border border-[#E6DDD5]">
            <ProductImage
              src={product.imageUrl}
              alt={product.name}
              fallbackKind={product.fallbackKind}
              className="h-full w-full"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-[#1E0303]">{product.name}</p>
            <p className="text-[10px] text-[#7D6660] truncate">
              {categoryName}
              {product.weight ? ` · العبوة: ${product.weight}` : ''}
            </p>
            <p className="text-xs font-extrabold text-[#C60000] tabular-nums">
              {product.price > 0
                ? subKiloOffer
                  ? `${formatPrice(product.price)} ${currency} / ${product.priceBaseGrams} غرام`
                  : unitWithCountLabel
                    ? `${formatPrice(product.price)} ${currency} / ${unitWithCountLabel}`
                    : `${formatPrice(product.price)} ${currency}`
                : 'قيد التحديد'}
            </p>
          </div>
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-[#F3ECE6] pt-1.5">
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-1" dir="ltr">
            <button
              type="button"
              onClick={() => adjust(-methodMeta.step)}
              aria-label="تقليل الكمية"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#E6DDD5] bg-[#FAF6F2] text-[#1E0303] hover:bg-[#B80000] hover:text-white cursor-pointer"
            >
              <Minus className="h-3 w-3" />
            </button>
            <input
              type="text"
              inputMode={methodMeta.allowsDecimals ? 'decimal' : 'numeric'}
              value={qtyText}
              onChange={(e) => {
                const nextVal = e.target.value;
                setQtyText(nextVal);
                if (!nextVal.trim()) {
                  setQtyError(null);
                  return;
                }
                const check = validateQuantityForMethod(
                  nextVal,
                  product.sellingMethod,
                  product.customSellingUnit,
                  { priceBaseGrams: product.priceBaseGrams, hideSellingMethod: hideMethod }
                );
                setQtyError(check.valid ? null : check.error || null);
              }}
              onBlur={() => {
                if (!qtyText.trim()) {
                  setQtyText(defaultQty);
                  setQtyError(null);
                }
              }}
              aria-label={hideMethod ? 'الكمية' : `الكمية (${unitLabel})`}
              className={`h-7 w-12 rounded-md border bg-white px-1 text-center text-[11px] font-extrabold tabular-nums focus:outline-none ${
                qtyError
                  ? 'border-[#B80000] text-[#B80000]'
                  : 'border-[#E6DDD5] text-[#1E0303] focus:border-[#B80000]'
              }`}
            />
            <button
              type="button"
              onClick={() => adjust(methodMeta.step)}
              aria-label="زيادة الكمية"
              className="flex h-7 w-7 items-center justify-center rounded-md border border-[#E6DDD5] bg-[#FAF6F2] text-[#1E0303] hover:bg-[#4D8B1E] hover:text-white cursor-pointer"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
          {unitWithCountLabel && (
            <span className="text-[10px] font-bold text-[#523E3A] tabular-nums">{unitWithCountLabel}</span>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            const check = validateQuantityForMethod(
              qtyText,
              product.sellingMethod,
              product.customSellingUnit,
              { priceBaseGrams: product.priceBaseGrams, hideSellingMethod: hideMethod }
            );
            if (!check.valid) {
              setQtyError(check.error || 'الكمية غير متوافقة مع طريقة البيع.');
              return;
            }
            onAdd(check.value);
            setQtyText(defaultQty);
            setQtyError(null);
          }}
          disabled={!validation.valid}
          aria-label={`أضف ${product.name} إلى قائمة المشتريات`}
          className="inline-flex items-center gap-1 rounded-lg border border-[#CFE3CC] bg-[#F1F8EF] px-2.5 py-1.5 text-[11px] font-bold text-[#2F6112] hover:bg-[#4D8B1E] hover:text-white disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>
            {validation.valid && linePrice > 0
              ? `أضف (${formatPrice(linePrice)} ${currency})`
              : 'أضف للقائمة'}
          </span>
        </button>
      </div>

      {qtyError && (
        <p
          role="alert"
          className="rounded-md border border-[#B80000]/30 bg-[#FDF0F0] px-2 py-1 text-[10px] font-bold text-[#9E0000]"
        >
          {qtyError}
        </p>
      )}
    </div>
  );
}
