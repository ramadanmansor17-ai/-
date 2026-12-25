import { useEffect, useState, type FormEvent } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import {
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  KeyRound,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { auth, googleProvider, OWNER_EMAIL } from '../lib/firebase';
import {
  bootstrapAdminPasswordAPI,
  getAdminAuthStatusAPI,
  loginAdminStep1API,
  recoverWithGoogleOwnerTokenAPI,
  recoverWithRecoveryCodeAPI,
  verifyAdmin2FAAPI,
} from '../lib/adminSecurityClient';
import {
  migrateLegacyOwnerVaultAndRestore,
  saveAdminVaultToFirestore,
  tryRestoreVaultForOwner,
} from '../lib/adminVaultSync';

interface AdminAuthGateProps {
  storeName: string;
  onAuthenticated: () => void;
  onBackToStore: () => void;
}

type GateStep = 'loading' | 'owner-verify' | 'bootstrap' | 'password' | '2fa' | 'recover';
type RecoverMethod = 'google' | 'code';

export function AdminAuthGate({
  storeName,
  onAuthenticated,
  onBackToStore,
}: AdminAuthGateProps) {
  const [step, setStep] = useState<GateStep>('loading');
  const [twoFactorConfigured, setTwoFactorConfigured] = useState(false);
  const [verifiedOwnerToken, setVerifiedOwnerToken] = useState<string>('');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [challengeToken, setChallengeToken] = useState('');
  const [totpCode, setTotpCode] = useState('');

  // Recovery states
  const [recoverMethod, setRecoverMethod] = useState<RecoverMethod>('google');
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [recoverNewPassword, setRecoverNewPassword] = useState('');
  const [recoverConfirmPassword, setRecoverConfirmPassword] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [lockoutSec, setLockoutSec] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [legacyVaultNeedsMigration, setLegacyVaultNeedsMigration] = useState(false);

  const attemptOwnerVaultRestore = async (): Promise<boolean> => {
    const outcome = await tryRestoreVaultForOwner();
    if (outcome.status === 'restored') {
      setLegacyVaultNeedsMigration(false);
      setTwoFactorConfigured(outcome.twoFactorEnabled);
      setInfoNotice(
        outcome.twoFactorEnabled
          ? 'تمت استعادة كلمة المرور والمصادقة الثنائية (2FA) المحفوظة سحابياً بنجاح. يمكنك الدخول الآن.'
          : 'تمت استعادة كلمة المرور المحفوظة سحابياً بنجاح. يمكنك الدخول الآن.'
      );
      setStep('password');
      return true;
    }
    if (outcome.status === 'needs_first_setup') {
      setLegacyVaultNeedsMigration(false);
      setVerifiedOwnerToken(outcome.ownerIdToken);
      setStep('bootstrap');
      return true;
    }
    if (outcome.status === 'legacy_colocated') {
      setLegacyVaultNeedsMigration(true);
      setError(outcome.message);
      setStep('owner-verify');
      return false;
    }
    if (outcome.status === 'error') {
      setLegacyVaultNeedsMigration(false);
      setError(outcome.message);
      setStep('owner-verify');
      return false;
    }
    setLegacyVaultNeedsMigration(false);
    setStep('owner-verify');
    return false;
  };

  const loadStatus = async () => {
    setError(null);
    try {
      const status = await getAdminAuthStatusAPI();
      setTwoFactorConfigured(status.twoFactorEnabled);
      if (status.needsBootstrap) {
        try {
          await auth.authStateReady();
        } catch {
          // ignore readiness errors
        }
        await attemptOwnerVaultRestore();
      } else {
        setStep('password');
      }
    } catch {
      setStep('password');
    }
  };

  useEffect(() => {
    void loadStatus();
  }, []);

  useEffect(() => {
    if (lockoutSec <= 0) return;
    const timer = window.setInterval(() => {
      setLockoutSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSec]);

  const handleOwnerGoogleVerify = async () => {
    setError(null);
    setInfoNotice(null);
    setSubmitting(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (!result.user.emailVerified || result.user.email?.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
        await signOut(auth);
        setError('حساب Google المختار ليس هو الحساب المعتمد لمالك المتجر.');
        return;
      }
      await attemptOwnerVaultRestore();
    } catch (err) {
      setError(
        err instanceof Error && !err.message.includes('popup-closed')
          ? err.message
          : 'تعذّر إتمام التحقق بحساب Google للمالك. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleMigrateLegacyVault = async () => {
    setError(null);
    setInfoNotice(null);
    setSubmitting(true);
    try {
      if (!auth.currentUser) {
        const result = await signInWithPopup(auth, googleProvider);
        if (!result.user.emailVerified || result.user.email?.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
          await signOut(auth);
          setError('حساب Google المختار ليس هو الحساب المعتمد لمالك المتجر.');
          return;
        }
      }
      const outcome = await migrateLegacyOwnerVaultAndRestore();
      if (outcome.status === 'needs_owner_signin') {
        const result = await signInWithPopup(auth, googleProvider);
        if (!result.user.emailVerified || result.user.email?.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
          await signOut(auth);
          setError('حساب Google المختار ليس هو الحساب المعتمد لمالك المتجر.');
          return;
        }
        const retry = await migrateLegacyOwnerVaultAndRestore();
        if (retry.status === 'migrated') {
          setLegacyVaultNeedsMigration(false);
          setTwoFactorConfigured(retry.twoFactorEnabled);
          setInfoNotice(
            retry.twoFactorEnabled
              ? 'تمت ترقية الخزنة القديمة وإزالة المفتاح من السحابة بنجاح مع الاحتفاظ بكلمة المرور والمصادقة الثنائية (2FA).'
              : 'تمت ترقية الخزنة القديمة وإزالة المفتاح من السحابة بنجاح مع الاحتفاظ بكلمة المرور.'
          );
          setStep('password');
          return;
        }
        setError(retry.status === 'error' ? retry.message : 'تعذّر ترقية الخزنة القديمة.');
        return;
      }
      if (outcome.status === 'migrated') {
        setLegacyVaultNeedsMigration(false);
        setTwoFactorConfigured(outcome.twoFactorEnabled);
        setInfoNotice(
          outcome.twoFactorEnabled
            ? 'تمت ترقية الخزنة القديمة وإزالة المفتاح من السحابة بنجاح مع الاحتفاظ بكلمة المرور والمصادقة الثنائية (2FA).'
            : 'تمت ترقية الخزنة القديمة وإزالة المفتاح من السحابة بنجاح مع الاحتفاظ بكلمة المرور.'
        );
        setStep('password');
        return;
      }
      setError(outcome.message);
    } catch (err) {
      setError(
        err instanceof Error && !err.message.includes('popup-closed')
          ? err.message
          : 'تعذّر إتمام ترقية الخزنة القديمة. يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrapSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!verifiedOwnerToken) {
      setStep('owner-verify');
      setError('يرجى التحقق بحساب Google للمالك أولاً قبل تعيين كلمة المرور.');
      return;
    }
    if (password.trim().length < 14) {
      setError('يجب أن تتكون كلمة المرور من 14 خانة على الأقل مع حروف كبيرة وصغيرة وأرقام ورموز.');
      return;
    }
    if (password !== confirmPassword) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }

    setSubmitting(true);
    try {
      const ownerToken = auth.currentUser
        ? await auth.currentUser.getIdToken(true)
        : verifiedOwnerToken;
      const bootstrapRes = await bootstrapAdminPasswordAPI(password.trim(), ownerToken);
      if (bootstrapRes.vault) {
        await saveAdminVaultToFirestore(bootstrapRes.vault);
      }
      const res = await loginAdminStep1API(password.trim());
      if (res.requires2FA) {
        setChallengeToken(res.challengeToken);
        setStep('2fa');
      } else {
        onAuthenticated();
      }
    } catch (err) {
      const typed = err as Error & { code?: string };
      if (typed.code === 'OWNER_VERIFICATION_REQUIRED' || typed.code === 'OWNER_ONLY') {
        setVerifiedOwnerToken('');
        setStep('owner-verify');
      }
      setError(err instanceof Error ? err.message : 'تعذّر حفظ كلمة المرور.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);

    if (!password.trim()) {
      setError('يرجى إدخال كلمة المرور.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginAdminStep1API(password);
      if (res.requires2FA) {
        setChallengeToken(res.challengeToken);
        setTotpCode('');
        setPassword('');
        setStep('2fa');
        return;
      }
      setPassword('');
      onAuthenticated();
    } catch (err) {
      const typed = err as Error & { status?: number; code?: string; retryAfterSec?: number };
      if (typed.code === 'NEEDS_BOOTSTRAP') {
        await attemptOwnerVaultRestore();
        return;
      }
      if (typed.retryAfterSec && typed.retryAfterSec > 0) {
        setLockoutSec(typed.retryAfterSec);
      }
      setError(typed.message || 'تعذّر التحقق من كلمة المرور.');
    } finally {
      setSubmitting(false);
    }
  };

  const handle2FASubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = totpCode.trim();
    if (!cleaned) {
      setError('يرجى إدخال رمز التحقق المكوّن من 6 أرقام أو رمز الاسترداد.');
      return;
    }

    setSubmitting(true);
    try {
      await verifyAdmin2FAAPI(challengeToken, cleaned);
      setTotpCode('');
      setChallengeToken('');
      onAuthenticated();
    } catch (err) {
      const typed = err as Error & { code?: string };
      setError(typed.message || 'رمز التحقق غير صحيح.');
      if (
        typed.code === 'CHALLENGE_EXPIRED' ||
        typed.code === 'INVALID_CHALLENGE' ||
        typed.code === 'ACCOUNT_LOCKED'
      ) {
        setChallengeToken('');
        setStep('password');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);

    if (recoverNewPassword.trim().length < 14) {
      setError('يجب أن تتكون كلمة المرور الجديدة من 14 خانة على الأقل مع حروف كبيرة وصغيرة وأرقام ورموز.');
      return;
    }
    if (recoverNewPassword !== recoverConfirmPassword) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }

    setSubmitting(true);
    try {
      if (recoverMethod === 'code') {
        if (!recoveryCodeInput.trim()) {
          setError('يرجى إدخال أحد رموز الاسترداد الاحتياطية.');
          setSubmitting(false);
          return;
        }
        await recoverWithRecoveryCodeAPI(recoveryCodeInput.trim(), recoverNewPassword.trim());
      } else {
        const result = await signInWithPopup(auth, googleProvider);
        if (!result.user.emailVerified || result.user.email?.toLowerCase() !== OWNER_EMAIL) {
          await signOut(auth);
          setError('حساب Google المختار ليس هو الحساب المعتمد لمالك المتجر.');
          setSubmitting(false);
          return;
        }
        const idToken = await result.user.getIdToken();
        const recRes = await recoverWithGoogleOwnerTokenAPI(idToken, recoverNewPassword.trim());
        if (recRes.vault) {
          await saveAdminVaultToFirestore(recRes.vault);
        }
      }

      setRecoveryCodeInput('');
      setRecoverNewPassword('');
      setRecoverConfirmPassword('');
      setStep('password');
      setInfoNotice('تم تعيين كلمة المرور الجديدة بنجاح. يمكنك الآن تسجيل الدخول.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر إتمام استعادة الحساب.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-[#FAF6F2] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-[#E6DDD5] bg-white p-7 sm:p-9 shadow-sm">
        <div className="mb-6 flex items-center justify-between">
          <div className="emran-card-gradient flex h-12 w-12 items-center justify-center rounded-xl text-white shadow-xs">
            {step === '2fa' ? (
              <ShieldCheck className="h-5 w-5" />
            ) : step === 'recover' ? (
              <KeyRound className="h-5 w-5" />
            ) : (
              <Lock className="h-5 w-5" />
            )}
          </div>
          <button
            type="button"
            onClick={onBackToStore}
            className="flex items-center gap-1.5 text-xs font-semibold text-[#523E3A] hover:text-[#B80000] cursor-pointer"
          >
            <ArrowRight className="h-4 w-4" />
            <span>العودة للمتجر</span>
          </button>
        </div>

        {step === 'loading' && (
          <div className="py-10 text-center space-y-3">
            <div className="mx-auto h-8 w-8 animate-spin rounded-full border-3 border-[#E6DDD5] border-t-[#B80000]" />
            <p className="text-sm font-semibold text-[#523E3A]">جارٍ تهيئة بوابة الأمان...</p>
          </div>
        )}

        {step === 'owner-verify' && (
          <>
            <h1 className="font-display text-2xl font-bold text-[#1E0303]">
              التحقق من هوية المالك
            </h1>
            <p className="mt-2 text-sm leading-6 text-[#523E3A]">
              بوابة الإدارة محمية ولا يُسمح لأي زائر بتعيين كلمة مرور جديدة. يرجى توثيق حساب Google الرسمي لمالك {storeName} لاستعادة كلمة المرور والمصادقة الثنائية (2FA) المحفوظة سحابياً أو إعدادهما لأول مرة.
            </p>
            <div className="mt-5 space-y-4">
              {error && (
                <p className="rounded-lg border border-[#C60000]/20 bg-[#C60000]/5 px-3.5 py-2.5 text-xs font-medium text-[#8F0303]">
                  {error}
                </p>
              )}
              {legacyVaultNeedsMigration ? (
                <div className="space-y-3 rounded-xl border border-amber-300/70 bg-amber-50 p-4">
                  <div className="flex items-start gap-2.5 text-xs leading-5 text-amber-950">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <p>
                      تم العثور على نسخة قديمة من خزنة المالك. ستقوم الترقية الآمنة بفصل مفتاح التشفير وحذفه نهائياً من السحابة (Firestore) مع الإبقاء على كلمة المرور والمصادقة الثنائية (2FA) ورموز الاسترداد كما هي تماماً.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleMigrateLegacyVault()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#B80000] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#7A0404] disabled:opacity-60 cursor-pointer"
                  >
                    <RefreshCw className={`h-4 w-4 ${submitting ? 'animate-spin' : ''}`} />
                    <span>
                      {submitting
                        ? 'جارٍ ترقية الخزنة وإزالة المفتاح...'
                        : 'ترقية الخزنة القديمة وإزالة المفتاح من السحابة'}
                    </span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleOwnerGoogleVerify()}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#1E0303] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#B80000] disabled:opacity-60 cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4 text-[#FDE047]" />
                  <span>
                    {submitting
                      ? 'جارٍ التحقق واستعادة إعدادات الحماية...'
                      : 'تسجيل الدخول بحساب Google للمالك'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadStatus()}
                disabled={submitting}
                className="w-full rounded-lg border border-[#E6DDD5] bg-white px-4 py-2.5 text-xs font-semibold text-[#523E3A] hover:bg-[#FAF6F2] cursor-pointer"
              >
                إعادة الفحص
              </button>
            </div>
          </>
        )}

        {step === 'bootstrap' && (
          <>
            <h1 className="font-display text-2xl font-bold text-[#1E0303]">
              إعداد كلمة مرور الإدارة (للمالك فقط)
            </h1>
            <p className="mt-2 text-sm leading-6 text-[#523E3A]">
              تم التحقق من هوية المالك بنجاح. أنشئ كلمة مرور قوية لحماية لوحة تحكم {storeName} (14 خانة على الأقل تشمل أحرفاً كبيرة وصغيرة وأرقاماً ورموزاً) وستُحفظ تلقائياً في خزنة المالك السحابية.
            </p>
            <form onSubmit={handleBootstrapSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="bootstrap-password" className="mb-1.5 block text-xs font-semibold text-[#1E0303]">
                  كلمة المرور الجديدة
                </label>
                <div className="relative">
                  <input
                    id="bootstrap-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    dir="ltr"
                    className="w-full rounded-lg border border-[#E6DDD5] bg-white px-4 py-3 pl-11 text-sm text-[#1E0303] focus:border-[#C60000] focus:outline-none focus:ring-2 focus:ring-[#C60000]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[#7D6660] hover:text-[#1E0303] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="bootstrap-confirm" className="mb-1.5 block text-xs font-semibold text-[#1E0303]">
                  تأكيد كلمة المرور
                </label>
                <input
                  id="bootstrap-confirm"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  dir="ltr"
                  className="w-full rounded-lg border border-[#E6DDD5] bg-white px-4 py-3 text-sm text-[#1E0303] focus:border-[#C60000] focus:outline-none focus:ring-2 focus:ring-[#C60000]/15"
                />
              </div>

              {error && (
                <p className="rounded-lg border border-[#C60000]/20 bg-[#C60000]/5 px-3.5 py-2.5 text-xs font-medium text-[#8F0303]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#B80000] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#7A0404] disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'جارٍ الحفظ والتشفير...' : 'اعتماد كلمة المرور والدخول'}
              </button>
            </form>
          </>
        )}

        {step === 'password' && (
          <>
            <h1 className="font-display text-2xl font-bold text-[#1E0303]">
              تسجيل دخول المدير
            </h1>
            <p className="mt-2 text-sm leading-6 text-[#523E3A]">
              أدخل كلمة مرور الإدارة للتحقق عبر الخادم والوصول إلى لوحة تحكم {storeName}.
            </p>

            {infoNotice && (
              <p className="mt-4 rounded-lg border border-[#4D8B1E]/30 bg-[#F1F8EF] px-3.5 py-2.5 text-xs font-bold text-[#2F6112]">
                {infoNotice}
              </p>
            )}

            <form onSubmit={handlePasswordSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="admin-password"
                  className="mb-1.5 block text-xs font-semibold text-[#1E0303]"
                >
                  كلمة المرور
                </label>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoFocus
                    autoComplete="current-password"
                    placeholder="أدخل كلمة المرور الخاصة بالإدارة"
                    className="w-full rounded-lg border border-[#E6DDD5] bg-white px-4 py-3 pl-11 text-sm text-[#1E0303] focus:border-[#C60000] focus:outline-none focus:ring-2 focus:ring-[#C60000]/15"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[#7D6660] hover:text-[#1E0303] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {lockoutSec > 0 && (
                <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-bold text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                  <span className="tabular-nums">
                    الحساب مقفل مؤقتاً للحماية — المتبقي: {Math.floor(lockoutSec / 60)}:
                    {String(lockoutSec % 60).padStart(2, '0')}
                  </span>
                </div>
              )}

              {error && (
                <p className="rounded-lg border border-[#C60000]/20 bg-[#C60000]/5 px-3.5 py-2.5 text-xs font-medium text-[#8F0303]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || lockoutSec > 0}
                className="w-full rounded-lg bg-[#B80000] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#7A0404] disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'جارٍ التحقق على الخادم...' : 'دخول إلى لوحة التحكم'}
              </button>
            </form>

            <div className="mt-4 flex items-center justify-between text-xs">
              <span className="text-[#7D6660]">
                {twoFactorConfigured ? 'المصادقة الثنائية 2FA مفعّلة' : 'محمي ضد التخمين والقفل التلقائي'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfoNotice(null);
                  setStep('recover');
                }}
                className="font-bold text-[#B80000] hover:underline cursor-pointer"
              >
                استعادة الحساب؟
              </button>
            </div>
          </>
        )}

        {step === '2fa' && (
          <>
            <h1 className="font-display text-2xl font-bold text-[#1E0303]">
              المصادقة الثنائية (2FA)
            </h1>
            <p className="mt-2 text-sm leading-6 text-[#523E3A]">
              أدخل الرمز المؤقت المكوّن من 6 أرقام من تطبيق المصادقة على هاتفك، أو أحد رموز الاسترداد الاحتياطية.
            </p>

            <form onSubmit={handle2FASubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="admin-2fa-code" className="mb-1.5 block text-xs font-semibold text-[#1E0303]">
                  رمز التحقق الثنائي أو رمز الاسترداد
                </label>
                <input
                  id="admin-2fa-code"
                  type="text"
                  dir="ltr"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  autoFocus
                  autoComplete="one-time-code"
                  placeholder="123456"
                  className="w-full rounded-lg border border-[#E6DDD5] bg-white px-4 py-3 text-center text-lg font-extrabold tracking-[0.25em] text-[#1E0303] focus:border-[#C60000] focus:outline-none focus:ring-2 focus:ring-[#C60000]/15"
                />
              </div>

              {error && (
                <p className="rounded-lg border border-[#C60000]/20 bg-[#C60000]/5 px-3.5 py-2.5 text-xs font-medium text-[#8F0303]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#B80000] px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-[#7A0404] disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'جارٍ التحقق...' : 'تأكيد الرمز والدخول'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep('password');
                  setError(null);
                }}
                className="w-full rounded-lg border border-[#E6DDD5] bg-white px-4 py-2.5 text-xs font-semibold text-[#523E3A] hover:bg-[#FAF6F2] cursor-pointer"
              >
                الرجوع لإدخال كلمة المرور
              </button>
            </form>
          </>
        )}

        {step === 'recover' && (
          <>
            <h1 className="font-display text-2xl font-bold text-[#1E0303]">
              استعادة حساب المدير
            </h1>
            <p className="mt-2 text-sm leading-6 text-[#523E3A]">
              يمكنك إعادة تعيين كلمة المرور بأمان بعد توثيق هوية المالك عبر Google أو باستخدام رمز استرداد احتياطي.
            </p>

            <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-[#FAF6F2] p-1">
              <button
                type="button"
                onClick={() => {
                  setRecoverMethod('google');
                  setError(null);
                }}
                className={`rounded-lg py-2 text-xs font-bold cursor-pointer transition-colors ${
                  recoverMethod === 'google'
                    ? 'bg-white text-[#1E0303] shadow-2xs'
                    : 'text-[#523E3A]'
                }`}
              >
                حساب Google للمالك
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecoverMethod('code');
                  setError(null);
                }}
                className={`rounded-lg py-2 text-xs font-bold cursor-pointer transition-colors ${
                  recoverMethod === 'code'
                    ? 'bg-white text-[#1E0303] shadow-2xs'
                    : 'text-[#523E3A]'
                }`}
              >
                رمز استرداد احتياطي
              </button>
            </div>

            <form onSubmit={handleRecoverSubmit} className="mt-5 space-y-4">
              {recoverMethod === 'code' && (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#1E0303]">
                    رمز الاسترداد (يُستخدم لمرة واحدة)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={recoveryCodeInput}
                    onChange={(e) => setRecoveryCodeInput(e.target.value)}
                    placeholder="ABCD1234EFGH"
                    className="w-full rounded-lg border border-[#E6DDD5] px-4 py-2.5 text-sm font-bold tracking-wider text-[#1E0303] focus:border-[#C60000] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E0303]">
                  كلمة المرور الجديدة القوية (14+ خانة)
                </label>
                <input
                  type="password"
                  dir="ltr"
                  value={recoverNewPassword}
                  onChange={(e) => setRecoverNewPassword(e.target.value)}
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-[#E6DDD5] px-4 py-2.5 text-sm text-[#1E0303] focus:border-[#C60000] focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E0303]">
                  تأكيد كلمة المرور الجديدة
                </label>
                <input
                  type="password"
                  dir="ltr"
                  value={recoverConfirmPassword}
                  onChange={(e) => setRecoverConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  className="w-full rounded-lg border border-[#E6DDD5] px-4 py-2.5 text-sm text-[#1E0303] focus:border-[#C60000] focus:outline-none"
                />
              </div>

              {error && (
                <p className="rounded-lg border border-[#C60000]/20 bg-[#C60000]/5 px-3.5 py-2.5 text-xs font-medium text-[#8F0303]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#1E0303] px-5 py-3 text-sm font-bold text-white hover:bg-[#B80000] disabled:opacity-60 cursor-pointer"
              >
                <RefreshCw className="h-4 w-4" />
                <span>
                  {submitting
                    ? 'جارٍ التحقق وإعادة التعيين...'
                    : recoverMethod === 'google'
                      ? 'توثيق المالك عبر Google وتغيير كلمة المرور'
                      : 'تفعيل كلمة المرور الجديدة'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStep('password');
                  setError(null);
                }}
                className="w-full rounded-lg border border-[#E6DDD5] bg-white px-4 py-2.5 text-xs font-semibold text-[#523E3A] hover:bg-[#FAF6F2] cursor-pointer"
              >
                العودة لتسجيل الدخول
              </button>
            </form>
          </>
        )}

        <p className="mt-5 text-center text-xs text-[#7D6660] leading-5">
          تُغلق الجلسة تلقائياً بعد 15 دقيقة من عدم النشاط، ولا يُسمح للزوار بالوصول لأي عمليات إدارية أو تعديل الأسعار.
        </p>
      </div>
    </div>
  );
}
