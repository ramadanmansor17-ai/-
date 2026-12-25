import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  FolderPlus,
  QrCode,
  Settings,
  Download,
  Upload,
  LogOut,
  RotateCcw,
  Lock,
  Unlock,
  Package,
  AlertTriangle,
  ChevronUp,
  ChevronDown,
  GripVertical,
  ArrowUpDown,
  CloudUpload,
  ShieldCheck,
  ShieldAlert,
  BarChart3,
  MapPin,
  Clock,
} from 'lucide-react';
import type {
  AdminTab,
  Category,
  OfferFlyer,
  Product,
  ProductStatus,
  StoreSettings,
} from '../types';
import type { DeltaPlanCounts, LastSyncStats } from '../lib/deltaSync';
import { CURRENCY_SUGGESTIONS } from '../data/seed';
import { REVIEWED_PRODUCT_SELLING_METHODS } from '../data/sellingMethodsSeed';
import {
  formatCountPhrase,
  getEffectiveSellingUnitCount,
  getEffectiveUnitPrice,
  getSellingMethodDisplayLabel,
  isSubKiloOffer,
  isValidSellingMethod,
} from '../utils/sellingMethod';
import {
  collectKnownBranches,
  exportCatalogBackup,
  formatBranchAvailabilityLabel,
  formatPrice,
  formatShortArabicDate,
  generateId,
  getProductStatus,
  normalizeBranchList,
  normalizeBranchName,
  normalizeSavedCountLabels,
  parseCatalogBackup,
} from '../utils/storage';
import { ProductImage } from './ProductImage';
import { ProductFormModal } from './ProductFormModal';
import { QRCodePanel } from './QRCodePanel';
import { DailyVisitsPanel } from './DailyVisitsPanel';
import { SearchAnalyticsPanel } from './SearchAnalyticsPanel';
import { AdminSecurityPanel } from './AdminSecurityPanel';
import { OfferCountdown } from './OfferCountdown';
import {
  formatOfferWindowArabic,
  getJordanEndOfDay,
  normalizeOfferDateTime,
  parseOfferDateTimeMs,
  shiftOfferDateTimeByHours,
} from '../utils/offerTimer';

interface AdminDashboardProps {
  products: Product[];
  categories: Category[];
  settings: StoreSettings;
  onSaveProduct: (product: Product) => void;
  onDeleteProduct: (productId: string) => void;
  onToggleProductActive: (productId: string) => void;
  onDeleteExpiredProducts: (includeFlyers: boolean) => void;
  onDeleteAllProducts?: () => void;
  onRestoreDefaultProducts?: () => void;
  onSaveCategory: (category: Category) => void;
  onToggleCategoryHidden?: (categoryId: string) => void;
  onDeleteCategory: (categoryId: string) => void;
  onMoveCategory: (categoryId: string, direction: 'prev' | 'next') => void;
  onReorderCategory: (sourceId: string, targetId: string) => void;
  onMoveProduct: (productId: string, direction: 'prev' | 'next', visibleIds: string[]) => void;
  onReorderProduct: (sourceId: string, targetId: string) => void;
  onSaveSettings: (settings: StoreSettings, successMessage?: string) => void;
  savedCountLabels?: string[];
  onSaveCountLabel?: (label: string) => void;
  onRemoveSavedCountLabel?: (label: string) => void;
  onImportBackup: (data: {
    categories: Category[];
    products: Product[];
    settings: StoreSettings;
  }) => void;
  onResetDemoData: () => void;
  onSyncAllToCloud: () => Promise<void>;
  onApplyReviewedSellingMethods?: () => Promise<void>;
  isSyncingCloud?: boolean;
  isCloudAdmin?: boolean;
  cloudAdminEmail?: string | null;
  cloudAuthError?: string | null;
  cloudSyncError?: string | null;
  isConnectingCloud?: boolean;
  onConnectOwnerGoogle: () => Promise<void>;
  pendingCloudSync?: boolean;
  deltaCounts?: DeltaPlanCounts;
  failedSyncCount?: number;
  lastSyncStats?: LastSyncStats | null;
  baselineReady?: boolean;
  base64ImageCount?: number;
  base64ImageKB?: number;
  migrationBackupCount?: number;
  isMigratingImages?: boolean;
  storageNotice?: string | null;
  onMigrateImagesToStorage?: () => Promise<void>;
  onRollbackMigratedImages?: () => Promise<void>;
  hasOutdatedCloudCatalog?: boolean;
  isOfferCountdownEnded?: boolean;
  requestedTab?: { tab: AdminTab; nonce: number } | null;
  flyers?: OfferFlyer[];
  onToggleFlyersHidden?: () => void;
  onDeleteFlyers?: () => void;
  onOpenStorefrontForEdit?: () => void;
  onRestoreServerBackup?: (snapshot: {
    categories: Category[];
    products: Product[];
    flyers: OfferFlyer[];
    settings: StoreSettings;
  }) => Promise<void> | void;
  securityAlertCount?: number;
  onSecurityAlertsChanged?: (count: number) => void;
  onLogout: () => void;
  onNotify: (message: string, tone?: 'success' | 'error') => void;
}

const STATUS_META: Record<ProductStatus, { label: string; className: string }> = {
  active: { label: 'نشط', className: 'text-[#4D8B1E]' },
  expired: { label: 'منتهي العرض', className: 'text-[#B80000]' },
  upcoming: { label: 'قادم', className: 'text-amber-700' },
  hidden: { label: 'مخفي', className: 'text-[#7D6660]' },
};

export function AdminDashboard({
  products,
  categories,
  settings,
  onSaveProduct,
  onDeleteProduct,
  onToggleProductActive,
  onDeleteExpiredProducts,
  onDeleteAllProducts,
  onSaveCategory,
  onToggleCategoryHidden,
  onDeleteCategory,
  onMoveCategory,
  onReorderCategory,
  onMoveProduct,
  onReorderProduct,
  onSaveSettings,
  savedCountLabels = [],
  onSaveCountLabel,
  onRemoveSavedCountLabel,
  onImportBackup,
  onResetDemoData,
  onSyncAllToCloud,
  onApplyReviewedSellingMethods,
  isSyncingCloud = false,
  isCloudAdmin = false,
  cloudAdminEmail = null,
  cloudAuthError = null,
  cloudSyncError = null,
  isConnectingCloud = false,
  onConnectOwnerGoogle,
  pendingCloudSync = false,
  deltaCounts,
  failedSyncCount = 0,
  lastSyncStats = null,
  baselineReady = false,
  base64ImageCount = 0,
  base64ImageKB = 0,
  migrationBackupCount = 0,
  isMigratingImages = false,
  storageNotice = null,
  onMigrateImagesToStorage,
  onRollbackMigratedImages,
  hasOutdatedCloudCatalog = false,
  isOfferCountdownEnded = false,
  requestedTab = null,
  flyers = [],
  onToggleFlyersHidden,
  onDeleteFlyers,
  onRestoreDefaultProducts,
  onOpenStorefrontForEdit,
  onRestoreServerBackup,
  securityAlertCount = 0,
  onSecurityAlertsChanged,
  onLogout,
  onNotify,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('products');

  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab.tab);
    }
  }, [requestedTab]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategory, setFilterCategory] = useState('all');
  const [filterStatus, setFilterStatus] = useState<
    'all' | 'pending' | 'missing-selling-method' | ProductStatus
  >('all');
  const [filterBranch, setFilterBranch] = useState<string>('all');
  const [newManagedBranch, setNewManagedBranch] = useState('');

  // Product modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [confirmDeleteProduct, setConfirmDeleteProduct] = useState<Product | null>(null);
  const [confirmDeleteExpired, setConfirmDeleteExpired] = useState(false);
  const [includeExpiredFlyers, setIncludeExpiredFlyers] = useState(false);
  const [confirmDeleteAllFlyers, setConfirmDeleteAllFlyers] = useState(false);
  const [confirmDeleteAllProducts, setConfirmDeleteAllProducts] = useState(false);

  // Drag & drop reorder state
  const [dragProductId, setDragProductId] = useState<string | null>(null);
  const [dragOverProductId, setDragOverProductId] = useState<string | null>(null);
  const [dragCategoryId, setDragCategoryId] = useState<string | null>(null);
  const [dragOverCategoryId, setDragOverCategoryId] = useState<string | null>(null);

  // Category state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [confirmDeleteCat, setConfirmDeleteCat] = useState<Category | null>(null);

  // Settings state
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>(settings);
  const [offerStartDraft, setOfferStartDraft] = useState<string>(
    normalizeOfferDateTime(settings.offerStartAt)
  );
  const [offerEndDraft, setOfferEndDraft] = useState<string>(
    normalizeOfferDateTime(settings.offerEndAt)
  );
  const [showCountdownDraft, setShowCountdownDraft] = useState<boolean>(
    settings.showOfferCountdown !== false
  );
  const [offerTimerError, setOfferTimerError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setOfferStartDraft(normalizeOfferDateTime(settings.offerStartAt));
    setOfferEndDraft(normalizeOfferDateTime(settings.offerEndAt));
    setShowCountdownDraft(settings.showOfferCountdown !== false);
  }, [settings.offerStartAt, settings.offerEndAt, settings.showOfferCountdown]);

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categories]);

  const counts = useMemo(() => {
    let active = 0;
    let expired = 0;
    let hidden = 0;
    let pending = 0;
    let missingSellingMethod = 0;
    let fixableSellingMethod = 0;
    products.forEach((p) => {
      const s = getProductStatus(p);
      if (s === 'active') active += 1;
      else if (s === 'expired') expired += 1;
      else if (s === 'hidden') hidden += 1;
      if (p.needsDetails || p.price <= 0 || !p.imageUrl.trim()) pending += 1;
      if (!isValidSellingMethod(p.sellingMethod)) {
        missingSellingMethod += 1;
        if (REVIEWED_PRODUCT_SELLING_METHODS[p.id]) {
          fixableSellingMethod += 1;
        }
      }
    });
    return {
      total: products.length,
      active,
      expired,
      hidden,
      pending,
      missingSellingMethod,
      fixableSellingMethod,
    };
  }, [products]);

  const knownBranches = useMemo(
    () => collectKnownBranches(settings.branches, products),
    [settings.branches, products]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const status = getProductStatus(p);
      const isPending = Boolean(p.needsDetails || p.price <= 0 || !p.imageUrl.trim());
      if (filterStatus === 'pending' && !isPending) return false;
      if (
        filterStatus === 'missing-selling-method' &&
        isValidSellingMethod(p.sellingMethod)
      ) {
        return false;
      }
      if (
        filterStatus !== 'all' &&
        filterStatus !== 'pending' &&
        filterStatus !== 'missing-selling-method' &&
        status !== filterStatus
      ) {
        return false;
      }
      if (filterCategory !== 'all' && p.categoryId !== filterCategory) return false;
      const prodBranches = p.availableBranches ?? [];
      if (filterBranch === 'exclusive' && prodBranches.length === 0) return false;
      if (filterBranch === 'all-branches' && prodBranches.length > 0) return false;
      if (
        filterBranch !== 'all' &&
        filterBranch !== 'exclusive' &&
        filterBranch !== 'all-branches' &&
        !prodBranches.includes(filterBranch)
      ) {
        return false;
      }
      if (q) {
        const catName = categoryMap.get(p.categoryId) || '';
        const branchText = prodBranches.join(' ');
        const match =
          p.name.toLowerCase().includes(q) ||
          catName.toLowerCase().includes(q) ||
          branchText.toLowerCase().includes(q) ||
          (p.origin || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [products, searchQuery, filterCategory, filterStatus, filterBranch, categoryMap]);

  const handleAddCategory = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    if (categories.some((c) => c.name === trimmed)) {
      onNotify('هذا القسم موجود بالفعل.', 'error');
      return;
    }
    onSaveCategory({
      id: generateId('cat'),
      name: trimmed,
      createdAt: new Date().toISOString(),
    });
    setNewCategoryName('');
    onNotify('تمت إضافة القسم الجديد بنجاح.');
  };

  const handleRenameCategory = (cat: Category) => {
    const trimmed = editingCatName.trim();
    if (!trimmed) return;
    onSaveCategory({ ...cat, name: trimmed });
    setEditingCatId(null);
    setEditingCatName('');
    onNotify('تم تحديث اسم القسم.');
  };

  const handleImportFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const backup = parseCatalogBackup(String(reader.result || ''));
        onImportBackup({
          categories: backup.categories,
          products: backup.products,
          settings: backup.settings,
        });
        setSettingsDraft(backup.settings);
        onNotify(`تم استيراد النسخة الاحتياطية بنجاح (${backup.products.length} منتج).`);
      } catch (err) {
        onNotify(
          err instanceof Error ? err.message : 'تعذر قراءة ملف النسخة الاحتياطية.',
          'error'
        );
      }
    };
    reader.onerror = () => onNotify('تعذر قراءة الملف المختار.', 'error');
    reader.readAsText(file, 'utf-8');
    if (importInputRef.current) importInputRef.current.value = '';
  };

  const handleSaveSettingsSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSaveSettings(
      {
        ...settingsDraft,
        storeName: settingsDraft.storeName.trim() || 'عمران مول',
        currency: settingsDraft.currency.trim() || 'ر.س',
        publicUrl: settingsDraft.publicUrl.trim() || window.location.origin,
        branches: normalizeBranchList(settingsDraft.branches ?? settings.branches, 20),
        savedCountLabels: normalizeSavedCountLabels(
          settings.savedCountLabels ?? settingsDraft.savedCountLabels,
          30
        ),
        offerStartAt: normalizeOfferDateTime(settings.offerStartAt),
        offerEndAt: normalizeOfferDateTime(settings.offerEndAt),
        showOfferCountdown: settings.showOfferCountdown !== false,
      },
      'تم حفظ إعدادات المتجر محلياً — اضغط «مزامنة الآن» لإرسالها إلى السحابة.'
    );
  };

  const handleSaveOfferTimer = (e: FormEvent) => {
    e.preventDefault();
    const normStart = normalizeOfferDateTime(offerStartDraft);
    const normEnd = normalizeOfferDateTime(offerEndDraft);
    const startMs = parseOfferDateTimeMs(normStart);
    const endMs = parseOfferDateTimeMs(normEnd);

    if (startMs !== null && endMs !== null && endMs <= startMs) {
      setOfferTimerError('يجب أن يكون وقت نهاية العرض بعد وقت البداية.');
      return;
    }

    setOfferTimerError(null);
    const nextSettings: StoreSettings = {
      ...settings,
      offerStartAt: normStart,
      offerEndAt: normEnd,
      showOfferCountdown: showCountdownDraft,
    };
    onSaveSettings(
      nextSettings,
      'تم حفظ بداية ونهاية العرض محلياً — اضغط «مزامنة الآن» لتحديثها لجميع الزبائن.'
    );
    setSettingsDraft((prev) => ({
      ...prev,
      offerStartAt: normStart,
      offerEndAt: normEnd,
      showOfferCountdown: showCountdownDraft,
    }));
  };

  const handleAddManagedBranch = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeBranchName(newManagedBranch);
    if (!cleaned) return;
    const current = normalizeBranchList(settings.branches, 20);
    if (current.includes(cleaned)) {
      onNotify('هذا الفرع مضاف بالفعل.', 'error');
      return;
    }
    if (current.length >= 20) {
      onNotify('الحد الأقصى لعدد الأفرع المحفوظة هو 20 فرعاً.', 'error');
      return;
    }
    const nextBranches = [...current, cleaned];
    const nextSettings = { ...settings, branches: nextBranches };
    onSaveSettings(nextSettings);
    setSettingsDraft((prev) => ({ ...prev, branches: nextBranches }));
    setNewManagedBranch('');
    onNotify(`تمت إضافة «${cleaned}» إلى قائمة الأفرع.`);
  };

  const handleRemoveManagedBranch = (branchName: string) => {
    const nextBranches = normalizeBranchList(settings.branches, 20).filter((b) => b !== branchName);
    const nextSettings = { ...settings, branches: nextBranches };
    onSaveSettings(nextSettings);
    setSettingsDraft((prev) => ({ ...prev, branches: nextBranches }));
    if (filterBranch === branchName) setFilterBranch('all');
    onNotify(`تم حذف «${branchName}» من قائمة الأفرع.`);
  };

  const tabs: Array<{ id: AdminTab; label: string; Icon: typeof Package; badge?: number }> = [
    { id: 'products', label: 'المنتجات', Icon: Package },
    { id: 'categories', label: 'الأقسام', Icon: FolderPlus },
    { id: 'visits', label: 'الزيارات', Icon: BarChart3 },
    { id: 'search', label: 'تحليلات البحث', Icon: Search },
    { id: 'qr', label: 'رمز QR', Icon: QrCode },
    {
      id: 'security',
      label: 'الأمان والمراقبة',
      Icon: securityAlertCount > 0 ? ShieldAlert : ShieldCheck,
      badge: securityAlertCount > 0 ? securityAlertCount : undefined,
    },
    { id: 'settings', label: 'الإعدادات والنسخ', Icon: Settings },
  ];

  return (
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header Row */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between print-hide">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#1E0303]">
            لوحة تحكم {settings.storeName}
          </h1>
          <p className="mt-1 text-sm text-[#523E3A]">
            إدارة المنتجات والأسعار والأقسام وتجهيز رمز QR من هاتفك مباشرة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="flex items-center gap-1.5 rounded-lg border border-[#B80000]/30 bg-[#FDF0F0] px-3.5 py-2.5 text-sm font-bold text-[#7A0404] transition-colors hover:bg-[#B80000] hover:text-white cursor-pointer whitespace-nowrap"
            title="تعديل بداية ونهاية العرض والمؤقت التنازلي"
          >
            <Clock className="h-4 w-4" />
            <span>مؤقت العرض</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingProduct(null);
              setIsFormOpen(true);
            }}
            className="flex items-center gap-2 rounded-lg bg-[#B80000] px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#7A0404] cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>إضافة منتج جديد</span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-1.5 rounded-lg border border-[#E6DDD5] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#523E3A] hover:bg-[#F3ECE6] hover:text-[#1E0303] cursor-pointer whitespace-nowrap"
            title="تسجيل الخروج"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">خروج</span>
          </button>
        </div>
      </div>

      {/* Local-First Manual Delta Sync Bar */}
      {(() => {
        const dc: DeltaPlanCounts = deltaCounts ?? {
          added: 0,
          updated: 0,
          sortOnly: 0,
          deleted: 0,
          skipped: 0,
          totalWrites: 0,
        };
        const updatedTotal = dc.updated + dc.sortOnly;
        const hasPendingChanges = dc.totalWrites > 0 || pendingCloudSync;
        const formattedLastSyncTime = (() => {
          if (!lastSyncStats?.syncedAt) return '';
          try {
            return new Intl.DateTimeFormat('ar-JO', {
              hour: '2-digit',
              minute: '2-digit',
            }).format(new Date(lastSyncStats.syncedAt));
          } catch {
            return '';
          }
        })();

        const statsStrip = (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:text-xs font-bold text-[#3D2E2A]">
            <span>إضافة: {dc.added}</span>
            <span className="text-[#C8B9AE]">•</span>
            <span>
              تعديل: {updatedTotal}
              {dc.sortOnly > 0 ? ` (منها ${dc.sortOnly} ترتيب)` : ''}
            </span>
            <span className="text-[#C8B9AE]">•</span>
            <span className={dc.deleted > 0 ? 'text-[#B80000]' : ''}>حذف: {dc.deleted}</span>
            <span className="text-[#C8B9AE]">•</span>
            <span className="text-[#4D8B1E]">غير متغير (متجاهَل): {dc.skipped}</span>
            <span className="text-[#C8B9AE]">•</span>
            <span className={dc.totalWrites > 0 ? 'text-[#7A0404]' : 'text-[#4D8B1E]'}>
              الكتابات المتوقعة: {dc.totalWrites}
            </span>
          </div>
        );

        if (!isCloudAdmin) {
          return (
            <div
              className={`mb-4 flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between print-hide ${
                hasPendingChanges
                  ? 'border-[#B80000]/50 bg-[#FDF0F0]'
                  : 'border-amber-400/60 bg-amber-50'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white ${
                    hasPendingChanges ? 'bg-[#B80000]' : 'bg-amber-500'
                  }`}
                >
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-[#1E0303]">
                    {hasPendingChanges
                      ? 'التغييرات محفوظة محلياً وبانتظار «مزامنة الآن»'
                      : 'الحفظ محلي أولاً لتوفير عمليات الكتابة السحابية'}
                  </p>
                  <p className="mt-0.5 text-xs text-[#523E3A] leading-5">
                    جميع الإضافات والتعديلات والحذوفات تُحفظ محلياً بدون أي كتابة فورية على Firestore. اربط حساب Google للمالك ثم اضغط «مزامنة الآن» لإرسال التغييرات دفعة واحدة.
                  </p>
                  {statsStrip}
                  {cloudAuthError && (
                    <p className="mt-1.5 text-xs font-bold text-[#B80000]">
                      {cloudAuthError}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {cloudAuthError && typeof window !== 'undefined' && window.self !== window.top && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center justify-center rounded-xl border border-[#1E0303]/20 bg-white px-4 py-2.5 text-xs font-bold text-[#1E0303] hover:bg-[#FAF6F2] whitespace-nowrap"
                  >
                    فتح في المتصفح
                  </a>
                )}
                <button
                  type="button"
                  disabled={isConnectingCloud}
                  onClick={() => void onConnectOwnerGoogle()}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1E0303] px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#B80000] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                >
                  <ShieldCheck className="h-4 w-4 text-[#FDE047]" />
                  <span>{isConnectingCloud ? 'جارٍ الاتصال...' : 'ربط حساب Google للمالك'}</span>
                </button>
              </div>
            </div>
          );
        }

        return (
          <div
            className={`mb-4 rounded-2xl border p-4 text-xs font-semibold print-hide ${
              failedSyncCount > 0 || cloudSyncError
                ? 'border-[#B80000]/50 bg-[#FDF0F0] text-[#7A0404]'
                : dc.totalWrites > 0
                  ? 'border-amber-400/70 bg-amber-50/80 text-[#523E3A]'
                  : 'border-[#4D8B1E]/30 bg-white text-[#3A6B15]'
            }`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm font-extrabold text-[#1E0303]">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#4D8B1E]" />
                  <span>
                    {isSyncingCloud
                      ? 'جارٍ إرسال التغييرات فقط في دفعات إلى السحابة...'
                      : failedSyncCount > 0
                        ? `فشلت مزامنة ${failedSyncCount} عناصر — التغييرات محفوظة محلياً ولن تُعاد العناصر الناجحة`
                        : dc.totalWrites > 0
                          ? `توجد ${dc.totalWrites} عملية تغيير جاهزة للإرسال إلى السحابة (${cloudAdminEmail})`
                          : baselineReady
                            ? `كل البيانات متطابقة مع السحابة (${cloudAdminEmail}) — لا توجد كتابات معلّقة`
                            : `متصل (${cloudAdminEmail}) — الحفظ محلي أولاً بدون كتابة تلقائية`}
                  </span>
                </div>
                {statsStrip}
              </div>

              <button
                type="button"
                disabled={isSyncingCloud || (dc.totalWrites === 0 && failedSyncCount === 0)}
                onClick={() => void onSyncAllToCloud()}
                className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap ${
                  failedSyncCount > 0 || cloudSyncError || dc.totalWrites > 0
                    ? 'bg-[#B80000] hover:bg-[#7A0404]'
                    : 'bg-[#1E0303] hover:bg-[#4D8B1E]'
                }`}
              >
                <CloudUpload className="h-4 w-4 text-[#FDE047]" />
                <span>{isSyncingCloud ? 'جارٍ المزامنة...' : 'مزامنة الآن'}</span>
              </button>
            </div>

            {cloudSyncError && (
              <p className="mt-2 border-t border-[#B80000]/15 pt-2 text-xs font-bold text-[#B80000] leading-5">
                سبب تعليق المزامنة الأخير: {cloudSyncError}
              </p>
            )}

            {lastSyncStats && (
              <p className="mt-2 border-t border-black/10 pt-2 text-[11px] font-semibold text-[#523E3A]">
                آخر مزامنة{formattedLastSyncTime ? ` (${formattedLastSyncTime})` : ''}:{' '}
                <strong className="text-[#1E0303]">
                  {lastSyncStats.actualWrites} عملية كتابة فعلية
                </strong>{' '}
                — إضافة {lastSyncStats.added} • تعديل {lastSyncStats.updated + lastSyncStats.sortOnly} • حذف{' '}
                {lastSyncStats.deleted} • متجاهَل {lastSyncStats.skipped}
                {lastSyncStats.failedCount > 0 ? (
                  <span className="text-[#B80000] font-bold">
                    {' '}• فشل {lastSyncStats.failedCount} (محفوظة محلياً)
                  </span>
                ) : null}
              </p>
            )}

            {(base64ImageCount > 0 || migrationBackupCount > 0 || storageNotice) && (
              <div className="mt-2.5 flex flex-col gap-2 border-t border-black/10 pt-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-[11px] font-semibold text-[#523E3A]">
                  {base64ImageCount > 0 ? (
                    <span>
                      صور مخزنة كـ Base64 داخل Firestore:{' '}
                      <strong className="text-[#B80000]">
                        {base64ImageCount} صورة ({base64ImageKB} KB)
                      </strong>{' '}
                      — نقلها إلى Storage يخفض حجم المستند وتكلفة التعديل إلى ≈ 1 Write Unit.
                    </span>
                  ) : (
                    <span className="text-[#3A6B15]">
                      تم فصل جميع الصور عن مستندات Firestore بنجاح.
                    </span>
                  )}
                  {storageNotice && (
                    <p className="mt-1 font-bold text-[#B80000] leading-5">{storageNotice}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {base64ImageCount > 0 && onMigrateImagesToStorage && (
                    <button
                      type="button"
                      disabled={isMigratingImages || isSyncingCloud}
                      onClick={() => void onMigrateImagesToStorage()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1E0303] px-3.5 py-2 text-[11px] font-bold text-white hover:bg-[#4D8B1E] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <CloudUpload className="h-3.5 w-3.5 text-[#FDE047]" />
                      <span>
                        {isMigratingImages ? 'جارٍ النقل...' : 'نقل تدريجي (3 صور) إلى Storage'}
                      </span>
                    </button>
                  )}
                  {migrationBackupCount > 0 && onRollbackMigratedImages && (
                    <button
                      type="button"
                      disabled={isMigratingImages || isSyncingCloud}
                      onClick={() => void onRollbackMigratedImages()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#1E0303]/20 bg-white px-3 py-2 text-[11px] font-bold text-[#1E0303] hover:bg-[#FAF6F2] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <span>تراجع عن النقل ({migrationBackupCount})</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* One-click New Edition Publish Banner (shown only while old cloud catalog exists) */}
      {hasOutdatedCloudCatalog && (
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-[#B80000]/45 bg-[#FDF0F0] p-4 sm:flex-row sm:items-center sm:justify-between print-hide">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B80000] text-white">
              <CloudUpload className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-[#7A0404]">
                توجد نسخة جديدة جاهزة للنشر (23 صفحة مجلة + 103 منتج منفصل موزعة على أقسامها)
              </p>
              <p className="mt-0.5 text-xs text-[#523E3A] leading-5">
                السحابة لا تزال تعرض العروض القديمة حالياً. اضغط الزر لاستبدالها بالعروض الجديدة وحذف القديمة فوراً لكل الزبائن مع الحفاظ على ترتيب الأقسام وإعدادات المتجر.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSyncingCloud}
            onClick={() => setConfirmReset(true)}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#B80000] px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#7A0404] disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <CloudUpload className="h-4 w-4 text-[#FDE047]" />
            <span>{isSyncingCloud ? 'جارٍ النشر...' : 'نشر العروض الجديدة الآن'}</span>
          </button>
        </div>
      )}

      {/* Site Lock / Open Control Bar */}
      <div
        className={`mb-6 flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between print-hide ${
          settings.isStoreClosed || isOfferCountdownEnded
            ? 'border-[#B80000]/40 bg-[#FDF0F0]'
            : 'border-[#4D8B1E]/30 bg-[#F3F8EE]'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
              settings.isStoreClosed || isOfferCountdownEnded
                ? 'bg-[#B80000] text-white'
                : 'bg-[#4D8B1E] text-white'
            }`}
          >
            {settings.isStoreClosed || isOfferCountdownEnded ? (
              <Lock className="h-5 w-5" />
            ) : (
              <Unlock className="h-5 w-5" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-extrabold text-[#1E0303]">
              {settings.isStoreClosed
                ? 'الموقع مقفل حالياً أمام الآخرين — ومفتوح لك للتعديل'
                : isOfferCountdownEnded
                  ? 'انتهى عداد العرض — يتبقى فقط العروض الخاصة والخضار والفواكه'
                  : 'الموقع مفتوح ويعرض جميع العروض للزبائن'}
            </p>
            <p className="mt-0.5 text-xs text-[#523E3A] leading-5">
              {settings.isStoreClosed
                ? 'جميع الأقسام والمنتجات (بما فيها العروض الخاصة والخضار والفواكه) والمجلة مقفلة ومخفية أمام الآخرين وتظهر لهم رسالة الإغلاق، بينما تبقى «صفحة الزبائن» مفتوحة لك وحدك بجميع العروض لتعديل اللازم قبل إعادة الفتح.'
                : isOfferCountdownEnded
                  ? 'تختفي المجلة وباقي الأقسام تلقائياً عند انتهاء العداد، وإذا انتهى عرض أصناف العروض الخاصة أو الخضار والفواكه يختفي القسم الفارغ تلقائياً أيضاً. لفتح كامل الموقع حدّث وقت العرض من الإعدادات.'
                  : 'عند الضغط على «قفل الموقع بالكامل» يُقفل الموقع أمام الآخرين وتبقى صفحة الزبائن مفتوحة لك بجميع العروض لتعديل اللازم. أما عند انتهاء عداد العرض تلقائياً فيتبقى فقط «العروض الخاصة» و«الخضار والفواكه» ما دامت فيهما أصناف نشطة.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {settings.isStoreClosed && onOpenStorefrontForEdit && (
            <button
              type="button"
              onClick={onOpenStorefrontForEdit}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#1E0303]/25 bg-white px-4 py-2.5 text-xs sm:text-sm font-bold text-[#1E0303] hover:bg-[#FAF6F2] whitespace-nowrap cursor-pointer"
            >
              <span>فتح صفحة الزبائن للتعديل</span>
            </button>
          )}
          {isOfferCountdownEnded && !settings.isStoreClosed && (
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#B80000]/40 bg-white px-4 py-2.5 text-xs sm:text-sm font-bold text-[#B80000] hover:bg-[#FAF6F2] whitespace-nowrap cursor-pointer"
            >
              <Clock className="h-4 w-4" />
              <span>تعديل وقت العرض لفتحه</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const nextClosed = !settings.isStoreClosed;
              onSaveSettings({
                ...settings,
                isStoreClosed: nextClosed,
                closedMessage: settings.closedMessage?.trim() || 'الرجاء الانتظار لحين وضع العروض',
              });
              setSettingsDraft((prev) => ({
                ...prev,
                isStoreClosed: nextClosed,
                closedMessage: prev.closedMessage?.trim() || 'الرجاء الانتظار لحين وضع العروض',
              }));
              if (isCloudAdmin) {
                onNotify(
                  nextClosed
                    ? 'تم حفظ قفل الموقع محلياً — اضغط «مزامنة الآن» لتطبيقه على صفحة الزبائن (عملية كتابة واحدة).'
                    : isOfferCountdownEnded
                      ? 'تم حفظ فتح القفل اليدوي محلياً (عداد العرض منتهٍ حالياً) — اضغط «مزامنة الآن» لتطبيقه.'
                      : 'تم حفظ فتح الموقع محلياً — اضغط «مزامنة الآن» لإظهار جميع العروض للزبائن.'
                );
              } else {
                onNotify(
                  nextClosed
                    ? 'تم حفظ قفل الموقع محلياً. اربط حساب Google للمالك ثم اضغط «مزامنة الآن» لتطبيقه للزبائن.'
                    : 'تم حفظ فتح الموقع محلياً. اربط حساب Google للمالك ثم اضغط «مزامنة الآن» لتطبيقه للزبائن.'
                );
              }
            }}
            className={`inline-flex shrink-0 items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-colors whitespace-nowrap cursor-pointer ${
              settings.isStoreClosed
                ? 'bg-[#4D8B1E] hover:bg-[#3A6B15]'
                : 'bg-[#B80000] hover:bg-[#7A0404]'
            }`}
          >
            {settings.isStoreClosed ? (
              <>
                <Unlock className="h-4 w-4" />
                <span>{isOfferCountdownEnded ? 'فتح القفل اليدوي' : 'فتح الموقع للزبائن'}</span>
              </>
            ) : (
              <>
                <Lock className="h-4 w-4" />
                <span>قفل الموقع بالكامل</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Tabs Bar */}
      <div className="mb-7 flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl bg-[#F3ECE6] p-1 print-hide">
        {tabs.map(({ id, label, Icon, badge }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setActiveTab(id);
              if (id === 'settings') setSettingsDraft(settings);
            }}
            className={`flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === id
                ? 'bg-white text-[#1E0303] shadow-xs'
                : 'text-[#523E3A] hover:text-[#1E0303]'
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${badge ? 'text-[#B80000]' : ''}`} />
            <span>{label}</span>
            {badge !== undefined && badge > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#B80000] px-1.5 text-[10px] font-extrabold text-white tabular-nums">
                {badge}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* ==================== TAB 1: PRODUCTS ==================== */}
      {activeTab === 'products' && (
        <section className="space-y-6">
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
              <p className="text-xs text-[#7D6660]">إجمالي المنتجات</p>
              <p className="font-display mt-1 text-2xl font-extrabold text-[#1E0303] tabular-nums">
                {counts.total}
              </p>
            </div>
            <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
              <p className="text-xs text-[#7D6660]">عروض ومنتجات نشطة</p>
              <p className="font-display mt-1 text-2xl font-extrabold text-[#4D8B1E] tabular-nums">
                {counts.active}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFilterStatus(filterStatus === 'pending' ? 'all' : 'pending')}
              className={`rounded-xl border p-4 text-right transition-colors cursor-pointer ${
                filterStatus === 'pending'
                  ? 'border-amber-500 bg-amber-50'
                  : 'border-[#E6DDD5] bg-white hover:border-amber-400'
              }`}
            >
              <p className="text-xs text-[#7D6660]">بانتظار استكمال التفاصيل (?)</p>
              <p className="font-display mt-1 text-2xl font-extrabold text-amber-700 tabular-nums">
                {counts.pending}
              </p>
            </button>
            <div className="rounded-xl border border-[#E6DDD5] bg-white p-4">
              <p className="text-xs text-[#7D6660]">عروض منتهية / مخفية</p>
              <p className="font-display mt-1 text-2xl font-extrabold text-[#523E3A] tabular-nums">
                {counts.expired + counts.hidden}
              </p>
            </div>
          </div>

          {counts.missingSellingMethod > 0 && (
            <div className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="text-xs sm:text-sm text-amber-950">
                  <p className="font-bold">
                    يوجد {counts.missingSellingMethod} منتج بدون «طريقة بيع» محددة.
                  </p>
                  <p className="mt-0.5 text-amber-900/80">
                    حدد طريقة البيع لكل منتج (بالكيس، بالعبوة، بالحبة، بالكيلوغرام...) لضمان دقة الكميات في عربة التسوق.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setFilterStatus(
                      filterStatus === 'missing-selling-method'
                        ? 'all'
                        : 'missing-selling-method'
                    )
                  }
                  className="rounded-lg border border-amber-400 bg-white px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
                >
                  {filterStatus === 'missing-selling-method'
                    ? 'عرض كل المنتجات'
                    : `عرض المنتجات (${counts.missingSellingMethod})`}
                </button>
                {counts.fixableSellingMethod > 0 && onApplyReviewedSellingMethods && (
                  <button
                    type="button"
                    disabled={isSyncingCloud}
                    onClick={() => {
                      void onApplyReviewedSellingMethods();
                    }}
                    className="rounded-lg bg-amber-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-amber-800 disabled:opacity-60 cursor-pointer"
                  >
                    {isSyncingCloud
                      ? 'جارٍ الحفظ...'
                      : `حفظ طرق البيع المعتمدة (${counts.fixableSellingMethod})`}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Search & Filters */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7D6660]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث باسم المنتج أو القسم..."
                className="w-full rounded-lg border border-[#E6DDD5] bg-white py-2.5 pr-10 pl-4 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                aria-label="تصفية حسب القسم"
                className="rounded-lg border border-[#E6DDD5] bg-white px-3 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              >
                <option value="all">كل الأقسام</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>

              <select
                value={filterStatus}
                onChange={(e) =>
                  setFilterStatus(
                    e.target.value as
                      | 'all'
                      | 'pending'
                      | 'missing-selling-method'
                      | ProductStatus
                  )
                }
                aria-label="تصفية حسب الحالة"
                className="rounded-lg border border-[#E6DDD5] bg-white px-3 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              >
                <option value="all">كل الحالات</option>
                <option value="pending">بانتظار استكمال التفاصيل ({counts.pending})</option>
                {counts.missingSellingMethod > 0 && (
                  <option value="missing-selling-method">
                    بدون طريقة بيع محددة ({counts.missingSellingMethod})
                  </option>
                )}
                <option value="active">نشط للزبائن</option>
                <option value="expired">منتهي العرض</option>
                <option value="upcoming">عرض قادم</option>
                <option value="hidden">مخفي يدوياً</option>
              </select>

              {knownBranches.length > 0 && (
                <select
                  value={filterBranch}
                  onChange={(e) => setFilterBranch(e.target.value)}
                  aria-label="تصفية حسب الفرع"
                  className="rounded-lg border border-[#E6DDD5] bg-white px-3 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                >
                  <option value="all">كل الفروع</option>
                  <option value="exclusive">عروض فرع معين فقط</option>
                  <option value="all-branches">عروض جميع الأفرع</option>
                  {knownBranches.map((branch) => (
                    <option key={branch} value={branch}>
                      {branch}
                    </option>
                  ))}
                </select>
              )}

              {onRestoreDefaultProducts && (
                <button
                  type="button"
                  onClick={onRestoreDefaultProducts}
                  className="rounded-lg border border-[#4D8B1E]/40 bg-[#4D8B1E]/10 px-3.5 py-2.5 text-xs font-bold text-[#4D8B1E] hover:bg-[#4D8B1E]/20 cursor-pointer whitespace-nowrap"
                >
                  استعادة العروض الخاصة والمحذوفة
                </button>
              )}

              {counts.expired > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setIncludeExpiredFlyers(false);
                    setConfirmDeleteExpired(true);
                  }}
                  className="rounded-lg border border-[#B80000]/30 bg-[#B80000]/5 px-3.5 py-2.5 text-xs font-bold text-[#B80000] hover:bg-[#B80000]/10 cursor-pointer whitespace-nowrap"
                >
                  حذف المنتهية ({counts.expired})
                </button>
              )}

              {onToggleFlyersHidden && (
                <button
                  type="button"
                  onClick={onToggleFlyersHidden}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2.5 text-xs font-bold cursor-pointer whitespace-nowrap transition-colors ${
                    settings.isFlyersHidden
                      ? 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      : 'border-[#E6DDD5] bg-white text-[#1E0303] hover:border-[#B80000] hover:text-[#B80000]'
                  }`}
                >
                  {settings.isFlyersHidden ? (
                    <>
                      <Eye className="h-3.5 w-3.5 text-amber-700" />
                      <span>المجلة مخفية (إظهار للزبائن)</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3.5 w-3.5" />
                      <span>إخفاء مجلة العروض عن الزبائن</span>
                    </>
                  )}
                </button>
              )}

              {onDeleteFlyers && flyers && flyers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAllFlyers(true)}
                  className="rounded-lg border border-[#B80000]/30 bg-[#B80000]/5 px-3.5 py-2.5 text-xs font-bold text-[#B80000] hover:bg-[#B80000]/10 cursor-pointer whitespace-nowrap"
                >
                  حذف مجلة عروض عمران مول ({flyers.length})
                </button>
              )}

              {onDeleteAllProducts && products.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteAllProducts(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#B80000]/40 bg-[#B80000]/10 px-3.5 py-2.5 text-xs font-bold text-[#B80000] hover:bg-[#B80000] hover:text-white cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>حذف جميع المنتجات ({products.length})</span>
                </button>
              )}
            </div>
          </div>

          {/* Product List */}
          {filteredProducts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D6C9BE] bg-[#FAF6F2] px-6 py-14 text-center">
              <p className="text-sm font-semibold text-[#1E0303]">
                لا توجد منتجات مطابقة لخيارات البحث الحالية.
              </p>
              <button
                type="button"
                onClick={() => {
                  setEditingProduct(null);
                  setIsFormOpen(true);
                }}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#1E0303] px-4 py-2 text-xs font-bold text-white hover:bg-[#B80000] cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>إضافة منتج جديد</span>
              </button>
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-[#E6DDD5] bg-white">
              <div className="border-b border-[#F3ECE6] bg-[#FCF9F6] px-4 py-2.5 text-xs text-[#7D6660] flex items-center gap-2">
                <GripVertical className="h-3.5 w-3.5 text-[#B80000]" />
                <span>اسحب أي صنف أو استخدم الأسهم (↑ ↓) لتغيير ترتيبه — ينعكس الترتيب مباشرة لدى الزبائن.</span>
              </div>
              <div className="divide-y divide-[#F3ECE6]">
                {filteredProducts.map((product, idx) => {
                  const status = getProductStatus(product);
                  const statusInfo = STATUS_META[status];
                  const catName = categoryMap.get(product.categoryId) || 'غير مصنف';
                  const visibleIds = filteredProducts.map((p) => p.id);
                  const isDragOver = dragOverProductId === product.id && dragProductId !== product.id;

                  return (
                    <div
                      key={product.id}
                      draggable
                      onDragStart={() => setDragProductId(product.id)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragProductId && dragProductId !== product.id) {
                          setDragOverProductId(product.id);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragProductId && dragProductId !== product.id) {
                          onReorderProduct(dragProductId, product.id);
                        }
                        setDragProductId(null);
                        setDragOverProductId(null);
                      }}
                      onDragEnd={() => {
                        setDragProductId(null);
                        setDragOverProductId(null);
                      }}
                      className={`flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between transition-colors ${
                        isDragOver ? 'bg-[#FDF0F0] ring-2 ring-inset ring-[#B80000]/40' : 'hover:bg-[#FCF9F6]'
                      }`}
                    >
                      {/* Drag handle, Move buttons, Thumbnail & Main Info */}
                      <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
                        <div className="flex flex-col items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onMoveProduct(product.id, 'prev', visibleIds)}
                            aria-label={`تحريك ${product.name} لأعلى`}
                            title="تحريك لأعلى"
                            className="flex h-6 w-7 items-center justify-center rounded border border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#B80000] hover:text-[#B80000] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                          <GripVertical className="h-3.5 w-3.5 text-[#9E8B85] cursor-grab" aria-hidden="true" />
                          <button
                            type="button"
                            disabled={idx === filteredProducts.length - 1}
                            onClick={() => onMoveProduct(product.id, 'next', visibleIds)}
                            aria-label={`تحريك ${product.name} لأسفل`}
                            title="تحريك لأسفل"
                            className="flex h-6 w-7 items-center justify-center rounded border border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#B80000] hover:text-[#B80000] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="h-16 w-20 sm:h-16 sm:w-22 shrink-0 overflow-hidden rounded-lg border border-[#E6DDD5] bg-[#FAF6F2]">
                          <ProductImage
                            src={product.imageUrl}
                            alt={product.name}
                            fallbackKind={product.fallbackKind}
                            className="h-full w-full"
                          />
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <h3 className="truncate text-sm sm:text-[15px] font-bold text-[#1E0303]">
                            {product.name}
                          </h3>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#7D6660]">
                            <span>{catName}</span>
                            {isValidSellingMethod(product.sellingMethod) ? (
                              <>
                                <span className="inline-flex items-center rounded-md border border-[#D8E2EE] bg-[#F2F7FC] px-1.5 py-0.5 text-[11px] font-bold text-[#1D4E89]">
                                  يباع {getSellingMethodDisplayLabel(product.sellingMethod, product.customSellingUnit)}
                                </span>
                                {(() => {
                                  const unitCount = getEffectiveSellingUnitCount(product);
                                  const countPhrase = formatCountPhrase(
                                    unitCount,
                                    product.sellingUnitCountLabel
                                  );
                                  return countPhrase ? (
                                    <span className="inline-flex items-center rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-900 tabular-nums">
                                      {countPhrase}
                                    </span>
                                  ) : null;
                                })()}
                                {product.hideSellingMethodFromCustomer && (
                                  <span className="inline-flex items-center rounded-md border border-[#E6DDD5] bg-[#FAF6F2] px-1.5 py-0.5 text-[11px] font-bold text-[#523E3A]">
                                    مخفية عن الزبون
                                  </span>
                                )}
                                {isSubKiloOffer(product.sellingMethod, product.priceBaseGrams) && (
                                  <span className="inline-flex items-center rounded-md border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] font-bold text-sky-900 tabular-nums">
                                    عرض {product.priceBaseGrams} غم · الكيلو {formatPrice(
                                      getEffectiveUnitPrice(
                                        product.price,
                                        product.sellingMethod,
                                        product.priceBaseGrams
                                      )
                                    )} {settings.currency}
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                <span>طريقة البيع غير محددة</span>
                              </span>
                            )}
                            {product.weight && (
                              <span className="inline-flex items-center rounded-md border border-[#E6DDD5] bg-[#FAF6F2] px-1.5 py-0.5 text-[11px] font-semibold text-[#523E3A]">
                                العبوة: {product.weight}
                              </span>
                            )}
                            {product.unit && product.unit !== product.weight && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{product.unit}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className={`font-semibold ${statusInfo.className}`}>
                              {statusInfo.label}
                            </span>
                            {product.offerEndDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                  حتى {formatShortArabicDate(product.offerEndDate)}
                                </span>
                              </>
                            )}
                            {product.availableBranches && product.availableBranches.length > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">
                                <MapPin className="h-3 w-3 shrink-0 text-amber-700" />
                                <span>{formatBranchAvailabilityLabel(product.availableBranches)}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md border border-[#CFE3CC] bg-[#F1F8EF] px-1.5 py-0.5 text-[11px] font-semibold text-[#2F6112]">
                                <MapPin className="h-3 w-3 shrink-0 text-[#4D8B1E]" />
                                <span>في جميع الفروع</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Price & Row Actions */}
                      <div className="flex items-center justify-between gap-4 sm:justify-end shrink-0 border-t border-[#F3ECE6] pt-3 sm:border-t-0 sm:pt-0">
                        {product.price > 0 ? (
                          <div className="flex items-baseline gap-1.5">
                            <span className="font-display text-lg font-extrabold text-[#B80000] tabular-nums">
                              {formatPrice(product.price)}
                            </span>
                            <span className="text-xs text-[#523E3A]">{settings.currency}</span>
                            {product.oldPrice && product.oldPrice > product.price && (
                              <span className="text-xs text-[#9E8B85] line-through tabular-nums">
                                {formatPrice(product.oldPrice)}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs font-bold text-amber-700 whitespace-nowrap">
                            السعر قيد التحديد
                          </span>
                        )}

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onToggleProductActive(product.id)}
                            aria-label={product.isActive ? 'إخفاء عن الزبائن' : 'إظهار للزبائن'}
                            title={product.isActive ? 'إخفاء مؤقت' : 'تفعيل وإظهار'}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#1E0303] hover:text-[#1E0303] cursor-pointer"
                          >
                            {product.isActive ? (
                              <Eye className="h-4 w-4" />
                            ) : (
                              <EyeOff className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProduct(product);
                              setIsFormOpen(true);
                            }}
                            aria-label="تعديل المنتج"
                            title="تعديل"
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD5] bg-white text-[#1E0303] hover:bg-[#1E0303] hover:text-white cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteProduct(product)}
                            aria-label="حذف المنتج"
                            title="حذف"
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD5] bg-white text-[#B80000] hover:bg-[#B80000] hover:text-white hover:border-[#B80000] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ==================== TAB 2: CATEGORIES ==================== */}
      {activeTab === 'categories' && (
        <section className="max-w-3xl space-y-6">
          {onToggleFlyersHidden && (
            <div
              className={`rounded-xl border p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                settings.isFlyersHidden
                  ? 'border-amber-300 bg-amber-50'
                  : 'border-[#E6DDD5] bg-white'
              }`}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#1E0303]">
                    مجلة عروض عمران مول
                  </h2>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                      settings.isFlyersHidden
                        ? 'bg-amber-200/80 text-amber-950'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {settings.isFlyersHidden ? 'مخفية عن الزبائن' : `ظاهرة للزبائن (${flyers.length} صفحة)`}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-5 text-[#523E3A]">
                  {settings.isFlyersHidden
                    ? 'تبويب وصفحات مجلة عروض عمران مول مخفيان حالياً عن الزبائن ويمكنك إعادتهما بضغطة زر دون حذف الصور.'
                    : 'يمكنك إخفاء مجلة عروض عمران مول بالكامل عن الزبائن مؤقتاً دون حذف صفحاتها، وإظهارها لاحقاً في أي وقت.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleFlyersHidden}
                className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  settings.isFlyersHidden
                    ? 'bg-[#4D8B1E] text-white hover:bg-[#3A6D14]'
                    : 'border border-[#B80000]/35 bg-[#FDF0F0] text-[#B80000] hover:bg-[#B80000] hover:text-white'
                }`}
              >
                {settings.isFlyersHidden ? (
                  <>
                    <Eye className="h-4 w-4" />
                    <span>إظهار المجلة للزبائن</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="h-4 w-4" />
                    <span>إخفاء المجلة عن الزبائن</span>
                  </>
                )}
              </button>
            </div>
          )}

          <div className="rounded-xl border border-[#E6DDD5] bg-white p-5 sm:p-6">
            <h2 className="font-display text-lg font-bold text-[#1E0303] mb-1">
              إضافة قسم جديد
            </h2>
            <p className="text-xs text-[#7D6660] mb-4">
              تظهر الأقسام تلقائياً للزبائن طالما تحتوي على صنف فعّال واحد على الأقل، وتختفي تلقائياً إذا انتهت عروض جميع أصنافها أو عند إخفائها يدوياً بالزر أدناه.
            </p>
            <form onSubmit={handleAddCategory} className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="مثال: المخبوزات الطازجة"
                className="flex-1 rounded-lg border border-[#E6DDD5] px-4 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#B80000] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#7A0404] cursor-pointer whitespace-nowrap"
              >
                إضافة القسم
              </button>
            </form>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#E6DDD5] bg-white">
            <div className="border-b border-[#F3ECE6] bg-[#FCF9F6] px-5 py-3 text-xs font-bold text-[#7D6660] flex flex-wrap items-center justify-between gap-2">
              <span>الأقسام الحالية ({categories.length})</span>
              <span className="font-normal inline-flex items-center gap-1">
                <GripVertical className="h-3.5 w-3.5 text-[#B80000]" />
                اسحب القسم أو استخدم الأسهم (↑ ↓) لتغيير ترتيبه
              </span>
            </div>
            <div className="divide-y divide-[#F3ECE6]">
              {categories.map((cat, idx) => {
                const catProducts = products.filter((p) => p.categoryId === cat.id);
                const count = catProducts.length;
                const activeCount = catProducts.filter((p) => getProductStatus(p) === 'active').length;
                const isEditing = editingCatId === cat.id;
                const isDragOver = dragOverCategoryId === cat.id && dragCategoryId !== cat.id;
                const isManuallyHidden = Boolean(cat.isHidden);
                const isAutoHiddenNoActive = !isManuallyHidden && activeCount === 0;

                return (
                  <div
                    key={cat.id}
                    draggable={!isEditing}
                    onDragStart={() => setDragCategoryId(cat.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (dragCategoryId && dragCategoryId !== cat.id) {
                        setDragOverCategoryId(cat.id);
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragCategoryId && dragCategoryId !== cat.id) {
                        onReorderCategory(dragCategoryId, cat.id);
                      }
                      setDragCategoryId(null);
                      setDragOverCategoryId(null);
                    }}
                    onDragEnd={() => {
                      setDragCategoryId(null);
                      setDragOverCategoryId(null);
                    }}
                    className={`flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 transition-colors ${
                      isDragOver
                        ? 'bg-[#FDF0F0] ring-2 ring-inset ring-[#B80000]/40'
                        : isManuallyHidden
                          ? 'bg-amber-50/50'
                          : ''
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex flex-1 items-center gap-2">
                        <input
                          type="text"
                          value={editingCatName}
                          onChange={(e) => setEditingCatName(e.target.value)}
                          autoFocus
                          className="flex-1 rounded-lg border border-[#B80000] px-3 py-1.5 text-sm focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRenameCategory(cat)}
                          className="rounded-lg bg-[#1E0303] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                        >
                          حفظ
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCatId(null)}
                          className="rounded-lg border border-[#E6DDD5] px-3 py-1.5 text-xs text-[#523E3A] cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex items-center gap-1 shrink-0">
                            <GripVertical className="h-4 w-4 text-[#9E8B85] cursor-grab" aria-hidden="true" />
                            <div className="flex flex-col gap-0.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => onMoveCategory(cat.id, 'prev')}
                                aria-label={`تحريك قسم ${cat.name} لأعلى`}
                                title="تحريك لأعلى"
                                className="flex h-6 w-7 items-center justify-center rounded border border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#B80000] hover:text-[#B80000] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                              >
                                <ChevronUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === categories.length - 1}
                                onClick={() => onMoveCategory(cat.id, 'next')}
                                aria-label={`تحريك قسم ${cat.name} لأسفل`}
                                title="تحريك لأسفل"
                                className="flex h-6 w-7 items-center justify-center rounded border border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#B80000] hover:text-[#B80000] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                              >
                                <ChevronDown className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className="text-sm font-bold text-[#1E0303] truncate">
                                <span className="ml-1.5 text-xs font-semibold text-[#9E8B85] tabular-nums">
                                  {idx + 1}.
                                </span>
                                {cat.name}
                              </p>
                              {isManuallyHidden ? (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">
                                  مخفي عن الزبائن
                                </span>
                              ) : isAutoHiddenNoActive ? (
                                <span className="rounded bg-[#F3ECE6] px-1.5 py-0.5 text-[11px] font-bold text-[#7D6660]">
                                  مخفي تلقائياً (لا توجد عروض فعّالة)
                                </span>
                              ) : (
                                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700">
                                  ظاهر للزبائن
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-[#7D6660] tabular-nums mt-0.5">
                              {count} {count === 1 ? 'منتج' : 'منتجات'} · {activeCount} فعّال
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {onToggleCategoryHidden && (
                            <button
                              type="button"
                              onClick={() => onToggleCategoryHidden(cat.id)}
                              title={
                                isManuallyHidden
                                  ? `إظهار قسم ${cat.name} للزبائن`
                                  : `إخفاء قسم ${cat.name} بالكامل عن الزبائن`
                              }
                              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                                isManuallyHidden
                                  ? 'border-[#4D8B1E]/40 bg-[#4D8B1E] text-white hover:bg-[#3A6D14]'
                                  : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#B80000] hover:text-[#B80000]'
                              }`}
                            >
                              {isManuallyHidden ? (
                                <>
                                  <Eye className="h-3.5 w-3.5" />
                                  <span>إظهار للزبائن</span>
                                </>
                              ) : (
                                <>
                                  <EyeOff className="h-3.5 w-3.5" />
                                  <span>إخفاء عن الزبائن</span>
                                </>
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setFilterCategory(cat.id);
                              setFilterStatus('all');
                              setSearchQuery('');
                              setActiveTab('products');
                            }}
                            title={`ترتيب أصناف ${cat.name}`}
                            className="inline-flex h-9 items-center gap-1 rounded-lg border border-[#B80000]/30 bg-[#FDF0F0] px-2.5 text-xs font-bold text-[#B80000] hover:bg-[#B80000] hover:text-white cursor-pointer whitespace-nowrap"
                          >
                            <ArrowUpDown className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">ترتيب أصنافه</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCatId(cat.id);
                              setEditingCatName(cat.name);
                            }}
                            aria-label="تعديل اسم القسم"
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD5] bg-white text-[#1E0303] hover:bg-[#1E0303] hover:text-white cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            disabled={categories.length <= 1}
                            onClick={() => setConfirmDeleteCat(cat)}
                            aria-label="حذف القسم"
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E6DDD5] bg-white text-[#B80000] hover:bg-[#B80000] hover:text-white disabled:opacity-40 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* ==================== TAB 3: DAILY VISITS ==================== */}
      {activeTab === 'visits' && (
        <DailyVisitsPanel
          isCloudAdmin={isCloudAdmin}
          isConnectingCloud={isConnectingCloud}
          onConnectOwnerGoogle={onConnectOwnerGoogle}
          onNotify={onNotify}
        />
      )}

      {/* ==================== TAB 3B: SEARCH ANALYTICS ==================== */}
      {activeTab === 'search' && (
        <SearchAnalyticsPanel
          isCloudAdmin={isCloudAdmin}
          isConnectingCloud={isConnectingCloud}
          onConnectOwnerGoogle={onConnectOwnerGoogle}
          onNotify={onNotify}
        />
      )}

      {/* ==================== TAB 4: QR CODE ==================== */}
      {activeTab === 'qr' && (
        <section className="rounded-2xl border border-[#E6DDD5] bg-white p-5 sm:p-8">
          <QRCodePanel
            storeName={settings.storeName}
            storeSubtitle={settings.storeSubtitle}
            publicUrl={settings.publicUrl}
            editable
            onUpdateUrl={(newUrl) => {
              onSaveSettings({ ...settings, publicUrl: newUrl });
              onNotify('تم تحديث رابط رمز QR بنجاح.');
            }}
          />
        </section>
      )}

      {/* ==================== TAB 4B: SECURITY & BACKUPS ==================== */}
      {activeTab === 'security' && (
        <AdminSecurityPanel
          categories={categories}
          products={products}
          flyers={flyers}
          settings={settings}
          onRestoreServerBackup={
            onRestoreServerBackup ??
            ((snap) => {
              onImportBackup({
                categories: snap.categories,
                products: snap.products,
                settings: snap.settings,
              });
            })
          }
          onAlertsChanged={onSecurityAlertsChanged}
          onNotify={onNotify}
        />
      )}

      {/* ==================== TAB 5: SETTINGS & BACKUP ==================== */}
      {activeTab === 'settings' && (
        <section className="grid gap-6 lg:grid-cols-12">
          {/* Offer Countdown & Window Editor */}
          <form
            onSubmit={handleSaveOfferTimer}
            className="lg:col-span-12 rounded-xl border border-[#B80000]/25 bg-white p-5 sm:p-6 shadow-xs"
          >
            <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-7 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Clock className="h-5 w-5 text-[#B80000]" />
                      <h2 className="font-display text-lg font-extrabold text-[#1E0303]">
                        مؤقت وبداية ونهاية العرض
                      </h2>
                    </div>
                    <p className="mt-1 text-xs leading-5 text-[#523E3A]">
                      حدّد تاريخ ووقت بداية ونهاية العرض بتوقيت الأردن (UTC+3). عند انتهاء هذا العداد يُغلق الموقع تلقائياً عن الزبائن ويتبقى لهم فقط قسم العروض الخاصة وقسم الخضار والفواكه حتى تقوم بتحديث وقت عرض جديد.
                    </p>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showCountdownDraft}
                    onChange={(e) => setShowCountdownDraft(e.target.checked)}
                    className="h-4 w-4 rounded border-[#D6C9BE] text-[#B80000] accent-[#B80000]"
                  />
                  <span className="text-xs sm:text-sm font-bold text-[#1E0303]">
                    إظهار مؤقت العد التنازلي للزبائن في الواجهة الرئيسية
                  </span>
                </label>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="offer-start-at"
                      className="block text-xs font-bold text-[#1E0303]"
                    >
                      بداية العرض (التاريخ والوقت)
                    </label>
                    <input
                      id="offer-start-at"
                      type="datetime-local"
                      dir="ltr"
                      value={offerStartDraft}
                      onChange={(e) => {
                        setOfferStartDraft(e.target.value);
                        setOfferTimerError(null);
                      }}
                      className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="offer-end-at"
                      className="block text-xs font-bold text-[#1E0303]"
                    >
                      نهاية العرض (التاريخ والوقت)
                    </label>
                    <input
                      id="offer-end-at"
                      type="datetime-local"
                      dir="ltr"
                      value={offerEndDraft}
                      onChange={(e) => {
                        setOfferEndDraft(e.target.value);
                        setOfferTimerError(null);
                      }}
                      className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                    />
                  </div>
                </div>

                {offerTimerError && (
                  <p className="rounded-lg border border-[#B80000]/30 bg-[#FDF0F0] px-3.5 py-2 text-xs font-bold text-[#7A0404]">
                    {offerTimerError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="submit"
                    className="rounded-lg bg-[#B80000] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#7A0404] cursor-pointer"
                  >
                    حفظ وقت العرض
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const base = offerEndDraft || offerStartDraft;
                      setOfferEndDraft(shiftOfferDateTimeByHours(base, 24));
                      setOfferTimerError(null);
                    }}
                    className="rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3.5 py-2.5 text-xs font-bold text-[#1E0303] hover:bg-[#E6DDD5] cursor-pointer"
                  >
                    +24 ساعة للنهاية
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOfferEndDraft(getJordanEndOfDay(offerEndDraft || offerStartDraft));
                      setOfferTimerError(null);
                    }}
                    className="rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-3.5 py-2.5 text-xs font-bold text-[#1E0303] hover:bg-[#E6DDD5] cursor-pointer"
                  >
                    نهاية اليوم (11:59 م)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOfferStartDraft('');
                      setOfferEndDraft('');
                      setOfferTimerError(null);
                    }}
                    className="rounded-lg px-3 py-2.5 text-xs font-semibold text-[#7D6660] hover:text-[#B80000] cursor-pointer"
                  >
                    مسح التواريخ
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 flex flex-col items-start lg:items-center gap-2.5 rounded-xl border border-[#E6DDD5] bg-[#FAF6F2] p-4">
                <span className="text-[11px] font-bold text-[#7D6660]">
                  معاينة مباشرة للمؤقت التنازلي
                </span>
                <OfferCountdown
                  variant="admin"
                  startAt={offerStartDraft}
                  endAt={offerEndDraft}
                />
                {formatOfferWindowArabic(offerStartDraft, offerEndDraft) && (
                  <p className="text-center text-xs font-semibold text-[#523E3A] leading-5">
                    {formatOfferWindowArabic(offerStartDraft, offerEndDraft)}
                  </p>
                )}
              </div>
            </div>
          </form>

          {/* Store Settings */}
          <form
            onSubmit={handleSaveSettingsSubmit}
            className="lg:col-span-7 space-y-5 rounded-xl border border-[#E6DDD5] bg-white p-5 sm:p-6"
          >
            <div>
              <h2 className="font-display text-lg font-bold text-[#1E0303]">إعدادات المتجر</h2>
              <p className="text-xs text-[#7D6660] mt-0.5">
                تظهر هذه البيانات في رأس وتذييل الموقع وملصق رمز QR.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#1E0303]">اسم المتجر</label>
                <input
                  type="text"
                  value={settingsDraft.storeName}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, storeName: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm focus:border-[#B80000] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#1E0303]">الاسم اللاتيني / الشعار</label>
                <input
                  type="text"
                  dir="ltr"
                  value={settingsDraft.storeSubtitle}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, storeSubtitle: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm focus:border-[#B80000] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-[#1E0303]">رمز العملة</label>
              <input
                type="text"
                value={settingsDraft.currency}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({ ...prev, currency: e.target.value }))
                }
                className="w-full sm:w-48 rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm focus:border-[#B80000] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {CURRENCY_SUGGESTIONS.map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setSettingsDraft((prev) => ({ ...prev, currency: cur }))}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer ${
                      settingsDraft.currency === cur
                        ? 'bg-[#1E0303] text-white'
                        : 'bg-[#F3ECE6] text-[#523E3A] hover:bg-[#E6DDD5]'
                    }`}
                  >
                    {cur}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#523E3A]">رقم الهاتف / التواصل</label>
                <input
                  type="text"
                  dir="ltr"
                  value={settingsDraft.phone}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, phone: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm focus:border-[#B80000] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#523E3A]">العنوان</label>
                <input
                  type="text"
                  value={settingsDraft.address}
                  onChange={(e) =>
                    setSettingsDraft((prev) => ({ ...prev, address: e.target.value }))
                  }
                  className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm focus:border-[#B80000] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#523E3A]">أوقات العمل</label>
              <input
                type="text"
                value={settingsDraft.openingHours}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({ ...prev, openingHours: e.target.value }))
                }
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm focus:border-[#B80000] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-[#523E3A]">
                الرسالة التي تظهر عند قفل الموقع
              </label>
              <input
                type="text"
                value={settingsDraft.closedMessage ?? 'الرجاء الانتظار لحين وضع العروض'}
                onChange={(e) =>
                  setSettingsDraft((prev) => ({ ...prev, closedMessage: e.target.value }))
                }
                placeholder="الرجاء الانتظار لحين وضع العروض"
                className="w-full rounded-lg border border-[#E6DDD5] px-3.5 py-2.5 text-sm focus:border-[#B80000] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              className="rounded-lg bg-[#1E0303] px-6 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#B80000] cursor-pointer"
            >
              حفظ الإعدادات
            </button>
          </form>

          {/* Backups & Security Column */}
          <div className="lg:col-span-5 space-y-6">
            {/* JSON Backup */}
            <div className="rounded-xl border border-[#E6DDD5] bg-white p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#1E0303]">المزامنة السحابية والنسخ الاحتياطي</h2>
                <p className="mt-1 text-xs leading-5 text-[#523E3A]">
                  يتم حفظ قفل الموقع والتعديلات مباشرة على السحابة لتظهر فوراً لجميع الزبائن على كل الأجهزة. يمكنك أيضاً رفع الكتالوج الحالي بالكامل أو تصدير نسخة احتياطية JSON.
                </p>
              </div>

              <button
                type="button"
                disabled={isSyncingCloud}
                onClick={() => void onSyncAllToCloud()}
                className="w-full flex items-center justify-center gap-2 rounded-lg bg-[#1E0303] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#4D8B1E] disabled:opacity-60 cursor-pointer transition-colors"
              >
                <CloudUpload className="h-4 w-4 text-[#FDE047]" />
                <span>{isSyncingCloud ? 'جارٍ رفع الكتالوج للسحابة...' : 'رفع جميع العروض الحالية للسحابة'}</span>
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    exportCatalogBackup(categories, products, settings);
                    onNotify('تم تنزيل ملف النسخة الاحتياطية.');
                  }}
                  className="flex items-center justify-center gap-2 rounded-lg bg-[#B80000] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#7A0404] cursor-pointer"
                >
                  <Download className="h-4 w-4" />
                  <span>تصدير نسخة JSON</span>
                </button>

                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="flex items-center justify-center gap-2 rounded-lg border border-[#E6DDD5] bg-white px-4 py-2.5 text-sm font-semibold text-[#1E0303] hover:bg-[#FAF6F2] cursor-pointer"
                >
                  <Upload className="h-4 w-4" />
                  <span>استيراد نسخة</span>
                </button>
              </div>

              <div className="border-t border-[#F3ECE6] pt-3">
                <button
                  type="button"
                  disabled={isSyncingCloud}
                  onClick={() => setConfirmReset(true)}
                  className="w-full flex items-center justify-center gap-2 rounded-lg border border-[#B80000]/35 bg-[#FDF0F0] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#7A0404] hover:bg-[#B80000] hover:text-white disabled:opacity-60 cursor-pointer transition-colors"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>تطبيق عروض 19–20/12 الجديدة وحذف القديمة</span>
                </button>
              </div>
            </div>

            {/* Managed Store Branches */}
            <div className="rounded-xl border border-[#E6DDD5] bg-white p-5 sm:p-6 space-y-4">
              <div>
                <div className="flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-[#B80000]" />
                  <h2 className="font-display text-lg font-bold text-[#1E0303]">
                    إدارة أفرع المتجر
                  </h2>
                </div>
                <p className="mt-1 text-xs leading-5 text-[#523E3A]">
                  أضف أسماء أفرع عمران مول هنا لتسهيل تحديد العروض الخاصة بفرع معين فقط بسرعة عند تعديل أي صنف.
                </p>
              </div>

              <form onSubmit={handleAddManagedBranch} className="flex gap-2">
                <input
                  type="text"
                  value={newManagedBranch}
                  onChange={(e) => setNewManagedBranch(e.target.value)}
                  placeholder="مثال: فرع إربد"
                  className="flex-1 rounded-lg border border-[#E6DDD5] px-3.5 py-2 text-sm text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#B80000] px-4 py-2 text-xs sm:text-sm font-bold text-white hover:bg-[#7A0404] cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>إضافة</span>
                </button>
              </form>

              {knownBranches.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[#E6DDD5] bg-[#FAF6F2] px-3.5 py-3 text-xs text-[#7D6660]">
                  لم تُضف أفرع بعد — جميع العروض تظهر حالياً على أنها متوفرة في جميع الأفرع.
                </p>
              ) : (
                <div className="divide-y divide-[#F3ECE6] rounded-lg border border-[#E6DDD5]">
                  {knownBranches.map((branch) => {
                    const exclusiveCount = products.filter((p) =>
                      (p.availableBranches ?? []).includes(branch)
                    ).length;
                    const isSaved = (settings.branches ?? []).includes(branch);
                    return (
                      <div key={branch} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold text-[#1E0303] truncate">{branch}</p>
                          <p className="text-[11px] text-[#7D6660] tabular-nums">
                            {exclusiveCount > 0
                              ? `${exclusiveCount} ${exclusiveCount === 1 ? 'عرض حصري' : 'عروض حصرية'}`
                              : 'لا توجد عروض حصرية حالياً'}
                          </p>
                        </div>
                        {isSaved && (
                          <button
                            type="button"
                            onClick={() => handleRemoveManagedBranch(branch)}
                            aria-label={`حذف ${branch}`}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E6DDD5] text-[#B80000] hover:bg-[#B80000] hover:text-white cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Security Center Shortcut Notice */}
            <div className="rounded-xl border border-[#E6DDD5] bg-white p-5 sm:p-6 space-y-2.5">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#B80000]" />
                <h2 className="font-display text-lg font-bold text-[#1E0303]">
                  حماية لوحة الإدارة والنسخ التلقائي
                </h2>
              </div>
              <p className="text-xs leading-6 text-[#523E3A]">
                تتحقق اللوحة من الصلاحيات على الخادم مع تسجيل خروج تلقائي بعد 15 دقيقة من عدم النشاط، ومصادقة ثنائية 2FA، وسجل تدقيق وتنبيهات أمنية، ونسخ احتياطي تلقائي منتظم.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('security')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#B80000]/30 bg-[#FDF0F0] px-3.5 py-2 text-xs font-bold text-[#B80000] hover:bg-[#B80000] hover:text-white cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>فتح مركز الأمان والمراقبة</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Product Add/Edit Modal */}
      <ProductFormModal
        isOpen={isFormOpen}
        editingProduct={editingProduct}
        categories={categories}
        allProducts={products}
        knownBranches={knownBranches}
        savedCountLabels={normalizeSavedCountLabels(
          settings.savedCountLabels ?? savedCountLabels,
          30
        )}
        onSaveCountLabel={onSaveCountLabel}
        onRemoveSavedCountLabel={onRemoveSavedCountLabel}
        currency={settings.currency}
        onClose={() => {
          setIsFormOpen(false);
          setEditingProduct(null);
        }}
        onSave={(product) => {
          onSaveProduct(product);
          setIsFormOpen(false);
          setEditingProduct(null);
        }}
      />

      {/* Inline Confirm Modal: Delete Product */}
      {confirmDeleteProduct && (
        <ConfirmDialog
          title="تأكيد حذف المنتج"
          message={`هل أنت متأكد من حذف «${confirmDeleteProduct.name}» نهائياً من الموقع؟`}
          confirmLabel="حذف نهائياً"
          onCancel={() => setConfirmDeleteProduct(null)}
          onConfirm={() => {
            onDeleteProduct(confirmDeleteProduct.id);
            setConfirmDeleteProduct(null);
          }}
        />
      )}

      {/* Inline Confirm Modal: Delete Expired */}
      {confirmDeleteExpired && (
        <ConfirmDialog
          title="حذف العروض المنتهية"
          message={`سيتم حذف جميع العروض المنتهية صلاحيتها (${counts.expired} عرض). هل ترغب بالمتابعة؟`}
          confirmLabel="حذف المنتهية"
          onCancel={() => setConfirmDeleteExpired(false)}
          onConfirm={() => {
            onDeleteExpiredProducts(includeExpiredFlyers);
            setConfirmDeleteExpired(false);
            setIncludeExpiredFlyers(false);
          }}
        >
          <label className="mt-2 flex items-center gap-2.5 text-xs font-semibold text-[#523E3A] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeExpiredFlyers}
              onChange={(e) => setIncludeExpiredFlyers(e.target.checked)}
              className="h-4 w-4 rounded border-[#E6DDD5] text-[#B80000] focus:ring-[#B80000] cursor-pointer"
            />
            <span>مع إزالة صفحات مجلة عروض عمران مول أيضاً (إفراغ المجلة)</span>
          </label>
        </ConfirmDialog>
      )}

      {/* Inline Confirm Modal: Delete All Flyers */}
      {confirmDeleteAllFlyers && (
        <ConfirmDialog
          title="حذف مجلة عروض عمران مول بالكامل"
          message={`سيتم إفراغ وحذف جميع صفحات مجلة عروض عمران مول (${flyers?.length ?? 0} صفحة). هل ترغب بالمتابعة؟`}
          confirmLabel="حذف المجلة بالكامل"
          onCancel={() => setConfirmDeleteAllFlyers(false)}
          onConfirm={() => {
            onDeleteFlyers?.();
            setConfirmDeleteAllFlyers(false);
          }}
        />
      )}

      {/* Inline Confirm Modal: Delete All Products */}
      {confirmDeleteAllProducts && (
        <ConfirmDialog
          title="تأكيد حذف جميع المنتجات"
          message={
            isCloudAdmin
              ? `سيتم حذف جميع المنتجات (${products.length} منتج) نهائياً من السحابة وصفحة الزبائن، مع الإبقاء على الأقسام والإعدادات ومجلة العروض. هل تريد المتابعة؟`
              : `سيتم حذف جميع المنتجات (${products.length} منتج) محلياً فقط لأن حساب Google للمالك غير مربوط حالياً. اربط حساب Google أولاً ليتم حذفها من صفحة الزبائن أيضاً.`
          }
          confirmLabel="حذف جميع المنتجات"
          onCancel={() => setConfirmDeleteAllProducts(false)}
          onConfirm={() => {
            onDeleteAllProducts?.();
            setConfirmDeleteAllProducts(false);
          }}
        />
      )}

      {/* Inline Confirm Modal: Delete Category */}
      {confirmDeleteCat && (
        <ConfirmDialog
          title="تأكيد حذف القسم"
          message={`سيتم حذف قسم «${confirmDeleteCat.name}» ونقل منتجاته تلقائياً إلى أول قسم متاح. هل تريد المتابعة؟`}
          confirmLabel="حذف القسم"
          onCancel={() => setConfirmDeleteCat(null)}
          onConfirm={() => {
            onDeleteCategory(confirmDeleteCat.id);
            setConfirmDeleteCat(null);
          }}
        />
      )}

      {/* Inline Confirm Modal: Apply New 19-20/12 Offers */}
      {confirmReset && (
        <ConfirmDialog
          title="تطبيق عروض 19–20/12 الجديدة"
          message={
            isCloudAdmin
              ? 'سيتم استبدال العروض وصفحات المجلة القديمة بـ 23 صفحة مجلة و103 منتج جديد وحذف الأصناف القديمة من السحابة فوراً لكل الزبائن، مع الحفاظ التام على ترتيب الأقسام وإعدادات المتجر وقفل الموقع.'
              : 'ملاحظة: حساب Google للمالك غير مربوط حالياً. سيتم تطبيق العروض محلياً على هذا الجهاز فقط — اربط حساب Google أولاً ليتم نشرها لجميع الزبائن.'
          }
          confirmLabel={isCloudAdmin ? 'نشر العروض الآن' : 'تطبيق محلياً الآن'}
          onCancel={() => setConfirmReset(false)}
          onConfirm={() => {
            onResetDemoData();
            setConfirmReset(false);
          }}
        />
      )}
    </main>
  );
}

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}

function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
  children,
}: ConfirmDialogProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 text-[#B80000]">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <h3 className="font-display text-lg font-bold text-[#1E0303]">{title}</h3>
        </div>
        <p className="text-sm leading-6 text-[#523E3A]">{message}</p>
        {children}
        <div className="flex items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 rounded-lg bg-[#B80000] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#7A0404] cursor-pointer"
          >
            {confirmLabel}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-lg border border-[#E6DDD5] bg-white px-4 py-2.5 text-sm font-semibold text-[#523E3A] hover:bg-[#FAF6F2] cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}
