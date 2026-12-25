import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  QrCode,
  Download,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Clock,
  Lock,
  Copy,
  Check,
  DatabaseBackup,
  FileWarning,
  Eye,
  EyeOff,
} from 'lucide-react';
import type {
  Category,
  OfferFlyer,
  Product,
  SecurityAuditLog,
  SecurityOverviewData,
  StoreSettings,
} from '../types';
import { signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleProvider, OWNER_EMAIL } from '../lib/firebase';
import {
  acknowledgeSecurityAlertAPI,
  changeAdminPasswordAPI,
  confirmTwoFactorAPI,
  createServerBackupAPI,
  disableTwoFactorAPI,
  downloadServerBackupAPI,
  getSecurityOverviewAPI,
  restoreServerBackupAPI,
  setupTwoFactorAPI,
} from '../lib/adminSecurityClient';
import {
  pushServerVaultToFirestoreNow,
  syncAdminVaultWithFirestore,
} from '../lib/adminVaultSync';

interface AdminSecurityPanelProps {
  categories: Category[];
  products: Product[];
  flyers: OfferFlyer[];
  settings: StoreSettings;
  onRestoreServerBackup: (snapshot: {
    categories: Category[];
    products: Product[];
    flyers: OfferFlyer[];
    settings: StoreSettings;
  }) => Promise<void> | void;
  onAlertsChanged?: (unacknowledgedCount: number) => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const LOG_CATEGORY_LABELS: Record<SecurityAuditLog['category'], string> = {
  auth: 'الدخول والصلاحيات',
  admin_action: 'عمليات الإدارة',
  waf_block: 'حظر WAF',
  rate_limit: 'تقييد الطلبات',
  upload_guard: 'فحص الصور',
  cart_guard: 'حماية السلة والأسعار',
  backup: 'النسخ الاحتياطي',
};

export function AdminSecurityPanel({
  categories,
  products,
  flyers,
  settings,
  onRestoreServerBackup,
  onAlertsChanged,
  onNotify,
}: AdminSecurityPanelProps) {
  const [overview, setOverview] = useState<SecurityOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [logFilter, setLogFilter] = useState<string>('all');

  // 2FA setup/disable state
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualKey, setManualKey] = useState<string | null>(null);
  const [confirm2FACode, setConfirm2FACode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [copiedRecovery, setCopiedRecovery] = useState(false);
  const [disablePass, setDisablePass] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [showDisableForm, setShowDisableForm] = useState(false);
  const [busy2FA, setBusy2FA] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwTotpCode, setPwTotpCode] = useState('');
  const [showPwFields, setShowPwFields] = useState(false);
  const [busyPassword, setBusyPassword] = useState(false);

  // Backups state
  const [busyBackup, setBusyBackup] = useState(false);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  // Cloud vault persistence state
  const [vaultState, setVaultState] = useState<'checking' | 'synced' | 'needs_google' | 'error'>('checking');
  const [busyVault, setBusyVault] = useState(false);

  const runVaultSync = useCallback(async (silent = true) => {
    setVaultState('checking');
    const result = await syncAdminVaultWithFirestore();
    if (result.status === 'synced_to_cloud') {
      setVaultState('synced');
      if (!silent) onNotify('تم حفظ كلمة المرور وإعدادات 2FA في الخزنة السحابية بنجاح.');
      return true;
    }
    if (result.status === 'restored_from_cloud') {
      setVaultState('synced');
      if (!silent) onNotify('تمت استعادة أحدث إعدادات الحماية (كلمة المرور و2FA) من السحابة.');
      return true;
    }
    if (result.status === 'needs_owner_google') {
      setVaultState('needs_google');
      return false;
    }
    setVaultState('error');
    if (!silent) onNotify(result.message, 'error');
    return false;
  }, [onNotify]);

  const handleLinkOwnerAndSyncVault = async () => {
    setBusyVault(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (!result.user.emailVerified || result.user.email?.toLowerCase() !== OWNER_EMAIL.toLowerCase()) {
        await signOut(auth);
        onNotify('حساب Google المختار ليس هو الحساب المعتمد لمالك المتجر.', 'error');
        return;
      }
      await runVaultSync(false);
      await loadOverview();
    } catch {
      onNotify('تعذّر إتمام التحقق بحساب Google للمالك.', 'error');
    } finally {
      setBusyVault(false);
    }
  };

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getSecurityOverviewAPI();
      setOverview(data);
      const unack = data.alerts.filter((a) => !a.acknowledged).length;
      onAlertsChanged?.(unack);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'تعذّر تحميل بيانات مركز الأمان.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [onAlertsChanged, onNotify]);

  const initialVaultSyncDoneRef = useRef(false);

  useEffect(() => {
    if (initialVaultSyncDoneRef.current) return;
    initialVaultSyncDoneRef.current = true;
    void loadOverview();
  }, [loadOverview]);

  const handleStart2FASetup = async () => {
    setBusy2FA(true);
    setRecoveryCodes(null);
    try {
      const res = await setupTwoFactorAPI();
      setQrDataUrl(res.qrDataUrl);
      setManualKey(res.manualKey);
      setConfirm2FACode('');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذّر بدء تهيئة 2FA.', 'error');
    } finally {
      setBusy2FA(false);
    }
  };

  const handleConfirm2FASetup = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirm2FACode.trim()) {
      onNotify('يرجى إدخال الرمز المكوّن من 6 أرقام من تطبيق المصادقة.', 'error');
      return;
    }
    setBusy2FA(true);
    try {
      const res = await confirmTwoFactorAPI(confirm2FACode.trim());
      setQrDataUrl(null);
      setManualKey(null);
      setConfirm2FACode('');
      setRecoveryCodes(res.recoveryCodes);
      const cloudSaved = await pushServerVaultToFirestoreNow();
      setVaultState(cloudSaved ? 'synced' : 'needs_google');
      onNotify(
        cloudSaved
          ? 'تم تفعيل المصادقة الثنائية 2FA وحفظها سحابياً بنجاح! احفظ رموز الاسترداد في مكان آمن.'
          : 'تم تفعيل المصادقة الثنائية 2FA. اضغط «ربط حساب Google وحفظها سحابياً» لمنع ضياعها عند إعادة التشغيل.'
      );
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'فشل التحقق من الرمز.', 'error');
    } finally {
      setBusy2FA(false);
    }
  };

  const handleDisable2FA = async (e: FormEvent) => {
    e.preventDefault();
    setBusy2FA(true);
    try {
      await disableTwoFactorAPI(disablePass, disableCode.trim());
      setDisablePass('');
      setDisableCode('');
      setShowDisableForm(false);
      const cloudSaved = await pushServerVaultToFirestoreNow();
      setVaultState(cloudSaved ? 'synced' : 'needs_google');
      onNotify('تم إيقاف المصادقة الثنائية.');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذّر إيقاف المصادقة الثنائية.', 'error');
    } finally {
      setBusy2FA(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmNewPassword) {
      onNotify('كلمتا المرور الجديدتان غير متطابقتين.', 'error');
      return;
    }
    setBusyPassword(true);
    try {
      await changeAdminPasswordAPI({
        currentPassword,
        newPassword: newPassword.trim(),
        totpCode: pwTotpCode.trim() || undefined,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwTotpCode('');
      const cloudSaved = await pushServerVaultToFirestoreNow();
      setVaultState(cloudSaved ? 'synced' : 'needs_google');
      onNotify(
        cloudSaved
          ? 'تم تحديث كلمة المرور وحفظها في الخزنة السحابية وإبطال الجلسات الأخرى.'
          : 'تم تحديث كلمة المرور محلياً. اربط حساب Google لحفظها سحابياً بشكل دائم.'
      );
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذّر تغيير كلمة المرور.', 'error');
    } finally {
      setBusyPassword(false);
    }
  };

  const handleCreateManualBackup = async () => {
    setBusyBackup(true);
    try {
      await createServerBackupAPI({
        categories,
        products,
        flyers,
        settings,
      });
      onNotify('تم إنشاء نسخة احتياطية مشفرة البصمة على الخادم بنجاح.');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذّر إنشاء النسخة الاحتياطية.', 'error');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleRestoreConfirmed = async (backupId: string) => {
    setBusyBackup(true);
    try {
      const res = await restoreServerBackupAPI(backupId);
      await onRestoreServerBackup(res.snapshot);
      setConfirmRestoreId(null);
      onNotify('تمت استعادة النسخة الاحتياطية على الخادم والواجهة بنجاح.');
      await loadOverview();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'تعذّر استعادة النسخة الاحتياطية.', 'error');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    try {
      await acknowledgeSecurityAlertAPI(alertId);
      await loadOverview();
    } catch {
      // ignore
    }
  };

  const unacknowledgedAlerts = overview?.alerts.filter((a) => !a.acknowledged) ?? [];
  const filteredLogs = (overview?.logs ?? []).filter(
    (entry) => logFilter === 'all' || entry.category === logFilter
  );

  return (
    <section className="space-y-6">
      {/* Header + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6DDD5] bg-white p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1E0303] text-[#FDE047]">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-extrabold text-[#1E0303]">
              مركز الأمان والمراقبة والنسخ الاحتياطي
            </h2>
            <p className="mt-0.5 text-xs text-[#523E3A]">
              مراقبة محاولات الدخول، تنبيهات التلاعب بالأسعار، حماية WAF والصور، وتفعيل المصادقة الثنائية 2FA.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3.5 py-2 text-xs font-bold text-[#1E0303] hover:bg-[#E6DDD5] cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>تحديث السجل</span>
        </button>
      </div>

      {/* KPI Strip */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
            <p className="text-xs text-[#7D6660]">المصادقة الثنائية 2FA</p>
            <p
              className={`font-display mt-1 text-lg font-extrabold ${
                overview.twoFactorEnabled ? 'text-[#4D8B1E]' : 'text-amber-700'
              }`}
            >
              {overview.twoFactorEnabled ? 'مفعّلة ومحمية' : 'غير مفعّلة بعد'}
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
            <p className="text-xs text-[#7D6660]">تسجيل الخروج التلقائي</p>
            <p className="font-display mt-1 text-lg font-extrabold text-[#1E0303] tabular-nums">
              {overview.idleTimeoutMinutes} دقيقة خمول
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
            <p className="text-xs text-[#7D6660]">رموز الاسترداد المتبقية</p>
            <p className="font-display mt-1 text-lg font-extrabold text-[#1E0303] tabular-nums">
              {overview.recoveryCodesRemaining}
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
            <p className="text-xs text-[#7D6660]">تنبيهات أمنية غير مقروءة</p>
            <p
              className={`font-display mt-1 text-lg font-extrabold tabular-nums ${
                unacknowledgedAlerts.length > 0 ? 'text-[#B80000]' : 'text-[#4D8B1E]'
              }`}
            >
              {unacknowledgedAlerts.length}
            </p>
          </div>
        </div>
      )}

      {/* Persistent Cloud Vault Status Banner */}
      <div
        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border p-4 ${
          vaultState === 'synced'
            ? 'border-[#CFE3CC] bg-[#F1F8EF]'
            : 'border-amber-300 bg-amber-50'
        }`}
      >
        <div className="flex items-start gap-2.5">
          {vaultState === 'synced' ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#4D8B1E]" />
          ) : (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          )}
          <div className="space-y-0.5">
            <p
              className={`text-xs font-extrabold ${
                vaultState === 'synced' ? 'text-[#2F6112]' : 'text-amber-950'
              }`}
            >
              {vaultState === 'synced'
                ? 'كلمة المرور والمصادقة الثنائية محفوظتان سحابياً'
                : vaultState === 'checking'
                  ? 'جارٍ التحقق من الحفظ السحابي لإعدادات الأمان...'
                  : 'يلزم ربط حساب Google للمالك لحفظ كلمة المرور و2FA دائماً'}
            </p>
            <p className="text-[11px] leading-5 text-[#523E3A]">
              {vaultState === 'synced'
                ? 'تم ربط الخزنة الخاصة بالمالك في Firestore. لن تُفقد كلمة المرور أو المصادقة الثنائية عند إعادة تشغيل الخادم، ولا يستطيع أي زائر تعيين كلمة مرور جديدة.'
                : 'لضمان بقاء كلمة المرور والمصادقة الثنائية (2FA) محفوظة بعد أي إعادة تشغيل أو تحديث للخادم، اربط حساب Google الرسمي للمالك الآن.'}
            </p>
          </div>
        </div>
        {vaultState !== 'synced' && (
          <button
            type="button"
            disabled={busyVault}
            onClick={() => void handleLinkOwnerAndSyncVault()}
            className="shrink-0 rounded-lg bg-[#1E0303] px-4 py-2 text-xs font-bold text-white hover:bg-[#B80000] disabled:opacity-60 cursor-pointer"
          >
            {busyVault ? 'جارٍ الحفظ...' : 'ربط حساب Google وحفظها سحابياً'}
          </button>
        )}
      </div>

      {/* Alerts Section */}
      {overview && overview.alerts.length > 0 && (
        <div className="rounded-xl border border-[#E6DDD5] bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-[#B80000]" />
              <h3 className="font-display text-base font-extrabold text-[#1E0303]">
                التنبيهات الأمنية ({overview.alerts.length})
              </h3>
            </div>
            {unacknowledgedAlerts.length > 0 && (
              <button
                type="button"
                onClick={() => void handleAcknowledgeAlert('all')}
                className="rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3 py-1.5 text-xs font-bold text-[#1E0303] hover:bg-[#E6DDD5] cursor-pointer"
              >
                تمت مراجعة الكل
              </button>
            )}
          </div>

          <div className="space-y-2 max-h-72 overflow-y-auto">
            {overview.alerts.map((alert) => (
              <div
                key={alert.id}
                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border p-3 ${
                  alert.acknowledged
                    ? 'border-[#E6DDD5] bg-[#FAF6F2]/70 opacity-75'
                    : alert.severity === 'critical'
                      ? 'border-[#B80000]/40 bg-[#FDF0F0]'
                      : 'border-amber-300 bg-amber-50'
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-extrabold text-[#1E0303]">{alert.title}</span>
                    <span className="text-[11px] text-[#7D6660] tabular-nums" dir="ltr">
                      {new Date(alert.timestamp).toLocaleString('ar-JO')}
                    </span>
                    <span className="text-[11px] text-[#7D6660]" dir="ltr">
                      ({alert.ip})
                    </span>
                  </div>
                  <p className="text-xs text-[#523E3A]">{alert.message}</p>
                </div>
                {!alert.acknowledged && (
                  <button
                    type="button"
                    onClick={() => void handleAcknowledgeAlert(alert.id)}
                    className="shrink-0 rounded-lg bg-white border border-[#E6DDD5] px-3 py-1.5 text-[11px] font-bold text-[#1E0303] hover:bg-[#1E0303] hover:text-white cursor-pointer"
                  >
                    تأكيد المراجعة
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Grid: 2FA + Change Password */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* 2FA Card */}
        <div className="rounded-xl border border-[#E6DDD5] bg-white p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-[#B80000]" />
              <h3 className="font-display text-base font-extrabold text-[#1E0303]">
                المصادقة الثنائية (2FA - Google Authenticator)
              </h3>
            </div>
            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                overview?.twoFactorEnabled
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {overview?.twoFactorEnabled ? 'مفعّلة' : 'غير مفعّلة'}
            </span>
          </div>

          <p className="text-xs leading-5 text-[#523E3A]">
            عند تفعيل المصادقة الثنائية، يُطلب رمز متغيّر كل 30 ثانية من تطبيق Authenticator عند كل تسجيل دخول، حتى لو تسربت كلمة المرور.
          </p>

          {recoveryCodes && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-amber-950">
                  رموز الاسترداد الاحتياطية (تظهر لمرة واحدة — احفظها الآن):
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(recoveryCodes.join('\n'));
                    setCopiedRecovery(true);
                    window.setTimeout(() => setCopiedRecovery(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 rounded bg-white px-2.5 py-1 text-[11px] font-bold text-[#1E0303] border border-amber-300 cursor-pointer"
                >
                  {copiedRecovery ? <Check className="h-3 w-3 text-[#4D8B1E]" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedRecovery ? 'نُسخت' : 'نسخ الرموز'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5" dir="ltr">
                {recoveryCodes.map((rc) => (
                  <code
                    key={rc}
                    className="rounded bg-white px-2 py-1 text-center text-xs font-extrabold text-[#1E0303] border border-amber-200"
                  >
                    {rc}
                  </code>
                ))}
              </div>
            </div>
          )}

          {qrDataUrl ? (
            <form onSubmit={handleConfirm2FASetup} className="space-y-3 rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] p-4">
              <p className="text-xs font-bold text-[#1E0303]">
                1. امسح رمز QR بتطبيق Google Authenticator أو أدخل المفتاح يدوياً:
              </p>
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <img
                  src={qrDataUrl}
                  alt="رمز المصادقة الثنائية"
                  className="h-40 w-40 rounded-lg border border-[#E6DDD5] bg-white p-1.5"
                />
                {manualKey && (
                  <div className="space-y-1 text-xs min-w-0 flex-1">
                    <span className="font-semibold text-[#523E3A]">المفتاح اليدوي:</span>
                    <code
                      dir="ltr"
                      className="block break-all rounded border border-[#E6DDD5] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#1E0303]"
                    >
                      {manualKey}
                    </code>
                  </div>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-[#1E0303]">
                  2. أدخل الرمز المكوّن من 6 أرقام لتفعيل الحماية:
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={6}
                    value={confirm2FACode}
                    onChange={(e) => setConfirm2FACode(e.target.value)}
                    placeholder="123456"
                    className="w-36 rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-center text-sm font-extrabold tracking-widest focus:border-[#B80000] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={busy2FA}
                    className="rounded-lg bg-[#4D8B1E] px-4 py-2 text-xs font-bold text-white hover:bg-[#3A6B15] disabled:opacity-60 cursor-pointer"
                  >
                    {busy2FA ? 'جارٍ التفعيل...' : 'تأكيد وتفعيل'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setQrDataUrl(null);
                      setManualKey(null);
                    }}
                    className="rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs text-[#523E3A] cursor-pointer"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            </form>
          ) : !overview?.twoFactorEnabled ? (
            <button
              type="button"
              disabled={busy2FA}
              onClick={() => void handleStart2FASetup()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#1E0303] px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#B80000] disabled:opacity-60 cursor-pointer"
            >
              <ShieldCheck className="h-4 w-4 text-[#FDE047]" />
              <span>{busy2FA ? 'جارٍ التجهيز...' : 'تفعيل المصادقة الثنائية الآن'}</span>
            </button>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy2FA}
                  onClick={() => void handleStart2FASetup()}
                  className="rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3.5 py-2 text-xs font-bold text-[#1E0303] hover:bg-[#E6DDD5] cursor-pointer"
                >
                  إعادة ربط تطبيق جديد
                </button>
                <button
                  type="button"
                  onClick={() => setShowDisableForm((v) => !v)}
                  className="rounded-lg border border-[#B80000]/30 bg-[#FDF0F0] px-3.5 py-2 text-xs font-bold text-[#B80000] hover:bg-[#B80000] hover:text-white cursor-pointer"
                >
                  تعطيل المصادقة الثنائية
                </button>
              </div>
              {showDisableForm && (
                <form onSubmit={handleDisable2FA} className="space-y-2.5 rounded-xl border border-[#B80000]/25 bg-[#FDF0F0] p-3.5">
                  <input
                    type="password"
                    value={disablePass}
                    onChange={(e) => setDisablePass(e.target.value)}
                    placeholder="كلمة مرور الإدارة الحالية"
                    className="w-full rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={disableCode}
                      onChange={(e) => setDisableCode(e.target.value)}
                      placeholder="رمز 2FA (6 أرقام)"
                      className="flex-1 rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={busy2FA}
                      className="rounded-lg bg-[#B80000] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      تأكيد الإيقاف
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        {/* Change Password Card */}
        <form
          onSubmit={handleChangePassword}
          className="rounded-xl border border-[#E6DDD5] bg-white p-5 sm:p-6 space-y-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-[#B80000]" />
              <h3 className="font-display text-base font-extrabold text-[#1E0303]">
                تغيير كلمة مرور المدير
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowPwFields((v) => !v)}
              className="text-xs font-semibold text-[#523E3A] hover:text-[#1E0303] inline-flex items-center gap-1 cursor-pointer"
            >
              {showPwFields ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{showPwFields ? 'إخفاء' : 'إظهار'}</span>
            </button>
          </div>

          <p className="text-xs leading-5 text-[#523E3A]">
            تُشفّر كلمة المرور بالخادم باستخدام خوارزمية scrypt ولا تُخزّن كنص عادي أبداً. يشترط طول 14 خانة على الأقل مع حروف كبيرة وصغيرة وأرقام ورموز.
          </p>

          {overview?.envPasswordOverride && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900">
              كلمة المرور مُدارة حالياً عبر متغير بيئة الخادم ({overview.envPasswordSource || 'Secrets'}). لتغييرها، حدّث القيمة من إعدادات Secrets ثم أعد تشغيل الخادم.
            </div>
          )}

          <input
            type={showPwFields ? 'text' : 'password'}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            disabled={Boolean(overview?.envPasswordOverride)}
            placeholder="كلمة المرور الحالية"
            autoComplete="current-password"
            className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2 text-xs sm:text-sm focus:border-[#B80000] focus:outline-none disabled:bg-[#FAF6F2] disabled:text-[#7D6660]"
          />
          <input
            type={showPwFields ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            disabled={Boolean(overview?.envPasswordOverride)}
            placeholder="كلمة المرور الجديدة القوية"
            autoComplete="new-password"
            className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2 text-xs sm:text-sm focus:border-[#B80000] focus:outline-none disabled:bg-[#FAF6F2] disabled:text-[#7D6660]"
          />
          <input
            type={showPwFields ? 'text' : 'password'}
            value={confirmNewPassword}
            onChange={(e) => setConfirmNewPassword(e.target.value)}
            disabled={Boolean(overview?.envPasswordOverride)}
            placeholder="تأكيد كلمة المرور الجديدة"
            autoComplete="new-password"
            className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2 text-xs sm:text-sm focus:border-[#B80000] focus:outline-none disabled:bg-[#FAF6F2] disabled:text-[#7D6660]"
          />
          {overview?.twoFactorEnabled && (
            <input
              type="text"
              dir="ltr"
              value={pwTotpCode}
              onChange={(e) => setPwTotpCode(e.target.value)}
              disabled={Boolean(overview?.envPasswordOverride)}
              placeholder="رمز المصادقة الثنائية (6 أرقام)"
              className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2 text-xs sm:text-sm focus:border-[#B80000] focus:outline-none disabled:bg-[#FAF6F2] disabled:text-[#7D6660]"
            />
          )}

          <button
            type="submit"
            disabled={busyPassword || Boolean(overview?.envPasswordOverride)}
            className="inline-flex items-center gap-2 rounded-lg bg-[#B80000] px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#7A0404] disabled:opacity-60 cursor-pointer"
          >
            <Lock className="h-4 w-4" />
            <span>{busyPassword ? 'جارٍ التحديث...' : 'تحديث كلمة المرور'}</span>
          </button>
        </form>
      </div>

      {/* Server Automated & Manual Backups */}
      <div className="rounded-xl border border-[#E6DDD5] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <DatabaseBackup className="h-5 w-5 text-[#4D8B1E]" />
              <h3 className="font-display text-base font-extrabold text-[#1E0303]">
                النسخ الاحتياطي التلقائي والاستعادة على الخادم
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-[#523E3A]">
              ينشئ الخادم نسخة تلقائية منتظمة كل 6 ساعات مع التحقق بالبصمة الرقمية SHA-256، كما يمكنك إنشاء أو استعادة نسخة فورية في أي وقت.
            </p>
          </div>
          <button
            type="button"
            disabled={busyBackup}
            onClick={() => void handleCreateManualBackup()}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-[#1E0303] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#4D8B1E] disabled:opacity-60 cursor-pointer"
          >
            <DatabaseBackup className="h-4 w-4 text-[#FDE047]" />
            <span>{busyBackup ? 'جارٍ الحفظ...' : 'أخذ نسخة احتياطية الآن'}</span>
          </button>
        </div>

        {overview && overview.backups.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#E6DDD5] bg-[#FAF6F2] px-4 py-5 text-center text-xs text-[#7D6660]">
            لا توجد نسخ احتياطية مخزنة على الخادم بعد. اضغط «أخذ نسخة احتياطية الآن» لحفظ نسخة فورية.
          </p>
        ) : (
          <div className="divide-y divide-[#F3ECE6] rounded-xl border border-[#E6DDD5]">
            {(overview?.backups ?? []).slice(0, 10).map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-[#1E0303]" dir="ltr">
                      {new Date(b.createdAt).toLocaleString('ar-JO')}
                    </span>
                    <span className="rounded bg-[#FAF6F2] border border-[#E6DDD5] px-2 py-0.5 text-[10px] font-bold text-[#523E3A]">
                      {b.trigger === 'auto' ? 'تلقائية' : b.trigger === 'pre-restore' ? 'قبل الاستعادة' : 'يدوية'}
                    </span>
                    {b.integrityVerified === false ? (
                      <span className="rounded bg-[#FDF0F0] border border-[#B80000]/30 px-2 py-0.5 text-[10px] font-bold text-[#B80000]">
                        بصمة غير مطابقة
                      </span>
                    ) : (
                      <span className="rounded bg-[#F1F8EF] border border-[#CFE3CC] px-2 py-0.5 text-[10px] font-bold text-[#2F6112]">
                        موثّقة SHA-256
                      </span>
                    )}
                    {b.hasAnalytics && (
                      <span className="rounded bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-bold text-blue-900">
                        تشمل الإحصاءات
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#7D6660] tabular-nums">
                    {b.productCount} منتج · {b.categoryCount} قسم · {b.flyerCount} صفحة مجلة · {(b.sizeBytes / 1024).toFixed(1)} KB
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={b.integrityVerified === false}
                    onClick={() => void downloadServerBackupAPI(b.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E6DDD5] bg-white px-3 py-1.5 text-xs font-bold text-[#1E0303] hover:bg-[#FAF6F2] disabled:opacity-45 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>تنزيل</span>
                  </button>
                  {confirmRestoreId === b.id ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busyBackup}
                        onClick={() => void handleRestoreConfirmed(b.id)}
                        className="rounded-lg bg-[#B80000] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                      >
                        تأكيد الاستعادة
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmRestoreId(null)}
                        className="rounded-lg border border-[#E6DDD5] px-2.5 py-1.5 text-xs text-[#523E3A] cursor-pointer"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={b.integrityVerified === false}
                      onClick={() => setConfirmRestoreId(b.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-45 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>استعادة</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Audit & Security Logs */}
      <div className="rounded-xl border border-[#E6DDD5] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileWarning className="h-5 w-5 text-[#B80000]" />
            <h3 className="font-display text-base font-extrabold text-[#1E0303]">
              سجل العمليات الإدارية والنشاطات المشبوهة
            </h3>
          </div>
          <select
            value={logFilter}
            onChange={(e) => setLogFilter(e.target.value)}
            aria-label="تصفية السجل الأمني"
            className="rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3 py-1.5 text-xs font-bold text-[#1E0303] focus:outline-none"
          >
            <option value="all">كل الأحداث</option>
            <option value="auth">الدخول والمحاولات</option>
            <option value="admin_action">عمليات المنتجات والأسعار</option>
            <option value="waf_block">صد هجمات WAF</option>
            <option value="rate_limit">تقييد الطلبات DDoS</option>
            <option value="upload_guard">فحص الصور المرفوعة</option>
            <option value="cart_guard">حماية السلة والأسعار</option>
            <option value="backup">النسخ الاحتياطي</option>
          </select>
        </div>

        {filteredLogs.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#E6DDD5] bg-[#FAF6F2] px-4 py-6 text-center text-xs text-[#7D6660]">
            لا توجد أحداث مسجلة ضمن هذا التصنيف بعد.
          </p>
        ) : (
          <div className="max-h-96 overflow-y-auto divide-y divide-[#F3ECE6] rounded-xl border border-[#E6DDD5]">
            {filteredLogs.map((log) => (
              <div key={log.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 text-xs">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold ${
                        log.severity === 'critical'
                          ? 'bg-[#FDF0F0] text-[#B80000] border border-[#B80000]/30'
                          : log.severity === 'warning'
                            ? 'bg-amber-50 text-amber-900 border border-amber-300'
                            : 'bg-[#F1F8EF] text-[#2F6112] border border-[#CFE3CC]'
                      }`}
                    >
                      {log.severity === 'critical' ? (
                        <AlertTriangle className="h-3 w-3" />
                      ) : log.severity === 'warning' ? (
                        <Clock className="h-3 w-3" />
                      ) : (
                        <CheckCircle2 className="h-3 w-3" />
                      )}
                      <span>{LOG_CATEGORY_LABELS[log.category] || log.category}</span>
                    </span>
                    <span className="font-bold text-[#1E0303]">{log.details}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-[#7D6660] shrink-0" dir="ltr">
                  <span>{log.ip}</span>
                  <span>·</span>
                  <span>{new Date(log.timestamp).toLocaleString('ar-JO')}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
