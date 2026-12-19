import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Unhandled application error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen flex items-center justify-center bg-[#FAF6F2] px-4 py-12 text-[#1E0303]"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E6DDD5] bg-white p-7 text-center shadow-sm">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[#FDF0F0] text-[#B80000]">
              <AlertCircle className="h-6 w-6" />
            </div>
            <h1 className="font-display text-xl font-bold">تعذّر تحميل الصفحة</h1>
            <p className="mt-2 text-sm text-[#523E3A] leading-6">
              حدث خطأ مؤقت أثناء الاتصال بقاعدة البيانات. يرجى إعادة المحاولة.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#B80000] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#7A0404] cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>إعادة تحميل الصفحة</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
