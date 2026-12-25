import type { ActiveView } from '../types';

interface NavbarProps {
  storeName: string;
  activeView: ActiveView;
  storeTab: 'magazine' | 'products';
  hideStoreLinks?: boolean;
  hideMagazineLink?: boolean;
  showAdminButton?: boolean;
  isClosedLimitedMode?: boolean;
  limitedModeLabel?: string;
  onSelectStoreTab: (tab: 'magazine' | 'products') => void;
  onNavigateStore: () => void;
  onOpenAdmin: () => void;
  onOpenQr: () => void;
  onScrollToSection: (sectionId: string) => void;
}

export function Navbar({
  storeName,
  activeView,
  storeTab,
  hideStoreLinks = false,
  hideMagazineLink = false,
  showAdminButton = false,
  isClosedLimitedMode = false,
  limitedModeLabel = 'العروض الخاصة والخضار والفواكه',
  onSelectStoreTab,
  onNavigateStore,
  onOpenAdmin,
  onOpenQr,
  onScrollToSection,
}: NavbarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-[#DCE6F2] bg-white/95 backdrop-blur-md print-hide">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:gap-8 sm:px-6 lg:px-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={onNavigateStore}
          className="font-display text-lg font-extrabold tracking-tight text-[#8F0303] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C60000] rounded hover:text-[#C60000] transition-colors"
        >
          {storeName}
        </button>

        {/* Zone 2: Clean single-line text nav links (hidden from customers when site is locked) */}
        {!hideStoreLinks && (
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#523E3A]" aria-label="التنقل الرئيسي">
            {!isClosedLimitedMode && !hideMagazineLink && (
              <button
                type="button"
                onClick={() => onSelectStoreTab('magazine')}
                className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 ${
                  activeView === 'storefront' && storeTab === 'magazine'
                    ? 'font-bold text-[#B80000]'
                    : 'hover:text-[#C60000]'
                }`}
              >
                مجلة عروض عمران مول
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                isClosedLimitedMode
                  ? onScrollToSection('catalog')
                  : onSelectStoreTab('products')
              }
              className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 ${
                activeView === 'storefront' && (isClosedLimitedMode || storeTab === 'products')
                  ? 'font-bold text-[#B80000]'
                  : 'hover:text-[#C60000]'
              }`}
            >
              {isClosedLimitedMode ? limitedModeLabel : 'المنتجات والأقسام'}
            </button>
            <button
              type="button"
              onClick={onOpenQr}
              className="hover:text-[#C60000] transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
            >
              رمز QR
            </button>
            <button
              type="button"
              onClick={() => onScrollToSection('about-store')}
              className="hover:text-[#C60000] transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
            >
              عن المتجر
            </button>
          </nav>
        )}

        {/* Zone 3: Admin switcher visible only when unlocked or inside admin view (never visible to customers) */}
        {(activeView === 'admin' || showAdminButton) && (
          <div className="flex items-center shrink-0">
            {activeView === 'admin' ? (
              <button
                type="button"
                onClick={onNavigateStore}
                className="rounded-lg bg-[#2B0404] px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-[#5B0202] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C60000] focus-visible:ring-offset-2"
              >
                صفحة الزبائن
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="rounded-lg bg-[#B80000] px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-[#7A0404] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C60000] focus-visible:ring-offset-2"
              >
                لوحة الإدارة
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
