const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const BLOCKED_FILENAME_EXTENSIONS = /\.(exe|dll|bat|cmd|sh|bash|ps1|php|phtml|js|mjs|cjs|ts|html|htm|svg|jsp|asp|aspx|py|rb|pl|cgi|jar|msi|elf)$/i;
const DANGEROUS_DOUBLE_EXTENSION = /\.(exe|dll|bat|cmd|sh|bash|ps1|php|phtml|js|mjs|cjs|ts|html|htm|svg|jsp|asp|aspx|py|rb|pl|cgi|jar|msi|elf)\.[a-z0-9]{1,8}$/i;

const MAX_RAW_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB max decoded image upload
const MAX_PRODUCT_DATA_URL_LENGTH = 300_000;

export interface ImageValidationResult {
  valid: boolean;
  detectedMime?: 'image/jpeg' | 'image/png' | 'image/webp';
  byteLength?: number;
  reason?: string;
}

export function detectImageMagicMime(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }

  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }

  return null;
}

function hasEmbeddedExecutableOrScriptSignature(buf: Buffer): boolean {
  // Check header signatures for PE/MZ executables, ELF binaries, ZIP/JAR, or embedded script tags
  if (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) return true; // MZ (Windows PE)
  if (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return true; // ELF
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return true; // ZIP/JAR
  if (buf.length >= 2 && buf[0] === 0x23 && buf[1] === 0x21) return true; // #! shebang script

  // Check first 8KB + last 4KB ASCII slice for embedded script/SVG/PHP polyglot markers
  const headText = buf.subarray(0, Math.min(8192, buf.length)).toString('latin1').toLowerCase();
  const tailText =
    buf.length > 8192 ? buf.subarray(Math.max(0, buf.length - 4096)).toString('latin1').toLowerCase() : '';
  const sample = headText + '\n' + tailText;
  return (
    sample.includes('<script') ||
    sample.includes('<?php') ||
    sample.includes('<svg') ||
    sample.includes('javascript:')
  );
}

export function validateUploadedImagePayload(params: {
  dataUrlOrBase64: string;
  declaredMime?: string;
  fileName?: string;
  enforceCatalogLimit?: boolean;
}): ImageValidationResult {
  const { dataUrlOrBase64, declaredMime, fileName, enforceCatalogLimit = false } = params;

  if (typeof fileName === 'string' && fileName.trim()) {
    const cleanName = fileName.trim();
    if (cleanName.includes('..') || cleanName.includes('/') || cleanName.includes('\\') || cleanName.includes('\0')) {
      return { valid: false, reason: 'اسم الملف غير صالح.' };
    }
    if (BLOCKED_FILENAME_EXTENSIONS.test(cleanName) || DANGEROUS_DOUBLE_EXTENSION.test(cleanName)) {
      return { valid: false, reason: 'امتداد الملف مرفوض لأسباب أمنية.' };
    }
  }

  const trimmed = typeof dataUrlOrBase64 === 'string' ? dataUrlOrBase64.trim() : '';
  if (!trimmed) {
    return { valid: false, reason: 'محتوى الصورة فارغ.' };
  }

  if (enforceCatalogLimit && trimmed.length > MAX_PRODUCT_DATA_URL_LENGTH) {
    return { valid: false, reason: 'حجم الصورة المضغوطة يتجاوز الحد الأقصى المسموح به للعرض.' };
  }

  let effectiveMime = typeof declaredMime === 'string' ? declaredMime.trim().toLowerCase() : '';
  if (effectiveMime === 'image/jpg') effectiveMime = 'image/jpeg';

  let base64Body = trimmed;
  const dataUrlMatch = trimmed.match(/^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/);
  if (trimmed.startsWith('data:')) {
    if (!dataUrlMatch) {
      return { valid: false, reason: 'صيغة رابط البيانات غير مدعومة أو تحتوي على رموز غير آمنة.' };
    }
    const embeddedMime = dataUrlMatch[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : dataUrlMatch[1].toLowerCase();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(embeddedMime)) {
      return { valid: false, reason: 'يُسمح فقط بصور JPG أو PNG أو WebP.' };
    }
    if (effectiveMime && effectiveMime !== embeddedMime) {
      return { valid: false, reason: 'نوع الملف المعلن لا يطابق صيغة الصورة.' };
    }
    effectiveMime = embeddedMime;
    base64Body = dataUrlMatch[2];
  } else {
    if (effectiveMime && !ALLOWED_IMAGE_MIME_TYPES.has(effectiveMime)) {
      return { valid: false, reason: 'يُسمح فقط بصور JPG أو PNG أو WebP.' };
    }
    if (!/^[A-Za-z0-9+/=]+$/.test(base64Body)) {
      return { valid: false, reason: 'بيانات الصورة التالفة مرفوضة.' };
    }
  }

  const approxBytes = Math.floor((base64Body.length * 3) / 4);
  if (approxBytes < 32 || approxBytes > MAX_RAW_UPLOAD_BYTES) {
    return { valid: false, reason: 'حجم ملف الصورة غير مسموح به (الحد الأقصى 5 ميجابايت).' };
  }

  const buf = Buffer.from(base64Body, 'base64');
  if (buf.length < 32 || buf.length > MAX_RAW_UPLOAD_BYTES) {
    return { valid: false, reason: 'حجم ملف الصورة غير صالح.' };
  }

  if (hasEmbeddedExecutableOrScriptSignature(buf)) {
    return { valid: false, reason: 'تم اكتشاف توقيع غير آمن داخل الملف وتم حظره.' };
  }

  const magicMime = detectImageMagicMime(buf);
  if (!magicMime) {
    return { valid: false, reason: 'محتوى الملف الحقيقي ليس صورة صالحة (JPG / PNG / WebP).' };
  }

  if (effectiveMime && magicMime !== effectiveMime) {
    return { valid: false, reason: 'نوع الصورة الحقيقي لا يطابق الامتداد المعلن.' };
  }

  return {
    valid: true,
    detectedMime: magicMime,
    byteLength: buf.length,
  };
}
