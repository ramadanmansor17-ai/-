import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

interface TestResult {
  id: string;
  name: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

async function runTest(id: string, name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    results.push({ id, name, passed: true });
    console.log(`PASS [${id}] ${name}`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    results.push({ id, name, passed: false, error: message });
    console.error(`FAIL [${id}] ${name}: ${message}`);
  }
}

// Minimal valid 1x1 PNG (70 bytes, >= 32 bytes required by validator)
const VALID_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
const VALID_PNG_DATA_URL = `data:image/png;base64,${VALID_PNG_BUFFER.toString('base64')}`;

async function main() {
  const origCwd = process.cwd();
  const origNodeEnv = process.env.NODE_ENV;
  const origSessionSecret = process.env.ADMIN_SESSION_SECRET;
  const origPlainPass = process.env.ADMIN_PASSWORD;
  const origPassHash = process.env.ADMIN_PASSWORD_HASH;
  const origAllowedOrigins = process.env.ALLOWED_ORIGINS;
  const origAppUrl = process.env.APP_URL;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'emran-sec-test-'));
  let server: http.Server | null = null;
  const origDateNow = Date.now;

  try {
    // Isolate all .security/ reads and writes strictly inside temp directory
    process.env.EMRAN_SKIP_LISTEN = '1';
    process.env.NODE_ENV = 'test';
    process.env.ADMIN_SESSION_SECRET = 'TestOnlyStrongSecret_EmranMall_2026_9876543210_Secure';
    delete process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_PASSWORD_HASH;
    delete process.env.ALLOWED_ORIGINS;
    delete process.env.APP_URL;
    process.chdir(tmpDir);

    const moduleUrl = (rel: string) => pathToFileURL(path.join(origCwd, rel)).href;
    const { createApp } = await import(moduleUrl('server.ts'));
    const securityStore = await import(moduleUrl('server/securityStore.ts'));
    const catalogGuard = await import(moduleUrl('server/catalogGuard.ts'));
    const totp = await import(moduleUrl('server/totp.ts'));
    const mediaValidator = await import(moduleUrl('server/mediaValidator.ts'));
    const wafMiddleware = await import(moduleUrl('server/wafMiddleware.ts'));
    const vaultSync = await import(moduleUrl('src/lib/adminVaultSync.ts'));

    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const sameOrigin = baseUrl;

    const STRONG_PASSWORD = 'Emran!Secure#2026$Store';
    const NEW_PASSWORD = 'Emran!Rotated#2027$Safe';
    const TEST_UA = 'EmranSecurityTestAgent/1.0';
    const ALT_UA = 'DifferentAttackerAgent/9.9';

    // Seed authoritative catalog state in memory
    catalogGuard.applyAdminCatalogSnapshot({
      categories: [
        { id: 'cat-oil', name: 'الزيوت والتموين', isHidden: false, createdAt: '2026-01-01' },
        { id: 'cat-hidden', name: 'قسم مخفي', isHidden: true, createdAt: '2026-01-01' },
      ],
      products: [
        {
          id: 'prod-olive-1',
          name: 'زيت زيتون بكر ممتاز',
          price: 8.5,
          oldPrice: 10.0,
          unit: 'لتر',
          weight: '1000 مل',
          brand: 'الريف',
          categoryId: 'cat-oil',
          imageUrl: '',
          isActive: true,
          isSpecialOffer: true,
          isNew: false,
          availableBranches: ['الفرع الرئيسي'],
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01',
        },
        {
          id: 'prod-inactive',
          name: 'منتج منتهي',
          price: 3.0,
          categoryId: 'cat-oil',
          imageUrl: '',
          isActive: false,
          isSpecialOffer: false,
          isNew: false,
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01',
        },
        {
          id: 'prod-in-hidden-cat',
          name: 'منتج في قسم مخفي',
          price: 5.0,
          categoryId: 'cat-hidden',
          imageUrl: '',
          isActive: true,
          isSpecialOffer: false,
          isNew: false,
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01',
        },
      ],
    });

    // T01: Assistant fake product dropped
    await runTest('T01', 'إسقاط المنتج الوهمي غير الموجود في الكتالوج الرسمي للمساعد', () => {
      const res = catalogGuard.enforceAuthoritativeAssistantCatalog(
        [
          { id: 'fake-product-999', name: 'آيفون مجاني', price: 0.01, category: 'عروض' },
          { id: 'prod-olive-1', name: 'زيت زيتون بكر ممتاز', price: 8.5, oldPrice: 10.0, category: 'الزيوت والتموين', isSpecialOffer: true, availableBranches: ['الفرع الرئيسي'] },
        ],
        '10.0.0.1'
      );
      assert.equal(res.tamperingDetected, true);
      assert.equal(res.droppedFakeCount, 1);
      assert.equal(res.items.length, 1);
      assert.equal(res.items[0].id, 'prod-olive-1');
    });

    // T02: Tampered real product overridden strictly by server values
    await runTest('T02', 'فرض بيانات وأسعار الخادم الرسمية وتجاهل التلاعب بالاسم/السعر/الخصم/الفروع', () => {
      const res = catalogGuard.enforceAuthoritativeAssistantCatalog(
        [
          {
            id: 'prod-olive-1',
            name: 'اسم مزيف',
            price: 0.05,
            oldPrice: 999,
            unit: 'وحدة مزيفة',
            weight: '50 طن',
            brand: 'ماركة مزيفة',
            category: 'قسم مزيف',
            isSpecialOffer: false,
            availableBranches: ['فرع غير موجود'],
          },
        ],
        '10.0.0.2'
      );
      assert.equal(res.tamperingDetected, true);
      assert.equal(res.overriddenCount, 1);
      assert.equal(res.items[0].name, 'زيت زيتون بكر ممتاز');
      assert.equal(res.items[0].price, 8.5);
      assert.equal(res.items[0].oldPrice, 10.0);
      assert.equal(res.items[0].unit, 'لتر');
      assert.equal(res.items[0].weight, '1000 مل');
      assert.equal(res.items[0].brand, 'الريف');
      assert.equal(res.items[0].category, 'الزيوت والتموين');
      assert.equal(res.items[0].isSpecialOffer, true);
      assert.deepEqual(res.items[0].availableBranches, ['الفرع الرئيسي']);
    });

    // T03: Inactive, hidden-category, and duplicate products handled safely
    await runTest('T03', 'استبعاد المنتجات غير النشطة أو في أقسام مخفية ومنع التكرار', () => {
      const res = catalogGuard.enforceAuthoritativeAssistantCatalog(
        [
          { id: 'prod-olive-1', name: 'زيت زيتون بكر ممتاز', price: 8.5, category: 'الزيوت والتموين' },
          { id: 'prod-olive-1', name: 'زيت زيتون بكر ممتاز', price: 8.5, category: 'الزيوت والتموين' },
          { id: 'prod-inactive', name: 'منتج منتهي', price: 3.0, category: 'الزيوت والتموين' },
          { id: 'prod-in-hidden-cat', name: 'منتج في قسم مخفي', price: 5.0, category: 'قسم مخفي' },
        ],
        '10.0.0.3'
      );
      assert.equal(res.items.length, 1);
      assert.equal(res.items[0].id, 'prod-olive-1');
    });

    // T04: Cart validation ignores tampered clientPrice
    await runTest('T04', 'رفض التلاعب بسعر السلة واعتماد السعر الرسمي من الخادم', () => {
      const res = catalogGuard.validateCartOnServer({
        rawItems: [{ id: 'line-1', productId: 'prod-olive-1', quantity: 2, clientPrice: 0.01 }],
        ip: '10.0.0.4',
      });
      assert.equal(res.tamperedItemsCount, 1);
      assert.equal(res.serverTotal, 17);
      assert.equal(res.items[0].priceTampered, true);
      assert.equal(res.items[0].serverUnitPrice, 8.5);
    });

    // T05: Admin endpoints reject missing & forged Bearer tokens
    await runTest('T05', 'حظر الوصول لجميع المسارات الإدارية بدون توكن أو بتوكن مزور', async () => {
      const endpoints: Array<{ method: string; path: string }> = [
        { method: 'GET', path: '/api/admin/security/overview' },
        { method: 'GET', path: '/api/admin/backups' },
        { method: 'GET', path: '/api/admin/auth/session' },
        { method: 'GET', path: '/api/admin/auth/vault' },
        { method: 'POST', path: '/api/admin/catalog-sync' },
        { method: 'POST', path: '/api/admin/media/verify' },
      ];
      for (const ep of endpoints) {
        const r1 = await fetch(`${baseUrl}${ep.path}`, {
          method: ep.method,
          headers: { Origin: sameOrigin, 'Content-Type': 'application/json' },
          body: ep.method === 'POST' ? '{}' : undefined,
        });
        assert.equal(r1.status, 401, `${ep.method} ${ep.path} without token should be 401`);

        const r2 = await fetch(`${baseUrl}${ep.path}`, {
          method: ep.method,
          headers: {
            Origin: sameOrigin,
            Authorization: 'Bearer forged.invalid-token',
            'Content-Type': 'application/json',
          },
          body: ep.method === 'POST' ? '{}' : undefined,
        });
        assert.equal(r2.status, 401, `${ep.method} ${ep.path} with forged token should be 401`);
      }
    });

    // T06: CSRF blocks mutating request missing BOTH Origin and Referer
    await runTest('T06', 'رفض طلب إداري معدّل عند غياب رأسي Origin وReferer (CSRF)', async () => {
      const res = await fetch(`${baseUrl}/api/admin/audit-action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test' }),
      });
      assert.equal(res.status, 403);
      const json = (await res.json()) as { code?: string };
      assert.equal(json.code, 'CSRF_ORIGIN_REQUIRED');
    });

    // T07: CSRF blocks untrusted Origin and ignores spoofed X-Forwarded-Host
    await runTest('T07', 'رفض Origin غير موثوق وعدم الوثوق برأس X-Forwarded-Host المزور', async () => {
      const res = await fetch(`${baseUrl}/api/admin/audit-action`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
          'X-Forwarded-Host': 'evil.example',
        },
        body: JSON.stringify({ action: 'test' }),
      });
      assert.equal(res.status, 403);
      const json = (await res.json()) as { code?: string };
      assert.equal(json.code, 'CSRF_BLOCKED');
    });

    // T08: Untrusted OPTIONS preflight rejected; trusted origin allowed without wildcard CORS
    await runTest('T08', 'حظر CORS OPTIONS للمصادر غير المصرح بها والسماح فقط بالمصدر الموثوق', async () => {
      const badPreflight = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example' },
      });
      assert.equal(badPreflight.status, 403);

      const goodPreflight = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'OPTIONS',
        headers: { Origin: sameOrigin },
      });
      assert.notEqual(goodPreflight.status, 403);
      assert.equal(goodPreflight.headers.get('access-control-allow-origin'), sameOrigin);
      assert.notEqual(goodPreflight.headers.get('access-control-allow-origin'), '*');
    });

    // T09: Production config guard rejects weak/missing secret & plaintext ADMIN_PASSWORD
    await runTest('T09', 'رفض إعدادات الإنتاج الضعيفة أو استخدام ADMIN_PASSWORD النصي', () => {
      const prevEnv = process.env.NODE_ENV;
      const prevSec = process.env.ADMIN_SESSION_SECRET;
      const prevPlain = process.env.ADMIN_PASSWORD;
      const prevHash = process.env.ADMIN_PASSWORD_HASH;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.ADMIN_SESSION_SECRET;
        process.env.ADMIN_PASSWORD = 'PlaintextPassword123!';
        process.env.ADMIN_PASSWORD_HASH = 'invalid-hash';

        const bad = securityStore.validateProductionSecurityConfig();
        assert.equal(bad.ok, false);
        assert.ok(bad.errors.length >= 3);
        assert.equal(securityStore.getEnvPasswordSource(), null);

        // Weak secret check
        process.env.ADMIN_SESSION_SECRET = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
        const weak = securityStore.validateProductionSecurityConfig();
        assert.equal(weak.ok, false);

        // Valid production config
        process.env.ADMIN_SESSION_SECRET = 'ProdSecret_94a8f1e2c7b6d5a4f3e2d1c0b9a8f7e6';
        delete process.env.ADMIN_PASSWORD;
        process.env.ADMIN_PASSWORD_HASH = securityStore.hashSecretScrypt(STRONG_PASSWORD);
        const good = securityStore.validateProductionSecurityConfig();
        assert.equal(good.ok, true);
        assert.equal(securityStore.getEnvPasswordSource(), 'ADMIN_PASSWORD_HASH');
      } finally {
        process.env.NODE_ENV = prevEnv;
        process.env.ADMIN_SESSION_SECRET = prevSec;
        if (prevPlain === undefined) delete process.env.ADMIN_PASSWORD;
        else process.env.ADMIN_PASSWORD = prevPlain;
        if (prevHash === undefined) delete process.env.ADMIN_PASSWORD_HASH;
        else process.env.ADMIN_PASSWORD_HASH = prevHash;
      }
    });

    // T10: Bootstrap & Login Step 1 (no 2FA yet => twoFactorVerified: false)
    let sessionToken1 = '';
    await runTest('T10', 'تهيئة كلمة مرور قوية وتسجيل دخول يعكس حالة 2FA بدقة (غير مفعّل)', async () => {
      const weakRes = securityStore.bootstrapFirstAdminPassword('weak', '10.0.1.1');
      assert.equal(weakRes.ok, false);

      const bootRes = securityStore.bootstrapFirstAdminPassword(STRONG_PASSWORD, '10.0.1.1');
      assert.equal(bootRes.ok, true);

      const loginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: sameOrigin,
          'User-Agent': TEST_UA,
        },
        body: JSON.stringify({ password: STRONG_PASSWORD }),
      });
      assert.equal(loginRes.status, 200);
      const json = (await loginRes.json()) as { ok: boolean; requires2FA: boolean; sessionToken: string };
      assert.equal(json.ok, true);
      assert.equal(json.requires2FA, false);
      assert.ok(json.sessionToken);
      sessionToken1 = json.sessionToken;

      const sessRes = await fetch(`${baseUrl}/api/admin/auth/session`, {
        headers: { Authorization: `Bearer ${sessionToken1}`, 'User-Agent': TEST_UA },
      });
      assert.equal(sessRes.status, 200);
      const sessJson = (await sessRes.json()) as {
        authenticated: boolean;
        twoFactorEnabled: boolean;
        twoFactorVerified: boolean;
        requiresTwoFactorSetup: boolean;
      };
      assert.equal(sessJson.authenticated, true);
      assert.equal(sessJson.twoFactorEnabled, false);
      assert.equal(sessJson.twoFactorVerified, false);
      assert.equal(sessJson.requiresTwoFactorSetup, true);
    });

    // T11: Logout revokes session immediately
    await runTest('T11', 'إبطال الجلسة فوراً بعد تسجيل الخروج ومنع إعادة استخدام التوكن', async () => {
      const logoutRes = await fetch(`${baseUrl}/api/admin/auth/logout`, {
        method: 'POST',
        headers: {
          Origin: sameOrigin,
          Authorization: `Bearer ${sessionToken1}`,
          'User-Agent': TEST_UA,
        },
      });
      assert.equal(logoutRes.status, 200);

      const afterLogout = await fetch(`${baseUrl}/api/admin/auth/session`, {
        headers: { Authorization: `Bearer ${sessionToken1}`, 'User-Agent': TEST_UA },
      });
      assert.equal(afterLogout.status, 401);
    });

    // T12: User-Agent mismatch, idle timeout (15 min), and absolute max lifetime (8 h)
    await runTest('T12', 'رفض الجلسة عند تغيّر المتصفح أو انتهاء مهلة الخمول أو المدة القصوى', () => {
      const created = securityStore.createAdminSession('10.0.1.2', TEST_UA, false);
      const mismatch = securityStore.verifySessionBearerToken(`Bearer ${created.token}`, ALT_UA);
      assert.equal(mismatch.valid, false);
      assert.equal(mismatch.reason, 'client_mismatch');

      const baseNow = origDateNow();
      try {
        // Simulate 16 minutes of idle time
        Date.now = () => baseNow + 16 * 60 * 1000;
        const idle = securityStore.verifySessionBearerToken(`Bearer ${created.token}`, TEST_UA);
        assert.equal(idle.valid, false);
        assert.equal(idle.reason, 'idle_timeout');

        // Simulate 9 hours elapsed (past 8-hour absolute cap)
        Date.now = () => baseNow;
        const created2 = securityStore.createAdminSession('10.0.1.2', TEST_UA, false);
        Date.now = () => baseNow + 9 * 60 * 60 * 1000;
        const absExp = securityStore.verifySessionBearerToken(`Bearer ${created2.token}`, TEST_UA);
        assert.equal(absExp.valid, false);
        assert.equal(absExp.reason, 'session_expired');
      } finally {
        Date.now = origDateNow;
      }
    });

    // T13: 2FA setup, unverified session block, TOTP replay block, recovery code single-use
    let active2faSecret = '';
    let active2faSessionToken = '';
    let recoveryCodes: string[] = [];
    let lastStepUsed = 0;

    await runTest('T13', 'تفعيل 2FA وحظر الجلسة غير المتحقق منها وحظر إعادة استخدام TOTP ورمز الاسترداد', async () => {
      const setupSess = securityStore.createAdminSession('10.0.1.3', TEST_UA, false);
      const staleSess = securityStore.createAdminSession('10.0.1.4', TEST_UA, false);

      const setup = await securityStore.beginTwoFactorSetup('10.0.1.3');
      assert.equal(setup.ok, true);
      assert.ok(setup.manualKey);
      active2faSecret = setup.manualKey!;

      const now0 = origDateNow();
      const confirmCode = totp.generateTotpCode(active2faSecret, now0);
      lastStepUsed = Math.floor(now0 / 1000 / 30);

      const confirmed = securityStore.confirmTwoFactorSetup(confirmCode, '10.0.1.3', setupSess.session.id);
      assert.equal(confirmed.ok, true);
      assert.ok(Array.isArray(confirmed.recoveryCodes) && confirmed.recoveryCodes.length === 8);
      recoveryCodes = confirmed.recoveryCodes!;

      // Stale session was revoked during 2FA confirmation
      const staleCheck = securityStore.verifySessionBearerToken(`Bearer ${staleSess.token}`, TEST_UA);
      assert.equal(staleCheck.valid, false);

      // Fresh unverified session must be rejected while 2FA is enabled
      const unverified = securityStore.createAdminSession('10.0.1.5', TEST_UA, false);
      const unvCheck = securityStore.verifySessionBearerToken(`Bearer ${unverified.token}`, TEST_UA);
      assert.equal(unvCheck.valid, false);
      assert.equal(unvCheck.reason, 'two_factor_required');

      // Login step 1 now requires 2FA challenge
      const step1 = securityStore.loginAdminStep1({ password: STRONG_PASSWORD, ip: '10.0.1.6', userAgent: TEST_UA });
      assert.equal(step1.ok, true);
      assert.equal(step1.requires2FA, true);
      if (!step1.ok || !step1.requires2FA) throw new Error('expected 2FA challenge');

      // Replaying the exact same TOTP code must fail
      const replay = securityStore.verifyAdminTwoFactorStep({
        challengeToken: step1.challengeToken,
        code: confirmCode,
        ip: '10.0.1.6',
        userAgent: TEST_UA,
      });
      assert.equal(replay.ok, false);

      // Advancing time by +30s (next step) succeeds
      const nextTime = now0 + 30_000;
      Date.now = () => nextTime;
      try {
        const nextCode = totp.generateTotpCode(active2faSecret, nextTime);
        lastStepUsed = Math.floor(nextTime / 1000 / 30);
        const step2 = securityStore.verifyAdminTwoFactorStep({
          challengeToken: step1.challengeToken,
          code: nextCode,
          ip: '10.0.1.6',
          userAgent: TEST_UA,
        });
        assert.equal(step2.ok, true);
        if (!step2.ok) throw new Error('expected valid step2');
        active2faSessionToken = step2.sessionToken;
      } finally {
        Date.now = origDateNow;
      }

      // Recovery code single-use check
      const chRec1 = securityStore.loginAdminStep1({ password: STRONG_PASSWORD, ip: '10.0.1.7', userAgent: TEST_UA });
      if (!chRec1.ok || !chRec1.requires2FA) throw new Error('expected challenge for recovery test');
      const useRec = securityStore.verifyAdminTwoFactorStep({
        challengeToken: chRec1.challengeToken,
        code: recoveryCodes[0],
        ip: '10.0.1.7',
        userAgent: TEST_UA,
      });
      assert.equal(useRec.ok, true);
      if (useRec.ok) assert.equal(useRec.remainingRecoveryCodes, 7);

      const chRec2 = securityStore.loginAdminStep1({ password: STRONG_PASSWORD, ip: '10.0.1.8', userAgent: TEST_UA });
      if (!chRec2.ok || !chRec2.requires2FA) throw new Error('expected challenge for recovery reuse');
      const reuseRec = securityStore.verifyAdminTwoFactorStep({
        challengeToken: chRec2.challengeToken,
        code: recoveryCodes[0],
        ip: '10.0.1.8',
        userAgent: TEST_UA,
      });
      assert.equal(reuseRec.ok, false);
    });

    // T14: Vault export NEVER co-locates vaultKeyHex with twoFactorSecretEnc
    await runTest('T14', 'عدم تصدير vaultKeyHex مع twoFactorSecretEnc في خزنة الإدارة (فصل المفاتيح)', () => {
      const vault = securityStore.exportAdminVaultPayload();
      assert.ok(vault);
      assert.equal(vault!.twoFactorEnabled, true);
      assert.ok(vault!.twoFactorSecretEnc);
      assert.equal('vaultKeyHex' in vault! ? vault!.vaultKeyHex : undefined, undefined);
    });

    // T15: Password change rotates session and revokes old session
    await runTest('T15', 'تدوير التوكن وإبطال الجلسات القديمة عند تغيير كلمة المرور', () => {
      const verifyBefore = securityStore.verifySessionBearerToken(`Bearer ${active2faSessionToken}`, TEST_UA);
      assert.equal(verifyBefore.valid, true);
      const oldSessionId = verifyBefore.session!.id;

      // Advance time by 2 steps (+60s) for fresh non-replayed TOTP
      const futureMs = (lastStepUsed + 2) * 30_000;
      Date.now = () => futureMs;
      try {
        const freshTotp = totp.generateTotpCode(active2faSecret, futureMs);
        lastStepUsed = Math.floor(futureMs / 1000 / 30);

        // Wrong TOTP rejected
        const wrong = securityStore.changeAdminPassword({
          currentPassword: STRONG_PASSWORD,
          newPassword: NEW_PASSWORD,
          totpCode: '000000',
          currentSessionId: oldSessionId,
          userAgent: TEST_UA,
          ip: '10.0.1.9',
        });
        assert.equal(wrong.ok, false);

        const changed = securityStore.changeAdminPassword({
          currentPassword: STRONG_PASSWORD,
          newPassword: NEW_PASSWORD,
          totpCode: freshTotp,
          currentSessionId: oldSessionId,
          userAgent: TEST_UA,
          ip: '10.0.1.9',
        });
        assert.equal(changed.ok, true);
        assert.ok(changed.sessionToken && changed.sessionToken !== active2faSessionToken);

        // Old token revoked immediately
        const oldCheck = securityStore.verifySessionBearerToken(`Bearer ${active2faSessionToken}`, TEST_UA);
        assert.equal(oldCheck.valid, false);

        // New rotated token works
        const newCheck = securityStore.verifySessionBearerToken(`Bearer ${changed.sessionToken}`, TEST_UA);
        assert.equal(newCheck.valid, true);
        active2faSessionToken = changed.sessionToken!;
      } finally {
        Date.now = origDateNow;
      }
    });

    // T16: Disabling 2FA revokes all sessions
    await runTest('T16', 'إبطال جميع الجلسات النشطة عند إيقاف المصادقة الثنائية 2FA', () => {
      const futureMs = (lastStepUsed + 2) * 30_000;
      Date.now = () => futureMs;
      try {
        const freshTotp = totp.generateTotpCode(active2faSecret, futureMs);
        lastStepUsed = Math.floor(futureMs / 1000 / 30);

        const disabled = securityStore.disableTwoFactor(NEW_PASSWORD, freshTotp, '10.0.1.10');
        assert.equal(disabled.ok, true);

        const checkAfter = securityStore.verifySessionBearerToken(`Bearer ${active2faSessionToken}`, TEST_UA);
        assert.equal(checkAfter.valid, false);
      } finally {
        Date.now = origDateNow;
      }
    });

    // T17: Unsafe uploads rejected, valid PNG accepted
    await runTest('T17', 'رفض الرفوعات الخطرة (امتداد مزدوج/SVG/MZ/ELF/script/null-byte) وقبول PNG صالحة', () => {
      assert.equal(
        mediaValidator.validateUploadedImagePayload({
          dataUrlOrBase64: VALID_PNG_DATA_URL,
          fileName: 'shell.php.jpg',
        }).valid,
        false
      );
      assert.equal(
        mediaValidator.validateUploadedImagePayload({
          dataUrlOrBase64: VALID_PNG_DATA_URL,
          fileName: 'photo\0.png',
        }).valid,
        false
      );
      assert.equal(
        mediaValidator.validateUploadedImagePayload({
          dataUrlOrBase64: VALID_PNG_DATA_URL,
          fileName: 'malware.exe',
        }).valid,
        false
      );
      const mzFake = `data:image/jpeg;base64,${Buffer.concat([Buffer.from([0x4d, 0x5a]), Buffer.alloc(64)]).toString('base64')}`;
      assert.equal(mediaValidator.validateUploadedImagePayload({ dataUrlOrBase64: mzFake }).valid, false);

      const elfFake = `data:image/png;base64,${Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46]), Buffer.alloc(64)]).toString('base64')}`;
      assert.equal(mediaValidator.validateUploadedImagePayload({ dataUrlOrBase64: elfFake }).valid, false);

      const polyglotPng = Buffer.concat([VALID_PNG_BUFFER, Buffer.from('<script>alert(1)</script>')]);
      assert.equal(
        mediaValidator.validateUploadedImagePayload({
          dataUrlOrBase64: `data:image/png;base64,${polyglotPng.toString('base64')}`,
        }).valid,
        false
      );

      const svgData = `data:image/svg+xml;base64,${Buffer.from('<svg onload=alert(1)></svg>').toString('base64')}`;
      assert.equal(mediaValidator.validateUploadedImagePayload({ dataUrlOrBase64: svgData }).valid, false);

      const oversized = `data:image/png;base64,${VALID_PNG_BUFFER.toString('base64')}${'A'.repeat(310_000)}`;
      assert.equal(
        mediaValidator.validateUploadedImagePayload({ dataUrlOrBase64: oversized, enforceCatalogLimit: true }).valid,
        false
      );

      const validCheck = mediaValidator.validateUploadedImagePayload({
        dataUrlOrBase64: VALID_PNG_DATA_URL,
        declaredMime: 'image/png',
        fileName: 'olive-oil.png',
        enforceCatalogLimit: true,
      });
      assert.equal(validCheck.valid, true);
      assert.equal(validCheck.detectedMime, 'image/png');
    });

    // T18: WAF blocks XSS, SQLi, NoSQL operators, prototype pollution, path traversal, scanner UA; allows normal Arabic
    await runTest('T18', 'حظر هجمات XSS وSQLi وNoSQL وPrototype Pollution وتخطي المسارات دون تعطيل البحث العربي', async () => {
      const postWaf = async (body: unknown, ua = TEST_UA) =>
        fetch(`${baseUrl}/api/cart/validate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'User-Agent': ua },
          body: JSON.stringify(body),
        });

      assert.equal((await postWaf({ items: [{ label: '<script>alert(1)</script>' }] })).status, 403);
      assert.equal((await postWaf({ items: [{ label: "' UNION SELECT password FROM admins --" }] })).status, 403);
      assert.equal((await postWaf({ items: [{ price: { $gt: 0 } }] })).status, 403);
      assert.equal(
        (
          await fetch(`${baseUrl}/api/cart/validate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': TEST_UA },
            body: '{"items":[{"__proto__":{"isAdmin":true}}]}',
          })
        ).status,
        403
      );
      assert.equal((await postWaf({ items: [] }, 'sqlmap/1.7')).status, 403);
      assert.equal((await fetch(`${baseUrl}/../../.env`)).status, 403);

      // Malformed JSON -> 400 BAD_JSON
      const badJson = await fetch(`${baseUrl}/api/cart/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': TEST_UA },
        body: '{invalid-json',
      });
      assert.equal(badJson.status, 400);

      // Normal Arabic grocery query passes cleanly
      const normal = await postWaf({
        items: [{ id: '1', label: 'زيت زيتون بكر ممتاز 1 لتر أو عرض خاص', quantity: 1 }],
      });
      assert.equal(normal.status, 200);
    });

    // T19: Backups strip secrets and verify SHA-256 integrity
    await runTest('T19', 'إزالة الأسرار من النسخ الاحتياطية واكتشاف التعديل عبر SHA-256 ومنع path traversal', () => {
      const summary = securityStore.saveBackupSnapshot({
        trigger: 'manual',
        categories: [{ id: 'c1', name: 'ألبان' }],
        products: [{ id: 'p1', name: 'لبن', price: 2.0, apiKey: 'SECRET_SHOULD_STRIP' }],
        flyers: [],
        settings: {
          storeName: 'عمران مول',
          password: 'strip-me',
          passwordHash: 'strip-me',
          twoFactorSecretEnc: 'strip-me',
          vaultKeyHex: 'strip-me',
          sessionToken: 'strip-me',
          secret: 'strip-me',
        },
        ip: '10.0.2.1',
      });

      const backupPath = path.join(tmpDir, '.security', 'backups', `${summary.id}.json`);
      const diskText = fs.readFileSync(backupPath, 'utf8');
      assert.ok(!diskText.includes('SECRET_SHOULD_STRIP'));
      assert.ok(!diskText.includes('strip-me'));
      assert.ok(!diskText.includes('passwordHash'));
      assert.ok(!diskText.includes('twoFactorSecretEnc'));
      assert.ok(!diskText.includes('vaultKeyHex'));

      // Clean backup reads successfully
      const loaded = securityStore.readBackupById(summary.id, { ip: '10.0.2.1' });
      assert.ok(loaded);
      assert.equal(loaded!.integrityVerified, true);

      // Path traversal rejected
      assert.equal(securityStore.readBackupById('../../etc/passwd'), null);

      // Tampering a single field breaks SHA-256 and returns null
      const parsed = JSON.parse(diskText) as Record<string, unknown>;
      parsed.settings = { storeName: 'متجر مزور' };
      fs.writeFileSync(backupPath, JSON.stringify(parsed, null, 2), 'utf8');
      assert.equal(securityStore.readBackupById(summary.id, { ip: '10.0.2.1' }), null);
    });

    // T20: Brute-force lockout after 5 wrong attempts (423)
    await runTest('T20', 'قفل الدخول المؤقت (423) بعد 5 محاولات خاطئة متتالية', () => {
      const attackerIp = '198.51.100.77';
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) {
        const res = securityStore.loginAdminStep1({
          password: 'WrongPassword123!',
          ip: attackerIp,
          userAgent: TEST_UA,
        });
        statuses.push(res.ok ? 200 : res.status);
      }
      assert.deepEqual(statuses, [401, 401, 401, 401, 423, 423]);
      assert.equal(securityStore.checkLoginLockout(attackerIp).locked, true);
    });

    // T21: API Security Headers
    await runTest('T21', 'إرسال ترويسات الأمان الصارمة لمسارات API وعدم إظهار X-Powered-By', async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(res.headers.get('cache-control'), 'no-store');
      assert.equal(res.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
      assert.equal(res.headers.get('x-powered-by'), null);
    });

    // T22: Vault payload shape & deep equivalence checks
    await runTest('T22', 'التحقق من سلامة بنية الخزنة ومقارنة جميع حقول الأمان عند المزامنة', () => {
      const hashA = securityStore.hashSecretScrypt(STRONG_PASSWORD);
      const hashB = securityStore.hashSecretScrypt('RecCode-1111-2222');
      const hashC = securityStore.hashSecretScrypt('RecCode-3333-4444');
      const encValid = `${'a'.repeat(24)}:${'b'.repeat(32)}:${'c'.repeat(20)}`;

      const baseVault = {
        version: 1 as const,
        passwordHash: hashA,
        twoFactorEnabled: true,
        twoFactorSecretEnc: encValid,
        recoveryCodeHashes: [hashB],
        keyMode: 'env' as const,
        updatedAtIso: new Date().toISOString(),
      };
      assert.equal(vaultSync.isValidVaultPayloadShape(baseVault), true);
      assert.equal(
        vaultSync.isValidVaultPayloadShape({ ...baseVault, twoFactorSecretEnc: 'PLAIN_UNENCRYPTED_SECRET' }),
        false
      );
      assert.equal(
        vaultSync.isValidVaultPayloadShape({ ...baseVault, recoveryCodeHashes: ['not-scrypt'] }),
        false
      );
      assert.equal(vaultSync.areVaultPayloadsEquivalent(baseVault, { ...baseVault }), true);
      // Same length recoveryCodeHashes but different value must NOT be treated as equivalent
      assert.equal(
        vaultSync.areVaultPayloadsEquivalent(baseVault, { ...baseVault, recoveryCodeHashes: [hashC] }),
        false
      );
      assert.equal(
        vaultSync.areVaultPayloadsEquivalent(baseVault, { ...baseVault, twoFactorSecretEnc: undefined }),
        false
      );
    });

    // T23: POSIX file permissions on .security/ and credentials file
    await runTest('T23', 'التأكد من صلاحيات 0700 لمجلد .security و0600 لملف بيانات الإدارة', () => {
      const secDirMode = fs.statSync(path.join(tmpDir, '.security')).mode & 0o777;
      const credMode = fs.statSync(path.join(tmpDir, '.security', 'admin-credentials.json')).mode & 0o777;
      assert.equal(secDirMode, 0o700);
      assert.equal(credMode, 0o600);
    });

    // T24: WAF helper exports normalize/getAllowedOrigins safely (no spoofed X-Forwarded-Host)
    await runTest('T24', 'عدم قبول X-Forwarded-Host ضمن قائمة المصادر المسموحة في CSRF', () => {
      const fakeReq = {
        headers: {
          host: 'shop.emranmall.example',
          'x-forwarded-host': 'attacker.example',
          'x-forwarded-proto': 'https',
        },
        secure: true,
      } as unknown as import('express').Request;
      const allowed = wafMiddleware.getAllowedOrigins(fakeReq);
      assert.ok(allowed.has('https://shop.emranmall.example'));
      assert.ok(!allowed.has('https://attacker.example'));
      assert.ok(!allowed.has('http://shop.emranmall.example'));
    });

    // T25: restoreAdminVaultFromOwner strictly rejects plaintext 2FA, co-located vaultKeyHex, and incomplete 2FA; deduplicates recovery hashes
    await runTest('T25', 'رفض استعادة خزنة غير مشفرة أو تجمع vaultKeyHex أو ناقصة ومنع تكرار رموز الاسترداد', () => {
      const hashPwd = securityStore.hashSecretScrypt(STRONG_PASSWORD);
      const hashRecA = securityStore.hashSecretScrypt('RecA-1111-2222');
      const encValid = `${'a'.repeat(24)}:${'b'.repeat(32)}:${'c'.repeat(32)}`;
      const futureIso = new Date(origDateNow() + 60_000).toISOString();

      // Plaintext twoFactorSecretEnc rejected
      const badPlain = securityStore.restoreAdminVaultFromOwner(
        {
          version: 1,
          passwordHash: hashPwd,
          twoFactorEnabled: true,
          twoFactorSecretEnc: 'PLAIN_UNENCRYPTED_SECRET',
          recoveryCodeHashes: [hashRecA],
          keyMode: 'env',
          updatedAtIso: futureIso,
        },
        '10.0.3.1',
        'owner@example.test'
      );
      assert.equal(badPlain.ok, false);

      // Co-located vaultKeyHex + twoFactorSecretEnc rejected
      const badColocated = securityStore.restoreAdminVaultFromOwner(
        {
          version: 1,
          passwordHash: hashPwd,
          twoFactorEnabled: true,
          twoFactorSecretEnc: encValid,
          vaultKeyHex: 'f'.repeat(64),
          recoveryCodeHashes: [hashRecA],
          keyMode: 'vault',
          updatedAtIso: futureIso,
        },
        '10.0.3.1',
        'owner@example.test'
      );
      assert.equal(badColocated.ok, false);

      // twoFactorEnabled=true without twoFactorSecretEnc rejected (no silent downgrade)
      const badIncomplete = securityStore.restoreAdminVaultFromOwner(
        {
          version: 1,
          passwordHash: hashPwd,
          twoFactorEnabled: true,
          recoveryCodeHashes: [hashRecA],
          keyMode: 'env',
          updatedAtIso: futureIso,
        },
        '10.0.3.1',
        'owner@example.test'
      );
      assert.equal(badIncomplete.ok, false);

      // Duplicate recoveryCodeHashes MUST be strictly rejected (never silently stripped/deduped)
      const dupRejected = securityStore.restoreAdminVaultFromOwner(
        {
          version: 1,
          passwordHash: hashPwd,
          twoFactorEnabled: false,
          recoveryCodeHashes: [hashRecA, hashRecA],
          keyMode: 'env',
          updatedAtIso: futureIso,
        },
        '10.0.3.1',
        'owner@example.test'
      );
      assert.equal(dupRejected.ok, false);

      // Valid non-duplicate recoveryCodeHashes restores cleanly
      const validRestore = securityStore.restoreAdminVaultFromOwner(
        {
          version: 1,
          passwordHash: hashPwd,
          twoFactorEnabled: false,
          recoveryCodeHashes: [hashRecA],
          keyMode: 'env',
          updatedAtIso: futureIso,
        },
        '10.0.3.1',
        'owner@example.test'
      );
      assert.equal(validRestore.ok, true);
      const exported = securityStore.exportAdminVaultPayload();
      assert.ok(exported);
      assert.equal(exported!.recoveryCodeHashes.length, 1);
    });

    // T26: isValidVaultPayloadShape rejects duplicate recovery hashes and co-located vaultKeyHex
    await runTest('T26', 'رفض تكرار رموز الاسترداد أو تجاور vaultKeyHex مع twoFactorSecretEnc في فحص بنية الخزنة', () => {
      const hashPwd = securityStore.hashSecretScrypt(STRONG_PASSWORD);
      const hashRecA = securityStore.hashSecretScrypt('RecA-1111-2222');
      const encValid = `${'a'.repeat(24)}:${'b'.repeat(32)}:${'c'.repeat(32)}`;
      const base = {
        version: 1 as const,
        passwordHash: hashPwd,
        twoFactorEnabled: true,
        twoFactorSecretEnc: encValid,
        recoveryCodeHashes: [hashRecA],
        keyMode: 'env' as const,
        updatedAtIso: new Date().toISOString(),
      };
      assert.equal(vaultSync.isValidVaultPayloadShape(base), true);
      assert.equal(
        vaultSync.isValidVaultPayloadShape({ ...base, recoveryCodeHashes: [hashRecA, hashRecA] }),
        false
      );
      assert.equal(
        vaultSync.isValidVaultPayloadShape({ ...base, vaultKeyHex: 'f'.repeat(64) }),
        false
      );
    });

    // T27: changeAdminPassword validates weak newPassword before consuming TOTP step
    await runTest('T27', 'عدم استهلاك رمز TOTP عند إدخال كلمة مرور جديدة ضعيفة أثناء التغيير', async () => {
      const setupSess = securityStore.createAdminSession('10.0.3.2', TEST_UA, false);
      const setup = await securityStore.beginTwoFactorSetup('10.0.3.2');
      assert.equal(setup.ok, true);
      const sec = setup.manualKey!;
      const nowA = origDateNow();
      const conf = securityStore.confirmTwoFactorSetup(totp.generateTotpCode(sec, nowA), '10.0.3.2', setupSess.session.id);
      assert.equal(conf.ok, true);

      const nextMs = (Math.floor(nowA / 1000 / 30) + 2) * 30_000;
      Date.now = () => nextMs;
      try {
        const freshCode = totp.generateTotpCode(sec, nextMs);
        // Attempt with weak newPassword -> fails cleanly without consuming freshCode
        const weakAttempt = securityStore.changeAdminPassword({
          currentPassword: STRONG_PASSWORD,
          newPassword: 'short',
          totpCode: freshCode,
          currentSessionId: setupSess.session.id,
          userAgent: TEST_UA,
          ip: '10.0.3.2',
        });
        assert.equal(weakAttempt.ok, false);

        // Same freshCode still works on immediate retry with a strong password
        const validAttempt = securityStore.changeAdminPassword({
          currentPassword: STRONG_PASSWORD,
          newPassword: NEW_PASSWORD,
          totpCode: freshCode,
          currentSessionId: setupSess.session.id,
          userAgent: TEST_UA,
          ip: '10.0.3.2',
        });
        assert.equal(validAttempt.ok, true);
        assert.ok(validAttempt.sessionToken);
      } finally {
        Date.now = origDateNow;
      }
    });

    // T28: getTodayUTCISO returns canonical UTC YYYY-MM-DD
    await runTest('T28', 'مطابقة getTodayUTCISO لتاريخ الخادم العالمي UTC بصيغة YYYY-MM-DD', async () => {
      const storageUtils = await import(moduleUrl('src/utils/storage.ts'));
      const utcKey = storageUtils.getTodayUTCISO();
      assert.match(utcKey, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(utcKey, new Date().toISOString().slice(0, 10));
    });

    // T29: STATIC_RULE_CHECK (paired with real Emulator runs in npm run test:rules & firestoreRulesSecurityAudit)
    await runTest('T29', 'STATIC_RULE_CHECK: وجود ضوابط الثغرات في نص firestore.rules (ومنفّذة أيضاً على Emulator)', () => {
      const rules = fs.readFileSync(path.join(origCwd, 'firestore.rules'), 'utf8');
      assert.ok(rules.includes('isLeapYear(int(dateKey[0:4]))'), 'leap-year check missing');
      assert.ok(rules.includes('isCurrentUtcDateKey(dateKey)'), 'UTC date check missing');
      assert.ok(rules.includes('list.toSet().size() == list.size()'), 'unique recovery hash check missing');
      assert.ok(rules.includes('isValidRecoveryHashAt(list, 11)'), 'full recovery hash list check missing');
      assert.ok(rules.includes('function isValidStringList(l, maxSize)'), 'compact string list check missing');
      assert.ok(rules.includes("incoming().count <= 100000000"), 'dailyVisits/productSearches cap missing');
      assert.ok(rules.includes('isValidChannelCounter(incoming().textCount)'), 'searchStats update cap missing');
      assert.ok(rules.includes('exists(/databases/$(database)/documents/products/$(productId))'), 'productSearches exists check missing');
      assert.ok(rules.includes('existsAfter(/databases/$(database)/documents/categories/$(incoming().categoryId))'), 'flyers category check missing');
      assert.ok(rules.includes("!(('vaultKeyHex' in data) && ('twoFactorSecretEnc' in data))"), 'vaultKeyHex co-location guard missing');
      assert.ok(rules.includes('^[0-9a-fA-F]{24}:[0-9a-fA-F]{32}:[0-9a-fA-F]+$'), 'twoFactorSecretEnc envelope check missing');
      assert.ok(rules.includes('isOwnerAdmin()') && rules.includes('allow delete: if isVerifiedUser() && isValidId(uid) && isOwnerAdmin();'), 'owner-only admin management missing');
    });

    // T30: Concurrent HTTP TOTP replay — strictly 1 of 5 simultaneous requests succeeds
    await runTest('T30', 'منع إعادة استخدام رمز TOTP عند إرسال 5 طلبات HTTP متزامنة (ينجح طلب واحد فقط)', async () => {
      const freshTime = origDateNow() + 60_000;
      Date.now = () => freshTime;
      try {
        const credsPath = path.join(tmpDir, '.security', 'admin-credentials.json');
        const credsObj = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
        assert.equal(credsObj.twoFactorEnabled, true, '2FA should be enabled from prior test');
        // Enable fresh predictable 2FA secret for deterministic TOTP generation
        const begin = await securityStore.beginTwoFactorSetup('10.0.4.1');
        assert.equal(begin.ok, true);
        const secret = begin.manualKey!;
        const setupSess = securityStore.createAdminSession('10.0.4.1', TEST_UA, false);
        const setupCode = totp.generateTotpCode(secret, freshTime);
        const confirmed = securityStore.confirmTwoFactorSetup(setupCode, '10.0.4.1', setupSess.session.id);
        assert.equal(confirmed.ok, true);

        // Move to next 30s TOTP step and issue challenge token via HTTP login
        const loginTime = freshTime + 35_000;
        Date.now = () => loginTime;
        const loginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: sameOrigin, 'User-Agent': TEST_UA },
          body: JSON.stringify({ password: NEW_PASSWORD }),
        });
        assert.equal(loginRes.status, 200);
        const loginJson = (await loginRes.json()) as { requires2FA?: boolean; challengeToken?: string };
        assert.equal(loginJson.requires2FA, true);
        assert.ok(loginJson.challengeToken);

        const otpCode = totp.generateTotpCode(secret, loginTime);
        const responses = await Promise.all(
          Array.from({ length: 5 }, () =>
            fetch(`${baseUrl}/api/admin/auth/verify-2fa`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Origin: sameOrigin, 'User-Agent': TEST_UA },
              body: JSON.stringify({ challengeToken: loginJson.challengeToken, code: otpCode }),
            })
          )
        );
        const statuses = responses.map((r) => r.status);
        const okCount = statuses.filter((s) => s === 200).length;
        const failCount = statuses.filter((s) => s === 401).length;
        assert.equal(okCount, 1, `expected strictly 1 success, got statuses=${JSON.stringify(statuses)}`);
        assert.equal(failCount, 4, `expected strictly 4 rejections, got statuses=${JSON.stringify(statuses)}`);
      } finally {
        Date.now = origDateNow;
      }
    });

    // T31: Concurrent HTTP recovery code replay — strictly 1 of 5 succeeds & decrements count by exactly 1
    await runTest('T31', 'منع إعادة استخدام رمز الاسترداد عند إرسال 5 طلبات HTTP متزامنة', async () => {
      const t = origDateNow() + 180_000;
      Date.now = () => t;
      try {
        const begin = await securityStore.beginTwoFactorSetup('10.0.4.2');
        assert.equal(begin.ok, true);
        const setupSess = securityStore.createAdminSession('10.0.4.2', TEST_UA, false);
        const setupCode = totp.generateTotpCode(begin.manualKey!, t);
        const confirmed = securityStore.confirmTwoFactorSetup(setupCode, '10.0.4.2', setupSess.session.id);
        assert.equal(confirmed.ok, true);
        const rc = confirmed.recoveryCodes![0];
        const initialCount = confirmed.recoveryCodes!.length;

        const loginTime = t + 35_000;
        Date.now = () => loginTime;
        const loginRes = await fetch(`${baseUrl}/api/admin/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: sameOrigin, 'User-Agent': TEST_UA },
          body: JSON.stringify({ password: NEW_PASSWORD }),
        });
        assert.equal(loginRes.status, 200);
        const loginJson = (await loginRes.json()) as { challengeToken?: string };
        assert.ok(loginJson.challengeToken);

        const responses = await Promise.all(
          Array.from({ length: 5 }, () =>
            fetch(`${baseUrl}/api/admin/auth/verify-2fa`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', Origin: sameOrigin, 'User-Agent': TEST_UA },
              body: JSON.stringify({ challengeToken: loginJson.challengeToken, code: rc }),
            })
          )
        );
        const statuses = responses.map((r) => r.status);
        assert.equal(statuses.filter((s) => s === 200).length, 1, `expected 1 success, got ${JSON.stringify(statuses)}`);
        assert.equal(statuses.filter((s) => s === 401).length, 4, `expected 4 failures, got ${JSON.stringify(statuses)}`);
        const afterVault = securityStore.exportAdminVaultPayload();
        assert.ok(afterVault);
        assert.equal(afterVault.recoveryCodeHashes.length, initialCount - 1);
      } finally {
        Date.now = origDateNow;
      }
    });

    // T32: restoreAdminVaultFromOwner strictly rejects missing/invalid/duplicate/>12 recoveryCodeHashes without mutating local creds
    await runTest('T32', 'رفض restoreAdminVaultFromOwner لأي خزنة تحوي recoveryCodeHashes ناقصة أو تالفة أو مكررة أو >12 وقبول [] القديمة', () => {
      const before = securityStore.exportAdminVaultPayload();
      assert.ok(before && before.recoveryCodeHashes.length >= 1);
      const validHash = before.recoveryCodeHashes[0];
      const validHash2 = before.recoveryCodeHashes[1];
      const futureIso = '2099-01-01T00:00:00.000Z';

      const base = {
        version: 1,
        passwordHash: before.passwordHash,
        twoFactorEnabled: false,
        keyMode: 'env',
        updatedAtIso: futureIso,
      };

      const badCases: Array<[string, Record<string, unknown>]> = [
        ['missing', { ...base }],
        ['non-array', { ...base, recoveryCodeHashes: 'not-an-array' }],
        ['non-string item', { ...base, recoveryCodeHashes: [validHash, 123] }],
        ['malformed item', { ...base, recoveryCodeHashes: [validHash, 'scrypt:bad'] }],
        ['empty string item', { ...base, recoveryCodeHashes: [''] }],
        ['duplicate items', { ...base, recoveryCodeHashes: [validHash, validHash] }],
        [
          'more than 12',
          {
            ...base,
            recoveryCodeHashes: Array.from({ length: 13 }, (_, i) =>
              `scrypt:${(i + 1).toString(16).padStart(64, '0')}:${(i + 1).toString(16).padStart(128, '0')}`
            ),
          },
        ],
      ];

      for (const [label, payload] of badCases) {
        const res = securityStore.restoreAdminVaultFromOwner(payload, '10.0.4.3', 'ramadanmansor17@gmail.com');
        assert.equal(res.ok, false, `expected rejection for ${label}`);
        const after = securityStore.exportAdminVaultPayload();
        assert.equal(after?.updatedAtIso, before.updatedAtIso, `local vault must remain unchanged after ${label}`);
      }

      // Valid non-duplicate subset should still validate shape cleanly (test without overwriting by using older timestamp)
      const keepLocal = securityStore.restoreAdminVaultFromOwner(
        { ...base, recoveryCodeHashes: [validHash, validHash2], updatedAtIso: '2020-01-01T00:00:00.000Z' },
        '10.0.4.3',
        'ramadanmansor17@gmail.com'
      );
      assert.equal(keepLocal.ok, true);
      assert.equal(keepLocal.action, 'kept_local');

      // Valid legacy empty array [] is accepted cleanly
      const legacyEmpty = securityStore.restoreAdminVaultFromOwner(
        { ...base, recoveryCodeHashes: [], updatedAtIso: '2020-01-01T00:00:00.000Z' },
        '10.0.4.3',
        'ramadanmansor17@gmail.com'
      );
      assert.equal(legacyEmpty.ok, true);
      assert.equal(legacyEmpty.action, 'kept_local');
    });

    // T33: exportAdminVaultPayload refuses to silently strip corrupted recoveryCodeHashes, and isValidVaultPayloadShape rejects them
    await runTest('T33', 'رفض exportAdminVaultPayload وisValidVaultPayloadShape للبصمات التالفة أو المكررة أو المتجاورة مع vaultKeyHex', () => {
      const credsFile = path.join(tmpDir, '.security', 'admin-credentials.json');
      const backupRaw = fs.readFileSync(credsFile, 'utf8');
      try {
        const parsed = JSON.parse(backupRaw);
        const h1 = parsed.recoveryCodeHashes[0];
        assert.equal(vaultSync.isValidVaultPayloadShape({
          version: 1,
          passwordHash: parsed.passwordHash,
          twoFactorEnabled: false,
          recoveryCodeHashes: [h1, h1],
          keyMode: 'env',
          updatedAtIso: new Date().toISOString(),
        }), false);
        assert.equal(vaultSync.isValidVaultPayloadShape({
          version: 1,
          passwordHash: parsed.passwordHash,
          twoFactorEnabled: false,
          twoFactorSecretEnc: parsed.twoFactorSecretEnc,
          vaultKeyHex: 'a'.repeat(64),
          recoveryCodeHashes: [h1],
          keyMode: 'vault',
          updatedAtIso: new Date().toISOString(),
        }), false);

        parsed.recoveryCodeHashes = [h1, 'CORRUPT_ENTRY'];
        fs.writeFileSync(credsFile, JSON.stringify(parsed, null, 2), { mode: 0o600 });
        assert.equal(securityStore.exportAdminVaultPayload(), null, 'export must return null rather than silently stripping corrupt entry');
      } finally {
        fs.writeFileSync(credsFile, backupRaw, { mode: 0o600 });
      }
    });

    // T34: All 2FA disable, recovery-code, Google-owner recovery, and password-change paths revoke old active sessions
    await runTest('T34', 'إبطال الجلسات القديمة فعلياً في مسارات disableTwoFactor وrecover(code/google) وchangeAdminPassword', async () => {
      const t0 = origDateNow() + 300_000;
      Date.now = () => t0;
      const origFetch = globalThis.fetch;
      try {
        const begin = await securityStore.beginTwoFactorSetup('10.0.4.4');
        assert.equal(begin.ok, true);
        const secret = begin.manualKey!;
        const sInit = securityStore.createAdminSession('10.0.4.4', TEST_UA, false);
        const confirm = securityStore.confirmTwoFactorSetup(totp.generateTotpCode(secret, t0), '10.0.4.4', sInit.session.id);
        assert.equal(confirm.ok, true);
        const rc = confirm.recoveryCodes![0];

        // 1) changeAdminPassword invalidates old session and rotates token
        const t1 = t0 + 35_000;
        Date.now = () => t1;
        const oldSess1 = securityStore.createAdminSession('10.0.4.4', TEST_UA, true);
        const chg = securityStore.changeAdminPassword({
          currentPassword: NEW_PASSWORD,
          newPassword: STRONG_PASSWORD,
          totpCode: totp.generateTotpCode(secret, t1),
          currentSessionId: oldSess1.session.id,
          userAgent: TEST_UA,
          ip: '10.0.4.4',
        });
        assert.equal(chg.ok, true);
        assert.equal(securityStore.verifySessionBearerToken(`Bearer ${oldSess1.token}`, TEST_UA).valid, false, 'old session must be revoked after password change');
        assert.equal(securityStore.verifySessionBearerToken(`Bearer ${chg.sessionToken!}`, TEST_UA).valid, true, 'rotated session must be valid');

        // 2) disableTwoFactor invalidates all sessions
        const t2 = t1 + 35_000;
        Date.now = () => t2;
        const oldSess2 = securityStore.createAdminSession('10.0.4.4', TEST_UA, true);
        const dis = securityStore.disableTwoFactor(STRONG_PASSWORD, totp.generateTotpCode(secret, t2), '10.0.4.4');
        assert.equal(dis.ok, true);
        assert.equal(securityStore.verifySessionBearerToken(`Bearer ${oldSess2.token}`, TEST_UA).valid, false, 'session must be revoked after disableTwoFactor');

        // Re-enable 2FA to grab fresh recovery code for path 3
        const t3 = t2 + 35_000;
        Date.now = () => t3;
        const begin2 = await securityStore.beginTwoFactorSetup('10.0.4.4');
        const sInit2 = securityStore.createAdminSession('10.0.4.4', TEST_UA, false);
        const confirm2 = securityStore.confirmTwoFactorSetup(totp.generateTotpCode(begin2.manualKey!, t3), '10.0.4.4', sInit2.session.id);
        assert.equal(confirm2.ok, true);
        const rc2 = confirm2.recoveryCodes![0];

        // 3) recoverAdminWithRecoveryCode invalidates all sessions
        const oldSess3 = securityStore.createAdminSession('10.0.4.4', TEST_UA, true);
        const recCode = securityStore.recoverAdminWithRecoveryCode({
          recoveryCode: rc2,
          newPassword: NEW_PASSWORD,
          ip: '10.0.4.4',
        });
        assert.equal(recCode.ok, true);
        assert.equal(securityStore.verifySessionBearerToken(`Bearer ${oldSess3.token}`, TEST_UA).valid, false, 'session must be revoked after recovery-code reset');

        // 4) recoverAdminWithFirebaseOwnerIdToken (mocked lookup) invalidates all sessions
        const oldSess4 = securityStore.createAdminSession('10.0.4.4', TEST_UA, true);
        globalThis.fetch = (async () =>
          new Response(
            JSON.stringify({ users: [{ email: 'ramadanmansor17@gmail.com', emailVerified: true }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )) as typeof fetch;
        const recGoogle = await securityStore.recoverAdminWithFirebaseOwnerIdToken({
          idToken: 'mock-valid-owner-token',
          firebaseApiKey: 'mock-key',
          ownerEmail: 'ramadanmansor17@gmail.com',
          newPassword: STRONG_PASSWORD,
          ip: '10.0.4.4',
        });
        assert.equal(recGoogle.ok, true);
        assert.equal(securityStore.verifySessionBearerToken(`Bearer ${oldSess4.token}`, TEST_UA).valid, false, 'session must be revoked after Google owner recovery');
        assert.ok(rc, 'initial recovery code verified');
      } finally {
        globalThis.fetch = origFetch;
        Date.now = origDateNow;
      }
    });

    // T35: enforceAuthoritativeAssistantCatalog blocks fake, hidden-category, inactive, hideFromSearch, and expired-offer products
    await runTest('T35', 'منع وصول المنتجات الوهمية أو المخفية أو غير النشطة أو المنتهية عروضها إلى Gemini في catalogGuard', () => {
      catalogGuard.applyAdminCatalogSnapshot({
        categories: [
          { id: 'cat-oil', name: 'الزيوت والتموين', isHidden: false, createdAt: '2026-01-01' },
          { id: 'cat-hidden', name: 'قسم مخفي', isHidden: true, createdAt: '2026-01-01' },
        ],
        products: [
          {
            id: 'prod-ok', name: 'زيت أصلي', price: 9.25, oldPrice: 11, categoryId: 'cat-oil',
            imageUrl: '', isActive: true, isSpecialOffer: true, isNew: false, sortOrder: 1,
            createdAt: '2026-01-01', updatedAt: '2026-01-01',
          },
          {
            id: 'prod-inactive', name: 'معطل', price: 1, categoryId: 'cat-oil',
            imageUrl: '', isActive: false, isSpecialOffer: false, isNew: false, sortOrder: 2,
            createdAt: '2026-01-01', updatedAt: '2026-01-01',
          },
          {
            id: 'prod-hidden-cat', name: 'بقسم مخفي', price: 2, categoryId: 'cat-hidden',
            imageUrl: '', isActive: true, isSpecialOffer: false, isNew: false, sortOrder: 3,
            createdAt: '2026-01-01', updatedAt: '2026-01-01',
          },
          {
            id: 'prod-hidden-search', name: 'مخفي من البحث', price: 3, categoryId: 'cat-oil',
            imageUrl: '', hideFromSearch: true, isActive: true, isSpecialOffer: false, isNew: false, sortOrder: 4,
            createdAt: '2026-01-01', updatedAt: '2026-01-01',
          },
          {
            id: 'prod-expired', name: 'عرض منتهي', price: 4, categoryId: 'cat-oil',
            imageUrl: '', offerEndDate: '2020-01-01', isActive: true, isSpecialOffer: true, isNew: false, sortOrder: 5,
            createdAt: '2026-01-01', updatedAt: '2026-01-01',
          },
        ],
      });

      const res = catalogGuard.enforceAuthoritativeAssistantCatalog([
        { id: 'prod-ok', name: 'زيت مزور', price: 0.01, category: 'وهمي' },
        { id: 'prod-ok', name: 'مكرر', price: 9.25, category: 'الزيوت والتموين' },
        { id: 'prod-fake-999', name: 'وهمي', price: 0.1, category: 'وهمي' },
        { id: 'prod-inactive', name: 'معطل', price: 1, category: 'الزيوت والتموين' },
        { id: 'prod-hidden-cat', name: 'بقسم مخفي', price: 2, category: 'قسم مخفي' },
        { id: 'prod-hidden-search', name: 'مخفي من البحث', price: 3, category: 'الزيوت والتموين' },
        { id: 'prod-expired', name: 'عرض منتهي', price: 4, category: 'الزيوت والتموين' },
      ], '10.0.4.5');

      assert.equal(res.items.length, 1);
      assert.equal(res.items[0].id, 'prod-ok');
      assert.equal(res.items[0].name, 'زيت أصلي');
      assert.equal(res.items[0].price, 9.25);
      assert.equal(res.items[0].category, 'الزيوت والتموين');
      assert.equal(res.droppedFakeCount, 1);
      assert.equal(res.tamperingDetected, true);
    });

    // T36: Production ADMIN_SESSION_SECRET readiness check
    await runTest('T36', 'فحص جاهزية ADMIN_SESSION_SECRET في بيئة الإنتاج وغياب REDIS_URL (وضع العقدة الواحدة)', () => {
      const prevEnv = process.env.NODE_ENV;
      const prevSec = process.env.ADMIN_SESSION_SECRET;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.ADMIN_SESSION_SECRET;
        assert.equal(securityStore.isAdminSessionSecretReady(), false);
        process.env.ADMIN_SESSION_SECRET = 'short';
        assert.equal(securityStore.isAdminSessionSecretReady(), false);
        process.env.ADMIN_SESSION_SECRET = 'ProdSecret_EmranMall_2026_9876543210_FixedAndStrong';
        assert.equal(securityStore.isAdminSessionSecretReady(), true);
        // Document current runtime state honestly: Redis is NOT configured in this environment
        assert.equal(Boolean(process.env.REDIS_URL?.trim()), false);
      } finally {
        process.env.NODE_ENV = prevEnv;
        if (prevSec === undefined) delete process.env.ADMIN_SESSION_SECRET;
        else process.env.ADMIN_SESSION_SECRET = prevSec;
      }
    });

    // T37: One-time legacy vault migration separates vaultKeyHex out of Firestore cleanly while keeping strict restore rejection intact
    await runTest('T37', 'ترقية الخزنة القديمة تفصل vaultKeyHex إلى ملف 0600 أو تعيد التشفير بـ ADMIN_SESSION_SECRET مع إبقاء رفض الاستعادة العادية', async () => {
      const cryptoMod = await import('crypto');
      const legacyKeyBuf = cryptoMod.randomBytes(32);
      const legacyKeyHex = legacyKeyBuf.toString('hex');
      const rawTotpSecret = 'JBSWY3DPEHPK3PXP';
      const iv = cryptoMod.randomBytes(12);
      const cipher = cryptoMod.createCipheriv('aes-256-gcm', legacyKeyBuf, iv);
      const encrypted = Buffer.concat([cipher.update(rawTotpSecret, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      const legacyEnc = `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;

      const hashPwd = securityStore.hashSecretScrypt(STRONG_PASSWORD);
      const hashRecA = securityStore.hashSecretScrypt('LegacyRec-1111-2222');
      const futureIso = '2099-06-01T00:00:00.000Z';

      const legacyVault = {
        version: 1,
        passwordHash: hashPwd,
        twoFactorEnabled: true,
        twoFactorSecretEnc: legacyEnc,
        vaultKeyHex: legacyKeyHex,
        recoveryCodeHashes: [hashRecA],
        keyMode: 'vault',
        updatedAtIso: futureIso,
      };

      // Normal restore MUST keep rejecting co-located vaultKeyHex + twoFactorSecretEnc
      const rejectedNormal = securityStore.restoreAdminVaultFromOwner(legacyVault, '10.0.5.1', 'owner@example.test');
      assert.equal(rejectedNormal.ok, false);
      assert.equal(rejectedNormal.code, 'LEGACY_VAULT_KEY_COLOCATED');

      // Migration MUST reject corrupt/duplicate recoveryCodeHashes
      const badRecMigration = securityStore.migrateLegacyAdminVaultFromOwner(
        { ...legacyVault, recoveryCodeHashes: [hashRecA, hashRecA] },
        '10.0.5.1',
        'owner@example.test'
      );
      assert.equal(badRecMigration.ok, false);

      // Migration MUST refuse downgrading newer local credentials
      const downgradeAttempt = securityStore.migrateLegacyAdminVaultFromOwner(
        { ...legacyVault, updatedAtIso: '2020-01-01T00:00:00.000Z' },
        '10.0.5.1',
        'owner@example.test'
      );
      assert.equal(downgradeAttempt.ok, false);
      assert.equal(downgradeAttempt.code, 'LOCAL_CREDENTIALS_NEWER');

      // Migration MUST reject wrong vaultKeyHex without overwriting credentials
      const wrongKeyMigration = securityStore.migrateLegacyAdminVaultFromOwner(
        { ...legacyVault, vaultKeyHex: 'a'.repeat(64) },
        '10.0.5.1',
        'owner@example.test'
      );
      assert.equal(wrongKeyMigration.ok, false);
      assert.equal(wrongKeyMigration.code, 'TWO_FACTOR_DECRYPT_FAILED');

      const prevEnv = process.env.NODE_ENV;
      const prevSec = process.env.ADMIN_SESSION_SECRET;
      const masterKeyPath = path.join(tmpDir, '.security', 'master.key');

      try {
        // Case A: Vault mode (no ADMIN_SESSION_SECRET in dev) -> writes 0600 master.key, strips vaultKeyHex from cleanedVault
        process.env.NODE_ENV = 'development';
        delete process.env.ADMIN_SESSION_SECRET;
        if (fs.existsSync(masterKeyPath)) fs.unlinkSync(masterKeyPath);

        const migratedDev = securityStore.migrateLegacyAdminVaultFromOwner(
          legacyVault,
          '10.0.5.1',
          'owner@example.test'
        );
        assert.equal(migratedDev.ok, true, `migratedDev failed: ${migratedDev.code || ''} ${migratedDev.error || ''}`);
        assert.equal(migratedDev.twoFactorEnabled, true, 'migratedDev.twoFactorEnabled');
        assert.ok(migratedDev.cleanedVault, 'migratedDev.cleanedVault');
        assert.equal('vaultKeyHex' in migratedDev.cleanedVault!, false, 'cleanedVault must not contain vaultKeyHex');
        assert.equal(migratedDev.cleanedVault!.keyMode, 'vault', 'cleanedVault.keyMode dev');
        assert.equal(fs.readFileSync(masterKeyPath, 'utf8').trim(), legacyKeyHex, 'master.key content');
        assert.equal(fs.statSync(masterKeyPath).mode & 0o777, 0o600, 'master.key mode');

        // Verify login + real TOTP code succeeds immediately after migration (use fresh step past earlier replay tests)
        const freshMs = origDateNow() + 600_000;
        Date.now = () => freshMs;
        try {
          const step1 = securityStore.loginAdminStep1({ password: STRONG_PASSWORD, ip: '10.0.5.2', userAgent: TEST_UA });
          assert.equal(step1.ok, true, `step1 failed: ${step1.ok ? '' : step1.error}`);
          assert.equal(step1.ok && step1.requires2FA, true, 'step1.requires2FA');
          if (step1.ok && step1.requires2FA) {
            const validCode = totp.generateTotpCode(rawTotpSecret, freshMs);
            const step2 = securityStore.verifyAdminTwoFactorStep({
              challengeToken: step1.challengeToken,
              code: validCode,
              ip: '10.0.5.2',
              userAgent: TEST_UA,
            });
            assert.equal(step2.ok, true, `step2 failed: ${step2.ok ? '' : step2.error}`);
          }
        } finally {
          Date.now = origDateNow;
        }

        // Case B: Env mode (ADMIN_SESSION_SECRET configured) -> re-encrypts in memory without touching master.key
        if (fs.existsSync(masterKeyPath)) fs.unlinkSync(masterKeyPath);
        process.env.ADMIN_SESSION_SECRET = 'ProdSecret_EmranMall_2026_9876543210_FixedAndStrong';
        const migratedEnv = securityStore.migrateLegacyAdminVaultFromOwner(
          { ...legacyVault, updatedAtIso: '2099-06-02T00:00:00.000Z' },
          '10.0.5.3',
          'owner@example.test'
        );
        assert.equal(migratedEnv.ok, true, `migratedEnv failed: ${migratedEnv.code || ''} ${migratedEnv.error || ''}`);
        assert.equal(migratedEnv.twoFactorEnabled, true, 'migratedEnv.twoFactorEnabled');
        assert.ok(migratedEnv.cleanedVault, 'migratedEnv.cleanedVault');
        assert.equal(migratedEnv.cleanedVault!.keyMode, 'env', 'cleanedVault.keyMode env');
        assert.equal('vaultKeyHex' in migratedEnv.cleanedVault!, false, 'env cleanedVault must not contain vaultKeyHex');
        assert.notEqual(migratedEnv.cleanedVault!.twoFactorSecretEnc, legacyEnc, 'env re-encryption must rotate envelope');
        assert.equal(fs.existsSync(masterKeyPath), false, 'env mode must not write master.key');
      } finally {
        process.env.NODE_ENV = prevEnv;
        if (prevSec === undefined) delete process.env.ADMIN_SESSION_SECRET;
        else process.env.ADMIN_SESSION_SECRET = prevSec;
      }
    });
  } finally {
    Date.now = origDateNow;
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    process.chdir(origCwd);
    if (origNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = origNodeEnv;
    if (origSessionSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = origSessionSecret;
    if (origPlainPass === undefined) delete process.env.ADMIN_PASSWORD;
    else process.env.ADMIN_PASSWORD = origPlainPass;
    if (origPassHash === undefined) delete process.env.ADMIN_PASSWORD_HASH;
    else process.env.ADMIN_PASSWORD_HASH = origPassHash;
    if (origAllowedOrigins === undefined) delete process.env.ALLOWED_ORIGINS;
    else process.env.ALLOWED_ORIGINS = origAllowedOrigins;
    if (origAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = origAppUrl;

    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  console.log(`\nSecurity Hardening Suite Summary: TOTAL=${results.length} PASS=${passedCount} FAIL=${failedCount}`);
  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Fatal test suite error:', err);
  process.exitCode = 1;
});
