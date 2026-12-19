import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Download, Printer, Link2 } from 'lucide-react';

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
  const [urlInput, setUrlInput] = useState(publicUrl);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const effectiveUrl = (editable ? urlInput : publicUrl).trim() || window.location.origin;

  useEffect(() => {
    setUrlInput(publicUrl);
  }, [publicUrl]);

  useEffect(() => {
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
  }, [effectiveUrl]);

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
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = 'emran-mall-qr-code.png';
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

          <div className="mx-auto my-6 flex aspect-square w-56 items-center justify-center rounded-xl bg-white p-3 shadow-md">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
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
          <p className="mt-2 truncate text-[11px] text-white/70 dir-ltr" dir="ltr">
            {effectiveUrl}
          </p>
        </div>
      </div>

      {/* Controls & Usage Guide */}
      <div className="lg:col-span-6 space-y-6 print-hide">
        <div>
          <h3 className="font-display text-xl font-bold text-[#1E0303] mb-2">
            رمز QR ثابت لعروض المتجر
          </h3>
          <p className="text-sm leading-7 text-[#523E3A]">
            يمكنك طباعة هذا الرمز مرة واحدة ووضعه في مداخل المتجر أو على صناديق المحاسبة والفواتير والإعلانات. تبقى جميع تحديثات الأسعار والمنتجات ظاهرة تلقائياً عبر نفس الرابط دون الحاجة لتغيير الرمز.
          </p>
        </div>

        {/* URL Display / Editor */}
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
          </div>
        </div>

        {/* Primary Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={handleDownload}
            disabled={!qrDataUrl}
            className="flex items-center justify-center gap-2 rounded-lg bg-[#B80000] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#7A0404] disabled:opacity-50 cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>تحميل PNG</span>
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center justify-center gap-2 rounded-lg bg-[#2B0404] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#5B0202] cursor-pointer"
          >
            <Printer className="h-4 w-4" />
            <span>طباعة الملصق</span>
          </button>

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
        </div>

        {/* Print Placement Suggestions */}
        <div className="border-t border-[#E6DDD5] pt-5">
          <h4 className="text-xs font-bold text-[#1E0303] mb-3">أماكن مقترحة لاستخدام الرمز</h4>
          <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-sm text-[#523E3A]">
            <span>· مداخل المتجر</span>
            <span>· صناديق المحاسبة</span>
            <span>· الفواتير الورقية</span>
            <span>· الإعلانات والمنشورات</span>
          </div>
        </div>
      </div>
    </div>
  );
}
