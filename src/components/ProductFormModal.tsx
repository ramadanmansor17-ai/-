import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { X, Upload, ImagePlus, Trash2, Link2, MapPin, Plus } from 'lucide-react';
import type { Category, Product } from '../types';
import { UNIT_SUGGESTIONS } from '../data/seed';
import {
  compressImageFile,
  generateId,
  normalizeBranchList,
  normalizeBranchName,
} from '../utils/storage';
import { ProductImage } from './ProductImage';

interface ProductFormModalProps {
  isOpen: boolean;
  editingProduct: Product | null;
  categories: Category[];
  knownBranches?: string[];
  currency: string;
  onClose: () => void;
  onSave: (product: Product) => void;
}

export function ProductFormModal({
  isOpen,
  editingProduct,
  categories,
  knownBranches = [],
  currency,
  onClose,
  onSave,
}: ProductFormModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [oldPrice, setOldPrice] = useState('');
  const [categoryId, setCategoryId] = useState('');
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
  const [uploading, setUploading] = useState(false);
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
      setUnit(editingProduct.unit || '');
      setWeight(editingProduct.weight || '');
      setOrigin(editingProduct.origin || '');
      setDescription(editingProduct.description || '');
      setOfferStartDate(editingProduct.offerStartDate || '');
      setOfferEndDate(editingProduct.offerEndDate || '');
      setImageUrl(editingProduct.imageUrl || '');
      setIsActive(editingProduct.isActive);
      setIsSpecialOffer(editingProduct.isSpecialOffer);
      setIsNew(editingProduct.isNew);
      const initialBranches = normalizeBranchList(editingProduct.availableBranches, 10);
      setIsBranchSpecific(initialBranches.length > 0);
      setSelectedBranches(initialBranches);
      setNewBranchInput('');
    } else {
      setName('');
      setPrice('');
      setOldPrice('');
      setCategoryId(categories[0]?.id || '');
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
    }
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

  if (!isOpen) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const compressed = await compressImageFile(file);
      setImageUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الصورة المختارة.');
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
    if (
      numericOldPrice !== undefined &&
      (Number.isNaN(numericOldPrice) || numericOldPrice <= 0)
    ) {
      setError('السعر قبل العرض غير صحيح.');
      return;
    }
    if (offerStartDate && offerEndDate && offerEndDate < offerStartDate) {
      setError('تاريخ انتهاء العرض يجب أن يكون بعد تاريخ البداية أو مساوياً له.');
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

    const now = new Date().toISOString();
    const stillNeedsDetails = numericPrice <= 0 || !imageUrl.trim();
    const product: Product = {
      id: editingProduct?.id ?? generateId('prod'),
      imageUrl: imageUrl.trim(),
      fallbackKind: editingProduct?.fallbackKind,
      name: trimmedName,
      price: numericPrice,
      oldPrice: numericOldPrice && numericOldPrice > numericPrice ? numericOldPrice : undefined,
      categoryId: categoryId || categories[0]?.id || '',
      unit: unit.trim() || undefined,
      weight: weight.trim() || undefined,
      origin: origin.trim() || undefined,
      description: description.trim() || undefined,
      offerStartDate: offerStartDate || undefined,
      offerEndDate: offerEndDate || undefined,
      availableBranches: resolvedBranches.length > 0 ? resolvedBranches : undefined,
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
                  accept="image/*"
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

          {/* Optional Unit + Weight + Origin */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="prod-unit" className="block text-xs font-medium text-[#523E3A]">
                الوحدة (اختياري)
              </label>
              <input
                id="prod-unit"
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="كيلو / حبة / عبوة"
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="prod-weight" className="block text-xs font-medium text-[#523E3A]">
                الوزن أو الحجم (اختياري)
              </label>
              <input
                id="prod-weight"
                type="text"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                placeholder="مثال: 500 جم / 1 لتر"
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              />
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

          {/* Quick Unit Buttons */}
          <div className="flex flex-wrap items-center gap-1.5 -mt-2">
            <span className="text-[11px] text-[#7D6660] ml-1">اختيار سريع للوحدة:</span>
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

          {/* Optional Offer Dates */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="prod-start" className="block text-xs font-medium text-[#523E3A]">
                تاريخ بداية العرض (اختياري)
              </label>
              <input
                id="prod-start"
                type="date"
                value={offerStartDate}
                onChange={(e) => setOfferStartDate(e.target.value)}
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] tabular-nums focus:border-[#B80000] focus:outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="prod-end" className="block text-xs font-medium text-[#523E3A]">
                تاريخ انتهاء العرض (اختياري)
              </label>
              <input
                id="prod-end"
                type="date"
                value={offerEndDate}
                onChange={(e) => setOfferEndDate(e.target.value)}
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] tabular-nums focus:border-[#B80000] focus:outline-none"
              />
              <p className="text-[11px] text-[#7D6660]">
                يُخفى المنتج تلقائياً عن الزبائن فور انتهاء هذا التاريخ.
              </p>
            </div>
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
