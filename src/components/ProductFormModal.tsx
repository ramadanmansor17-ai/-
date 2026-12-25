import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Clock, X, Upload, ImagePlus, Trash2, Link2, MapPin, Plus, Search, Sparkles } from 'lucide-react';
import type { Category, Product, SellingMethod } from '../types';
import { UNIT_SUGGESTIONS } from '../data/seed';
import {
  getJordanEndOfDay,
  parseOfferDateTimeMs,
  resolveProductOfferBoundary,
  shiftOfferDateTimeByHours,
  toDateTimeLocalInputValue,
} from '../utils/offerTimer';
import {
  formatCountPhrase,
  formatQuantityWithSellingUnit,
  formatSellingUnitWithCount,
  getEffectiveSellingUnitCount,
  getEffectiveUnitPrice,
  getSellingMethodDisplayLabel,
  getSellingMethodMeta,
  getSellingUnitLabel,
  isBundleCountApplicable,
  isValidSellingMethod,
  normalizeDigitsString,
  normalizePriceBaseGrams,
  normalizeSellingUnitCount,
  normalizeSellingUnitCountLabel,
  SELLING_METHOD_OPTIONS,
} from '../utils/sellingMethod';
import {
  compressImageFile,
  extractDataUrlMime,
  generateId,
  normalizeBranchList,
  normalizeBranchName,
  normalizeSavedCountLabel,
  normalizeSavedCountLabels,
} from '../utils/storage';
import { ProductImage } from './ProductImage';
import { ProductOfferCountdown } from './OfferCountdown';
import { verifyAdminMediaUploadAPI } from '../lib/adminSecurityClient';

interface ProductFormModalProps {
  isOpen: boolean;
  editingProduct: Product | null;
  categories: Category[];
  allProducts?: Product[];
  knownBranches?: string[];
  savedCountLabels?: string[];
  onSaveCountLabel?: (label: string) => void;
  onRemoveSavedCountLabel?: (label: string) => void;
  currency: string;
  onClose: () => void;
  onSave: (product: Product) => void;
}

export function ProductFormModal({
  isOpen,
  editingProduct,
  categories,
  allProducts = [],
  knownBranches = [],
  savedCountLabels = [],
  onSaveCountLabel,
  onRemoveSavedCountLabel,
  currency,
  onClose,
  onSave,
}: ProductFormModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [oldPrice, setOldPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [sellingMethod, setSellingMethod] = useState<SellingMethod | ''>('');
  const [customSellingUnit, setCustomSellingUnit] = useState('');
  const [hideSellingMethodFromCustomer, setHideSellingMethodFromCustomer] = useState(false);
  const [priceBasePreset, setPriceBasePreset] = useState<'1000' | '250' | '500' | '200' | '100' | 'custom'>('1000');
  const [customPriceBaseGrams, setCustomPriceBaseGrams] = useState('');
  const [sellingUnitCountInput, setSellingUnitCountInput] = useState('');
  const [sellingUnitCountLabel, setSellingUnitCountLabel] = useState('');
  const [savedLabelFeedback, setSavedLabelFeedback] = useState<string | null>(null);
  const [unit, setUnit] = useState('');
  const [weight, setWeight] = useState('');
  const [origin, setOrigin] = useState('');
  const [description, setDescription] = useState('');
  const [offerStartDate, setOfferStartDate] = useState('');
  const [offerEndDate, setOfferEndDate] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [showUrlField, setShowUrlField] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [isSpecialOffer, setIsSpecialOffer] = useState(false);
  const [isNew, setIsNew] = useState(true);
  const [isBranchSpecific, setIsBranchSpecific] = useState(false);
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [newBranchInput, setNewBranchInput] = useState('');
  const [brand, setBrand] = useState('');
  const [aliases, setAliases] = useState<string[]>([]);
  const [aliasInput, setAliasInput] = useState('');
  const [relatedProductIds, setRelatedProductIds] = useState<string[]>([]);
  const [relatedSearch, setRelatedSearch] = useState('');
  const [hideFromSearch, setHideFromSearch] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setShowUrlField(false);
    if (editingProduct) {
      setName(editingProduct.name);
      setPrice(String(editingProduct.price));
      setOldPrice(editingProduct.oldPrice ? String(editingProduct.oldPrice) : '');
      setCategoryId(editingProduct.categoryId || categories[0]?.id || '');
      setSellingMethod(
        isValidSellingMethod(editingProduct.sellingMethod) ? editingProduct.sellingMethod : ''
      );
      setCustomSellingUnit(editingProduct.customSellingUnit || '');
      setHideSellingMethodFromCustomer(Boolean(editingProduct.hideSellingMethodFromCustomer));
      const baseGrams = normalizePriceBaseGrams(editingProduct.priceBaseGrams);
      if (baseGrams === undefined) {
        setPriceBasePreset('1000');
        setCustomPriceBaseGrams('');
      } else if (baseGrams === 250 || baseGrams === 500 || baseGrams === 200 || baseGrams === 100) {
        setPriceBasePreset(String(baseGrams) as '250' | '500' | '200' | '100');
        setCustomPriceBaseGrams('');
      } else {
        setPriceBasePreset('custom');
        setCustomPriceBaseGrams(String(baseGrams));
      }
      const resolvedCount = getEffectiveSellingUnitCount(editingProduct);
      setSellingUnitCountInput(resolvedCount ? String(resolvedCount) : '');
      setSellingUnitCountLabel(editingProduct.sellingUnitCountLabel || '');
      setSavedLabelFeedback(null);
      setUnit(editingProduct.unit || '');
      setWeight(editingProduct.weight || '');
      setOrigin(editingProduct.origin || '');
      setDescription(editingProduct.description || '');
      setOfferStartDate(toDateTimeLocalInputValue(editingProduct.offerStartDate, 'start'));
      setOfferEndDate(toDateTimeLocalInputValue(editingProduct.offerEndDate, 'end'));
      setImageUrl(editingProduct.imageUrl || '');
      setIsActive(editingProduct.isActive);
      setIsSpecialOffer(editingProduct.isSpecialOffer);
      setIsNew(editingProduct.isNew);
      const initialBranches = normalizeBranchList(editingProduct.availableBranches, 10);
      setIsBranchSpecific(initialBranches.length > 0);
      setSelectedBranches(initialBranches);
      setNewBranchInput('');
      setBrand(editingProduct.brand || '');
      setAliases(editingProduct.aliases ? [...editingProduct.aliases] : []);
      setAliasInput('');
      setRelatedProductIds(editingProduct.relatedProductIds ? [...editingProduct.relatedProductIds] : []);
      setRelatedSearch('');
      setHideFromSearch(Boolean(editingProduct.hideFromSearch));
    } else {
      setName('');
      setPrice('');
      setOldPrice('');
      setCategoryId(categories[0]?.id || '');
      setSellingMethod('');
      setCustomSellingUnit('');
      setHideSellingMethodFromCustomer(false);
      setPriceBasePreset('1000');
      setCustomPriceBaseGrams('');
      setSellingUnitCountInput('');
      setSellingUnitCountLabel('');
      setSavedLabelFeedback(null);
      setUnit('');
      setWeight('');
      setOrigin('');
      setDescription('');
      setOfferStartDate('');
      setOfferEndDate('');
      setImageUrl('');
      setIsActive(true);
      setIsSpecialOffer(false);
      setIsNew(true);
      setIsBranchSpecific(false);
      setSelectedBranches([]);
      setNewBranchInput('');
      setBrand('');
      setAliases([]);
      setAliasInput('');
      setRelatedProductIds([]);
      setRelatedSearch('');
      setHideFromSearch(false);
    }
    setImageError(null);
  }, [isOpen, editingProduct, categories]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [isOpen, onClose]);

  const relatedCandidates = useMemo(() => {
    const q = relatedSearch.trim().toLowerCase();
    return allProducts
      .filter((p) => p.id !== editingProduct?.id && !relatedProductIds.includes(p.id))
      .filter((p) => (!q ? false : p.name.toLowerCase().includes(q) || (p.brand || '').toLowerCase().includes(q)))
      .slice(0, 6);
  }, [allProducts, editingProduct?.id, relatedProductIds, relatedSearch]);

  if (!isOpen) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageError(null);
    setError(null);
    setUploading(true);
    try {
      const compressed = await compressImageFile(file);
      const compressedMime = extractDataUrlMime(compressed);
      await verifyAdminMediaUploadAPI({
        dataUrl: compressed,
        fileName: file.name,
        mimeType: compressedMime,
        enforceCatalogLimit: true,
      });
      setImageUrl(compressed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تحميل الصورة المختارة.';
      setImageError(msg);
      setError(msg);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const numericPrice = price.trim() ? Number(price) : 0;
    const numericOldPrice = oldPrice.trim() ? Number(oldPrice) : undefined;
    const isEditingPending = Boolean(editingProduct?.needsDetails);

    if (!imageUrl.trim() && !editingProduct?.fallbackKind) {
      setError('صورة المنتج إلزامية. يرجى اختيار صورة من معرض الهاتف أو إدخال رابط صورة.');
      return;
    }
    if (!trimmedName) {
      setError('اسم المنتج إلزامي.');
      return;
    }
    if (Number.isNaN(numericPrice) || numericPrice < 0 || (!isEditingPending && numericPrice <= 0)) {
      setError('يرجى إدخال سعر صحيح أكبر من صفر.');
      return;
    }
    if (!sellingMethod || !isValidSellingMethod(sellingMethod)) {
      setError('طريقة بيع المنتج إلزامية. يرجى اختيار الطريقة الصحيحة (مثلاً: بالكيس، بالعبوة، أو بالكيلوغرام).');
      return;
    }
    if (sellingMethod === 'other' && !customSellingUnit.trim()) {
      setError('يرجى كتابة اسم الوحدة المخصصة عند اختيار «وحدة أخرى».');
      return;
    }

    let resolvedPriceBaseGrams: number | undefined;
    if (sellingMethod === 'kg' && priceBasePreset !== '1000') {
      if (priceBasePreset === 'custom') {
        const parsedGrams = Number(customPriceBaseGrams.trim());
        const normalized = normalizePriceBaseGrams(parsedGrams);
        if (!Number.isInteger(parsedGrams) || normalized === undefined) {
          setError('يرجى إدخال وزن العرض بالغرام كعدد صحيح بين 1 و999 غرام (مثلاً: 250).');
          return;
        }
        resolvedPriceBaseGrams = normalized;
      } else {
        resolvedPriceBaseGrams = Number(priceBasePreset);
      }
    }

    let resolvedSellingUnitCount: number | undefined;
    let resolvedSellingUnitCountLabel: string | undefined;
    let shouldClearLegacyCountUnit = false;
    if (isBundleCountApplicable(sellingMethod)) {
      resolvedSellingUnitCountLabel = normalizeSellingUnitCountLabel(sellingUnitCountLabel);
      const cleanedCountStr = normalizeDigitsString(sellingUnitCountInput);
      if (cleanedCountStr) {
        if (!/^\d+$/.test(cleanedCountStr)) {
          setError('يرجى إدخال العدد في العرض كعدد صحيح (مثلاً: 4).');
          return;
        }
        const parsedCount = Number.parseInt(cleanedCountStr, 10);
        if (parsedCount < 1 || parsedCount > 999) {
          setError('العدد في العرض يجب أن يكون بين 1 و999.');
          return;
        }
        if (parsedCount >= 2) {
          resolvedSellingUnitCount = parsedCount;
        } else {
          shouldClearLegacyCountUnit = /^عدد\s*[0-9٠-٩]+$/.test(unit.trim());
        }
      } else {
        shouldClearLegacyCountUnit = /^عدد\s*[0-9٠-٩]+$/.test(unit.trim());
      }
    }

    if (
      numericOldPrice !== undefined &&
      (Number.isNaN(numericOldPrice) || numericOldPrice <= 0)
    ) {
      setError('السعر قبل العرض غير صحيح.');
      return;
    }
    const normalizedOfferStart = offerStartDate.trim()
      ? toDateTimeLocalInputValue(offerStartDate, 'start')
      : '';
    const normalizedOfferEnd = offerEndDate.trim()
      ? toDateTimeLocalInputValue(offerEndDate, 'end')
      : '';
    if (offerStartDate.trim() && !normalizedOfferStart) {
      setError('صيغة وقت بداية العرض غير صالحة.');
      return;
    }
    if (offerEndDate.trim() && !normalizedOfferEnd) {
      setError('صيغة وقت انتهاء العرض غير صالحة.');
      return;
    }
    const startMs = normalizedOfferStart
      ? parseOfferDateTimeMs(resolveProductOfferBoundary(normalizedOfferStart, 'start'))
      : null;
    const endMs = normalizedOfferEnd
      ? parseOfferDateTimeMs(resolveProductOfferBoundary(normalizedOfferEnd, 'end'))
      : null;
    if (startMs !== null && endMs !== null && endMs <= startMs) {
      setError('وقت انتهاء العرض يجب أن يكون بعد وقت البداية.');
      return;
    }

    const pendingTypedBranch = normalizeBranchName(newBranchInput);
    const resolvedBranches = isBranchSpecific
      ? normalizeBranchList(
          pendingTypedBranch ? [...selectedBranches, pendingTypedBranch] : selectedBranches,
          10
        )
      : [];

    if (isBranchSpecific && resolvedBranches.length === 0) {
      setError('يرجى اختيار أو كتابة اسم فرع واحد على الأقل، أو تغيير الخيار إلى «جميع الأفرع».');
      return;
    }

    const pendingAlias = aliasInput.trim();
    const resolvedAliases = Array.from(
      new Set(
        [...aliases, ...(pendingAlias ? pendingAlias.split(/[,،]+/) : [])]
          .map((s) => s.trim().slice(0, 100))
          .filter(Boolean)
      )
    ).slice(0, 20);

    const now = new Date().toISOString();
    const stillNeedsDetails = numericPrice <= 0 || !imageUrl.trim();
    const sanitizedLegacyUnit = shouldClearLegacyCountUnit ? undefined : unit.trim() || undefined;
    const product: Product = {
      id: editingProduct?.id ?? generateId('prod'),
      imageUrl: imageUrl.trim(),
      fallbackKind: editingProduct?.fallbackKind,
      name: trimmedName,
      price: numericPrice,
      oldPrice: numericOldPrice && numericOldPrice > numericPrice ? numericOldPrice : undefined,
      categoryId: categoryId || categories[0]?.id || '',
      sellingMethod,
      customSellingUnit:
        sellingMethod === 'other' ? customSellingUnit.trim().slice(0, 60) : undefined,
      hideSellingMethodFromCustomer: hideSellingMethodFromCustomer || undefined,
      priceBaseGrams: resolvedPriceBaseGrams,
      sellingUnitCount: resolvedSellingUnitCount,
      sellingUnitCountLabel: resolvedSellingUnitCountLabel,
      unit: sanitizedLegacyUnit,
      weight: weight.trim() || undefined,
      origin: origin.trim() || undefined,
      description: description.trim() || undefined,
      offerStartDate: normalizedOfferStart || undefined,
      offerEndDate: normalizedOfferEnd || undefined,
      availableBranches: resolvedBranches.length > 0 ? resolvedBranches : undefined,
      brand: brand.trim().slice(0, 100) || undefined,
      aliases: resolvedAliases.length > 0 ? resolvedAliases : undefined,
      relatedProductIds: relatedProductIds.length > 0 ? relatedProductIds.slice(0, 12) : undefined,
      hideFromSearch: hideFromSearch || undefined,
      isActive,
      isSpecialOffer,
      isNew,
      needsDetails: stillNeedsDetails,
      createdAt: editingProduct?.createdAt ?? now,
      updatedAt: now,
    };

    onSave(product);
  };

  const availableBranchChoices = normalizeBranchList(
    [...knownBranches, ...selectedBranches],
    20
  );

  const normalizedSavedCountLabels = normalizeSavedCountLabels(savedCountLabels, 30);

  const handleSaveCurrentCountLabel = () => {
    const cleaned = normalizeSavedCountLabel(sellingUnitCountLabel);
    if (!cleaned) {
      setSavedLabelFeedback('اكتب الكلام المخصص أولاً ثم اضغط حفظ.');
      return;
    }
    setSellingUnitCountLabel(cleaned);
    onSaveCountLabel?.(cleaned);
    setSavedLabelFeedback(`تم حفظ «${cleaned}» لاستخدامه لاحقاً.`);
    window.setTimeout(() => {
      setSavedLabelFeedback((prev) =>
        prev === `تم حفظ «${cleaned}» لاستخدامه لاحقاً.` ? null : prev
      );
    }, 2500);
  };

  const handleAddAliases = () => {
    const parts = aliasInput
      .split(/[,،]+/)
      .map((s) => s.trim().slice(0, 100))
      .filter(Boolean);
    if (parts.length === 0) return;
    setAliases((prev) => Array.from(new Set([...prev, ...parts])).slice(0, 20));
    setAliasInput('');
  };

  const handleAddCustomBranch = () => {
    const cleaned = normalizeBranchName(newBranchInput);
    if (!cleaned) return;
    setSelectedBranches((prev) => normalizeBranchList([...prev, cleaned], 10));
    setNewBranchInput('');
    setError(null);
  };

  const toggleBranchSelection = (branch: string) => {
    setSelectedBranches((prev) =>
      prev.includes(branch)
        ? prev.filter((b) => b !== branch)
        : normalizeBranchList([...prev, branch], 10)
    );
    setError(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-form-title"
    >
      <div
        className="flex max-h-[94vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#E6DDD5] px-5 py-4 sm:px-6">
          <h2 id="product-form-title" className="font-display text-lg font-bold text-[#1E0303]">
            {editingProduct ? 'تعديل المنتج' : 'إضافة منتج جديد'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#523E3A] hover:bg-[#F3ECE6] hover:text-[#1E0303] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form id="product-editor-form" onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* Mandatory Image Upload */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#1E0303]">
              صورة المنتج <span className="text-[#B80000]">*</span>
            </label>
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              <div className="relative h-36 w-full sm:w-48 shrink-0 overflow-hidden rounded-xl border border-[#E6DDD5] bg-[#FAF6F2]">
                {imageUrl || editingProduct?.fallbackKind ? (
                  <ProductImage
                    src={imageUrl}
                    alt="معاينة صورة المنتج"
                    fallbackKind={editingProduct?.fallbackKind}
                    className="h-full w-full"
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-1.5 text-[#7D6660]">
                    <ImagePlus className="h-7 w-7 stroke-[1.5]" />
                    <span className="text-[11px]">لم تُختر صورة بعد</span>
                  </div>
                )}
              </div>

              <div className="flex flex-1 flex-col gap-2.5 w-full">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="flex items-center justify-center gap-2 rounded-lg bg-[#1E0303] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#5B0202] disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="h-4 w-4" />
                  <span>
                    {uploading
                      ? 'جارٍ ضغط وتحميل الصورة...'
                      : imageUrl
                        ? 'تغيير الصورة من معرض الهاتف'
                        : 'اختيار صورة من معرض الهاتف'}
                  </span>
                </button>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowUrlField((v) => !v)}
                    className="flex items-center gap-1.5 text-xs font-medium text-[#523E3A] hover:text-[#1E0303] cursor-pointer"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    <span>{showUrlField ? 'إخفاء رابط الصورة' : 'أو أدخل رابط صورة'}</span>
                  </button>
                  {imageUrl && (
                    <button
                      type="button"
                      onClick={() => setImageUrl('')}
                      className="flex items-center gap-1 text-xs font-medium text-[#B80000] hover:text-[#7A0404] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>إزالة الصورة</span>
                    </button>
                  )}
                </div>

                {showUrlField && (
                  <input
                    type="url"
                    dir="ltr"
                    value={imageUrl.startsWith('data:') ? '' : imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                  />
                )}
                <p className="text-[11px] text-[#7D6660]">
                  تُضغط الصور المرفوعة تلقائياً للحفاظ على سرعة الموقع وجودة العرض.
                </p>
                {imageError && (
                  <p className="rounded-lg border border-[#B80000]/25 bg-[#FDF0F0] px-3 py-2 text-xs font-semibold text-[#7A0404]">
                    {imageError}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Name (Mandatory) */}
          <div className="space-y-1.5">
            <label htmlFor="prod-name" className="block text-xs font-bold text-[#1E0303]">
              اسم المنتج <span className="text-[#B80000]">*</span>
            </label>
            <input
              id="prod-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: أرز بسمتي هندي فاخر 5 كجم"
              className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none focus:ring-2 focus:ring-[#B80000]/15"
            />
          </div>

          {/* Price + Old Price + Category */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="prod-price" className="block text-xs font-bold text-[#1E0303]">
                السعر ({currency}) <span className="text-[#B80000]">*</span>
              </label>
              <input
                id="prod-price"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm font-bold text-[#B80000] tabular-nums focus:border-[#B80000] focus:outline-none focus:ring-2 focus:ring-[#B80000]/15"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-old-price" className="block text-xs font-medium text-[#523E3A]">
                السعر قبل العرض (اختياري)
              </label>
              <input
                id="prod-old-price"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={oldPrice}
                onChange={(e) => setOldPrice(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] tabular-nums focus:border-[#B80000] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-category" className="block text-xs font-bold text-[#1E0303]">
                القسم
              </label>
              <select
                id="prod-category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-lg border border-[#E6DDD5] bg-white px-3 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Mandatory Selling Method (completely independent from fixed package weight) */}
          <div className="space-y-3 rounded-xl border-2 border-[#B80000]/25 bg-[#FCF5F4] p-4">
            <div className="space-y-1">
              <label htmlFor="prod-selling-method" className="block text-xs font-extrabold text-[#1E0303]">
                طريقة بيع المنتج (إلزامي) <span className="text-[#B80000]">*</span>
              </label>
              <p className="text-[11px] leading-5 text-[#523E3A]">
                حدد الطريقة التي يشتري بها الزبون المنتج فعلياً، مستقلة تماماً عن وزن العبوة.
                مثال: كيس أرز 3.5 كغم يُباع <strong>«بالكيس»</strong> وليس بالكيلوغرام، بينما اللحمة أو التفاح تُباع <strong>«بالكيلوغرام»</strong>.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <select
                  id="prod-selling-method"
                  required
                  value={sellingMethod}
                  onChange={(e) => {
                    const val = e.target.value as SellingMethod | '';
                    setSellingMethod(val);
                    setError(null);
                  }}
                  className="w-full rounded-lg border border-[#E6DDD5] bg-white px-3 py-2.5 text-sm font-bold text-[#1E0303] focus:border-[#B80000] focus:outline-none focus:ring-2 focus:ring-[#B80000]/15"
                >
                  <option value="">— اختر طريقة بيع المنتج —</option>
                  {SELLING_METHOD_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.optionLabel}
                    </option>
                  ))}
                </select>
              </div>

              {sellingMethod === 'other' && (
                <div className="space-y-1">
                  <input
                    id="prod-custom-selling-unit"
                    type="text"
                    required
                    value={customSellingUnit}
                    onChange={(e) => setCustomSellingUnit(e.target.value)}
                    placeholder="اكتب اسم الوحدة (مثال: ربطة، دزينة، صينية)"
                    maxLength={60}
                    className="w-full rounded-lg border border-[#B80000]/40 bg-white px-3 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                  />
                </div>
              )}
            </div>

            {sellingMethod === 'kg' && (
              <div className="space-y-2 rounded-lg border border-[#E6DDD5] bg-white p-3">
                <label htmlFor="prod-price-base-grams" className="block text-xs font-bold text-[#1E0303]">
                  الوزن الذي ينطبق عليه السعر المعروض
                </label>
                <p className="text-[11px] leading-5 text-[#523E3A]">
                  إذا كان العرض على صنف يباع بالكيلو لكن السعر المعروض يخص 250 غرام مثلاً (مثل الكاندي بـ 1.25 / 250 غرام)، اختر وزن العرض ليُحسب سعر الكيلو (5.00) تلقائياً في السلة وتبدأ الكمية من 250 غرام.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <select
                    id="prod-price-base-grams"
                    value={priceBasePreset}
                    onChange={(e) => {
                      setPriceBasePreset(
                        e.target.value as '1000' | '250' | '500' | '200' | '100' | 'custom'
                      );
                      setError(null);
                    }}
                    className="w-full rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3 py-2 text-xs font-bold text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                  >
                    <option value="1000">1 كغم كامل (السعر المعروض للكيلو)</option>
                    <option value="250">250 غرام (ربع كيلو)</option>
                    <option value="500">500 غرام (نصف كيلو)</option>
                    <option value="200">200 غرام</option>
                    <option value="100">100 غرام</option>
                    <option value="custom">وزن آخر بالغرام (أقل من كيلو)</option>
                  </select>

                  {priceBasePreset === 'custom' && (
                    <input
                      type="number"
                      min="1"
                      max="999"
                      step="1"
                      value={customPriceBaseGrams}
                      onChange={(e) => {
                        setCustomPriceBaseGrams(e.target.value);
                        setError(null);
                      }}
                      placeholder="اكتب الوزن بالغرام (مثال: 250)"
                      className="w-full rounded-lg border border-[#B80000]/40 bg-white px-3 py-2 text-xs text-[#1E0303] tabular-nums focus:border-[#B80000] focus:outline-none"
                    />
                  )}
                </div>
                {priceBasePreset !== '1000' && (() => {
                  const grams =
                    priceBasePreset === 'custom'
                      ? normalizePriceBaseGrams(Number(customPriceBaseGrams.trim()))
                      : Number(priceBasePreset);
                  const numericListed = Number(price);
                  if (!grams) return null;
                  const kiloPrice =
                    Number.isFinite(numericListed) && numericListed > 0
                      ? getEffectiveUnitPrice(numericListed, 'kg', grams)
                      : 0;
                  const startKg = Math.round((grams / 1000) * 1000) / 1000;
                  return (
                    <p className="rounded-md bg-[#F2F7FC] px-2.5 py-1.5 text-[11px] font-bold text-[#0369A1] tabular-nums">
                      تبدأ الكمية من {startKg} كغم ({grams} غرام)
                      {kiloPrice > 0
                        ? ` · سعر الكيلو في السلة: ${kiloPrice.toFixed(2)} ${currency}`
                        : ''}
                    </p>
                  );
                })()}
              </div>
            )}

            {sellingMethod && isValidSellingMethod(sellingMethod) && isBundleCountApplicable(sellingMethod) && (
              <div className="space-y-2.5 rounded-lg border border-[#E6DDD5] bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="prod-selling-unit-count" className="block text-xs font-bold text-[#1E0303]">
                    العدد والكلام المصاحب في العرض (إذا كان السعر لأكثر من {getSellingUnitLabel(sellingMethod, customSellingUnit)} واحد)
                  </label>
                  {((sellingUnitCountInput.trim() && sellingUnitCountInput.trim() !== '1') ||
                    sellingUnitCountLabel.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSellingUnitCountInput('');
                        setSellingUnitCountLabel('');
                        setSavedLabelFeedback(null);
                        setError(null);
                      }}
                      className="text-[11px] font-bold text-[#B80000] hover:underline cursor-pointer"
                    >
                      إعادة لوحدة واحدة (1)
                    </button>
                  )}
                </div>
                <p className="text-[11px] leading-5 text-[#523E3A]">
                  مثال: إذا كانت الشعيرية الباكستانية بـ 1 دينار وتشمل 4 أكياس، اختر «بالكيس» واكتب العدد <strong>4</strong> ليظهر بجانب الكمية: <strong>«كيس · عدد 4»</strong>. ويمكنك أيضاً كتابة كلام مخصص مع العدد (مثل: <strong>أكياس بدينار</strong>) وحفظه للاستخدام لاحقاً.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    id="prod-selling-unit-count"
                    type="number"
                    min="1"
                    max="999"
                    step="1"
                    inputMode="numeric"
                    value={sellingUnitCountInput}
                    onChange={(e) => {
                      setSellingUnitCountInput(e.target.value);
                      setError(null);
                    }}
                    placeholder="1 (وحدة واحدة)"
                    className="w-36 rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3 py-2 text-xs font-bold text-[#1E0303] tabular-nums focus:border-[#B80000] focus:bg-white focus:outline-none"
                  />
                  {[2, 3, 4, 5, 6, 10, 12].map((presetCount) => {
                    const active = sellingUnitCountInput.trim() === String(presetCount);
                    return (
                      <button
                        key={presetCount}
                        type="button"
                        onClick={() => {
                          setSellingUnitCountInput(active ? '' : String(presetCount));
                          setError(null);
                        }}
                        className={`rounded-md border px-2.5 py-1.5 text-[11px] font-bold tabular-nums transition-colors cursor-pointer ${
                          active
                            ? 'border-[#1E0303] bg-[#1E0303] text-[#FDE047]'
                            : 'border-[#E6DDD5] bg-[#FAF6F2] text-[#523E3A] hover:border-[#B80000] hover:text-[#B80000]'
                        }`}
                      >
                        عدد {presetCount}
                      </button>
                    );
                  })}
                </div>

                {/* Custom wording paired with count + Save for later reuse */}
                <div className="space-y-2 border-t border-[#F3ECE6] pt-2.5">
                  <label htmlFor="prod-selling-unit-count-label" className="block text-[11px] font-bold text-[#1E0303]">
                    كلام مخصص مع العدد (اختياري — يُحفظ للاستخدام لاحقاً)
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      id="prod-selling-unit-count-label"
                      type="text"
                      maxLength={60}
                      value={sellingUnitCountLabel}
                      onChange={(e) => {
                        setSellingUnitCountLabel(e.target.value);
                        setSavedLabelFeedback(null);
                        setError(null);
                      }}
                      placeholder="مثال: أكياس بدينار / حبات بالعرض / شدة كاملة"
                      className="min-w-0 flex-1 rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3 py-2 text-xs text-[#1E0303] focus:border-[#B80000] focus:bg-white focus:outline-none"
                    />
                    {onSaveCountLabel && (
                      <button
                        type="button"
                        onClick={handleSaveCurrentCountLabel}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1E0303] px-3 py-2 text-xs font-bold text-white hover:bg-[#B80000] cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>حفظ الكلام لاحقاً</span>
                      </button>
                    )}
                    {sellingUnitCountLabel && (
                      <button
                        type="button"
                        onClick={() => {
                          setSellingUnitCountLabel('');
                          setSavedLabelFeedback(null);
                        }}
                        aria-label="مسح الكلام المخصص"
                        className="inline-flex shrink-0 items-center justify-center rounded-lg border border-[#E6DDD5] bg-white px-2.5 py-2 text-xs font-semibold text-[#7D6660] hover:text-[#B80000] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {savedLabelFeedback && (
                    <p className="text-[11px] font-bold text-[#2F6112]">{savedLabelFeedback}</p>
                  )}

                  {normalizedSavedCountLabels.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[11px] font-semibold text-[#7D6660]">
                        عبارات محفوظة سابقاً (اضغط للاختيار فوراً):
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {normalizedSavedCountLabels.map((savedLabel) => {
                          const isSelected = sellingUnitCountLabel.trim() === savedLabel;
                          return (
                            <span
                              key={savedLabel}
                              className={`inline-flex items-center gap-1 rounded-md border text-[11px] font-bold transition-colors ${
                                isSelected
                                  ? 'border-[#1E0303] bg-[#1E0303] text-[#FDE047]'
                                  : 'border-[#E6DDD5] bg-[#FAF6F2] text-[#1E0303]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setSellingUnitCountLabel(isSelected ? '' : savedLabel)
                                }
                                className="px-2.5 py-1 cursor-pointer"
                              >
                                {savedLabel}
                              </button>
                              {onRemoveSavedCountLabel && (
                                <button
                                  type="button"
                                  onClick={() => onRemoveSavedCountLabel(savedLabel)}
                                  aria-label={`حذف العبارة المحفوظة ${savedLabel}`}
                                  title="حذف من العبارات المحفوظة"
                                  className={`pl-1.5 pr-1 py-1 cursor-pointer ${
                                    isSelected
                                      ? 'text-[#FDE047]/80 hover:text-white'
                                      : 'text-[#7D6660] hover:text-[#B80000]'
                                  }`}
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {(() => {
                  const previewCount = normalizeSellingUnitCount(sellingUnitCountInput);
                  const previewLabel = normalizeSellingUnitCountLabel(sellingUnitCountLabel);
                  const previewCountPhrase = formatCountPhrase(previewCount, previewLabel);
                  if (!previewCountPhrase) return null;
                  const previewDisplay = formatSellingUnitWithCount(
                    sellingMethod,
                    customSellingUnit,
                    previewCount,
                    hideSellingMethodFromCustomer,
                    previewLabel
                  );
                  return (
                    <p className="rounded-md bg-[#F1F8EF] px-2.5 py-1.5 text-[11px] font-bold text-[#2F6112] tabular-nums">
                      سيظهر للزبون: {previewDisplay || previewCountPhrase}
                      {previewCount && !previewLabel
                        ? ` (السعر يشمل ${formatQuantityWithSellingUnit(previewCount, sellingMethod, customSellingUnit)})`
                        : ''}
                    </p>
                  );
                })()}
              </div>
            )}

            <label className="flex items-start gap-2.5 rounded-lg border border-[#E6DDD5] bg-white px-3 py-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hideSellingMethodFromCustomer}
                onChange={(e) => setHideSellingMethodFromCustomer(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#B80000]"
              />
              <span className="text-xs leading-5">
                <strong className="block text-[#1E0303]">
                  عدم إظهار طريقة البيع للزبون
                </strong>
                <span className="text-[11px] text-[#523E3A]">
                  تبقى طريقة البيع محفوظة لضبط الكمية والحساب في السلة فقط، دون عرضها للزبون.
                </span>
              </span>
            </label>

            {sellingMethod && isValidSellingMethod(sellingMethod) && (() => {
              const grams =
                sellingMethod === 'kg' && priceBasePreset !== '1000'
                  ? priceBasePreset === 'custom'
                    ? normalizePriceBaseGrams(Number(customPriceBaseGrams.trim()))
                    : Number(priceBasePreset)
                  : undefined;
              const bundleCount = isBundleCountApplicable(sellingMethod)
                ? normalizeSellingUnitCount(sellingUnitCountInput)
                : undefined;
              const bundleLabel = isBundleCountApplicable(sellingMethod)
                ? normalizeSellingUnitCountLabel(sellingUnitCountLabel)
                : undefined;
              const bundlePhrase = formatCountPhrase(bundleCount, bundleLabel);
              const meta = getSellingMethodMeta(sellingMethod);
              const unitLabel = getSellingUnitLabel(sellingMethod, customSellingUnit);
              const byLabel = getSellingMethodDisplayLabel(sellingMethod, customSellingUnit);
              return (
                <div className="rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-[11px] font-semibold text-[#1E0303]">
                  {meta.allowsDecimals ? (
                    <span className="text-[#0369A1]">
                      {grams
                        ? `سيبدأ الزبون من ${Math.round((grams / 1000) * 1000) / 1000} كغم (${grams} غرام) مع إمكانية الزيادة بالكيلو وحساب السعر تلقائياً.`
                        : `سيتمكن الزبون من اختيار أوزان/كميات عشرية ${byLabel} مثل: 0.5، 1، 1.25، 1.5 ${unitLabel} ويُحسب السعر تلقائياً.`}
                    </span>
                  ) : meta.value === 'gram' ? (
                    <span className="text-[#0369A1]">
                      سيتمكن الزبون من اختيار الوزن بالغرام بأعداد صحيحة مثل: 250، 500، 750 غرام.
                    </span>
                  ) : (
                    <span className="text-[#2F6112]">
                      {bundlePhrase
                        ? `يباع هذا العرض ${byLabel} (${bundlePhrase}) بالسعر المعروض — ويُطلب بأعداد صحيحة فقط.`
                        : `البيع ${byLabel} بأعداد صحيحة فقط (1، 2، 3 ${unitLabel}) — يُمنع إدخال كسور مثل 0.5 أو 1.25.`}
                    </span>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Separate Fixed Package Weight/Volume + Origin + Optional extra display label */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="prod-weight" className="block text-xs font-bold text-[#1E0303]">
                وزن أو حجم العبوة (اختياري)
              </label>
              <input
                id="prod-weight"
                type="text"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                placeholder="مثال: 3.5 كغم / 1 لتر / 500 غرام"
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              />
              <p className="text-[10px] text-[#7D6660]">
                يظهر للزبون كمعلومة ثابتة عن العبوة ولا يتحكم بكمية السلة.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-unit" className="block text-xs font-medium text-[#523E3A]">
                وصف عرض إضافي (اختياري)
              </label>
              <input
                id="prod-unit"
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="مثال: عدد 3 / 16 قطعة"
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              />
              <p className="text-[10px] text-[#7D6660]">
                نص توضيحي للبطاقة فقط، مستقل عن طريقة البيع.
              </p>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-origin" className="block text-xs font-medium text-[#523E3A]">
                بلد المنشأ (اختياري)
              </label>
              <input
                id="prod-origin"
                type="text"
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
                placeholder="مثال: محلي طازج / الأردن"
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              />
            </div>
          </div>

          {/* Quick Label Suggestions */}
          <div className="flex flex-wrap items-center gap-1.5 -mt-2">
            <span className="text-[11px] text-[#7D6660] ml-1">نصوص سريعة للوصف الإضافي:</span>
            {UNIT_SUGGESTIONS.map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => setUnit(unit === u ? '' : u)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  unit === u
                    ? 'bg-[#1E0303] text-white'
                    : 'bg-[#F3ECE6] text-[#523E3A] hover:bg-[#E6DDD5]'
                }`}
              >
                {u}
              </button>
            ))}
          </div>

          {/* Optional Per-Product Offer Timer (Start & End DateTime) */}
          <div className="space-y-3 rounded-xl border border-[#B80000]/25 bg-[#FAF6F2] p-4">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#B80000] shrink-0" />
              <label className="text-xs font-extrabold text-[#1E0303]">
                مؤقت ومدة عرض الصنف نفسه (اختياري — بتوقيت الأردن)
              </label>
            </div>
            <p className="text-[11px] leading-5 text-[#523E3A]">
              حدّد تاريخ ووقت بداية ونهاية العرض لهذا الصنف ليظهر له مؤقت تنازلي (أيام، ساعات، دقائق، ثواني) خاص به، ويُخفى الصنف تلقائياً عن الزبائن فور انتهاء وقته.
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="prod-start" className="block text-xs font-bold text-[#1E0303]">
                  بداية العرض (من)
                </label>
                <input
                  id="prod-start"
                  type="datetime-local"
                  dir="ltr"
                  value={offerStartDate}
                  onChange={(e) => {
                    setOfferStartDate(e.target.value);
                    setError(null);
                  }}
                  className="w-full rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs sm:text-sm text-[#1E0303] tabular-nums focus:border-[#B80000] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="prod-end" className="block text-xs font-bold text-[#1E0303]">
                  انتهاء العرض (إلى)
                </label>
                <input
                  id="prod-end"
                  type="datetime-local"
                  dir="ltr"
                  value={offerEndDate}
                  onChange={(e) => {
                    setOfferEndDate(e.target.value);
                    setError(null);
                  }}
                  className="w-full rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs sm:text-sm text-[#1E0303] tabular-nums focus:border-[#B80000] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const base = offerEndDate || offerStartDate;
                  setOfferEndDate(shiftOfferDateTimeByHours(base, 24));
                  setError(null);
                }}
                className="rounded-lg border border-[#E6DDD5] bg-white px-3 py-1.5 text-[11px] font-bold text-[#1E0303] hover:bg-[#E6DDD5] cursor-pointer"
              >
                +24 ساعة للنهاية
              </button>
              <button
                type="button"
                onClick={() => {
                  setOfferEndDate(getJordanEndOfDay(offerEndDate || offerStartDate));
                  setError(null);
                }}
                className="rounded-lg border border-[#E6DDD5] bg-white px-3 py-1.5 text-[11px] font-bold text-[#1E0303] hover:bg-[#E6DDD5] cursor-pointer"
              >
                نهاية اليوم (11:59 م)
              </button>
              {(offerStartDate || offerEndDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setOfferStartDate('');
                    setOfferEndDate('');
                    setError(null);
                  }}
                  className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-[#7D6660] hover:text-[#B80000] cursor-pointer"
                >
                  مسح أوقات هذا الصنف
                </button>
              )}
            </div>

            <ProductOfferCountdown
              offerStartDate={offerStartDate}
              offerEndDate={offerEndDate}
              variant="form-preview"
            />
          </div>

          {/* Long Description */}
          <div className="space-y-1.5">
            <label htmlFor="prod-desc" className="block text-xs font-medium text-[#523E3A]">
              التفاصيل والوصف الكامل (اختياري — يدعم النصوص الطويلة)
            </label>
            <textarea
              id="prod-desc"
              rows={5}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="اكتب وصفاً تفصيلياً للمنتج أو شروط العرض أو المكونات وطريقة الاستخدام..."
              className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm leading-6 text-[#1E0303] focus:border-[#B80000] focus:outline-none focus:ring-2 focus:ring-[#B80000]/15 resize-y"
            />
          </div>

          {/* Branch Availability */}
          <div className="space-y-3 rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] p-4">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#B80000] shrink-0" />
              <label className="text-xs font-bold text-[#1E0303]">
                توفر العرض في الفروع
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsBranchSpecific(false);
                  setError(null);
                }}
                className={`rounded-lg border px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                  !isBranchSpecific
                    ? 'border-[#1E0303] bg-[#1E0303] text-white'
                    : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#1E0303]/40'
                }`}
              >
                متوفر في جميع الأفرع
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsBranchSpecific(true);
                  setError(null);
                }}
                className={`rounded-lg border px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                  isBranchSpecific
                    ? 'border-amber-600 bg-amber-600 text-white'
                    : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-amber-500/60'
                }`}
              >
                في فرع معين فقط
              </button>
            </div>

            {isBranchSpecific && (
              <div className="space-y-3 pt-1">
                {availableBranchChoices.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium text-[#523E3A]">
                      اختر الفرع أو الأفرع التي يتوفر بها هذا العرض فقط:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {availableBranchChoices.map((branch) => {
                        const checked = selectedBranches.includes(branch);
                        return (
                          <button
                            key={branch}
                            type="button"
                            onClick={() => toggleBranchSelection(branch)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                              checked
                                ? 'border-amber-700 bg-amber-100 text-amber-900'
                                : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-amber-400'
                            }`}
                          >
                            <MapPin className="h-3 w-3 shrink-0" />
                            <span>{branch}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newBranchInput}
                    onChange={(e) => setNewBranchInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomBranch();
                      }
                    }}
                    placeholder="اكتب اسم الفرع (مثال: فرع إربد)..."
                    className="flex-1 rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs text-[#1E0303] focus:border-amber-600 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomBranch}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1E0303] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#B80000] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>إضافة</span>
                  </button>
                </div>

                {selectedBranches.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-amber-300/80 bg-amber-50 px-3 py-2">
                    <span className="text-[11px] font-bold text-amber-900">
                      العرض حصري في:
                    </span>
                    {selectedBranches.map((branch) => (
                      <span
                        key={branch}
                        className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-amber-900 border border-amber-300"
                      >
                        {branch}
                        <button
                          type="button"
                          onClick={() => toggleBranchSelection(branch)}
                          aria-label={`إزالة ${branch}`}
                          className="text-amber-700 hover:text-[#B80000] cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-800">
                    أضف اسم الفرع واضغط «إضافة» أو «حفظ التعديلات» مباشرة، وسيُحفظ تلقائياً لاستخدامه في أصناف أخرى.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Smart Search & Alternatives Settings */}
          <div className="space-y-3.5 rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] p-4">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#B80000] shrink-0" />
              <label className="text-xs font-bold text-[#1E0303]">
                إعدادات البحث الذكي والبدائل (اختياري)
              </label>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-brand" className="block text-xs font-medium text-[#523E3A]">
                العلامة التجارية
              </label>
              <input
                id="prod-brand"
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="مثال: المراعي / نيدو / تايد / بوك"
                className="w-full rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-aliases" className="block text-xs font-medium text-[#523E3A]">
                أسماء بديلة ومرادفات شعبية (لتحسين ظهور المنتج في البحث)
              </label>
              <div className="flex gap-2">
                <input
                  id="prod-aliases"
                  type="text"
                  value={aliasInput}
                  onChange={(e) => setAliasInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddAliases();
                    }
                  }}
                  placeholder="مثال: بندورة، طماطم، قوطة (افصل بفاصلة)"
                  className="flex-1 rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddAliases}
                  className="shrink-0 rounded-lg bg-[#1E0303] px-3 py-2 text-xs font-bold text-white hover:bg-[#B80000] cursor-pointer"
                >
                  إضافة
                </button>
              </div>
              {aliases.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {aliases.map((alias) => (
                    <span
                      key={alias}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E6DDD5] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#1E0303]"
                    >
                      {alias}
                      <button
                        type="button"
                        onClick={() => setAliases((prev) => prev.filter((a) => a !== alias))}
                        aria-label={`إزالة ${alias}`}
                        className="text-[#7D6660] hover:text-[#B80000] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {allProducts.length > 1 && (
              <div className="space-y-1.5">
                <label htmlFor="prod-related" className="block text-xs font-medium text-[#523E3A]">
                  ربط منتجات مشابهة أو بديلة (حد أقصى 12)
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7D6660]" />
                  <input
                    id="prod-related"
                    type="text"
                    value={relatedSearch}
                    onChange={(e) => setRelatedSearch(e.target.value)}
                    placeholder="ابحث بالاسم لإضافة منتج بديل أو مشابه..."
                    className="w-full rounded-lg border border-[#E6DDD5] bg-white py-2 pr-8 pl-3 text-xs text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                  />
                </div>
                {relatedCandidates.length > 0 && (
                  <div className="rounded-lg border border-[#E6DDD5] bg-white divide-y divide-[#F3ECE6] overflow-hidden">
                    {relatedCandidates.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => {
                          setRelatedProductIds((prev) =>
                            prev.length < 12 ? [...prev, cand.id] : prev
                          );
                          setRelatedSearch('');
                        }}
                        className="flex w-full items-center justify-between px-3 py-1.5 text-right text-xs hover:bg-[#FAF6F2] cursor-pointer"
                      >
                        <span className="truncate font-semibold text-[#1E0303]">{cand.name}</span>
                        <span className="shrink-0 text-[11px] font-bold text-[#4D8B1E]">+ ربط</span>
                      </button>
                    ))}
                  </div>
                )}
                {relatedProductIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {relatedProductIds.map((rid) => {
                      const prod = allProducts.find((p) => p.id === rid);
                      if (!prod) return null;
                      return (
                        <span
                          key={rid}
                          className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-900"
                        >
                          <span className="truncate max-w-[160px]">{prod.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setRelatedProductIds((prev) => prev.filter((id) => id !== rid))
                            }
                            aria-label={`فك ربط ${prod.name}`}
                            className="text-sky-700 hover:text-[#B80000] cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <label className="flex items-center gap-2 cursor-pointer select-none pt-1 text-xs">
              <input
                type="checkbox"
                checked={hideFromSearch}
                onChange={(e) => setHideFromSearch(e.target.checked)}
                className="h-4 w-4 accent-[#B80000]"
              />
              <span className="font-semibold text-[#523E3A]">
                إخفاء هذا المنتج مؤقتاً من نتائج البحث والاقتراحات
              </span>
            </label>
          </div>

          {/* Toggles */}
          <div className="flex flex-wrap gap-5 border-t border-[#F3ECE6] pt-4 text-sm">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 accent-[#B80000]"
              />
              <span className="font-medium text-[#1E0303]">نشط ويظهر للزبائن</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isSpecialOffer}
                onChange={(e) => setIsSpecialOffer(e.target.checked)}
                className="h-4 w-4 accent-[#B80000]"
              />
              <span className="font-medium text-[#1E0303]">عرض خاص مميز</span>
            </label>

            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isNew}
                onChange={(e) => setIsNew(e.target.checked)}
                className="h-4 w-4 accent-[#B80000]"
              />
              <span className="font-medium text-[#1E0303]">منتج جديد</span>
            </label>
          </div>

          {error && (
            <p className="rounded-lg border border-[#B80000]/20 bg-[#B80000]/5 px-3.5 py-2.5 text-xs font-medium text-[#7A0404]">
              {error}
            </p>
          )}
        </form>

        {/* Footer Actions */}
        <div className="flex items-center gap-3 border-t border-[#E6DDD5] bg-[#FAF6F2] px-5 py-4 sm:px-6">
          <button
            type="submit"
            form="product-editor-form"
            className="flex-1 sm:flex-none rounded-lg bg-[#B80000] px-7 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#7A0404] cursor-pointer"
          >
            {editingProduct ? 'حفظ التعديلات' : 'حفظ ونشر المنتج'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#E6DDD5] bg-white px-5 py-2.5 text-sm font-semibold text-[#523E3A] hover:bg-[#F3ECE6] hover:text-[#1E0303] cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}
