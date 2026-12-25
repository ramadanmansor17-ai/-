import type { NextFunction, Request, Response } from 'express';
import { appendSecurityLog, pushSecurityAlert } from './securityStore.ts';

const IS_PROD = process.env.NODE_ENV === 'production';

// Patterns for Application-Level WAF inspection
const SCANNER_UA_PATTERN =
  /\b(sqlmap|nikto|nessus|acunetix|havij|masscan|zgrab|gobuster|dirbuster|wpscan|burpsuite)\b/i;

const PATH_TRAVERSAL_PATTERN = /(\.\.\/|\.\.\\|%2e%2e|%252e%252e|\0|\/\.env|\/\.git|\/\.security|wp-admin|wp-login|phpmyadmin)/i;

const XSS_PATTERN =
  /(<\s*script\b|<\/\s*script\s*>|javascript\s*:|vbscript\s*:|\bon(error|load|click|mouseover|focus|submit|toggle)\s*=|<\s*iframe\b|<\s*svg\b[^>]*\bon)/i;

const SQLI_PATTERN =
  /(\bunion\b\s+\bselect\b|\bselect\b.+\bfrom\b.+\bwhere\b|\bor\b\s+1\s*=\s*1\b|;\s*(drop|truncate|alter|delete|insert|update)\s+\b|sleep\s*\(\s*\d+\s*\)|waitfor\s+delay\b|benchmark\s*\()/i;

const CMD_INJECTION_PATTERN =
  /(;\s*(cat|ls|id|whoami|uname|curl|wget|nc|bash|sh|python|perl)\b|\|\s*(bash|sh|nc|curl|wget)\b|\$\(\s*(cat|id|whoami|curl|wget|sh|bash)\b|\/etc\/passwd\b|\/bin\/(sh|bash)\b)/i;

const PROTOTYPE_POLLUTION_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Password fields naturally include symbols such as @, #, _, &, $
const PASSWORD_FIELD_KEYS = new Set(['password', 'currentPassword', 'newPassword']);

export function getClientIp(req: Request): string {
  // Rely strictly on Express req.ip resolved via `app.set('trust proxy', 1)`
  // so attacker-supplied leftmost X-Forwarded-For or spoofed CF headers cannot bypass rate limits or lockouts.
  const raw = (req.ip || req.socket?.remoteAddress || '127.0.0.1').trim();
  const normalized = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  return normalized.slice(0, 64) || '127.0.0.1';
}

/**
 * Enforces HTTPS in production (when behind TLS reverse proxy / Cloudflare) and applies
 * strict browser security headers without breaking AI Studio iframe, Google Auth popup,
 * or camera/microphone visual/voice search.
 */
export function applySecurityHeaders(req: Request, res: Response, next: NextFunction): void {
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = typeof protoHeader === 'string' ? protoHeader.split(',')[0].trim().toLowerCase() : '';

  if (IS_PROD && proto === 'http' && req.path !== '/api/health') {
    const host = req.headers.host;
    if (host && /^[a-zA-Z0-9.:-]+$/.test(host)) {
      res.redirect(301, `https://${host}${req.originalUrl}`);
      return;
    }
  }

  if (IS_PROD && (req.secure || proto === 'https')) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  // Required for Firebase Google signInWithPopup while protecting opener isolation
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  // Allow camera & mic only on same origin for visual & voice search; block sensitive hardware APIs
  res.setHeader(
    'Permissions-Policy',
    'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()'
  );

  // Apply Content-Security-Policy on page responses.
  // In production builds, drop 'unsafe-eval' and 'unsafe-inline' from script-src (index.html has zero inline scripts).
  if (!req.path.startsWith('/api/')) {
    const scriptSrc = IS_PROD
      ? "script-src 'self' https://apis.google.com https://accounts.google.com https://www.gstatic.com"
      : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://apis.google.com https://accounts.google.com https://www.gstatic.com";
    const csp = [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com wss://*.firebaseio.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com ws: wss:",
      "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);
  }

  next();
}

function findMaliciousPayload(
  value: unknown,
  keyName = '',
  depth = 0
): { matched: boolean; rule: string } {
  if (depth > 8) {
    return { matched: true, rule: 'payload_depth_exceeded' };
  }

  if (typeof value === 'string') {
    // Allow valid compressed base64 image payloads without scanning random bytes as text
    if (
      (keyName === 'imageBase64' || keyName === 'dataUrl' || keyName === 'imageUrl') &&
      /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(value)
    ) {
      return { matched: false, rule: '' };
    }

    if (PASSWORD_FIELD_KEYS.has(keyName)) {
      if (value.length > 256) return { matched: true, rule: 'password_oversize' };
      return { matched: false, rule: '' };
    }

    if (XSS_PATTERN.test(value)) return { matched: true, rule: 'xss_injection' };
    if (SQLI_PATTERN.test(value)) return { matched: true, rule: 'sql_injection' };
    if (CMD_INJECTION_PATTERN.test(value)) return { matched: true, rule: 'command_injection' };
    return { matched: false, rule: '' };
  }

  if (Array.isArray(value)) {
    for (const item of value.slice(0, 350)) {
      const hit = findMaliciousPayload(item, keyName, depth + 1);
      if (hit.matched) return hit;
    }
    return { matched: false, rule: '' };
  }

  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (PROTOTYPE_POLLUTION_KEYS.has(k)) {
        return { matched: true, rule: 'prototype_pollution' };
      }
      // Block Mongo/NoSQL style operator keys anywhere in user payloads
      if (k.startsWith('$') && k.length > 1) {
        return { matched: true, rule: 'nosql_operator_injection' };
      }
      const hit = findMaliciousPayload(v, k, depth + 1);
      if (hit.matched) return hit;
    }
  }

  return { matched: false, rule: '' };
}

/**
 * Application Web Application Firewall (WAF) inspecting paths, headers, query parameters, and JSON payloads.
 */
export function wafInspectMiddleware(req: Request, res: Response, next: NextFunction): void {
  const ip = getClientIp(req);
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  const targetUrl = req.originalUrl || req.url || '';

  if (SCANNER_UA_PATTERN.test(ua)) {
    appendSecurityLog({
      category: 'waf_block',
      action: 'waf_scanner_blocked',
      actor: 'visitor',
      ip,
      severity: 'critical',
      details: `تم حظر أداة فحص آلية عبر WAF (${req.method} ${req.path}).`,
    });
    pushSecurityAlert({
      severity: 'warning',
      category: 'waf',
      ip,
      title: 'حظر فحص آلي عبر WAF',
      message: `تم صدّ طلب من أداة فحص آلية نحو ${req.path}.`,
    });
    res.status(403).json({ error: 'طلب مرفوض بواسطة جدار الحماية.', code: 'WAF_BLOCKED' });
    return;
  }

  if (PATH_TRAVERSAL_PATTERN.test(targetUrl)) {
    appendSecurityLog({
      category: 'waf_block',
      action: 'waf_path_traversal_blocked',
      actor: 'visitor',
      ip,
      severity: 'critical',
      details: `تم حظر محاولة تخطي مسار أو الوصول لملفات حساسة (${req.path}).`,
    });
    pushSecurityAlert({
      severity: 'critical',
      category: 'waf',
      ip,
      title: 'محاولة اختراق مسارات الخادم',
      message: `تم صدّ محاولة وصول غير مصرح لمسار حساس: ${req.path.slice(0, 80)}`,
    });
    res.status(403).json({ error: 'المسار غير مسموح به.', code: 'WAF_PATH_BLOCKED' });
    return;
  }

  const queryCheck = findMaliciousPayload(req.query);
  if (queryCheck.matched) {
    appendSecurityLog({
      category: 'waf_block',
      action: `waf_${queryCheck.rule}`,
      actor: 'visitor',
      ip,
      severity: 'critical',
      details: `حظر محاولة حقن (${queryCheck.rule}) في معاملات الطلب نحو ${req.path}.`,
    });
    pushSecurityAlert({
      severity: 'critical',
      category: 'waf',
      ip,
      title: 'حظر هجوم حقن عبر WAF',
      message: `تم رصد وإيقاف محاولة ${queryCheck.rule} على ${req.path}.`,
    });
    res.status(403).json({ error: 'تم رفض مدخلات الطلب لأسباب أمنية.', code: 'WAF_BLOCKED' });
    return;
  }

  if (req.body && typeof req.body === 'object') {
    const bodyCheck = findMaliciousPayload(req.body);
    if (bodyCheck.matched) {
      appendSecurityLog({
        category: 'waf_block',
        action: `waf_${bodyCheck.rule}`,
        actor: 'visitor',
        ip,
        severity: 'critical',
        details: `حظر محاولة حقن (${bodyCheck.rule}) في جسم الطلب نحو ${req.path}.`,
      });
      pushSecurityAlert({
        severity: 'critical',
        category: 'waf',
        ip,
        title: 'حظر محتوى مشبوه عبر WAF',
        message: `تم رصد وإيقاف ${bodyCheck.rule} داخل البيانات المرسلة إلى ${req.path}.`,
      });
      res.status(403).json({ error: 'المحتوى المرسل يحتوي على أنماط محظورة أمنياً.', code: 'WAF_BLOCKED' });
      return;
    }
  }

  next();
}

/**
 * Verifies same-origin / non-forged Origin or Referer on mutating Admin endpoints to defeat CSRF.
 * Supports reverse-proxy deployments (AI Studio / Cloud Run / Cloudflare) via X-Forwarded-Host and APP_URL.
 */
export function enforceSameOriginCsrf(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }

  const allowedHosts = new Set<string>();
  const addHost = (raw: string | undefined) => {
    if (!raw) return;
    const clean = raw.split(',')[0].trim().toLowerCase();
    if (clean) allowedHosts.add(clean);
  };

  addHost(typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : undefined);
  addHost(typeof req.headers.host === 'string' ? req.headers.host : undefined);

  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      addHost(new URL(appUrl).host);
    } catch {
      // ignore invalid APP_URL
    }
  }

  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const sourceHeader = typeof origin === 'string' ? origin : typeof referer === 'string' ? referer : '';

  if (sourceHeader && allowedHosts.size > 0) {
    try {
      const parsed = new URL(sourceHeader);
      const sourceHost = parsed.host.toLowerCase();
      if (!allowedHosts.has(sourceHost)) {
        const ip = getClientIp(req);
        appendSecurityLog({
          category: 'waf_block',
          action: 'csrf_origin_mismatch',
          actor: 'visitor',
          ip,
          severity: 'critical',
          details: `رفض طلب CSRF محتمل من مصدر غير مطابق (${parsed.host} -> ${req.path}).`,
        });
        res.status(403).json({ error: 'مصدر الطلب غير مصرح به (CSRF Protection).', code: 'CSRF_BLOCKED' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'رأس مصدر الطلب غير صالح.', code: 'CSRF_INVALID' });
      return;
    }
  }

  next();
}

export function createRateLimiter(options: {
  name: string;
  windowMs: number;
  max: number;
  message: string;
}) {
  const buckets = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = getClientIp(req);
    const now = Date.now();
    const prev = buckets.get(ip) || [];
    const active = prev.filter((ts) => now - ts < options.windowMs);

    res.setHeader('X-RateLimit-Limit', String(options.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, options.max - active.length)));

    if (active.length >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((active[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));

      // Log severe bursts without flooding disk on every single retry
      if (active.length === options.max) {
        appendSecurityLog({
          category: 'rate_limit',
          action: `rate_limit_${options.name}`,
          actor: 'visitor',
          ip,
          severity: 'warning',
          details: `تجاوز حد الطلبات (${options.max}/${Math.round(options.windowMs / 1000)}ث) على ${req.path}.`,
        });
      }

      res.status(429).json({
        error: options.message,
        code: 'RATE_LIMITED',
        retryAfterSec,
      });
      return;
    }

    active.push(now);
    buckets.set(ip, active);

    if (buckets.size > 3000) {
      for (const [k, list] of buckets.entries()) {
        const fresh = list.filter((ts) => now - ts < options.windowMs);
        if (fresh.length === 0) buckets.delete(k);
        else buckets.set(k, fresh);
      }
    }

    next();
  };
}
