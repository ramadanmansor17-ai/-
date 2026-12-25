import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  acknowledgeAllSecurityAlerts,
  acknowledgeSecurityAlert,
  appendSecurityLog,
  beginTwoFactorSetup,
  bootstrapFirstAdminPassword,
  changeAdminPassword,
  confirmTwoFactorSetup,
  disableTwoFactor,
  exportAdminVaultPayload,
  getAdminAuthStatus,
  getSecurityOverview,
  isAdminSessionSecretReady,
  listBackupSummaries,
  loginAdminStep1,
  migrateLegacyAdminVaultFromOwner,
  pushSecurityAlert,
  readBackupById,
  recoverAdminWithFirebaseOwnerIdToken,
  recoverAdminWithRecoveryCode,
  restoreAdminVaultFromOwner,
  revokeSessionByToken,
  validateProductionSecurityConfig,
  verifyAdminTwoFactorStep,
  verifyFirebaseOwnerIdToken,
  verifySessionBearerToken,
  type ActiveSession,
} from './server/securityStore.ts';
import { validateUploadedImagePayload } from './server/mediaValidator.ts';
import {
  applyAdminCatalogSnapshot,
  createCatalogBackupNow,
  enforceAuthoritativeAssistantCatalog,
  FIREBASE_CONFIG,
  getAuthoritativeCatalogSnapshot,
  OWNER_ADMIN_EMAIL,
  refreshCatalogFromFirestore,
  startAutoBackupScheduler,
  validateCartOnServer,
  type AssistantCatalogItem,
} from './server/catalogGuard.ts';
import {
  applySecurityHeaders,
  createRateLimiter,
  enforceSameOriginCsrf,
  getClientIp,
  wafInspectMiddleware,
} from './server/wafMiddleware.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const GEMINI_MODEL = 'gemini-helium';

const MAX_MESSAGE_LENGTH = 500;
const MAX_CATALOG_ITEMS = 180;
const MAX_HISTORY_TURNS = 8;
const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

const aiKey = process.env.GEMINI_API_KEY?.trim() || '';
const isGeminiKeyConfigured = Boolean(aiKey && aiKey !== 'MY_GEMINI_API_KEY');

const ai = isGeminiKeyConfigured
  ? new GoogleGenAI({
      apiKey: aiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

interface AdminAuthedRequest extends Request {
  adminSession?: ActiveSession;
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function mapGeminiError(error: unknown): { status: number; message: string; code: string } {
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const upper = rawMessage.toUpperCase();
  if (upper.includes('API_KEY_INVALID') || upper.includes('PERMISSION_DENIED') || upper.includes('403')) {
    return {
      status: 503,
      code: 'AI_KEY_INVALID',
      message:
        'مفتاح خدمة الذكاء الاصطناعي غير صالح أو غير مفعّل حالياً. يرجى مراجعة إعدادات Secrets في لوحة المنصة.',
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || upper.includes('QUOTA')) {
    return {
      status: 429,
      code: 'AI_QUOTA_EXCEEDED',
      message: 'تم الوصول للحد المؤقت لاستخدام الخدمة الذكية. يرجى المحاولة بعد قليل.',
    };
  }
  return {
    status: 502,
    code: 'AI_UPSTREAM_ERROR',
    message: 'تعذّر إتمام التحليل الذكي حالياً. يمكنك استخدام البحث النصي أو الصوتي مباشرة.',
  };
}

function sanitizeCatalogSnapshot(raw: unknown): AssistantCatalogItem[] {
  if (!Array.isArray(raw)) return [];
  const items: AssistantCatalogItem[] = [];
  for (const entry of raw.slice(0, MAX_CATALOG_ITEMS)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const id = clampString(obj.id, 128);
    const name = clampString(obj.name, 200);
    if (!id || !name || !ID_PATTERN.test(id)) continue;
    const price =
      typeof obj.price === 'number' && Number.isFinite(obj.price) && obj.price >= 0
        ? Number(obj.price.toFixed(2))
        : 0;
    const oldPrice =
      typeof obj.oldPrice === 'number' && Number.isFinite(obj.oldPrice) && obj.oldPrice > 0
        ? Number(obj.oldPrice.toFixed(2))
        : undefined;
    const branches = Array.isArray(obj.availableBranches)
      ? obj.availableBranches
          .filter((b): b is string => typeof b === 'string' && b.trim().length > 0)
          .slice(0, 6)
          .map((b) => b.trim().slice(0, 60))
      : undefined;

    items.push({
      id,
      name,
      price,
      oldPrice,
      unit: clampString(obj.unit, 50) || undefined,
      weight: clampString(obj.weight, 50) || undefined,
      brand: clampString(obj.brand, 60) || undefined,
      category: clampString(obj.category, 80) || 'متنوع',
      isSpecialOffer: Boolean(obj.isSpecialOffer),
      isNew: Boolean(obj.isNew),
      availableBranches: branches && branches.length > 0 ? branches : undefined,
    });
  }
  return items;
}

function requireAdminSession(req: AdminAuthedRequest, res: Response, next: NextFunction): void {
  const ip = getClientIp(req);
  const check = verifySessionBearerToken(req.headers.authorization, req.headers['user-agent']);
  if (!check.valid || !check.session) {
    appendSecurityLog({
      category: 'auth',
      action: 'unauthorized_admin_api_access',
      actor: 'anonymous',
      ip,
      severity: 'warning',
      details: `محاولة وصول غير مصرح لها إلى مسار إداري (${req.method} ${req.path}) — السبب: ${check.reason || 'invalid'}.`,
    });
    res.status(401).json({
      error: 'انتهت جلسة الإدارة أو غير مصرح بالوصول. يرجى تسجيل الدخول مجدداً.',
      code: check.reason === 'idle_timeout' ? 'IDLE_TIMEOUT' : 'UNAUTHORIZED',
    });
    return;
  }
  req.adminSession = check.session;
  next();
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // 1. HTTPS enforcement + browser security headers (HSTS, CSP, COOP, Permissions-Policy)
  app.use(applySecurityHeaders);

  // 2. Bounded JSON body parser
  app.use(express.json({ limit: '5mb' }));

  // Handle malformed JSON safely without leaking stack traces
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err) {
      res.status(400).json({ error: 'صيغة البيانات المرسلة غير صالحة.', code: 'BAD_JSON' });
      return;
    }
    next(err);
  });

  // 3. Application-layer WAF across all routes
  app.use(wafInspectMiddleware);

  // 4. Layered Rate Limiters
  const generalApiLimiter = createRateLimiter({
    name: 'api_general',
    windowMs: 60_000,
    max: 120,
    message: 'تم تجاوز الحد المسموح من الطلبات. يرجى الانتظار قليلاً.',
  });
  const aiSearchLimiter = createRateLimiter({
    name: 'ai_search',
    windowMs: 60_000,
    max: 24,
    message: 'تم تجاوز الحد المسموح من طلبات البحث الذكي خلال الدقيقة.',
  });
  const authLimiter = createRateLimiter({
    name: 'admin_auth',
    windowMs: 60_000,
    max: 10,
    message: 'تم إرسال محاولات دخول كثيرة خلال دقيقة. انتظر قليلاً ثم حاول مجدداً.',
  });
  const twoFactorLimiter = createRateLimiter({
    name: 'admin_2fa',
    windowMs: 60_000,
    max: 8,
    message: 'تم إرسال محاولات تحقق ثنائي كثيرة خلال دقيقة. انتظر قليلاً ثم حاول مجدداً.',
  });
  const recoveryLimiter = createRateLimiter({
    name: 'admin_recovery',
    windowMs: 60_000,
    max: 5,
    message: 'تم تجاوز حد محاولات الاستعادة/التهيئة المسموح به خلال دقيقة.',
  });
  const cartLimiter = createRateLimiter({
    name: 'cart_validate',
    windowMs: 60_000,
    max: 60,
    message: 'طلبات متكررة على سلة التسوق. يرجى التمهل لحظات.',
  });

  app.use('/api', generalApiLimiter);
  app.use('/api/admin', enforceSameOriginCsrf);

  // ==================== HEALTH ====================
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      aiConfigured: isGeminiKeyConfigured,
    });
  });

  // ==================== ADMIN AUTHENTICATION & 2FA ====================

  app.get('/api/admin/auth/status', (_req: Request, res: Response) => {
    res.json({
      ...getAdminAuthStatus(),
      adminConfigReady: isAdminSessionSecretReady(),
    });
  });

  const requireAdminSecretReady = (_req: Request, res: Response, next: NextFunction): void => {
    if (!isAdminSessionSecretReady()) {
      res.status(503).json({
        error:
          'إعدادات أمان لوحة الإدارة غير مكتملة على الخادم. يرجى ضبط متغير البيئة ADMIN_SESSION_SECRET (بطول 32 حرفاً عشوائياً على الأقل) ثم إعادة النشر.',
        code: 'ADMIN_CONFIG_REQUIRED',
      });
      return;
    }
    next();
  };

  app.post('/api/admin/auth/bootstrap', requireAdminSecretReady, recoveryLimiter, async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    const password = typeof body?.password === 'string' ? body.password : '';
    const ownerIdToken = typeof body?.ownerIdToken === 'string' ? body.ownerIdToken.trim() : '';

    if (!ownerIdToken) {
      appendSecurityLog({
        category: 'auth',
        action: 'unverified_bootstrap_blocked',
        actor: 'anonymous',
        ip,
        severity: 'critical',
        details: 'تم منع محاولة تعيين كلمة مرور أولية بدون توثيق حساب Google للمالك.',
      });
      res.status(401).json({
        error: 'لأمان المتجر، يجب تسجيل الدخول بحساب Google المعتمد للمالك أولاً قبل تعيين كلمة مرور الإدارة.',
        code: 'OWNER_VERIFICATION_REQUIRED',
      });
      return;
    }

    const ownerCheck = await verifyFirebaseOwnerIdToken({
      idToken: ownerIdToken,
      firebaseApiKey: FIREBASE_CONFIG.apiKey,
      ownerEmail: OWNER_ADMIN_EMAIL,
      ip,
      failureContext: 'محاولة تعيين كلمة مرور الإدارة ببريد Google غير مخول',
    });
    if (!ownerCheck.ok) {
      res.status(403).json({
        error: ownerCheck.error || 'حساب Google المستخدم غير مخوّل لإعداد كلمة مرور الإدارة.',
        code: 'OWNER_ONLY',
      });
      return;
    }

    const result = bootstrapFirstAdminPassword(password, ip);
    if (!result.ok) {
      res.status(400).json({ error: result.error, code: 'BOOTSTRAP_FAILED' });
      return;
    }
    res.json({ ok: true, vault: exportAdminVaultPayload() });
  });

  app.get('/api/admin/auth/vault', requireAdminSession, (_req: AdminAuthedRequest, res: Response) => {
    const vault = exportAdminVaultPayload();
    if (!vault) {
      res.status(404).json({ error: 'لا توجد بيانات حماية محفوظة على الخادم بعد.' });
      return;
    }
    res.json({ ok: true, vault });
  });

  app.post('/api/admin/auth/vault/restore', requireAdminSecretReady, recoveryLimiter, async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    const ownerIdToken = typeof body?.ownerIdToken === 'string' ? body.ownerIdToken.trim() : '';

    if (!ownerIdToken) {
      res.status(401).json({
        error: 'يتطلب استعادة إعدادات الحماية توثيق حساب Google للمالك.',
        code: 'OWNER_VERIFICATION_REQUIRED',
      });
      return;
    }

    const ownerCheck = await verifyFirebaseOwnerIdToken({
      idToken: ownerIdToken,
      firebaseApiKey: FIREBASE_CONFIG.apiKey,
      ownerEmail: OWNER_ADMIN_EMAIL,
      ip,
      failureContext: 'محاولة استعادة خزنة الإدارة ببريد Google غير مخول',
    });
    if (!ownerCheck.ok) {
      res.status(403).json({ error: ownerCheck.error || 'غير مصرح باستعادة إعدادات الإدارة.', code: 'OWNER_ONLY' });
      return;
    }

    const result = restoreAdminVaultFromOwner(body?.vault, ip, ownerCheck.email || OWNER_ADMIN_EMAIL);
    if (!result.ok) {
      res.status(400).json({ error: result.error, code: result.code || 'VAULT_RESTORE_FAILED' });
      return;
    }
    res.json(result);
  });

  app.post('/api/admin/auth/vault/migrate-legacy', requireAdminSecretReady, recoveryLimiter, async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    const ownerIdToken = typeof body?.ownerIdToken === 'string' ? body.ownerIdToken.trim() : '';

    if (!ownerIdToken) {
      res.status(401).json({
        error: 'يتطلب ترحيل الخزنة القديمة توثيق حساب Google للمالك.',
        code: 'OWNER_VERIFICATION_REQUIRED',
      });
      return;
    }

    const ownerCheck = await verifyFirebaseOwnerIdToken({
      idToken: ownerIdToken,
      firebaseApiKey: FIREBASE_CONFIG.apiKey,
      ownerEmail: OWNER_ADMIN_EMAIL,
      ip,
      failureContext: 'محاولة ترحيل خزنة الإدارة القديمة ببريد Google غير مخول',
    });
    if (!ownerCheck.ok) {
      res.status(403).json({ error: ownerCheck.error || 'غير مصرح بترحيل إعدادات الإدارة.', code: 'OWNER_ONLY' });
      return;
    }

    const result = migrateLegacyAdminVaultFromOwner(body?.vault, ip, ownerCheck.email || OWNER_ADMIN_EMAIL);
    if (!result.ok) {
      res.status(400).json({ error: result.error, code: result.code || 'VAULT_MIGRATION_FAILED' });
      return;
    }
    res.json({ ok: true, twoFactorEnabled: result.twoFactorEnabled, cleanedVault: result.cleanedVault });
  });

  app.post('/api/admin/auth/login', requireAdminSecretReady, authLimiter, (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    const password = typeof body?.password === 'string' ? body.password : '';
    const result = loginAdminStep1({
      password,
      ip,
      userAgent: req.headers['user-agent'],
    });
    if (result.ok === false) {
      res.status(result.status).json({
        error: result.error,
        code: result.code,
        retryAfterSec: result.retryAfterSec,
      });
      return;
    }
    res.json(result);
  });

  app.post('/api/admin/auth/verify-2fa', requireAdminSecretReady, twoFactorLimiter, (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    const challengeToken = typeof body?.challengeToken === 'string' ? body.challengeToken : '';
    const code = typeof body?.code === 'string' ? body.code : '';
    const result = verifyAdminTwoFactorStep({
      challengeToken,
      code,
      ip,
      userAgent: req.headers['user-agent'],
    });
    if (result.ok === false) {
      res.status(result.status).json({ error: result.error, code: result.code });
      return;
    }
    res.json(result);
  });

  app.get('/api/admin/auth/session', requireAdminSession, (req: AdminAuthedRequest, res: Response) => {
    const twoFactorEnabled = getAdminAuthStatus().twoFactorEnabled;
    res.json({
      authenticated: true,
      actor: req.adminSession?.actor,
      idleTimeoutMinutes: 15,
      twoFactorEnabled,
      twoFactorVerified: Boolean(req.adminSession?.twoFactorVerified),
      requiresTwoFactorSetup: !twoFactorEnabled,
    });
  });

  app.post('/api/admin/auth/ping', requireAdminSession, (_req: AdminAuthedRequest, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/admin/auth/logout', (req: Request, res: Response) => {
    revokeSessionByToken(req.headers.authorization, getClientIp(req));
    res.json({ ok: true });
  });

  app.post('/api/admin/auth/2fa/setup', twoFactorLimiter, requireAdminSession, async (req: AdminAuthedRequest, res: Response) => {
    const result = await beginTwoFactorSetup(getClientIp(req));
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({
      ok: true,
      qrDataUrl: result.qrDataUrl,
      manualKey: result.manualKey,
    });
  });

  app.post('/api/admin/auth/2fa/confirm', twoFactorLimiter, requireAdminSession, (req: AdminAuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const code = typeof body?.code === 'string' ? body.code : '';
    const result = confirmTwoFactorSetup(code, getClientIp(req), req.adminSession!.id);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true, recoveryCodes: result.recoveryCodes });
  });

  app.post('/api/admin/auth/2fa/disable', twoFactorLimiter, requireAdminSession, (req: AdminAuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const password = typeof body?.password === 'string' ? body.password : '';
    const code = typeof body?.code === 'string' ? body.code : '';
    const result = disableTwoFactor(password, code, getClientIp(req));
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/admin/auth/change-password', authLimiter, requireAdminSession, (req: AdminAuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const totpCode = typeof body?.totpCode === 'string' ? body.totpCode : undefined;
    const result = changeAdminPassword({
      currentPassword,
      newPassword,
      totpCode,
      currentSessionId: req.adminSession!.id,
      userAgent: req.headers['user-agent'],
      ip: getClientIp(req),
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ok: true, sessionToken: result.sessionToken });
  });

  app.post('/api/admin/auth/recover', requireAdminSecretReady, recoveryLimiter, async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    const method = typeof body?.method === 'string' ? body.method : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

    if (method === 'recovery-code') {
      const recoveryCode = typeof body?.recoveryCode === 'string' ? body.recoveryCode : '';
      const result = recoverAdminWithRecoveryCode({ recoveryCode, newPassword, ip });
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json({ ok: true, remainingRecoveryCodes: result.remainingRecoveryCodes });
      return;
    }

    if (method === 'google-owner') {
      const idToken = typeof body?.idToken === 'string' ? body.idToken : '';
      const result = await recoverAdminWithFirebaseOwnerIdToken({
        idToken,
        firebaseApiKey: FIREBASE_CONFIG.apiKey,
        ownerEmail: OWNER_ADMIN_EMAIL,
        newPassword,
        ip,
      });
      if (!result.ok) {
        res.status(403).json({ error: result.error });
        return;
      }
      res.json({ ok: true, vault: exportAdminVaultPayload() });
      return;
    }

    res.status(400).json({ error: 'طريقة الاستعادة المطلوبة غير صالحة.' });
  });

  // ==================== ADMIN SECURITY, MEDIA & BACKUP APIS ====================

  app.post('/api/admin/media/verify', requireAdminSession, (req: AdminAuthedRequest, res: Response) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    const dataUrl = typeof body?.dataUrl === 'string' ? body.dataUrl : '';
    const fileName = typeof body?.fileName === 'string' ? body.fileName : undefined;
    const declaredMime = typeof body?.mimeType === 'string' ? body.mimeType : undefined;

    const check = validateUploadedImagePayload({
      dataUrlOrBase64: dataUrl,
      fileName,
      declaredMime,
      enforceCatalogLimit: Boolean(body?.enforceCatalogLimit),
    });

    if (!check.valid) {
      appendSecurityLog({
        category: 'upload_guard',
        action: 'malicious_upload_rejected',
        actor: 'admin',
        ip,
        severity: 'critical',
        details: `تم رفض رفع ملف غير آمن (${fileName || 'unknown'}): ${check.reason}`,
      });
      pushSecurityAlert({
        severity: 'warning',
        category: 'upload_guard',
        ip,
        title: 'حظر ملف صورة مشبوه',
        message: `رفض الخادم ملفاً غير صالح أو ذا امتداد/توقيع خطير: ${check.reason}`,
      });
      res.status(400).json({ error: check.reason, code: 'UNSAFE_FILE_REJECTED' });
      return;
    }

    res.json({
      ok: true,
      detectedMime: check.detectedMime,
      byteLength: check.byteLength,
    });
  });

  app.post('/api/admin/audit-action', requireAdminSession, (req: AdminAuthedRequest, res: Response) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    const action = clampString(body?.action, 80);
    const targetId = clampString(body?.targetId, 128);
    const details = clampString(body?.details, 300);
    const previousPrice =
      typeof body?.previousPrice === 'number' && Number.isFinite(body.previousPrice)
        ? body.previousPrice
        : undefined;
    const nextPrice =
      typeof body?.nextPrice === 'number' && Number.isFinite(body.nextPrice)
        ? body.nextPrice
        : undefined;

    if (!action) {
      res.status(400).json({ error: 'نوع العملية مطلوب.' });
      return;
    }
    if (targetId && !ID_PATTERN.test(targetId)) {
      appendSecurityLog({
        category: 'waf_block',
        action: 'invalid_target_id_blocked',
        actor: 'admin',
        ip,
        severity: 'critical',
        details: `تم حظر معرّف منتج/قسم غير صالح: ${targetId.slice(0, 40)}`,
      });
      res.status(400).json({ error: 'معرّف العنصر غير صالح.', code: 'INVALID_ID' });
      return;
    }

    // Detect sensitive price drops (>80%) or destructive actions and raise admin alert
    const isDrasticPriceDrop =
      previousPrice !== undefined &&
      nextPrice !== undefined &&
      previousPrice > 1 &&
      nextPrice >= 0 &&
      nextPrice < previousPrice * 0.2;

    const isSensitiveBulkAction =
      action === 'products_delete_expired' ||
      action === 'flyers_delete_all' ||
      action === 'store_lock_toggled' ||
      action === 'catalog_backup_imported' ||
      action === 'catalog_backup_restored';

    appendSecurityLog({
      category: 'admin_action',
      action,
      actor: 'admin',
      ip,
      severity: isDrasticPriceDrop || isSensitiveBulkAction ? 'warning' : 'info',
      targetId: targetId || undefined,
      details: details || action,
    });

    if (isDrasticPriceDrop) {
      pushSecurityAlert({
        severity: 'warning',
        category: 'sensitive_price_change',
        ip,
        title: 'تخفيض سعر حاد بنسبة تتجاوز 80%',
        message: `${details || targetId} (من ${previousPrice} إلى ${nextPrice}). راجع السعر للتأكد من عدم وجود خطأ مطبعي.`,
      });
    } else if (isSensitiveBulkAction) {
      pushSecurityAlert({
        severity: 'warning',
        category: 'sensitive_admin_action',
        ip,
        title: 'إجراء إداري حساس في المتجر',
        message: details || action,
      });
    }

    res.json({ ok: true });
  });

  app.post('/api/admin/catalog-sync', requireAdminSession, (req: AdminAuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'بيانات المزامنة غير صالحة.' });
      return;
    }
    applyAdminCatalogSnapshot({
      categories: Array.isArray(body.categories) ? body.categories : undefined,
      products: Array.isArray(body.products) ? body.products : undefined,
      flyers: Array.isArray(body.flyers) ? body.flyers : undefined,
      settings:
        body.settings && typeof body.settings === 'object'
          ? (body.settings as Record<string, unknown>)
          : undefined,
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/security/overview', requireAdminSession, (_req: AdminAuthedRequest, res: Response) => {
    res.json(getSecurityOverview());
  });

  app.post('/api/admin/security/alerts/ack', requireAdminSession, (req: AdminAuthedRequest, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    const alertId = clampString(body?.alertId, 80);
    if (alertId === 'all') {
      acknowledgeAllSecurityAlerts();
      res.json({ ok: true });
      return;
    }
    if (!alertId || !acknowledgeSecurityAlert(alertId)) {
      res.status(404).json({ error: 'التنبيه غير موجود.' });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/backups', requireAdminSession, (_req: AdminAuthedRequest, res: Response) => {
    res.json({ backups: listBackupSummaries() });
  });

  app.post('/api/admin/backups', requireAdminSession, async (req: AdminAuthedRequest, res: Response) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    if (body && (Array.isArray(body.products) || Array.isArray(body.categories))) {
      applyAdminCatalogSnapshot({
        categories: Array.isArray(body.categories) ? body.categories : undefined,
        products: Array.isArray(body.products) ? body.products : undefined,
        flyers: Array.isArray(body.flyers) ? body.flyers : undefined,
        settings:
          body.settings && typeof body.settings === 'object'
            ? (body.settings as Record<string, unknown>)
            : undefined,
      });
    } else {
      await refreshCatalogFromFirestore(true);
    }
    const rawAnalytics =
      body?.analytics && typeof body.analytics === 'object'
        ? (body.analytics as Record<string, unknown>)
        : undefined;
    const analyticsSnapshot = rawAnalytics
      ? {
          dailyVisits: Array.isArray(rawAnalytics.dailyVisits)
            ? rawAnalytics.dailyVisits.slice(0, 400)
            : undefined,
          searchStats: Array.isArray(rawAnalytics.searchStats)
            ? rawAnalytics.searchStats.slice(0, 400)
            : undefined,
          searchQueries: Array.isArray(rawAnalytics.searchQueries)
            ? rawAnalytics.searchQueries.slice(0, 400)
            : undefined,
          productSearches: Array.isArray(rawAnalytics.productSearches)
            ? rawAnalytics.productSearches.slice(0, 400)
            : undefined,
          securityLogs: Array.isArray(rawAnalytics.securityLogs)
            ? rawAnalytics.securityLogs.slice(0, 400)
            : undefined,
        }
      : undefined;

    const summary = createCatalogBackupNow('manual', ip, analyticsSnapshot);
    res.json({ ok: true, backup: summary });
  });

  app.get('/api/admin/backups/:id/download', requireAdminSession, (req: AdminAuthedRequest, res: Response) => {
    const ip = getClientIp(req);
    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const backup = readBackupById(rawId || '', { ip });
    if (!backup) {
      res.status(404).json({
        error: 'النسخة الاحتياطية غير موجودة أو فشل التحقق من سلامتها (SHA-256).',
        code: 'BACKUP_UNAVAILABLE_OR_CORRUPT',
      });
      return;
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${backup.id}.json"`);
    res.send(JSON.stringify(backup, null, 2));
  });

  app.post('/api/admin/backups/:id/restore', requireAdminSession, (req: AdminAuthedRequest, res: Response) => {
    const ip = getClientIp(req);
    const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const backup = readBackupById(rawId || '', { ip });
    if (!backup) {
      res.status(404).json({
        error: 'النسخة الاحتياطية غير موجودة أو فشل التحقق من سلامتها الرقمية (SHA-256).',
        code: 'BACKUP_INTEGRITY_FAILED',
      });
      return;
    }
    // Always preserve current state before restoring
    createCatalogBackupNow('pre-restore', ip);
    applyAdminCatalogSnapshot({
      categories: backup.categories,
      products: backup.products,
      flyers: backup.flyers,
      settings: backup.settings,
    });
    appendSecurityLog({
      category: 'backup',
      action: 'catalog_backup_restored',
      actor: 'admin',
      ip,
      severity: 'warning',
      targetId: backup.id,
      details: `تمت استعادة النسخة الاحتياطية (${backup.id}) بنجاح بعد التحقق من SHA-256.`,
    });
    pushSecurityAlert({
      severity: 'warning',
      category: 'backup_restore',
      ip,
      title: 'استعادة نسخة احتياطية',
      message: `تمت استعادة الكتالوج إلى النسخة الموثقة ${backup.id}.`,
    });
    res.json({
      ok: true,
      snapshot: {
        categories: backup.categories,
        products: backup.products,
        flyers: backup.flyers,
        settings: backup.settings,
        ...(backup.analytics ? { analytics: backup.analytics } : {}),
      },
    });
  });

  // ==================== CART & PRICE INTEGRITY ====================

  app.post('/api/cart/validate', cartLimiter, async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    await refreshCatalogFromFirestore(false);
    const body = req.body as Record<string, unknown> | undefined;
    const result = validateCartOnServer({
      rawItems: body?.items,
      ip,
    });
    res.json(result);
  });

  // ==================== AI IMAGE & ASSISTANT ROUTES ====================

  /**
   * Transient image recognition for Emran Mall visual product search.
   * Performs binary magic-byte + anti-malware validation before forwarding to AI.
   */
  app.post('/api/search/image', aiSearchLimiter, async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const body = req.body as Record<string, unknown> | undefined;
    const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const categories = Array.isArray(body?.categories)
      ? body.categories
          .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
          .slice(0, 30)
          .map((c) => c.trim().slice(0, 80))
      : [];

    const imageCheck = validateUploadedImagePayload({
      dataUrlOrBase64: rawBase64,
      declaredMime: mimeType,
      enforceCatalogLimit: false,
    });

    if (!imageCheck.valid || !imageCheck.detectedMime) {
      appendSecurityLog({
        category: 'upload_guard',
        action: 'search_image_rejected',
        actor: 'visitor',
        ip,
        severity: 'warning',
        details: `تم رفض صورة بحث غير صالحة أو تحتوي توقيعاً مشبوهاً: ${imageCheck.reason || 'invalid'}`,
      });
      res.status(400).json({
        error: imageCheck.reason || 'يرجى اختيار صورة صالحة بصيغة JPG أو PNG أو WebP.',
        code: 'INVALID_IMAGE',
      });
      return;
    }

    if (!ai) {
      res.status(503).json({
        error:
          'ميزة تحليل الصور بالذكاء الاصطناعي تتطلب تفعيل مفتاح Gemini API في إعدادات Secrets. يمكنك استخدام البحث النصي أو الصوتي مباشرة.',
        code: 'AI_NOT_CONFIGURED',
      });
      return;
    }

    const cleanBase64 = rawBase64.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');

    try {
      const categoriesLine =
        categories.length > 0
          ? `الأقسام المتوفرة في عمران مول: ${categories.join('، ')}.`
          : 'الأقسام الشائعة: لحوم ودواجن، خضار وفواكه، ألبان وأجبان، مواد تموينية، معلبات، منظفات، مشروبات وعصائر، حلويات، مكسرات، عناية شخصية، أدوات منزلية.';

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        store: false,
        system_instruction:
          'أنت محلل صور منتجات لمتجر سوبرماركت عربي في الأردن (عمران مول). ' +
          'حلّل الصورة بدقة وأرجع فقط JSON مطابق للمخطط المطلوب دون أي نص إضافي. ' +
          'استخرج اسم المنتج بالعربية، العلامة التجارية إن كانت واضحة، أقرب قسم من قائمة الأقسام، ' +
          'ومجموعة كلمات مفتاحية عربية وإنجليزية (شاملة المرادفات الشعبية في الأردن مثل بندورة/طماطم، لبن/زبادي، دجاج/فروج، بطاطا/بطاطس). ' +
          'إذا لم تكن الصورة لمنتج واضح، اضبط isProductImage على false ولا تخترع علامة تجارية.',
        input: [
          {
            type: 'image',
            mime_type: imageCheck.detectedMime,
            data: cleanBase64,
          },
          {
            type: 'text',
            text: `${categoriesLine}\nتعرّف على المنتج الظاهر في الصورة واقترح كلمات بحث مناسبة بالعربية.`,
          },
        ],
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              isProductImage: {
                type: 'boolean',
                description: 'true if the image clearly shows a grocery/household product or food item',
              },
              detectedName: {
                type: 'string',
                description: 'Short Arabic product name identified in the image',
              },
              brand: {
                type: 'string',
                description: 'Brand name if clearly visible, otherwise empty string',
              },
              categoryHint: {
                type: 'string',
                description: 'Closest matching category name from the provided list',
              },
              keywords: {
                type: 'array',
                items: { type: 'string' },
                description: 'Up to 10 Arabic/English search keywords including synonyms',
              },
              descriptionAr: {
                type: 'string',
                description: 'One short Arabic sentence describing what was detected',
              },
              confidence: {
                type: 'number',
                description: 'Detection confidence from 0 to 100',
              },
            },
            required: [
              'isProductImage',
              'detectedName',
              'brand',
              'categoryHint',
              'keywords',
              'descriptionAr',
              'confidence',
            ],
          },
        },
      });

      const jsonStr = interaction.output_text?.trim() || '{}';
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(jsonStr) as Record<string, unknown>;
      } catch {
        res.status(502).json({
          error: 'تعذّر قراءة نتيجة تحليل الصورة. جرّب التقاط صورة أوضح للمنتج.',
          code: 'INVALID_AI_RESPONSE',
        });
        return;
      }

      const keywords = Array.isArray(parsed.keywords)
        ? parsed.keywords
            .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
            .slice(0, 12)
            .map((k) => k.trim().slice(0, 60))
        : [];

      const rawConfidence = typeof parsed.confidence === 'number' ? parsed.confidence : 0;
      const confidence = Math.max(0, Math.min(100, Math.round(rawConfidence)));

      res.json({
        isProductImage: Boolean(parsed.isProductImage),
        detectedName: clampString(parsed.detectedName, 120),
        brand: clampString(parsed.brand, 80),
        categoryHint: clampString(parsed.categoryHint, 80),
        keywords,
        descriptionAr: clampString(parsed.descriptionAr, 240),
        confidence,
      });
    } catch (error) {
      console.error('[api/search/image] error:', error instanceof Error ? error.message : 'unknown');
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  /**
   * Emran Mall Smart Assistant grounded strictly on authoritative server catalog prices.
   * Rejects/overrides any forged prices sent from the client browser.
   */
  app.post('/api/assistant', aiSearchLimiter, async (req: Request, res: Response) => {
    if (!ai) {
      res.status(503).json({
        error:
          'مساعد عمران مول الذكي يتطلب تفعيل مفتاح Gemini API في إعدادات Secrets. لا يزال بإمكانك استخدام البحث الذكي والفلاتر والبحث الصوتي مباشرة.',
        code: 'AI_NOT_CONFIGURED',
      });
      return;
    }

    const ip = getClientIp(req);
    await refreshCatalogFromFirestore(false);
    const snapshotState = getAuthoritativeCatalogSnapshot();

    const body = req.body as Record<string, unknown> | undefined;
    const message = clampString(body?.message, MAX_MESSAGE_LENGTH);
    const currency = snapshotState.settings.currency || clampString(body?.currency, 20) || 'JD';
    const rawSnapshot = sanitizeCatalogSnapshot(body?.catalogSnapshot);
    const { items: catalogSnapshot } = enforceAuthoritativeAssistantCatalog(rawSnapshot, ip);

    if (!message) {
      res.status(400).json({
        error: 'يرجى كتابة سؤالك أولاً.',
        code: 'EMPTY_MESSAGE',
      });
      return;
    }

    const validIds = new Set(catalogSnapshot.map((item) => item.id));
    const history = Array.isArray(body?.history)
      ? body.history
          .slice(-MAX_HISTORY_TURNS)
          .map((h) => {
            if (!h || typeof h !== 'object') return null;
            const obj = h as Record<string, unknown>;
            const role = obj.role === 'assistant' ? 'مساعد عمران مول' : 'الزبون';
            const text = clampString(obj.text, 400);
            return text ? `${role}: ${text}` : null;
          })
          .filter((x): x is string => Boolean(x))
      : [];

    try {
      const compactCatalog = catalogSnapshot
        .map((item) => {
          const parts = [`[${item.id}] ${item.name} | القسم: ${item.category}`];
          parts.push(item.price > 0 ? `السعر: ${item.price} ${currency}` : 'السعر: قيد التحديد');
          if (item.oldPrice && item.oldPrice > item.price) parts.push(`قبل: ${item.oldPrice} ${currency}`);
          if (item.unit) parts.push(`الوحدة: ${item.unit}`);
          if (item.weight) parts.push(`الوزن: ${item.weight}`);
          if (item.brand) parts.push(`العلامة: ${item.brand}`);
          if (item.isSpecialOffer) parts.push('عرض خاص');
          if (item.isNew) parts.push('جديد');
          if (item.availableBranches?.length) {
            parts.push(`حصري في: ${item.availableBranches.join('، ')}`);
          }
          return parts.join(' | ');
        })
        .join('\n');

      const prompt =
        (history.length > 0 ? `سياق المحادثة السابقة:\n${history.join('\n')}\n\n` : '') +
        `قائمة منتجات عمران مول الحقيقية المتوفرة حالياً (عددها ${catalogSnapshot.length}):\n` +
        `${compactCatalog}\n\n` +
        `سؤال الزبون الحالي: ${message}`;

      const interaction = await ai.interactions.create({
        model: GEMINI_MODEL,
        store: false,
        system_instruction:
          'أنت «مساعد عمران مول الذكي»، مساعد تسوق ودود ومحترف يتحدث باللغة العربية الواضحة والقريبة من اللهجة الأردنية الراقية. ' +
          'قواعد صارمة لا يجوز مخالفتها أبداً:\n' +
          '1. اعتمد فقط وحصرياً على قائمة منتجات عمران مول الحقيقية المرسلة لك.\n' +
          '2. لا تخترع أي منتج أو سعر أو خصم أو توفر غير موجود في القائمة حرفياً.\n' +
          '3. إذا طلب الزبون منتجاً غير موجود، أخبره بوضوح أنه غير مدرج حالياً في العروض، واقترح بدائل حقيقية من القائمة مع ذكر أنها «بدائل مقترحة» وليست مطابقة.\n' +
          '4. عند مقارنة المنتجات، قارن بدقة حسب السعر والوزن/الوحدة والعلامة التجارية والخصم الموجود في القائمة فقط.\n' +
          '5. عند مساعدة الزبون في إعداد قائمة تسوق، ضع أسماء المنتجات الفعلية في shoppingListSuggestions ومعرّفاتها في matchedProductIds.\n' +
          '6. اجعل الإجابة مختصرة وواضحة ومفيدة ومرتبة (يفضّل 2 إلى 5 جمل أو نقاط موجزة)، وأعد جميع المعرّفات [id] بدقة كما هي في القائمة.',
        input: prompt,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              reply: {
                type: 'string',
                description: 'Helpful Arabic response strictly grounded in the provided Emran Mall catalog',
              },
              matchedProductIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exact product IDs from the catalog that directly answer the request (max 8)',
              },
              alternativeProductIds: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exact product IDs from the catalog suggested as alternatives/similar items (max 6)',
              },
              shoppingListSuggestions: {
                type: 'array',
                items: { type: 'string' },
                description: 'Short product names to add to the customer shopping list if requested (max 10)',
              },
            },
            required: ['reply', 'matchedProductIds', 'alternativeProductIds', 'shoppingListSuggestions'],
          },
        },
      });

      const jsonStr = interaction.output_text?.trim() || '{}';
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(jsonStr) as Record<string, unknown>;
      } catch {
        res.status(502).json({
          error: 'تعذّر تنسيق رد المساعد حالياً. يرجى إعادة المحاولة.',
          code: 'INVALID_AI_RESPONSE',
        });
        return;
      }

      const filterValidIds = (arr: unknown, max: number) =>
        Array.isArray(arr)
          ? Array.from(
              new Set(
                arr
                  .filter((id): id is string => typeof id === 'string' && validIds.has(id.trim()))
                  .map((id) => id.trim())
              )
            ).slice(0, max)
          : [];

      const shoppingListSuggestions = Array.isArray(parsed.shoppingListSuggestions)
        ? parsed.shoppingListSuggestions
            .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            .slice(0, 10)
            .map((s) => s.trim().slice(0, 120))
        : [];

      res.json({
        reply: clampString(parsed.reply, 2000) || 'إليك أقرب النتائج المتوفرة حالياً في عمران مول.',
        matchedProductIds: filterValidIds(parsed.matchedProductIds, 8),
        alternativeProductIds: filterValidIds(parsed.alternativeProductIds, 6),
        shoppingListSuggestions,
      });
    } catch (error) {
      console.error('[api/assistant] error:', error instanceof Error ? error.message : 'unknown');
      const mapped = mapGeminiError(error);
      res.status(mapped.status).json({ error: mapped.message, code: mapped.code });
    }
  });

  // Catch-all for unknown /api/* routes (never expose HTML or internal stack)
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'الواجهة البرمجية غير موجودة.', code: 'API_NOT_FOUND' });
  });

  // Final sanitized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[server-error]', err instanceof Error ? err.message : 'unexpected');
    if (!res.headersSent) {
      res.status(500).json({ error: 'حدث خطأ داخلي في الخادم. يرجى المحاولة لاحقاً.', code: 'INTERNAL_ERROR' });
    }
  });

  return app;
}

// ==================== VITE / STATIC SERVING ====================

async function startServer() {
  if (IS_PROD) {
    const cfg = validateProductionSecurityConfig();
    if (!cfg.ok) {
      // Do NOT crash the container so the public storefront and /api/health stay online on Cloud Run.
      // Admin authentication remains strictly fail-closed (503) until ADMIN_SESSION_SECRET is configured.
      console.warn('Production security configuration incomplete (admin login disabled until fixed):');
      for (const msg of cfg.errors) console.warn(` - ${msg}`);
    }
  }
  const app = createApp();

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req, res, next) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'Not found' });
          return;
        }
        if (req.method !== 'GET') {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Emran Mall server listening on http://localhost:${PORT} (AI: ${isGeminiKeyConfigured ? 'ready' : 'not-configured'}, AdminSecret: ${isAdminSessionSecretReady() ? 'ready' : 'missing-or-weak'})`
    );
    startAutoBackupScheduler();
  });
}

if (process.env.EMRAN_SKIP_LISTEN !== '1') {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
