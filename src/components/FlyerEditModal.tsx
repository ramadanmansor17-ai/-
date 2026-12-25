import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { X, Upload, Link2, RotateCcw, ImagePlus } from 'lucide-react';
import type { OfferFlyer } from '../types';
import { OFFER_FLYERS } from '../data/seed';
import { compressImageFile, extractDataUrlMime } from '../utils/storage';
import { verifyAdminMediaUploadAPI } from '../lib/adminSecurityClient';

interface FlyerEditModalProps {
  flyer: OfferFlyer | null;
  pageNumber: number | null;
  onClose: () => void;
  onSave: (updated: OfferFlyer) => void;
}

export function FlyerEditModal({
  flyer,
  pageNumber,
  onClose,
  onSave,
}: FlyerEditModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [imageUrl, setImageUrl] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [showUrlField, setShowUrlField] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!flyer) return;
    setImageUrl(flyer.imageUrl);
    setTitle(flyer.title);
    setSubtitle(flyer.subtitle);
    setShowUrlField(false);
    setError(null);
  }, [flyer]);

  useEffect(() => {
    if (!flyer) return;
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
  }, [flyer, onClose]);

  if (!flyer) return null;

  const originalFlyer = OFFER_FLYERS.find((f) => f.id === flyer.id) || null;
  const isModifiedFromOriginal =
    originalFlyer !== null &&
    (imageUrl !== originalFlyer.imageUrl ||
      title !== originalFlyer.title ||
      subtitle !== originalFlyer.subtitle);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const dataUrl = await compressImageFile(file, 1400, 0.88);
      const compressedMime = extractDataUrlMime(dataUrl);
      await verifyAdminMediaUploadAPI({
        dataUrl,
        fileName: file.name,
        mimeType: compressedMime,
        enforceCatalogLimit: true,
      });
      setImageUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الصورة المختارة.');
    } finally {
      setUploading(false);
    }
  };

  const handleRestoreOriginal = () => {
    if (!originalFlyer) return;
    setImageUrl(originalFlyer.imageUrl);
    setTitle(originalFlyer.title);
    setSubtitle(originalFlyer.subtitle);
    setError(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedUrl = imageUrl.trim();
    const trimmedTitle = title.trim();
    if (!trimmedUrl) {
      setError('يرجى اختيار صورة جديدة أو إدخال رابط صورة صالح.');
      return;
    }
    if (!trimmedTitle) {
      setError('يرجى إدخال عنوان الصفحة.');
      return;
    }
    onSave({
      ...flyer,
      imageUrl: trimmedUrl,
      title: trimmedTitle,
      subtitle: subtitle.trim(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E0303]/70 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="استبدال صورة صفحة المجلة"
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[#E6DDD5] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#F3ECE6] bg-[#FCF9F6] px-5 py-4">
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-extrabold text-[#1E0303] truncate">
              استبدال وتعديل صفحة المجلة {pageNumber ? `(#${pageNumber})` : ''}
            </h2>
            <p className="text-xs text-[#7D6660] mt-0.5">
              ارفع صورة جديدة من جهازك أو غيّر العنوان والوصف — يظهر التغيير فوراً للزبائن.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E6DDD5] bg-white text-[#523E3A] hover:bg-[#B80000] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[82vh] overflow-y-auto p-5 sm:p-6">
          <div className="grid gap-5 sm:grid-cols-[190px_1fr]">
            {/* Poster Preview */}
            <div className="space-y-2.5">
              <div className="relative aspect-[1131/1600] w-full max-w-[200px] mx-auto overflow-hidden rounded-xl border border-[#E6DDD5] bg-[#380202]">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={title || 'معاينة البوستر'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-white/70 p-4 text-center">
                    <ImagePlus className="h-8 w-8" />
                    <span className="text-xs">لا توجد صورة</span>
                  </div>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />

              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#B80000] px-3 py-2.5 text-xs font-bold text-white hover:bg-[#7A0404] disabled:opacity-60 cursor-pointer"
              >
                <Upload className="h-4 w-4" />
                <span>{uploading ? 'جاري المعالجة...' : 'رفع صورة جديدة'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowUrlField((v) => !v)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs font-semibold text-[#523E3A] hover:border-[#1E0303] hover:text-[#1E0303] cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>{showUrlField ? 'إخفاء رابط الصورة' : 'استبدال عبر رابط صورة'}</span>
              </button>

              {isModifiedFromOriginal && (
                <button
                  type="button"
                  onClick={handleRestoreOriginal}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>استعادة الصورة الأصلية</span>
                </button>
              )}
            </div>

            {/* Fields */}
            <div className="space-y-4">
              {showUrlField && (
                <div>
                  <label className="mb-1.5 block text-xs font-bold text-[#1E0303]">
                    رابط الصورة الجديدة
                  </label>
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://example.com/poster.jpg"
                    dir="ltr"
                    className="w-full rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:bg-white focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#1E0303]">
                  عنوان الصفحة <span className="text-[#B80000]">*</span>
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثال: عروض اللحوم الطازجة"
                  className="w-full rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-[#1E0303]">
                  وصف مختصر أسفل البوستر
                </label>
                <textarea
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  rows={3}
                  placeholder="مثال: روز بيف مستورد وكتف مجمد..."
                  className="w-full rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:bg-white focus:outline-none resize-none"
                />
              </div>

              <div className="rounded-lg border border-[#E6DDD5] bg-[#FCF9F6] p-3 text-xs text-[#523E3A] leading-relaxed">
                يتم ضغط الصور المرفوعة تلقائياً للحفاظ على وضوح الأسعار وسرعة التصفح على الهاتف، مع حفظ التغيير مباشرة في المتصفح.
              </div>

              {error && (
                <div className="rounded-lg border border-[#B80000]/30 bg-[#FDF0F0] px-3.5 py-2.5 text-xs font-bold text-[#B80000]">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-[#E6DDD5] bg-white px-4 py-2.5 text-sm font-semibold text-[#523E3A] hover:bg-[#FAF6F2] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="rounded-lg bg-[#1E0303] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#B80000] disabled:opacity-60 cursor-pointer"
                >
                  حفظ التغييرات
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
