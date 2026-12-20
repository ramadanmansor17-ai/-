import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Download, Printer, Link2, AlertTriangle, RefreshCw } from 'lucide-react';
import { isPrivatePreviewUrl, resolvePublicStoreUrl } from '../utils/storage';

const CUSTOM_QR_IMAGE =
  '/assets/aistudio/Screenshot_2026-12-20-11-54-37-336_com.miui.gallery-edit_a7d7af6f.jpg';

interface QRCodePanelProps {
  storeName: string;
  storeSubtitle: string;
  publicUrl: string;
  onUpdateUrl?: (newUrl: string) => void;
  editable?: boolean;
}

export function QRCodePanel({
  storeName,
  storeSubtitle,
  publicUrl,
  onUpdateUrl,
  editable = false,
}: QRCodePanelProps) {
  const [qrMode, setQrMode] = useState<'uploaded' | 'url'>('uploaded');
  const resolvedDefaultUrl = resolvePublicStoreUrl(publicUrl);
  const [urlInput, setUrlInput] = useState(resolvedDefaultUrl);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const currentWindowUrl =
    typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';
  const isCurrentHostPublic = Boolean(currentWindowUrl && !isPrivatePreviewUrl(currentWindowUrl));

  const effectiveUrl =
    (editable ? urlInput : resolvedDefaultUrl).trim() || currentWindowUrl || publicUrl;
  const isPreviewLink = isPrivatePreviewUrl(effectiveUrl);

  useEffect(() => {
    setUrlInput(resolvePublicStoreUrl(publicUrl));
  }, [publicUrl]);

  useEffect(() => {
    if (qrMode !== 'url') return;
    let active = true;
    QRCode.toDataURL(effectiveUrl, {
      width: 640,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#2B0404',
        light: '#FFFFFF',
      },
    })
      .then((dataUrl) => {
        if (active) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [effectiveUrl, qrMode]);

  const activeQrSrc = qrMode === 'uploaded' ? CUSTOM_QR_IMAGE : qrDataUrl;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(effectiveUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard fallback silently skipped
    }
  };

  const handleDownload = () => {
    if (!activeQrSrc) return;
    const link = document.createElement('a');
    link.href = activeQrSrc;
    link.download = qrMode === 'uploaded' ? 'emran-mall-qr-code.jpg' : 'emran-mall-qr-code.png';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleSaveUrl = () => {
    if (onUpdateUrl && urlInput.trim()) {
      onUpdateUrl(urlInput.trim());
    }
  };

  return (
    <div className="grid gap-8 lg:grid-cols-12 items-start">
      {/* Printable Poster Preview */}
      <div className="lg:col-span-6 flex justify-center">
        <div
          id="qr-print-area"
          className="emran-card-gradient w-full max-w-sm rounded-2xl p-7 text-center text-white shadow-lg"
        >
          <div className="mb-2 flex items-center justify-center">
            <span className="h-1 w-12 rounded-full bg-[#F4B400]" />
          </div>
          <h3 className="font-display text-2xl font-extrabold text-white mt-2">
            {storeName}
          </h3>
          <p className="text-xs font-semibold tracking-[0.18em] text-[#FDE047] mt-1">
            {storeSubtitle}
          </p>

          <p className="mt-4 text-sm font-medium text-white/95">
            امسح الرمز بكاميرا الهاتف لمشاهدة العروض والأسعار مباشرة
          </p>

          <div className="mx-auto my-6 flex aspect-square w-60 items-center justify-center overflow-hidden rounded-xl bg-white p-2 shadow-md">
            {activeQrSrc ? (
              <img
                src={activeQrSrc}
                alt={`رمز QR لموقع ${storeName}`}
                className="h-full w-full object-contain"
              />
            ) : (
              <div className="text-xs text-[#7D6660]">جارٍ تجهيز الرمز...</div>
            )}
          </div>

          <p className="text-xs text-white/90">
            دون الحاجة إلى تنزيل تطبيق أو إنشاء حساب
          </p>
          {qrMode === 'url' && (
            <p className="mt-2 truncate text-[11px] text-white/70 dir-ltr" dir="ltr">
              {effectiveUrl}
            </p>
          )}
        </div>
      </div>

      {/* Controls & Usage Guide */}
      <div className="lg:col-span-6 space-y-6 print-hide">
        {/* Admin Mode Switcher */}
        {editable && (
          <div className="inline-flex rounded-xl bg-[#F3ECE6] p-1">
            <button
              type="button"
              onClick={() => setQrMode('uploaded')}
              className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                qrMode === 'uploaded'
                  ? 'bg-white text-[#1E0303] shadow-xs'
                  : 'text-[#523E3A] hover:text-[#1E0303]'
              }`}
            >
              الرمز المعتمد (المرفوع)
            </button>
            <button
              type="button"
              onClick={() => setQrMode('url')}
              className={`rounded-lg px-3.5 py-2 text-xs font-bold transition-colors cursor-pointer ${
                qrMode === 'url'
                  ? 'bg-white text-[#1E0303] shadow-xs'
                  : 'text-[#523E3A] hover:text-[#1E0303]'
              }`}
            >
              توليد من رابط جديد
            </button>
          </div>
        )}

        {/* URL Display / Editor (shown when generating from URL) */}
        {qrMode === 'url' && (
          <div className="space-y-2">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#1E0303]">
              <Link2 className="h-3.5 w-3.5 text-[#C60000]" />
              <span>رابط الموقع المرتبط بالرمز</span>
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                dir="ltr"
                value={editable ? urlInput : effectiveUrl}
                readOnly={!editable}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="https://example.com"
                className="flex-1 rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#C60000] focus:bg-white focus:outline-none"
              />
              {editable && onUpdateUrl && urlInput.trim() !== publicUrl.trim() && (
                <button
                  type="button"
                  onClick={handleSaveUrl}
                  className="rounded-lg bg-[#B80000] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#7A0404] cursor-pointer whitespace-nowrap"
                >
                  حفظ الرابط
                </button>
              )}
              {editable && onUpdateUrl && isCurrentHostPublic && effectiveUrl !== currentWindowUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setUrlInput(currentWindowUrl);
                    onUpdateUrl(currentWindowUrl);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#4D8B1E]/40 bg-[#F1F8EF] px-3.5 py-2.5 text-xs font-bold text-[#2F6112] hover:bg-[#4D8B1E] hover:text-white cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>اعتماد الرابط العام الحالي</span>
                </button>
              )}
            </div>
            {isPreviewLink && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/70 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <p>
                  <span className="font-extrabold">تنبيه مهم: </span>
                  هذا رابط معاينة خاص (<span dir="ltr">ais-dev / ais-pre</span>) يسبب خطأ الكوكيز على الآيفون وسفاري. استخدم تبويب «الرمز المعتمد» أو ضع الرابط العام بعد النشر.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Primary Action Buttons */}
        <div className={`grid grid-cols-1 gap-3 ${qrMode === 'url' ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!activeQrSrc}
            className="flex items-center justify-center gap-2 rounded-lg bg-[#B80000] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#7A0404] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>{qrMode === 'uploaded' ? 'تحميل الصورة' : 'تحميل PNG'}</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center justify-center gap-2 rounded-lg bg-[#2B0404] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#5B0202] cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            <span>طباعة الملصق</span>
          </button>

          {qrMode === 'url' && (
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center justify-center gap-2 rounded-lg border border-[#E6DDD5] bg-white px-4 py-3 text-sm font-semibold text-[#1E0303] transition-colors hover:bg-[#FAF6F2] cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4 text-[#4D8B1E]" />
                  <span>تم النسخ</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>نسخ الرابط</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
