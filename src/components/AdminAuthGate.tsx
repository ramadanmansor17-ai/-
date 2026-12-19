import { useState, type FormEvent } from 'react';
import { Lock, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { verifyFixedAdminPassword } from '../utils/storage';

interface AdminAuthGateProps {
  storeName: string;
  onAuthenticated: () => void;
  onBackToStore: () => void;
}

export function AdminAuthGate({
  storeName,
  onAuthenticated,
  onBackToStore,
}: AdminAuthGateProps) {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!password.trim()) {
      setError('يرجى إدخال كلمة المرور.');
      return;
    }

    setSubmitting(true);
    try {
      const valid = await verifyFixedAdminPassword(password);
      if (!valid) {
        setError('كلمة المرور غير صحيحة. يرجى المحاولة مرة أخرى.');
        setSubmitting(false);
        return;
      }
      onAuthenticated();
    } catch {
      setError('حدث خطأ أثناء التحقق من كلمة المرور.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center bg-[#FAF6F2] px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-[#E6DDD5] bg-white p-7 sm:p-9 shadow-sm">
        <div className="mb-6 flex items-center justify-between">
          <div className="emran-card-gradient flex h-12 w-12 items-center justify-center rounded-xl text-white shadow-xs">
            <Lock className="h-5 w-5" />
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

        <h1 className="font-display text-2xl font-bold text-[#1E0303]">
          تسجيل دخول المدير
        </h1>
        <p className="mt-2 text-sm leading-6 text-[#523E3A]">
          أدخل كلمة مرور الإدارة للوصول إلى لوحة تحكم {storeName} وتعديل المنتجات والأسعار.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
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
                inputMode="numeric"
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
            {submitting ? 'جارٍ التحقق...' : 'دخول إلى لوحة التحكم'}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-[#7D6660] leading-5">
          لوحة الإدارة مخصصة لصاحب المتجر فقط ولا يمكن للزوار تعديل الأسعار أو حالة قفل الموقع.
        </p>
      </div>
    </div>
  );
}
