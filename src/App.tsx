import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  X,
  QrCode,
  Phone,
  MapPin,
  Clock,
  CheckCircle2,
  AlertCircle,
  ChevronRight,
  ChevronLeft,
  Images,
  LayoutGrid,
  ArrowUpDown,
  GripVertical,
  ImagePlus,
  Lock,
  Unlock,
  Sparkles,
  Snowflake,
  SlidersHorizontal,
  Heart,
  RotateCcw,
  Eye,
  EyeOff,
} from 'lucide-react';
import type {
  ActiveView,
  AdminTab,
  Category,
  ImageSearchAnalysis,
  OfferFlyer,
  Product,
  SearchChannel,
  SellingMethod,
  SortOption,
  StoreSettings,
} from './types';
import { DEFAULT_CATEGORIES, INITIAL_PRODUCTS, OFFER_FLYERS } from './data/seed';
import { REVIEWED_PRODUCT_SELLING_METHODS } from './data/sellingMethodsSeed';
import {
  collectKnownBranches,
  getPendingCloudSync,
  getProductStatus,
  getTodayISO,
  loadCategories,
  loadFlyers,
  loadProducts,
  loadSettings,
  normalizeBranchList,
  normalizeSavedCountLabel,
  normalizeSavedCountLabels,
  saveCategories,
  saveFlyers,
  saveProducts,
  saveSettings,
  setPendingCloudSync,
} from './utils/storage';
import { computeStoreVisibility } from './utils/storeVisibility';
import {
  formatOfferWindowArabic,
  getOfferCountdownSnapshot,
  getProductOfferCountdownSnapshot,
} from './utils/offerTimer';
import { OfferCountdown } from './components/OfferCountdown';
import {
  ButtonSnowOverlay,
  FROST_BUTTON_SURFACE_CLASS,
  IceRefractionOverlay,
  WinterSnowButton,
} from './components/WinterSnowButton';
import { auth, googleProvider, OWNER_EMAIL } from './lib/firebase';
import {
  executeDeltaSyncPlan,
  formatCloudSyncErrorArabic,
  subscribeCategories,
  subscribeFlyers,
  subscribeProducts,
  subscribeStoreSettings,
  recordDailyVisit,
  recordProductSearchSelection,
  recordSearchChannelUsage,
  recordSearchQueryStat,
} from './lib/storeSync';
import {
  applySucceededOpsToState,
  buildBaselineFromCategories,
  buildBaselineFromFlyers,
  buildBaselineFromProducts,
  buildBaselineFromSettings,
  computeDeltaPlan,
  loadDeltaSyncState,
  recordPendingDeletes,
  removePendingDeletes,
  saveDeltaSyncState,
  type DeltaSyncState,
} from './lib/deltaSync';
import {
  cleanupReplacedStorageImages,
  countBase64Images,
  getActiveMigrationBackups,
  markMigrationBackupRolledBack,
  migrateBase64ImagesGradually,
  prepareSyncOpsWithStorageUploads,
} from './lib/imageMigration';
import { idbLoadFlyers, idbLoadProducts } from './lib/localIndexedDb';
import {
  isSeparatedImageProduct,
  resolveProductImagesWithCache,
} from './lib/productImages';
import {
  getSecurityOverviewAPI,
  hasInMemoryAdminToken,
  logoutServerAdminAPI,
  onAdminSessionInvalidated,
  pingAdminSessionAPI,
  recordAdminAuditActionAPI,
  syncCatalogToSecurityServerAPI,
} from './lib/adminSecurityClient';
import {
  EMPTY_SEARCH_FILTERS,
  extractAvailableBrands,
  getShoppingItemQuantity,
  hasActiveSmartFilters,
  loadFavoriteIds,
  loadShoppingList,
  matchesSmartFilters,
  normalizeArabic,
  parseNaturalLanguageQuery,
  rankSearchResults,
  resolveItemSellingMethod,
  saveFavoriteIds,
  saveShoppingList,
  suggestAlternatives,
  type RankedProductMatch,
  type SearchFilterState,
  type ShoppingListItem,
} from './utils/smartSearch';
import {
  coerceQuantityForMethod,
  formatCartQuantityDisplay,
  getDefaultQuantityForMethod,
  getEffectiveSellingUnitCount,
  getEffectiveUnitPrice,
  isBundleCountApplicable,
  isValidSellingMethod,
  normalizePriceBaseGrams,
  normalizeSellingUnitCountLabel,
} from './utils/sellingMethod';
import { Navbar } from './components/Navbar';
import { ProductCard } from './components/ProductCard';
import { ProductDetailModal } from './components/ProductDetailModal';
import { ProductFormModal } from './components/ProductFormModal';
import { FlyerEditModal } from './components/FlyerEditModal';
import { QRCodePanel } from './components/QRCodePanel';
import { AdminAuthGate } from './components/AdminAuthGate';
import { AdminDashboard } from './components/AdminDashboard';
import { SnowOverlay } from './components/SnowOverlay';
import { SmartSearchBar } from './components/SmartSearchBar';
import { SmartAssistantWidget } from './components/SmartAssistantWidget';

const HERO_IMAGE = '/src/assets/images/hero_emran_mall_banner_1797618845741.jpg';
const LEGACY_REMOVED_IDS = new Set([
  'prod-fish-sultan',
  'prod-chicken-tahouneh',
  'prod-ariel',
  'prod-finol',
  'prod-figs-super',
  'prod-cheese-mera',
  'prod-cheese-panda',
]);

export default function App() {
  const [products, setProducts] = useState<Product[]>(() => loadProducts());
  const [categories, setCategories] = useState<Category[]>(() => loadCategories());
  const [flyers, setFlyers] = useState<OfferFlyer[]>(() => loadFlyers());
  const [settings, setSettings] = useState<StoreSettings>(() => loadSettings());
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [settingsSynced, setSettingsSynced] = useState(false);
  const [hasCloudSettings, setHasCloudSettings] = useState(false);
  const [hasPendingCloudSync, setHasPendingCloudSync] = useState<boolean>(() => getPendingCloudSync());
  const [deltaSyncState, setDeltaSyncState] = useState<DeltaSyncState>(() => loadDeltaSyncState());
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [isMigratingImages, setIsMigratingImages] = useState(false);
  const [migrationBackupCount, setMigrationBackupCount] = useState(0);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [isConnectingCloud, setIsConnectingCloud] = useState(false);
  const [cloudAuthError, setCloudAuthError] = useState<string | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(
    () => loadDeltaSyncState().lastError
  );
  const [isSessionUnlocked, setIsSessionUnlocked] = useState<boolean>(false);
  const [securityAlertCount, setSecurityAlertCount] = useState<number>(0);
  const [countdownNowMs, setCountdownNowMs] = useState<number>(() => Date.now());
  const [requestedAdminTab, setRequestedAdminTab] = useState<{
    tab: AdminTab;
    nonce: number;
  } | null>(null);

  const cloudCategoryIdsRef = useRef<Set<string>>(new Set());
  const cloudProductIdsRef = useRef<Set<string>>(new Set());
  const cloudFlyerIdsRef = useRef<Set<string>>(new Set());
  const inFlightSettingsWritesRef = useRef<number>(0);
  const inFlightCategoryWritesRef = useRef<number>(0);
  const inFlightProductWritesRef = useRef<number>(0);
  const inFlightFlyerWritesRef = useRef<number>(0);
  const localSettingsLockUntilRef = useRef<number>(0);
  const localCategoryLockUntilRef = useRef<number>(0);
  const localProductLockUntilRef = useRef<number>(0);
  const localFlyerLockUntilRef = useRef<number>(0);
  const deferredCloudSettingsRef = useRef<StoreSettings | null>(null);
  const deferredCloudCategoriesRef = useRef<Category[] | null>(null);
  const deferredCloudProductsRef = useRef<Product[] | null>(null);
  const deferredCloudFlyersRef = useRef<OfferFlyer[] | null>(null);
  const settingsFlushTimerRef = useRef<number | null>(null);
  const categoriesFlushTimerRef = useRef<number | null>(null);
  const productsFlushTimerRef = useRef<number | null>(null);
  const flyersFlushTimerRef = useRef<number | null>(null);
  const productsRef = useRef<Product[]>(products);
  const categoriesRef = useRef<Category[]>(categories);
  const flyersRef = useRef<OfferFlyer[]>(flyers);
  const settingsRef = useRef<StoreSettings>(settings);
  productsRef.current = products;
  categoriesRef.current = categories;
  flyersRef.current = flyers;
  settingsRef.current = settings;
  const hasCloudSettingsRef = useRef<boolean>(false);
  const isAdminWithPendingSyncRef = useRef<boolean>(false);
  const deltaSyncStateRef = useRef<DeltaSyncState>(deltaSyncState);
  deltaSyncStateRef.current = deltaSyncState;
  const lastActivityMsRef = useRef<number>(Date.now());
  const lastPingMsRef = useRef<number>(0);

  const updateDeltaSyncState = useCallback(
    (updater: (prev: DeltaSyncState) => DeltaSyncState) => {
      const next = updater(deltaSyncStateRef.current);
      if (next === deltaSyncStateRef.current) return;
      deltaSyncStateRef.current = next;
      saveDeltaSyncState(next);
      setDeltaSyncState(next);
    },
    []
  );

  const isCloudAdmin = Boolean(
    authReady &&
      firebaseUser &&
      firebaseUser.emailVerified &&
      firebaseUser.email?.toLowerCase() === OWNER_EMAIL
  );
  const isAdminUnlocked = isSessionUnlocked && hasInMemoryAdminToken();
  isAdminWithPendingSyncRef.current =
    hasPendingCloudSync ||
    deltaSyncState.failedKeys.length > 0 ||
    deltaSyncState.pendingDeletes.categories.length > 0 ||
    deltaSyncState.pendingDeletes.products.length > 0 ||
    deltaSyncState.pendingDeletes.flyers.length > 0;

  const markPendingCloudSync = useCallback(() => {
    isAdminWithPendingSyncRef.current = true;
    setPendingCloudSync(true);
    setHasPendingCloudSync(true);
  }, []);

  const clearPendingCloudSync = useCallback(() => {
    isAdminWithPendingSyncRef.current = false;
    setPendingCloudSync(false);
    setHasPendingCloudSync(false);
    setCloudSyncError(null);
  }, []);

  const deltaPlan = useMemo(
    () =>
      computeDeltaPlan({
        baseline: deltaSyncState.baseline,
        settings,
        categories,
        products,
        flyers,
        pendingDeletes: deltaSyncState.pendingDeletes,
      }),
    [
      deltaSyncState.baseline,
      deltaSyncState.pendingDeletes,
      settings,
      categories,
      products,
      flyers,
    ]
  );

  const baselineReady =
    deltaSyncState.baseline.settingsInitialized &&
    deltaSyncState.baseline.categoriesInitialized &&
    deltaSyncState.baseline.productsInitialized &&
    deltaSyncState.baseline.flyersInitialized;

  // Pure-local hygiene: prune local-only IDs from pendingDeletes once that collection's
  // baseline is initialized, and clear stale pendingCloudSync flag when edits revert to baseline.
  useEffect(() => {
    const base = deltaSyncState.baseline;
    const pd = deltaSyncState.pendingDeletes;
    const nextCats = base.categoriesInitialized
      ? pd.categories.filter((id) => Object.prototype.hasOwnProperty.call(base.categories, id))
      : pd.categories;
    const nextProds = base.productsInitialized
      ? pd.products.filter((id) => Object.prototype.hasOwnProperty.call(base.products, id))
      : pd.products;
    const nextFlyers = base.flyersInitialized
      ? pd.flyers.filter((id) => Object.prototype.hasOwnProperty.call(base.flyers, id))
      : pd.flyers;

    const deletesChanged =
      nextCats.length !== pd.categories.length ||
      nextProds.length !== pd.products.length ||
      nextFlyers.length !== pd.flyers.length;

    if (deletesChanged) {
      updateDeltaSyncState((prev) => ({
        ...prev,
        pendingDeletes: {
          categories: nextCats,
          products: nextProds,
          flyers: nextFlyers,
        },
      }));
      return;
    }

    if (
      baselineReady &&
      !isSyncingCloud &&
      hasPendingCloudSync &&
      deltaPlan.counts.totalWrites === 0 &&
      deltaSyncState.failedKeys.length === 0 &&
      pd.categories.length === 0 &&
      pd.products.length === 0 &&
      pd.flyers.length === 0
    ) {
      clearPendingCloudSync();
    }
  }, [
    baselineReady,
    isSyncingCloud,
    hasPendingCloudSync,
    deltaPlan.counts.totalWrites,
    deltaSyncState.baseline,
    deltaSyncState.pendingDeletes,
    deltaSyncState.failedKeys.length,
    clearPendingCloudSync,
    updateDeltaSyncState,
  ]);

  // Hydrate full Base64 images from IndexedDB on mount if localStorage had stripped them due to ~5 MB cap
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [idbProducts, idbFlyers, backups] = await Promise.all([
          idbLoadProducts(),
          idbLoadFlyers(),
          getActiveMigrationBackups(),
        ]);
        if (!active) return;
        setMigrationBackupCount(backups.length);

        const curProds = productsRef.current;
        if (idbProducts && idbProducts.length > 0 && curProds.some((p) => !p.imageUrl)) {
          const byId = new Map(idbProducts.map((p) => [p.id, p]));
          let restored = false;
          const merged = curProds.map((p) => {
            if (!p.imageUrl) {
              const saved = byId.get(p.id);
              if (saved?.imageUrl) {
                restored = true;
                return { ...p, imageUrl: saved.imageUrl };
              }
            }
            return p;
          });
          if (restored) {
            productsRef.current = merged;
            setProducts(merged);
          }
        }

        const curFlyers = flyersRef.current;
        if (idbFlyers && idbFlyers.length > 0 && curFlyers.some((f) => !f.imageUrl)) {
          const byId = new Map(idbFlyers.map((f) => [f.id, f]));
          let restored = false;
          const merged = curFlyers.map((f) => {
            if (!f.imageUrl) {
              const saved = byId.get(f.id);
              if (saved?.imageUrl) {
                restored = true;
                return { ...f, imageUrl: saved.imageUrl };
              }
            }
            return f;
          });
          if (restored) {
            flyersRef.current = merged;
            setFlyers(merged);
          }
        }
      } catch {
        // Ignore IndexedDB unavailability
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const base64ImageStats = useMemo(
    () => countBase64Images(products, flyers),
    [products, flyers]
  );

  const [productScheduleNowMs, setProductScheduleNowMs] = useState<number>(() => Date.now());
  const offerSnapshot = useMemo(
    () => getOfferCountdownSnapshot(settings.offerStartAt, settings.offerEndAt, countdownNowMs),
    [settings.offerStartAt, settings.offerEndAt, countdownNowMs]
  );
  const isOfferCountdownEnded = offerSnapshot.phase === 'ended';
  const isStoreClosed = Boolean(settings.isStoreClosed);
  const closedMessage = settings.closedMessage?.trim() || 'الرجاء الانتظار لحين وضع العروض';

  const visibility = useMemo(
    () =>
      computeStoreVisibility({
        categories,
        products,
        isStoreClosed,
        isOfferCountdownEnded,
        isFlyersHidden: settings.isFlyersHidden,
        isAdminUnlocked,
        nowMs: productScheduleNowMs,
      }),
    [
      categories,
      products,
      isStoreClosed,
      isOfferCountdownEnded,
      settings.isFlyersHidden,
      isAdminUnlocked,
      productScheduleNowMs,
    ]
  );
  const {
    isStoreEffectivelyClosed,
    isFullClosedForCustomer,
    isClosedScreenForCustomer,
    isClosedLimitedModeForCustomer,
    isFlyersHiddenForCustomer,
    displayCategories,
    visibleProducts,
    limitedScopeLabel,
    limitedScopeLongLabel,
    previewLimitedHasAnyActive,
    previewLimitedLongLabel,
  } = visibility;

  const [activeView, setActiveView] = useState<ActiveView>('storefront');
  const secretAdminTapRef = useRef<{ count: number; lastMs: number }>({ count: 0, lastMs: 0 });
  const [storeTab, setStoreTab] = useState<'magazine' | 'products'>('magazine');
  const effectiveStoreTab: 'magazine' | 'products' =
    isClosedLimitedModeForCustomer || isFlyersHiddenForCustomer ? 'products' : storeTab;
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [quickEditProduct, setQuickEditProduct] = useState<Product | null>(null);
  const [activeFlyerIndex, setActiveFlyerIndex] = useState<number | null>(null);
  const [editingFlyerIndex, setEditingFlyerIndex] = useState<number | null>(null);

  // Storefront search, category, sort & filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [sortOption, setSortOption] = useState<SortOption>('manual');
  const [onlySpecial, setOnlySpecial] = useState(false);
  const [selectedBranchFilter, setSelectedBranchFilter] = useState<string>('all');
  const [smartFilters, setSmartFilters] = useState<SearchFilterState>(EMPTY_SEARCH_FILTERS);
  const [showSmartFilters, setShowSmartFilters] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() => loadFavoriteIds());
  const [shoppingList, setShoppingList] = useState<ShoppingListItem[]>(() => loadShoppingList());
  const [isImageSearchOpen, setIsImageSearchOpen] = useState(false);
  const [isAssistantOpen, setIsAssistantOpen] = useState(false);
  const [lastImageSearch, setLastImageSearch] = useState<{
    analysis: ImageSearchAnalysis;
    matches: RankedProductMatch[];
  } | null>(null);
  const categoryRailRef = useRef<HTMLDivElement | null>(null);

  // Owner-only storefront reorder mode state
  const [isReorderMode, setIsReorderMode] = useState(false);
  const [reorderScope, setReorderScope] = useState<'items' | 'categories'>('items');
  const [isFlyerReorderMode, setIsFlyerReorderMode] = useState(false);
  const [dragCategoryId, setDragCategoryId] = useState<string | null>(null);
  const [dragOverCategoryId, setDragOverCategoryId] = useState<string | null>(null);
  const [dragProductId, setDragProductId] = useState<string | null>(null);
  const [dragOverProductId, setDragOverProductId] = useState<string | null>(null);
  const [dragFlyerId, setDragFlyerId] = useState<string | null>(null);
  const [dragOverFlyerId, setDragOverFlyerId] = useState<string | null>(null);

  // Subtle toast notification
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
  }, []);

  const auditAdminAction = useCallback(
    (params: {
      action: string;
      targetId?: string;
      details: string;
      previousPrice?: number;
      nextPrice?: number;
      severity?: 'info' | 'warning' | 'critical';
    }) => {
      if (!hasInMemoryAdminToken()) return;
      void recordAdminAuditActionAPI({
        action: params.action,
        targetId: params.targetId,
        details: params.details,
        previousPrice: params.previousPrice,
        nextPrice: params.nextPrice,
      });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Listen for server-side session expiration / 401 invalidation
  useEffect(() => {
    onAdminSessionInvalidated((reason) => {
      setIsSessionUnlocked(false);
      setSecurityAlertCount(0);
      setQuickEditProduct(null);
      setIsReorderMode(false);
      setIsFlyerReorderMode(false);
      setEditingFlyerIndex(null);
      setActiveView('storefront');
      notify(
        reason === 'IDLE_TIMEOUT'
          ? 'تم تسجيل الخروج تلقائياً بعد 15 دقيقة من عدم النشاط لحماية المتجر.'
          : 'انتهت جلسة الإدارة. يرجى إعادة تسجيل الدخول.',
        'error'
      );
    });
    return () => onAdminSessionInvalidated(null);
  }, [notify]);

  // Enforce 15-minute inactivity auto-logout + periodic server keepalive ping
  useEffect(() => {
    if (!isAdminUnlocked) return;
    lastActivityMsRef.current = Date.now();
    lastPingMsRef.current = Date.now();

    const markActive = () => {
      const now = Date.now();
      lastActivityMsRef.current = now;
      if (now - lastPingMsRef.current >= 120_000) {
        lastPingMsRef.current = now;
        void pingAdminSessionAPI();
      }
    };

    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((evt) => window.addEventListener(evt, markActive, { passive: true }));

    const idleInterval = window.setInterval(() => {
      const idleMs = Date.now() - lastActivityMsRef.current;
      if (idleMs >= 15 * 60 * 1000) {
        void logoutServerAdminAPI();
        setIsSessionUnlocked(false);
        setSecurityAlertCount(0);
        setQuickEditProduct(null);
        setIsReorderMode(false);
        setIsFlyerReorderMode(false);
        setEditingFlyerIndex(null);
        setActiveView('storefront');
        notify('تم تسجيل الخروج تلقائياً بعد 15 دقيقة من عدم النشاط.', 'error');
      }
    }, 30_000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, markActive));
      window.clearInterval(idleInterval);
    };
  }, [isAdminUnlocked, notify]);

  // Sync authoritative catalog snapshot (without heavy base64 images) & fetch unread security alerts
  useEffect(() => {
    if (!isAdminUnlocked) return;
    const stripDataUrl = (url: string) => (url.startsWith('data:') ? '' : url);
    void syncCatalogToSecurityServerAPI({
      categories,
      products: products.map((p) => ({ ...p, imageUrl: stripDataUrl(p.imageUrl) })),
      flyers: flyers.map((f) => ({ ...f, imageUrl: stripDataUrl(f.imageUrl) })),
      settings,
    });
  }, [isAdminUnlocked, categories, products, flyers, settings]);

  useEffect(() => {
    if (!isAdminUnlocked) return;
    void getSecurityOverviewAPI()
      .then((overview) => {
        setSecurityAlertCount(overview.alerts.filter((a) => !a.acknowledged).length);
      })
      .catch(() => {
        // ignore
      });
  }, [isAdminUnlocked]);

  // Keep latest navigation & overlay state available to the mobile back-button handler
  const navStateRef = useRef({
    activeView,
    storeTab: effectiveStoreTab,
    selectedCategoryId,
    isClosedLimitedModeForCustomer,
    isClosedScreenForCustomer,
    isFlyersHiddenForCustomer,
    isQrModalOpen,
    isImageSearchOpen,
    isAssistantOpen,
    selectedProduct,
    quickEditProduct,
    activeFlyerIndex,
    editingFlyerIndex,
  });
  navStateRef.current = {
    activeView,
    storeTab: effectiveStoreTab,
    selectedCategoryId,
    isClosedLimitedModeForCustomer,
    isClosedScreenForCustomer,
    isFlyersHiddenForCustomer,
    isQrModalOpen,
    isImageSearchOpen,
    isAssistantOpen,
    selectedProduct,
    quickEditProduct,
    activeFlyerIndex,
    editingFlyerIndex,
  };

  const hasBackGuardRef = useRef(false);
  const isHandlingPopRef = useRef(false);
  const prevNavDepthRef = useRef(0);

  // Seed history guard on mount and intercept phone/browser Back button
  useEffect(() => {
    try {
      if (!hasBackGuardRef.current) {
        window.history.replaceState({ emranGuard: true }, '');
        window.history.pushState({ emranGuard: false, emranStep: true }, '');
        hasBackGuardRef.current = true;
      }
    } catch {
      // ignore restricted history environments
    }

    const handlePopState = (event: PopStateEvent) => {
      isHandlingPopRef.current = true;
      const s = navStateRef.current;

      if (s.editingFlyerIndex !== null) {
        setEditingFlyerIndex(null);
      } else if (s.quickEditProduct !== null) {
        setQuickEditProduct(null);
      } else if (s.isImageSearchOpen) {
        setIsImageSearchOpen(false);
      } else if (s.isAssistantOpen) {
        setIsAssistantOpen(false);
      } else if (s.isQrModalOpen) {
        setIsQrModalOpen(false);
      } else if (s.activeFlyerIndex !== null) {
        setActiveFlyerIndex(null);
      } else if (s.selectedProduct !== null) {
        setSelectedProduct(null);
      } else if (s.activeView === 'admin') {
        setActiveView('storefront');
        setStoreTab(
          s.isClosedLimitedModeForCustomer || s.isFlyersHiddenForCustomer
            ? 'products'
            : 'magazine'
        );
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (s.storeTab === 'products' && s.selectedCategoryId !== 'all') {
        setSelectedCategoryId('all');
      } else if (
        s.storeTab === 'products' &&
        !s.isClosedLimitedModeForCustomer &&
        !s.isClosedScreenForCustomer &&
        !s.isFlyersHiddenForCustomer
      ) {
        setStoreTab('magazine');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        // Already at home — keep the user inside the site and scroll cleanly to top
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }

      // Re-arm the root guard entry whenever Back reaches it so the site never exits
      if (!event.state || event.state.emranGuard) {
        try {
          window.history.pushState({ emranGuard: false, emranStep: true }, '');
        } catch {
          // ignore restricted history environments
        }
      }

      window.setTimeout(() => {
        isHandlingPopRef.current = false;
      }, 0);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Push a history step on forward navigation (products tab, category, admin, or any modal)
  const navDepth =
    (activeView === 'admin' ? 1 : 0) +
    (activeView === 'storefront' && storeTab === 'products' ? 1 : 0) +
    (activeView === 'storefront' && storeTab === 'products' && selectedCategoryId !== 'all' ? 1 : 0) +
    (selectedProduct !== null ? 1 : 0) +
    (activeFlyerIndex !== null ? 1 : 0) +
    (isQrModalOpen ? 1 : 0) +
    (isImageSearchOpen ? 1 : 0) +
    (isAssistantOpen ? 1 : 0) +
    (quickEditProduct !== null ? 1 : 0) +
    (editingFlyerIndex !== null ? 1 : 0);

  useEffect(() => {
    if (!hasBackGuardRef.current) return;
    if (navDepth > prevNavDepthRef.current && !isHandlingPopRef.current) {
      try {
        window.history.pushState({ emranGuard: false, emranStep: true, depth: navDepth }, '');
      } catch {
        // ignore restricted history environments
      }
    }
    prevNavDepthRef.current = navDepth;
  }, [navDepth]);

  // Only allowed method to enter Admin: tapping the Emran Mall Hero logo 5 times
  const handleSecretAdminTap = useCallback(() => {
    const now = Date.now();
    const prev = secretAdminTapRef.current;
    const nextCount = now - prev.lastMs <= 3000 ? prev.count + 1 : 1;
    secretAdminTapRef.current = { count: nextCount, lastMs: now };
    if (nextCount >= 5) {
      secretAdminTapRef.current = { count: 0, lastMs: 0 };
      setActiveView('admin');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Track Firebase Auth readiness for owner verification
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  // Record one daily visit per customer browser (skipping owner/admin sessions)
  useEffect(() => {
    if (!authReady || isSessionUnlocked || isCloudAdmin) return;
    void recordDailyVisit(getTodayISO());
  }, [authReady, isSessionUnlocked, isCloudAdmin]);

  const scheduleDeferredFlush = useCallback(
    (kind: 'settings' | 'categories' | 'products' | 'flyers', delayMs = 400) => {
      const timerRef =
        kind === 'settings'
          ? settingsFlushTimerRef
          : kind === 'categories'
            ? categoriesFlushTimerRef
            : kind === 'products'
              ? productsFlushTimerRef
              : flyersFlushTimerRef;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (isAdminWithPendingSyncRef.current) return;
        const inFlight =
          kind === 'settings'
            ? inFlightSettingsWritesRef.current
            : kind === 'categories'
              ? inFlightCategoryWritesRef.current
              : kind === 'products'
                ? inFlightProductWritesRef.current
                : inFlightFlyerWritesRef.current;
        const lockUntil =
          kind === 'settings'
            ? localSettingsLockUntilRef.current
            : kind === 'categories'
              ? localCategoryLockUntilRef.current
              : kind === 'products'
                ? localProductLockUntilRef.current
                : localFlyerLockUntilRef.current;
        if (inFlight > 0) {
          scheduleDeferredFlush(kind, 500);
          return;
        }
        const remaining = lockUntil - Date.now();
        if (remaining > 0) {
          scheduleDeferredFlush(kind, Math.min(2000, remaining + 60));
          return;
        }
        if (kind === 'settings' && deferredCloudSettingsRef.current) {
          const pending = deferredCloudSettingsRef.current;
          deferredCloudSettingsRef.current = null;
          setSettings(pending);
          saveSettings(pending);
        } else if (kind === 'categories' && deferredCloudCategoriesRef.current) {
          const pending = deferredCloudCategoriesRef.current;
          deferredCloudCategoriesRef.current = null;
          setCategories(pending);
          saveCategories(pending);
        } else if (kind === 'products' && deferredCloudProductsRef.current) {
          const pending = deferredCloudProductsRef.current;
          deferredCloudProductsRef.current = null;
          setProducts(pending);
          saveProducts(pending);
        } else if (kind === 'flyers' && deferredCloudFlyersRef.current) {
          const pending = deferredCloudFlyersRef.current;
          deferredCloudFlyersRef.current = null;
          setFlyers(pending);
          saveFlyers(pending);
        }
      }, delayMs);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (settingsFlushTimerRef.current !== null) window.clearTimeout(settingsFlushTimerRef.current);
      if (categoriesFlushTimerRef.current !== null) window.clearTimeout(categoriesFlushTimerRef.current);
      if (productsFlushTimerRef.current !== null) window.clearTimeout(productsFlushTimerRef.current);
      if (flyersFlushTimerRef.current !== null) window.clearTimeout(flyersFlushTimerRef.current);
    };
  }, []);

  // Real-time public subscription for store lock status & public contact settings
  useEffect(() => {
    const unsubscribe = subscribeStoreSettings(
      (cloudSettings) => {
        updateDeltaSyncState((prev) => ({
          ...prev,
          baseline: buildBaselineFromSettings(prev.baseline, cloudSettings),
        }));
        if (cloudSettings) {
          hasCloudSettingsRef.current = true;
          setHasCloudSettings(true);
          if (isAdminWithPendingSyncRef.current) {
            setSettingsSynced(true);
            return;
          }
          if (inFlightSettingsWritesRef.current > 0 || Date.now() < localSettingsLockUntilRef.current) {
            deferredCloudSettingsRef.current = cloudSettings;
            scheduleDeferredFlush('settings', 600);
            setSettingsSynced(true);
            return;
          }
          deferredCloudSettingsRef.current = null;
          setSettings(cloudSettings);
          saveSettings(cloudSettings);
        }
        setSettingsSynced(true);
      },
      () => {
        setSettingsSynced(true);
      }
    );
    return unsubscribe;
  }, [scheduleDeferredFlush, updateDeltaSyncState]);

  // Automatically transition storefront to closed mode the instant the offer countdown finishes
  useEffect(() => {
    const realNow = Date.now();
    const snap = getOfferCountdownSnapshot(settings.offerStartAt, settings.offerEndAt, realNow);
    if (snap.phase === 'unscheduled' || snap.phase === 'ended') {
      if (offerSnapshot.phase !== snap.phase) {
        setCountdownNowMs(realNow);
      }
      return;
    }
    const nextDelay =
      snap.remainingMs <= 60_000
        ? 1000
        : Math.min(15_000, Math.max(1000, snap.remainingMs - 55_000));
    const timer = window.setTimeout(() => {
      setCountdownNowMs(Date.now());
    }, nextDelay);
    const syncClock = () => {
      if (!document.hidden) setCountdownNowMs(Date.now());
    };
    window.addEventListener('focus', syncClock);
    document.addEventListener('visibilitychange', syncClock);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', syncClock);
      document.removeEventListener('visibilitychange', syncClock);
    };
  }, [settings.offerStartAt, settings.offerEndAt, countdownNowMs, offerSnapshot.phase]);

  // Automatically hide/show individual products when their own offer start/end time is reached
  useEffect(() => {
    const realNow = Date.now();
    let earliestDelta = Number.POSITIVE_INFINITY;

    for (const p of products) {
      if (!p.isActive) continue;
      if (!p.offerStartDate && !p.offerEndDate) continue;
      const snap = getProductOfferCountdownSnapshot(p.offerStartDate, p.offerEndDate, realNow);
      if (snap.phase === 'upcoming' && snap.startMs !== null) {
        earliestDelta = Math.min(earliestDelta, Math.max(250, snap.startMs - realNow + 50));
      } else if (snap.phase === 'active' && snap.endMs !== null) {
        earliestDelta = Math.min(earliestDelta, Math.max(250, snap.endMs - realNow + 50));
      }
    }

    if (!Number.isFinite(earliestDelta)) return;

    const timer = window.setTimeout(() => {
      setProductScheduleNowMs(Date.now());
    }, Math.min(earliestDelta, 3_600_000));

    const syncProductClock = () => {
      if (!document.hidden) setProductScheduleNowMs(Date.now());
    };
    window.addEventListener('focus', syncProductClock);
    document.addEventListener('visibilitychange', syncProductClock);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', syncProductClock);
      document.removeEventListener('visibilitychange', syncProductClock);
    };
  }, [products, productScheduleNowMs]);

  // Real-time catalog subscriptions:
  // - Open store or Cloud Admin: full catalog + magazine flyers
  // - Manually closed store for public visitors: all catalog collections are locked in Firestore
  const shouldSubscribeFullCatalog = settingsSynced && (!settings.isStoreClosed || isCloudAdmin);
  useEffect(() => {
    if (!settingsSynced || !shouldSubscribeFullCatalog) return;

    const handleRealtimeError = (err: unknown) => {
      if (isAdminUnlocked) {
        notify(formatCloudSyncErrorArabic(err), 'error');
      }
    };

    const unsubCategories = subscribeCategories(
      (cloudCategories, sortOrders) => {
        cloudCategoryIdsRef.current = new Set(cloudCategories.map((c) => c.id));
        updateDeltaSyncState((prev) => ({
          ...prev,
          baseline: buildBaselineFromCategories(prev.baseline, cloudCategories, sortOrders),
        }));
        if (isAdminWithPendingSyncRef.current) return;
        if (cloudCategories.length > 0 || hasCloudSettingsRef.current || hasCloudSettings) {
          if (inFlightCategoryWritesRef.current > 0 || Date.now() < localCategoryLockUntilRef.current) {
            deferredCloudCategoriesRef.current = cloudCategories;
            scheduleDeferredFlush('categories', 600);
            return;
          }
          deferredCloudCategoriesRef.current = null;
          setCategories(cloudCategories);
          saveCategories(cloudCategories);
        }
      },
      undefined,
      handleRealtimeError
    );

    const unsubProducts = subscribeProducts(
      (cloudProducts, sortOrders) => {
        cloudProductIdsRef.current = new Set(cloudProducts.map((p) => p.id));
        updateDeltaSyncState((prev) => ({
          ...prev,
          baseline: buildBaselineFromProducts(prev.baseline, cloudProducts, sortOrders),
        }));
        if (isAdminWithPendingSyncRef.current) return;
        if (cloudProducts.length > 0 || hasCloudSettingsRef.current || hasCloudSettings) {
          if (inFlightProductWritesRef.current > 0 || Date.now() < localProductLockUntilRef.current) {
            deferredCloudProductsRef.current = cloudProducts;
            scheduleDeferredFlush('products', 600);
            return;
          }
          deferredCloudProductsRef.current = null;
          if (cloudProducts.some(isSeparatedImageProduct)) {
            // Hydrate separated /productImages docs through IndexedDB cache (0 extra reads on cache hit)
            void resolveProductImagesWithCache(cloudProducts).then(({ products: hydrated }) => {
              if (isAdminWithPendingSyncRef.current) return;
              if (inFlightProductWritesRef.current > 0 || Date.now() < localProductLockUntilRef.current) {
                deferredCloudProductsRef.current = hydrated;
                scheduleDeferredFlush('products', 600);
                return;
              }
              setProducts(hydrated);
              saveProducts(hydrated);
            });
          } else {
            setProducts(cloudProducts);
            saveProducts(cloudProducts);
          }
        }
      },
      undefined,
      handleRealtimeError
    );

    const unsubFlyers = subscribeFlyers(
      (cloudFlyers, sortOrders) => {
        cloudFlyerIdsRef.current = new Set(cloudFlyers.map((f) => f.id));
        updateDeltaSyncState((prev) => ({
          ...prev,
          baseline: buildBaselineFromFlyers(prev.baseline, cloudFlyers, sortOrders),
        }));
        if (isAdminWithPendingSyncRef.current) return;
        if (cloudFlyers.length > 0 || hasCloudSettingsRef.current || hasCloudSettings) {
          if (inFlightFlyerWritesRef.current > 0 || Date.now() < localFlyerLockUntilRef.current) {
            deferredCloudFlyersRef.current = cloudFlyers;
            scheduleDeferredFlush('flyers', 600);
            return;
          }
          deferredCloudFlyersRef.current = null;
          setFlyers(cloudFlyers);
          saveFlyers(cloudFlyers);
        }
      },
      undefined,
      handleRealtimeError
    );

    return () => {
      unsubCategories();
      unsubProducts();
      unsubFlyers();
    };
  }, [settingsSynced, shouldSubscribeFullCatalog, hasCloudSettings, isAdminUnlocked, notify, scheduleDeferredFlush, updateDeltaSyncState]);

  // Close flyer modals cleanly if flyers are deleted or out of bounds
  useEffect(() => {
    if (activeFlyerIndex !== null && (flyers.length === 0 || activeFlyerIndex >= flyers.length)) {
      setActiveFlyerIndex(null);
    }
    if (editingFlyerIndex !== null && (flyers.length === 0 || editingFlyerIndex >= flyers.length)) {
      setEditingFlyerIndex(null);
    }
  }, [flyers.length, activeFlyerIndex, editingFlyerIndex]);

  // Keyboard navigation for the full-screen posters lightbox
  useEffect(() => {
    if (activeFlyerIndex === null || flyers.length === 0) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (flyers.length === 0) return;
      if (e.key === 'Escape') {
        setActiveFlyerIndex(null);
      } else if (e.key === 'ArrowLeft') {
        setActiveFlyerIndex((idx) =>
          idx === null ? null : (idx + 1) % flyers.length
        );
      } else if (e.key === 'ArrowRight') {
        setActiveFlyerIndex((idx) =>
          idx === null ? null : (idx - 1 + flyers.length) % flyers.length
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [activeFlyerIndex, flyers.length]);

  // Persist changes safely to localStorage and keep synchronous refs up to date
  const commitProducts = useCallback(
    (next: Product[]): boolean => {
      productsRef.current = next;
      setProducts(next);
      const ok = saveProducts(next);
      if (!ok) {
        notify('امتلأت مساحة التخزين المحلية. يرجى تصدير نسخة احتياطية أو تقليل حجم الصور.', 'error');
      }
      return ok;
    },
    [notify]
  );

  const commitCategories = useCallback((next: Category[]) => {
    categoriesRef.current = next;
    setCategories(next);
    saveCategories(next);
  }, []);

  const commitFlyers = useCallback(
    (next: OfferFlyer[]) => {
      flyersRef.current = next;
      setFlyers(next);
      const ok = saveFlyers(next);
      if (!ok) {
        notify('امتلأت مساحة التخزين المحلية. يرجى استخدام صورة أصغر حجماً أو رابط صورة.', 'error');
      }
    },
    [notify]
  );

  const commitSettings = useCallback(
    (next: StoreSettings, onLocalSuccessMessage?: string) => {
      settingsRef.current = next;
      setSettings(next);
      saveSettings(next);
      markPendingCloudSync();
      if (onLocalSuccessMessage) {
        notify(onLocalSuccessMessage);
      }
    },
    [notify, markPendingCloudSync]
  );

  const displayCategoryIdSet = useMemo(
    () => new Set(displayCategories.map((c) => c.id)),
    [displayCategories]
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    displayCategories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [displayCategories]);

  const knownBranches = useMemo(
    () =>
      collectKnownBranches(
        settings.branches,
        isClosedScreenForCustomer ? [] : isClosedLimitedModeForCustomer ? visibleProducts : products
      ),
    [
      settings.branches,
      isClosedScreenForCustomer,
      isClosedLimitedModeForCustomer,
      visibleProducts,
      products,
    ]
  );

  const savedCountLabels = useMemo(
    () => normalizeSavedCountLabels(settings.savedCountLabels, 30),
    [settings.savedCountLabels]
  );

  const handleSaveCountLabel = useCallback(
    (rawLabel: string) => {
      const cleaned = normalizeSavedCountLabel(rawLabel);
      if (!cleaned) return;
      const current = normalizeSavedCountLabels(settings.savedCountLabels, 30);
      if (current.includes(cleaned)) return;
      const nextLabels = normalizeSavedCountLabels([cleaned, ...current], 30);
      commitSettings({ ...settings, savedCountLabels: nextLabels });
    },
    [settings, commitSettings]
  );

  const handleRemoveSavedCountLabel = useCallback(
    (labelToRemove: string) => {
      const current = normalizeSavedCountLabels(settings.savedCountLabels, 30);
      const nextLabels = current.filter((l) => l !== labelToRemove);
      if (nextLabels.length === current.length) return;
      commitSettings(
        {
          ...settings,
          savedCountLabels: nextLabels.length > 0 ? nextLabels : undefined,
        },
        `تم حذف «${labelToRemove}» من العبارات المحفوظة.`
      );
    },
    [settings, commitSettings]
  );

  const offerWindowText = useMemo(
    () => formatOfferWindowArabic(settings.offerStartAt, settings.offerEndAt),
    [settings.offerStartAt, settings.offerEndAt]
  );

  // Close storefront modals/filters when full lock or empty countdown state is active for customers
  useEffect(() => {
    if (!isClosedScreenForCustomer) return;
    setSelectedProduct(null);
    setActiveFlyerIndex(null);
    setLastImageSearch(null);
    setIsImageSearchOpen(false);
    setIsAssistantOpen(false);
    setOnlySpecial(false);
    setSelectedCategoryId('all');
  }, [isClosedScreenForCustomer]);

  // Ensure customers in countdown limited mode or hidden-magazine/category states are scoped properly
  useEffect(() => {
    if (isClosedLimitedModeForCustomer) {
      if (storeTab !== 'products') setStoreTab('products');
      if (activeFlyerIndex !== null) setActiveFlyerIndex(null);
      if (lastImageSearch !== null) setLastImageSearch(null);
      if (onlySpecial) setOnlySpecial(false);
    }
    if (isFlyersHiddenForCustomer) {
      if (storeTab !== 'products') setStoreTab('products');
      if (activeFlyerIndex !== null) setActiveFlyerIndex(null);
    }
    if (!isAdminUnlocked && selectedCategoryId !== 'all' && !displayCategoryIdSet.has(selectedCategoryId)) {
      setSelectedCategoryId('all');
    }
    if (
      !isAdminUnlocked &&
      selectedProduct &&
      !displayCategoryIdSet.has(selectedProduct.categoryId)
    ) {
      setSelectedProduct(null);
    }
  }, [
    isAdminUnlocked,
    isClosedLimitedModeForCustomer,
    isFlyersHiddenForCustomer,
    displayCategoryIdSet,
    selectedCategoryId,
    selectedProduct,
    storeTab,
    activeFlyerIndex,
    lastImageSearch,
    onlySpecial,
  ]);

  const matchesBranchFilter = useCallback(
    (p: Product) => {
      if (selectedBranchFilter === 'all') return true;
      const prodBranches = p.availableBranches ?? [];
      if (selectedBranchFilter === 'exclusive') return prodBranches.length > 0;
      // When customer selects their branch, show all-branch offers + offers exclusive to that branch
      return prodBranches.length === 0 || prodBranches.includes(selectedBranchFilter);
    },
    [selectedBranchFilter]
  );

  const favoriteIdSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const availableBrands = useMemo(
    () => extractAvailableBrands(visibleProducts),
    [visibleProducts]
  );

  const parsedSearchQuery = useMemo(
    () => parseNaturalLanguageQuery(searchQuery, displayCategories),
    [searchQuery, displayCategories]
  );

  const effectiveFilters: SearchFilterState = useMemo(
    () => ({
      ...smartFilters,
      minPrice:
        smartFilters.minPrice ||
        (parsedSearchQuery.minPrice !== undefined ? String(parsedSearchQuery.minPrice) : ''),
      maxPrice:
        smartFilters.maxPrice ||
        (parsedSearchQuery.maxPrice !== undefined ? String(parsedSearchQuery.maxPrice) : ''),
      onlyDiscounted: smartFilters.onlyDiscounted || Boolean(parsedSearchQuery.onlyDiscounted),
      onlyNew: smartFilters.onlyNew || Boolean(parsedSearchQuery.onlyNew),
    }),
    [smartFilters, parsedSearchQuery]
  );

  const effectiveOnlySpecial = onlySpecial || Boolean(parsedSearchQuery.onlySpecial);
  const effectiveSortOption: SortOption =
    sortOption !== 'manual' ? sortOption : parsedSearchQuery.sortOverride ?? 'manual';

  const smartSearchRanked = useMemo(() => {
    const base = visibleProducts.filter((p) => {
      if (selectedCategoryId !== 'all' && p.categoryId !== selectedCategoryId) return false;
      if (effectiveOnlySpecial && !p.isSpecialOffer) return false;
      if (!matchesBranchFilter(p)) return false;
      if (!matchesSmartFilters(p, effectiveFilters, favoriteIdSet)) return false;
      return true;
    });

    const isSearching = Boolean(searchQuery.trim());
    if (!isSearching) {
      return base.map((product) => ({
        product,
        score: 0,
        matchPercent: 100,
        reason: '',
      }));
    }

    return rankSearchResults(base, parsedSearchQuery.cleanQuery, categoryMap, {
      suggestedCategoryId: parsedSearchQuery.suggestedCategoryId,
    });
  }, [
    visibleProducts,
    selectedCategoryId,
    effectiveOnlySpecial,
    matchesBranchFilter,
    effectiveFilters,
    favoriteIdSet,
    searchQuery,
    parsedSearchQuery,
    categoryMap,
  ]);

  const filteredProducts = useMemo(() => {
    const list = smartSearchRanked.map((m) => m.product);
    if (effectiveSortOption === 'manual') {
      return list;
    }

    return [...list].sort((a, b) => {
      if (effectiveSortOption === 'price-asc') {
        if (a.price <= 0 && b.price > 0) return 1;
        if (b.price <= 0 && a.price > 0) return -1;
        return a.price - b.price;
      }
      if (effectiveSortOption === 'price-desc') return b.price - a.price;
      if (effectiveSortOption === 'name') return a.name.localeCompare(b.name, 'ar');
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [smartSearchRanked, effectiveSortOption]);

  const matchMetaMap = useMemo(() => {
    const map = new Map<string, RankedProductMatch>();
    smartSearchRanked.forEach((m) => map.set(m.product.id, m));
    return map;
  }, [smartSearchRanked]);

  const alternativeMatches = useMemo(() => {
    const q = searchQuery.trim();
    if (!q && !hasActiveSmartFilters(smartFilters)) return [];
    if (filteredProducts.length > 3) return [];
    const exclude = new Set(filteredProducts.map((p) => p.id));
    return suggestAlternatives(
      visibleProducts,
      parsedSearchQuery.cleanQuery || q,
      categoryMap,
      displayCategories,
      {
        excludeIds: exclude,
        suggestedCategoryId: parsedSearchQuery.suggestedCategoryId,
        limit: filteredProducts.length === 0 ? 8 : 4,
      }
    );
  }, [
    searchQuery,
    smartFilters,
    filteredProducts,
    visibleProducts,
    parsedSearchQuery,
    categoryMap,
    displayCategories,
  ]);

  const selectedProductRelated = useMemo(() => {
    if (!selectedProduct) return [];
    return suggestAlternatives(visibleProducts, selectedProduct.name, categoryMap, displayCategories, {
      seedProduct: selectedProduct,
      limit: 4,
    });
  }, [selectedProduct, visibleProducts, categoryMap, displayCategories]);

  const activeFilterCount = useMemo(() => {
    let c = 0;
    if (smartFilters.minPrice.trim()) c += 1;
    if (smartFilters.maxPrice.trim()) c += 1;
    if (smartFilters.brand !== 'all') c += 1;
    if (smartFilters.onlyDiscounted) c += 1;
    if (smartFilters.onlyNew) c += 1;
    if (smartFilters.onlyAvailablePriced) c += 1;
    if (smartFilters.onlyFavorites) c += 1;
    if (onlySpecial) c += 1;
    if (selectedBranchFilter !== 'all') c += 1;
    return c;
  }, [smartFilters, onlySpecial, selectedBranchFilter]);

  const handleToggleFavorite = useCallback(
    (productId: string) => {
      setFavoriteIds((prev) => {
        const exists = prev.includes(productId);
        const next = exists ? prev.filter((id) => id !== productId) : [productId, ...prev];
        saveFavoriteIds(next);
        notify(exists ? 'تمت الإزالة من المفضلة.' : 'تمت إضافة المنتج إلى المفضلة.');
        return next;
      });
    },
    [notify]
  );

  const handleAddToShoppingList = useCallback(
    (entry: {
      label: string;
      product?: Product;
      quantity?: number;
      sellingMethod?: SellingMethod;
      customSellingUnit?: string;
    }) => {
      const cleanLabel = entry.label.trim().slice(0, 120);
      if (!cleanLabel) return;
      const resolvedMethod: SellingMethod = isValidSellingMethod(entry.product?.sellingMethod)
        ? entry.product.sellingMethod
        : isValidSellingMethod(entry.sellingMethod)
          ? entry.sellingMethod
          : 'piece';
      const resolvedCustomUnit =
        resolvedMethod === 'other'
          ? (entry.product?.customSellingUnit ?? entry.customSellingUnit)?.trim() || undefined
          : undefined;
      const resolvedPriceBaseGrams =
        resolvedMethod === 'kg'
          ? normalizePriceBaseGrams(entry.product?.priceBaseGrams)
          : undefined;
      const resolvedUnitCount = entry.product
        ? getEffectiveSellingUnitCount(entry.product)
        : undefined;
      const resolvedUnitCountLabel =
        entry.product && isBundleCountApplicable(resolvedMethod)
          ? normalizeSellingUnitCountLabel(entry.product.sellingUnitCountLabel)
          : undefined;
      const resolvedHidden = Boolean(entry.product?.hideSellingMethodFromCustomer);
      const effectivePrice = entry.product
        ? getEffectiveUnitPrice(entry.product.price, resolvedMethod, resolvedPriceBaseGrams)
        : undefined;
      const defaultQty = getDefaultQuantityForMethod(resolvedMethod, resolvedPriceBaseGrams);
      const addedQty = coerceQuantityForMethod(
        entry.quantity ?? defaultQty,
        resolvedMethod,
        resolvedPriceBaseGrams
      );

      setShoppingList((prev) => {
        const existingIndex = prev.findIndex(
          (i) =>
            (entry.product && i.productId === entry.product.id) ||
            normalizeArabic(i.label) === normalizeArabic(cleanLabel)
        );
        if (existingIndex !== -1) {
          const existing = prev[existingIndex];
          const itemMethod = isValidSellingMethod(entry.product?.sellingMethod)
            ? entry.product.sellingMethod
            : isValidSellingMethod(entry.sellingMethod)
              ? entry.sellingMethod
              : isValidSellingMethod(existing.sellingMethod)
                ? existing.sellingMethod
                : 'piece';
          const itemCustomUnit =
            itemMethod === 'other'
              ? (entry.product?.customSellingUnit ??
                  entry.customSellingUnit ??
                  existing.customSellingUnit)?.trim() || undefined
              : undefined;
          const itemBaseGrams =
            itemMethod === 'kg'
              ? normalizePriceBaseGrams(entry.product?.priceBaseGrams ?? existing.priceBaseGrams)
              : undefined;
          const itemUnitCount = getEffectiveSellingUnitCount({
            sellingUnitCount: entry.product?.sellingUnitCount ?? existing.sellingUnitCount,
            sellingMethod: itemMethod,
            unit: entry.product?.unit ?? existing.unit,
          });
          const itemUnitCountLabel = isBundleCountApplicable(itemMethod)
            ? normalizeSellingUnitCountLabel(
                entry.product?.sellingUnitCountLabel ?? existing.sellingUnitCountLabel
              )
            : undefined;
          const itemHidden = Boolean(
            entry.product?.hideSellingMethodFromCustomer ?? existing.hideSellingMethodFromCustomer
          );
          const itemEffectivePrice = entry.product
            ? getEffectiveUnitPrice(entry.product.price, itemMethod, itemBaseGrams)
            : existing.price;
          const nextQty = coerceQuantityForMethod(
            Math.round((getShoppingItemQuantity(existing, itemMethod, itemBaseGrams) + addedQty) * 1000) /
              1000,
            itemMethod,
            itemBaseGrams
          );
          const updated: ShoppingListItem = {
            ...existing,
            quantity: nextQty,
            price: itemEffectivePrice,
            unit: entry.product?.unit ?? existing.unit,
            packageWeight: entry.product?.weight ?? existing.packageWeight,
            sellingMethod: itemMethod,
            customSellingUnit: itemCustomUnit,
            hideSellingMethodFromCustomer: itemHidden || undefined,
            priceBaseGrams: itemBaseGrams,
            sellingUnitCount: itemUnitCount,
            sellingUnitCountLabel: itemUnitCountLabel,
            imageUrl: entry.product?.imageUrl ?? existing.imageUrl,
            fallbackKind: entry.product?.fallbackKind ?? existing.fallbackKind,
            checked: false,
          };
          const next = [...prev];
          next[existingIndex] = updated;
          saveShoppingList(next);
          const qtyNotify = formatCartQuantityDisplay(
            nextQty,
            itemMethod,
            itemCustomUnit,
            itemUnitCount,
            itemHidden,
            itemUnitCountLabel
          );
          notify(`تم تحديث كمية «${cleanLabel}» في قائمة المشتريات إلى ${qtyNotify}.`);
          return next;
        }
        const next: ShoppingListItem[] = [
          {
            id: `sl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            label: cleanLabel,
            productId: entry.product?.id,
            price: effectivePrice,
            unit: entry.product?.unit,
            packageWeight: entry.product?.weight,
            sellingMethod: resolvedMethod,
            customSellingUnit: resolvedCustomUnit,
            hideSellingMethodFromCustomer: resolvedHidden || undefined,
            priceBaseGrams: resolvedPriceBaseGrams,
            sellingUnitCount: resolvedUnitCount,
            sellingUnitCountLabel: resolvedUnitCountLabel,
            quantity: addedQty,
            imageUrl: entry.product?.imageUrl,
            fallbackKind: entry.product?.fallbackKind,
            checked: false,
            addedAt: new Date().toISOString(),
          },
          ...prev,
        ];
        saveShoppingList(next);
        const qtyLabel = formatCartQuantityDisplay(
          addedQty,
          resolvedMethod,
          resolvedCustomUnit,
          resolvedUnitCount,
          resolvedHidden,
          resolvedUnitCountLabel
        );
        notify(`تمت إضافة «${cleanLabel}» (${qtyLabel}) لقائمة المشتريات.`);
        return next;
      });
    },
    [notify]
  );

  const handleUpdateShoppingQuantity = useCallback(
    (id: string, quantity: number) => {
      setShoppingList((prev) => {
        const next = prev.map((it) => {
          if (it.id !== id) return it;
          const linked = it.productId ? products.find((p) => p.id === it.productId) : undefined;
          const {
            sellingMethod,
            priceBaseGrams,
            sellingUnitCount,
            sellingUnitCountLabel,
            hideSellingMethodFromCustomer,
          } = resolveItemSellingMethod(it, linked);
          const cleanQty = coerceQuantityForMethod(quantity, sellingMethod, priceBaseGrams);
          return {
            ...it,
            quantity: cleanQty,
            price:
              linked && linked.price > 0
                ? getEffectiveUnitPrice(linked.price, sellingMethod, priceBaseGrams)
                : it.price,
            sellingMethod,
            customSellingUnit:
              sellingMethod === 'other'
                ? linked?.customSellingUnit ?? it.customSellingUnit
                : undefined,
            hideSellingMethodFromCustomer: hideSellingMethodFromCustomer || undefined,
            priceBaseGrams,
            sellingUnitCount,
            sellingUnitCountLabel,
            packageWeight: linked?.weight ?? it.packageWeight,
          };
        });
        saveShoppingList(next);
        return next;
      });
    },
    [products]
  );

  const handleToggleShoppingItem = useCallback((id: string) => {
    setShoppingList((prev) => {
      const next = prev.map((it) => (it.id === id ? { ...it, checked: !it.checked } : it));
      saveShoppingList(next);
      return next;
    });
  }, []);

  const handleRemoveShoppingItem = useCallback((id: string) => {
    setShoppingList((prev) => {
      const next = prev.filter((it) => it.id !== id);
      saveShoppingList(next);
      return next;
    });
  }, []);

  const handleClearShoppingList = useCallback(() => {
    saveShoppingList([]);
    setShoppingList([]);
    notify('تم مسح قائمة التسوق.');
  }, [notify]);

  const handleRecordChannel = useCallback(
    (channel: SearchChannel) => {
      if (isSessionUnlocked || isCloudAdmin) return;
      void recordSearchChannelUsage(getTodayISO(), channel);
    },
    [isSessionUnlocked, isCloudAdmin]
  );

  const handleOpenProductFromSearch = useCallback(
    (product: Product, fromSearch = false) => {
      setSelectedProduct(product);
      if (fromSearch && !isSessionUnlocked && !isCloudAdmin) {
        void recordProductSearchSelection(product);
      }
    },
    [isSessionUnlocked, isCloudAdmin]
  );

  const handleSubmitSmartSearch = useCallback(
    (rawQuery: string, channel: SearchChannel) => {
      const q = rawQuery.trim();
      if (q.length < 2) return;
      const parsed = parseNaturalLanguageQuery(q, categories);
      const hits = rankSearchResults(visibleProducts, parsed.cleanQuery, categoryMap, {
        suggestedCategoryId: parsed.suggestedCategoryId,
      });
      if (!isSessionUnlocked && !isCloudAdmin) {
        void recordSearchChannelUsage(getTodayISO(), channel);
        void recordSearchQueryStat(q, normalizeArabic(q), hits.length === 0, channel);
      }
    },
    [categories, visibleProducts, categoryMap, isSessionUnlocked, isCloudAdmin]
  );

  const handleResetAllFilters = useCallback(() => {
    setSearchQuery('');
    setSelectedCategoryId('all');
    setOnlySpecial(false);
    setSelectedBranchFilter('all');
    setSortOption('manual');
    setSmartFilters(EMPTY_SEARCH_FILTERS);
    setLastImageSearch(null);
  }, []);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    visibleProducts.forEach((p) => {
      if (onlySpecial && !p.isSpecialOffer) return;
      if (!matchesBranchFilter(p)) return;
      counts.set(p.categoryId, (counts.get(p.categoryId) || 0) + 1);
    });
    return counts;
  }, [visibleProducts, onlySpecial, matchesBranchFilter]);

  const hasOutdatedCloudCatalog = useMemo(() => {
    return products.some((p) => LEGACY_REMOVED_IDS.has(p.id));
  }, [products]);

  const shouldGroupByCategory =
    selectedCategoryId === 'all' &&
    effectiveSortOption === 'manual' &&
    !searchQuery.trim() &&
    !hasActiveSmartFilters(smartFilters);

  const groupedByCategory = useMemo(() => {
    if (!shouldGroupByCategory) return [];
    const buckets = new Map<string, Product[]>();
    filteredProducts.forEach((p) => {
      const list = buckets.get(p.categoryId) || [];
      list.push(p);
      buckets.set(p.categoryId, list);
    });

    const sections: Array<{ id: string; name: string; items: Product[] }> = [];
    displayCategories.forEach((cat) => {
      const items = buckets.get(cat.id);
      if (items && items.length > 0) {
        sections.push({ id: cat.id, name: cat.name, items });
        buckets.delete(cat.id);
      }
    });

    // Include any products whose categoryId wasn't found in categories list
    buckets.forEach((items, catId) => {
      if (items.length > 0) {
        sections.push({
          id: catId,
          name: categoryMap.get(catId) || 'منتجات متنوعة',
          items,
        });
      }
    });

    return sections;
  }, [shouldGroupByCategory, filteredProducts, displayCategories, categoryMap]);

  const handleScrollToSection = (sectionId: string) => {
    if (activeView !== 'storefront') {
      setActiveView('storefront');
      window.setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleSelectStoreTab = (tab: 'magazine' | 'products', shouldScroll = true) => {
    if (isClosedScreenForCustomer) {
      if (activeView !== 'storefront') {
        setActiveView('storefront');
      }
      if (shouldScroll) {
        window.setTimeout(() => {
          document.getElementById('closed-store-notice')?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      }
      return;
    }
    const resolvedTab =
      isClosedLimitedModeForCustomer || isFlyersHiddenForCustomer ? 'products' : tab;
    setStoreTab(resolvedTab);
    if (activeView !== 'storefront') {
      setActiveView('storefront');
    }
    if (shouldScroll) {
      window.setTimeout(() => {
        document
          .getElementById(
            isClosedLimitedModeForCustomer || isFlyersHiddenForCustomer
              ? 'catalog'
              : 'store-tabs'
          )
          ?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    }
  };

  // Admin handlers
  const handleSaveProduct = (product: Product) => {
    const currentProducts = productsRef.current;
    const currentSettings = settingsRef.current;
    const prevProduct = currentProducts.find((p) => p.id === product.id);
    const exists = Boolean(prevProduct);
    const next = exists
      ? currentProducts.map((p) => (p.id === product.id ? product : p))
      : [product, ...currentProducts];
    const savedLocally = commitProducts(next);

    auditAdminAction({
      action: exists ? 'product_updated' : 'product_created',
      targetId: product.id,
      previousPrice: prevProduct?.price,
      nextPrice: product.price,
      details: exists
        ? `تعديل المنتج «${product.name}» (السعر: ${product.price} ${currentSettings.currency})`
        : `إضافة منتج جديد «${product.name}» (السعر: ${product.price} ${currentSettings.currency})`,
    });

    // Remember newly entered branch names & custom count phrases automatically inside settings
    let nextSettings = currentSettings;
    let shouldUpdateSettings = false;
    if (product.availableBranches && product.availableBranches.length > 0) {
      const currentBranches = normalizeBranchList(currentSettings.branches, 20);
      const mergedBranches = normalizeBranchList(
        [...currentBranches, ...product.availableBranches],
        20
      );
      if (mergedBranches.length > currentBranches.length) {
        nextSettings = { ...nextSettings, branches: mergedBranches };
        shouldUpdateSettings = true;
      }
    }
    const cleanCountLabel = normalizeSellingUnitCountLabel(product.sellingUnitCountLabel);
    if (cleanCountLabel) {
      const currentLabels = normalizeSavedCountLabels(currentSettings.savedCountLabels, 30);
      if (!currentLabels.includes(cleanCountLabel)) {
        nextSettings = {
          ...nextSettings,
          savedCountLabels: normalizeSavedCountLabels([cleanCountLabel, ...currentLabels], 30),
        };
        shouldUpdateSettings = true;
      }
    }
    if (shouldUpdateSettings) {
      commitSettings(nextSettings);
    }

    // Cancel any pending delete if the same product ID is re-added locally
    updateDeltaSyncState((prev) => {
      const nextDeletes = removePendingDeletes(prev.pendingDeletes, 'products', [product.id]);
      return nextDeletes === prev.pendingDeletes ? prev : { ...prev, pendingDeletes: nextDeletes };
    });
    markPendingCloudSync();
    if (product.imageUrl.length > 300000) {
      notify('تم الحفظ محلياً فقط لأن حجم الصورة كبير جداً للسحابة. يرجى اختيار صورة أصغر.', 'error');
      return;
    }
    if (!savedLocally) return;
    notify(
      exists
        ? 'تم حفظ تعديلات المنتج محلياً — اضغط «مزامنة الآن» لإرسالها للسحابة.'
        : 'تمت إضافة المنتج محلياً — اضغط «مزامنة الآن» لنشره للزبائن.'
    );
  };

  const handleDeleteProduct = (productId: string) => {
    const currentProducts = productsRef.current;
    const target = currentProducts.find((p) => p.id === productId);
    const next = currentProducts.filter((p) => p.id !== productId);
    commitProducts(next);
    updateDeltaSyncState((prev) => ({
      ...prev,
      pendingDeletes: recordPendingDeletes(prev.pendingDeletes, 'products', [productId]),
    }));
    auditAdminAction({
      action: 'product_deleted',
      targetId: productId,
      severity: 'warning',
      details: `حذف المنتج «${target?.name || productId}» نهائياً.`,
    });
    markPendingCloudSync();
    notify('تم حذف المنتج محلياً — اضغط «مزامنة الآن» لتنفيذ الحذف في السحابة.');
  };

  const handleToggleProductActive = (productId: string) => {
    const currentProducts = productsRef.current;
    const target = currentProducts.find((p) => p.id === productId);
    if (!target) return;
    const updatedProduct: Product = {
      ...target,
      isActive: !target.isActive,
      updatedAt: new Date().toISOString(),
    };
    const next = currentProducts.map((p) => (p.id === productId ? updatedProduct : p));
    commitProducts(next);
    markPendingCloudSync();
    notify('تم تحديث حالة ظهور المنتج محلياً — اضغط «مزامنة الآن» لإرسال التغيير للسحابة.');
  };

  const handleDeleteExpiredProducts = (includeFlyers = false) => {
    const currentProducts = productsRef.current;
    const currentFlyers = flyersRef.current;
    const expiredIds = currentProducts
      .filter((p) => getProductStatus(p) === 'expired')
      .map((p) => p.id);
    const next = currentProducts.filter((p) => getProductStatus(p) !== 'expired');
    const previousFlyerIds = currentFlyers.map((f) => f.id);
    commitProducts(next);
    if (includeFlyers) {
      commitFlyers([]);
    }
    updateDeltaSyncState((prev) => {
      let nextDeletes = recordPendingDeletes(prev.pendingDeletes, 'products', expiredIds);
      if (includeFlyers) {
        nextDeletes = recordPendingDeletes(nextDeletes, 'flyers', previousFlyerIds);
      }
      return { ...prev, pendingDeletes: nextDeletes };
    });
    auditAdminAction({
      action: 'products_delete_expired',
      severity: 'warning',
      details: `حذف ${expiredIds.length} عرض منتهي الصلاحية${includeFlyers ? ' مع إفراغ المجلة' : ''}.`,
    });
    markPendingCloudSync();
    notify(
      includeFlyers
        ? 'تم حذف العروض المنتهية وإفراغ المجلة محلياً — اضغط «مزامنة الآن» لإرسال الحذف للسحابة.'
        : 'تم حذف العروض المنتهية محلياً — اضغط «مزامنة الآن» لإرسال الحذف للسحابة.'
    );
  };

  const handleRestoreDefaultProducts = () => {
    const currentCategories = categoriesRef.current;
    const currentProducts = productsRef.current;
    const currentFlyers = flyersRef.current;
    const existingCatIds = new Set(currentCategories.map((c) => c.id));
    const missingCategories = DEFAULT_CATEGORIES.filter((c) => !existingCatIds.has(c.id));
    const existingIds = new Set(currentProducts.map((p) => p.id));
    const missingProducts = INITIAL_PRODUCTS.filter((p) => !existingIds.has(p.id));
    const existingFlyerIds = new Set(currentFlyers.map((f) => f.id));
    const missingFlyers = OFFER_FLYERS.filter((f) => !existingFlyerIds.has(f.id));

    if (missingCategories.length === 0 && missingProducts.length === 0 && missingFlyers.length === 0) {
      notify('جميع الأقسام والعروض الخاصة والأصناف الأساسية موجودة بالفعل.');
      return;
    }

    const nextCategories = missingCategories.length > 0 ? [...missingCategories, ...currentCategories] : currentCategories;
    const nextProducts = missingProducts.length > 0 ? [...currentProducts, ...missingProducts] : currentProducts;
    const nextFlyers = missingFlyers.length > 0 ? [...currentFlyers, ...missingFlyers] : currentFlyers;

    if (missingCategories.length > 0) commitCategories(nextCategories);
    if (missingProducts.length > 0) commitProducts(nextProducts);
    if (missingFlyers.length > 0) commitFlyers(nextFlyers);

    updateDeltaSyncState((prev) => {
      let nextDeletes = removePendingDeletes(prev.pendingDeletes, 'categories', missingCategories.map((c) => c.id));
      nextDeletes = removePendingDeletes(nextDeletes, 'products', missingProducts.map((p) => p.id));
      nextDeletes = removePendingDeletes(nextDeletes, 'flyers', missingFlyers.map((f) => f.id));
      return nextDeletes === prev.pendingDeletes ? prev : { ...prev, pendingDeletes: nextDeletes };
    });

    markPendingCloudSync();
    notify(
      `تمت الاستعادة محلياً (${missingCategories.length} قسم، ${missingProducts.length} صنف و${missingFlyers.length} صفحة مجلة) — اضغط «مزامنة الآن» لإرسال التغييرات.`
    );
  };

  const handleDeleteAllFlyers = () => {
    const previousFlyerIds = flyersRef.current.map((f) => f.id);
    commitFlyers([]);
    updateDeltaSyncState((prev) => ({
      ...prev,
      pendingDeletes: recordPendingDeletes(prev.pendingDeletes, 'flyers', previousFlyerIds),
    }));
    auditAdminAction({
      action: 'flyers_delete_all',
      severity: 'warning',
      details: `حذف جميع صفحات مجلة العروض (${previousFlyerIds.length} صفحة).`,
    });
    markPendingCloudSync();
    notify('تم حذف المجلة محلياً — اضغط «مزامنة الآن» لتنفيذ الحذف في السحابة.');
  };

  const handleDeleteAllProducts = () => {
    const previousProductIds = productsRef.current.map((p) => p.id);
    commitProducts([]);
    updateDeltaSyncState((prev) => ({
      ...prev,
      pendingDeletes: recordPendingDeletes(prev.pendingDeletes, 'products', previousProductIds),
    }));
    auditAdminAction({
      action: 'products_delete_all',
      severity: 'warning',
      details: `حذف جميع المنتجات (${previousProductIds.length} منتج) نهائياً.`,
    });
    markPendingCloudSync();
    notify('تم حذف جميع المنتجات محلياً — اضغط «مزامنة الآن» لتنفيذ الحذف دفعة واحدة في السحابة.');
  };

  const handleSaveCategory = (category: Category) => {
    const currentCategories = categoriesRef.current;
    const exists = currentCategories.some((c) => c.id === category.id);
    const next = exists
      ? currentCategories.map((c) => (c.id === category.id ? category : c))
      : [...currentCategories, category];
    commitCategories(next);
    updateDeltaSyncState((prev) => {
      const nextDeletes = removePendingDeletes(prev.pendingDeletes, 'categories', [category.id]);
      return nextDeletes === prev.pendingDeletes ? prev : { ...prev, pendingDeletes: nextDeletes };
    });
    auditAdminAction({
      action: exists ? 'category_updated' : 'category_created',
      targetId: category.id,
      details: exists ? `تعديل قسم «${category.name}»` : `إضافة قسم جديد «${category.name}»`,
    });
    markPendingCloudSync();
  };

  const handleToggleCategoryHidden = (categoryId: string) => {
    const currentCategories = categoriesRef.current;
    const target = currentCategories.find((c) => c.id === categoryId);
    if (!target) return;
    const nextHidden = !target.isHidden;
    const updatedCategory: Category = { ...target, isHidden: nextHidden };
    const next = currentCategories.map((c) => (c.id === categoryId ? updatedCategory : c));
    commitCategories(next);
    markPendingCloudSync();
    notify(
      nextHidden
        ? `تم إخفاء قسم «${target.name}» محلياً — اضغط «مزامنة الآن» لإرسال التغيير.`
        : `تم إظهار قسم «${target.name}» محلياً — اضغط «مزامنة الآن» لإرسال التغيير.`
    );
  };

  const handleToggleFlyersHidden = () => {
    const currentSettings = settingsRef.current;
    const nextHidden = !currentSettings.isFlyersHidden;
    commitSettings(
      {
        ...currentSettings,
        isFlyersHidden: nextHidden,
      },
      nextHidden
        ? 'تم إخفاء مجلة عروض عمران مول محلياً — اضغط «مزامنة الآن» لإرسال التغيير.'
        : 'تم إظهار مجلة عروض عمران مول محلياً — اضغط «مزامنة الآن» لإرسال التغيير.'
    );
  };

  const handleDeleteCategory = (categoryId: string) => {
    const currentCategories = categoriesRef.current;
    const currentProducts = productsRef.current;
    if (currentCategories.length <= 1) return;
    const target = currentCategories.find((c) => c.id === categoryId);
    const remaining = currentCategories.filter((c) => c.id !== categoryId);
    const fallbackId = remaining[0].id;
    commitCategories(remaining);
    const updatedProducts = currentProducts.map((p) =>
      p.categoryId === categoryId ? { ...p, categoryId: fallbackId } : p
    );
    commitProducts(updatedProducts);
    if (selectedCategoryId === categoryId) setSelectedCategoryId('all');
    updateDeltaSyncState((prev) => ({
      ...prev,
      pendingDeletes: recordPendingDeletes(prev.pendingDeletes, 'categories', [categoryId]),
    }));
    auditAdminAction({
      action: 'category_deleted',
      targetId: categoryId,
      severity: 'warning',
      details: `حذف قسم «${target?.name || categoryId}» ونقل أصنافه.`,
    });
    markPendingCloudSync();
    notify('تم حذف القسم محلياً — اضغط «مزامنة الآن» لتنفيذ الحذف في السحابة.');
  };

  const handleMoveCategory = (categoryId: string, direction: 'prev' | 'next') => {
    const currentCategories = categoriesRef.current;
    const idx = currentCategories.findIndex((c) => c.id === categoryId);
    if (idx === -1) return;
    const targetIdx = direction === 'prev' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= currentCategories.length) return;
    const next = [...currentCategories];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    commitCategories(next);
    markPendingCloudSync();
  };

  const handleReorderCategory = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const currentCategories = categoriesRef.current;
    const sourceIdx = currentCategories.findIndex((c) => c.id === sourceId);
    const targetIdx = currentCategories.findIndex((c) => c.id === targetId);
    if (sourceIdx === -1 || targetIdx === -1) return;
    const next = [...currentCategories];
    const [moved] = next.splice(sourceIdx, 1);
    next.splice(targetIdx, 0, moved);
    commitCategories(next);
    markPendingCloudSync();
  };

  const handleMoveProductRelative = (
    productId: string,
    direction: 'prev' | 'next',
    visibleIds: string[]
  ) => {
    const currentProducts = productsRef.current;
    const posInVisible = visibleIds.indexOf(productId);
    if (posInVisible === -1) return;
    const neighborPos = direction === 'prev' ? posInVisible - 1 : posInVisible + 1;
    if (neighborPos < 0 || neighborPos >= visibleIds.length) return;
    const neighborId = visibleIds[neighborPos];
    const idxA = currentProducts.findIndex((p) => p.id === productId);
    const idxB = currentProducts.findIndex((p) => p.id === neighborId);
    if (idxA === -1 || idxB === -1) return;
    const next = [...currentProducts];
    [next[idxA], next[idxB]] = [next[idxB], next[idxA]];
    commitProducts(next);
    markPendingCloudSync();
  };

  const handleReorderProduct = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const currentProducts = productsRef.current;
    const sourceIdx = currentProducts.findIndex((p) => p.id === sourceId);
    const targetIdx = currentProducts.findIndex((p) => p.id === targetId);
    if (sourceIdx === -1 || targetIdx === -1) return;
    const next = [...currentProducts];
    const [moved] = next.splice(sourceIdx, 1);
    next.splice(targetIdx, 0, moved);
    commitProducts(next);
    markPendingCloudSync();
  };

  const handleImportBackup = (data: {
    categories: Category[];
    products: Product[];
    settings: StoreSettings;
  }) => {
    const prevProdIds = productsRef.current.map((p) => p.id);
    const prevCatIds = categoriesRef.current.map((c) => c.id);
    const nextProdIdSet = new Set(data.products.map((p) => p.id));
    const nextCatIdSet = new Set(data.categories.map((c) => c.id));
    const deletedProdIds = prevProdIds.filter((id) => !nextProdIdSet.has(id));
    const deletedCatIds = prevCatIds.filter((id) => !nextCatIdSet.has(id));

    commitCategories(data.categories);
    commitProducts(data.products);
    settingsRef.current = data.settings;
    setSettings(data.settings);
    saveSettings(data.settings);
    updateDeltaSyncState((prev) => {
      let nextDeletes = recordPendingDeletes(prev.pendingDeletes, 'products', deletedProdIds);
      nextDeletes = recordPendingDeletes(nextDeletes, 'categories', deletedCatIds);
      nextDeletes = removePendingDeletes(nextDeletes, 'products', data.products.map((p) => p.id));
      nextDeletes = removePendingDeletes(nextDeletes, 'categories', data.categories.map((c) => c.id));
      return { ...prev, pendingDeletes: nextDeletes };
    });
    auditAdminAction({
      action: 'catalog_backup_imported',
      severity: 'warning',
      details: `استيراد نسخة احتياطية JSON (${data.products.length} منتج، ${data.categories.length} قسم).`,
    });
    markPendingCloudSync();
  };

  const handleRestoreServerBackup = async (snapshot: {
    categories: Category[];
    products: Product[];
    flyers: OfferFlyer[];
    settings: StoreSettings;
  }) => {
    const currentCategories = categoriesRef.current;
    const currentFlyers = flyersRef.current;
    const currentSettings = settingsRef.current;
    const prevProdIds = productsRef.current.map((p) => p.id);
    const prevFlyerIds = currentFlyers.map((f) => f.id);
    const nextCats = snapshot.categories.length > 0 ? snapshot.categories : currentCategories;
    const nextProds = snapshot.products;
    const nextFlyers = snapshot.flyers.length > 0 ? snapshot.flyers : currentFlyers;
    const nextSettings = { ...currentSettings, ...snapshot.settings };

    const nextProdIdSet = new Set(nextProds.map((p) => p.id));
    const nextFlyerIdSet = new Set(nextFlyers.map((f) => f.id));

    commitCategories(nextCats);
    commitProducts(nextProds);
    commitFlyers(nextFlyers);
    settingsRef.current = nextSettings;
    setSettings(nextSettings);
    saveSettings(nextSettings);
    updateDeltaSyncState((prev) => {
      let nextDeletes = recordPendingDeletes(
        prev.pendingDeletes,
        'products',
        prevProdIds.filter((id) => !nextProdIdSet.has(id))
      );
      nextDeletes = recordPendingDeletes(
        nextDeletes,
        'flyers',
        prevFlyerIds.filter((id) => !nextFlyerIdSet.has(id))
      );
      nextDeletes = removePendingDeletes(nextDeletes, 'products', nextProds.map((p) => p.id));
      nextDeletes = removePendingDeletes(nextDeletes, 'flyers', nextFlyers.map((f) => f.id));
      return { ...prev, pendingDeletes: nextDeletes };
    });
    markPendingCloudSync();
  };

  const handleResetDemoData = () => {
    const currentCategories = categoriesRef.current;
    const prevProdIds = productsRef.current.map((p) => p.id);
    const prevFlyerIds = flyersRef.current.map((f) => f.id);
    const nextCategories = currentCategories.length > 0 ? [...currentCategories] : [...DEFAULT_CATEGORIES];
    for (const def of DEFAULT_CATEGORIES) {
      if (!nextCategories.some((c) => c.id === def.id || c.name.trim() === def.name.trim())) {
        if (def.id === 'cat-special') {
          nextCategories.unshift(def);
        } else {
          nextCategories.push(def);
        }
      }
    }
    const nextProdIdSet = new Set(INITIAL_PRODUCTS.map((p) => p.id));
    const nextFlyerIdSet = new Set(OFFER_FLYERS.map((f) => f.id));
    commitCategories(nextCategories);
    commitProducts(INITIAL_PRODUCTS);
    commitFlyers(OFFER_FLYERS);
    updateDeltaSyncState((prev) => {
      let nextDeletes = recordPendingDeletes(
        prev.pendingDeletes,
        'products',
        prevProdIds.filter((id) => !nextProdIdSet.has(id))
      );
      nextDeletes = recordPendingDeletes(
        nextDeletes,
        'flyers',
        prevFlyerIds.filter((id) => !nextFlyerIdSet.has(id))
      );
      nextDeletes = removePendingDeletes(nextDeletes, 'products', INITIAL_PRODUCTS.map((p) => p.id));
      nextDeletes = removePendingDeletes(nextDeletes, 'flyers', OFFER_FLYERS.map((f) => f.id));
      return { ...prev, pendingDeletes: nextDeletes };
    });
    markPendingCloudSync();
    notify('تم تطبيق العروض محلياً — اضغط «مزامنة الآن» لإرسال التغييرات فقط إلى السحابة.');
  };

  const handleSyncAllToCloud = useCallback(async () => {
    if (!isCloudAdmin) {
      notify('يرجى ربط حساب Google للمالك أولاً.', 'error');
      return;
    }
    const plan = computeDeltaPlan({
      baseline: deltaSyncStateRef.current.baseline,
      settings: settingsRef.current,
      categories: categoriesRef.current,
      products: productsRef.current,
      flyers: flyersRef.current,
      pendingDeletes: deltaSyncStateRef.current.pendingDeletes,
    });

    if (plan.counts.totalWrites === 0) {
      updateDeltaSyncState((prev) => ({
        ...prev,
        failedKeys: [],
        lastError: null,
        lastSyncStats: {
          added: 0,
          updated: 0,
          sortOnly: 0,
          deleted: 0,
          skipped: plan.counts.skipped,
          actualWrites: 0,
          failedCount: 0,
          syncedAt: new Date().toISOString(),
        },
      }));
      clearPendingCloudSync();
      notify('لا توجد تغييرات جديدة للمزامنة — جميع البيانات مطابقة للسحابة (0 عملية كتابة).');
      return;
    }

    setIsSyncingCloud(true);
    setCloudSyncError(null);
    inFlightSettingsWritesRef.current += 1;
    inFlightCategoryWritesRef.current += 1;
    inFlightProductWritesRef.current += 1;
    inFlightFlyerWritesRef.current += 1;
    deferredCloudSettingsRef.current = null;
    deferredCloudCategoriesRef.current = null;
    deferredCloudProductsRef.current = null;
    deferredCloudFlyersRef.current = null;

    try {
      // Phase 0: Upload any new/changed Base64 images to Firebase Storage first (keeps original if Storage isn't active yet)
      const prep = await prepareSyncOpsWithStorageUploads(plan.ops);
      if (prep.storageUnavailableMessage) {
        setStorageNotice(prep.storageUnavailableMessage);
      } else {
        setStorageNotice(null);
      }
      if (prep.failedUploadKeys.size > 0) {
        notify(
          `تعذر رفع ${prep.failedUploadKeys.size} صورة إلى Storage — ستبقى الصور الأصلية محفوظة محلياً بدون فقدان.`,
          'error'
        );
      }

      const opByKey = new Map(prep.ops.map((o) => [o.key, o]));
      const preparedPlan = {
        ...plan,
        ops: prep.ops,
        phases: {
          headers: plan.phases.headers.map((o) => opByKey.get(o.key) ?? o),
          flyers: plan.phases.flyers.map((o) => opByKey.get(o.key) ?? o),
          products: plan.phases.products.map((o) => opByKey.get(o.key) ?? o),
          productDeletes: plan.phases.productDeletes,
          flyerDeletes: plan.phases.flyerDeletes,
          categoryDeletes: plan.phases.categoryDeletes,
        },
      };

      const result = await executeDeltaSyncPlan(preparedPlan, {
        onBatchSucceeded: (succeededOps) => {
          // Update local product/flyer URLs strictly AFTER Firestore commit succeeds
          const prodUrlUpdates = new Map<string, string>();
          const flyerUrlUpdates = new Map<string, string>();
          for (const op of succeededOps) {
            if (
              (op.type === 'prod_create' || (op.type === 'prod_update' && !op.skipImageField)) &&
              !op.product.imageUrl.startsWith('data:')
            ) {
              prodUrlUpdates.set(op.id, op.product.imageUrl);
            } else if (
              (op.type === 'flyer_create' || (op.type === 'flyer_update' && !op.skipImageField)) &&
              !op.flyer.imageUrl.startsWith('data:')
            ) {
              flyerUrlUpdates.set(op.id, op.flyer.imageUrl);
            }
          }
          if (prodUrlUpdates.size > 0) {
            const nextProds = productsRef.current.map((p) => {
              const nextUrl = prodUrlUpdates.get(p.id);
              return nextUrl && nextUrl !== p.imageUrl ? { ...p, imageUrl: nextUrl } : p;
            });
            commitProducts(nextProds);
          }
          if (flyerUrlUpdates.size > 0) {
            const nextFlyers = flyersRef.current.map((f) => {
              const nextUrl = flyerUrlUpdates.get(f.id);
              return nextUrl && nextUrl !== f.imageUrl ? { ...f, imageUrl: nextUrl } : f;
            });
            commitFlyers(nextFlyers);
          }
          updateDeltaSyncState((prev) => applySucceededOpsToState(prev, succeededOps));
        },
      });

      // Phase Final: Delete replaced/removed Storage objects STRICTLY AFTER Firestore commit succeeded
      if (result.succeededOps.length > 0) {
        void cleanupReplacedStorageImages(
          result.succeededOps,
          productsRef.current,
          flyersRef.current
        );
        void getActiveMigrationBackups().then((list) => setMigrationBackupCount(list.length));
      }

      const failedKeys = result.failedOps.map((op) => op.key);
      const nextStats = {
        added: plan.counts.added,
        updated: plan.counts.updated,
        sortOnly: plan.counts.sortOnly,
        deleted: plan.counts.deleted,
        skipped: plan.counts.skipped,
        actualWrites: result.actualWrites,
        failedCount: result.failedOps.length,
        syncedAt: new Date().toISOString(),
      };

      updateDeltaSyncState((prev) => ({
        ...prev,
        failedKeys,
        lastError: result.errorMessage ?? null,
        lastSyncStats: nextStats,
      }));

      if (result.failedOps.length === 0) {
        cloudCategoryIdsRef.current = new Set(categoriesRef.current.map((c) => c.id));
        cloudProductIdsRef.current = new Set(productsRef.current.map((p) => p.id));
        cloudFlyerIdsRef.current = new Set(flyersRef.current.map((f) => f.id));
        clearPendingCloudSync();
        const storagePart =
          prep.uploadedCount > 0 || prep.reusedCount > 0
            ? ` • Storage: رفع ${prep.uploadedCount} / معاد استخدام ${prep.reusedCount}`
            : '';
        notify(
          `تمت المزامنة بنجاح: ${result.actualWrites} عملية كتابة فعلية (إضافة ${plan.counts.added} • تعديل ${plan.counts.updated + plan.counts.sortOnly} • حذف ${plan.counts.deleted} • متجاهَل ${plan.counts.skipped})${storagePart}.`
        );
      } else {
        const msg =
          result.errorMessage ||
          `فشلت مزامنة ${result.failedOps.length} عناصر — تم الاحتفاظ بها محلياً.`;
        setCloudSyncError(msg);
        markPendingCloudSync();
        notify(
          result.actualWrites > 0
            ? `تم إرسال ${result.actualWrites} عملية وبقي ${result.failedOps.length} عنصر معلّق. ${msg}`
            : msg,
          'error'
        );
        auditAdminAction({
          action: 'cloud_sync_error',
          severity: 'warning',
          details: `فشل ${result.failedOps.length} عناصر في المزامنة: ${msg}`.slice(0, 220),
        });
      }
    } finally {
      inFlightSettingsWritesRef.current = Math.max(0, inFlightSettingsWritesRef.current - 1);
      inFlightCategoryWritesRef.current = Math.max(0, inFlightCategoryWritesRef.current - 1);
      inFlightProductWritesRef.current = Math.max(0, inFlightProductWritesRef.current - 1);
      inFlightFlyerWritesRef.current = Math.max(0, inFlightFlyerWritesRef.current - 1);
      const settleUntil = Date.now() + 1800;
      localSettingsLockUntilRef.current = settleUntil;
      localCategoryLockUntilRef.current = settleUntil;
      localProductLockUntilRef.current = settleUntil;
      localFlyerLockUntilRef.current = settleUntil;
      if (deferredCloudSettingsRef.current) scheduleDeferredFlush('settings', 1860);
      if (deferredCloudCategoriesRef.current) scheduleDeferredFlush('categories', 1860);
      if (deferredCloudProductsRef.current) scheduleDeferredFlush('products', 1860);
      if (deferredCloudFlyersRef.current) scheduleDeferredFlush('flyers', 1860);
      setIsSyncingCloud(false);
    }
  }, [
    isCloudAdmin,
    notify,
    clearPendingCloudSync,
    markPendingCloudSync,
    auditAdminAction,
    scheduleDeferredFlush,
    updateDeltaSyncState,
    commitProducts,
    commitFlyers,
  ]);

  const handleMigrateImagesToStorage = useCallback(async () => {
    if (!isCloudAdmin) {
      notify('يرجى ربط حساب Google للمالك أولاً لنقل الصور إلى Firebase Storage.', 'error');
      return;
    }
    if (isMigratingImages || isSyncingCloud) return;
    setIsMigratingImages(true);
    setStorageNotice(null);
    inFlightProductWritesRef.current += 1;
    inFlightFlyerWritesRef.current += 1;
    try {
      const result = await migrateBase64ImagesGradually({
        products: productsRef.current,
        flyers: flyersRef.current,
        batchSize: 3,
        onItemMigrated: ({ kind, id, newUrl }) => {
          if (kind === 'products') {
            const nextProds = productsRef.current.map((p) =>
              p.id === id ? { ...p, imageUrl: newUrl } : p
            );
            commitProducts(nextProds);
            updateDeltaSyncState((prev) => ({
              ...prev,
              baseline: buildBaselineFromProducts(
                prev.baseline,
                nextProds,
                nextProds.map((p, i) => prev.baseline.products[p.id]?.sortOrder ?? i)
              ),
            }));
          } else {
            const nextFlyers = flyersRef.current.map((f) =>
              f.id === id ? { ...f, imageUrl: newUrl } : f
            );
            commitFlyers(nextFlyers);
            updateDeltaSyncState((prev) => ({
              ...prev,
              baseline: buildBaselineFromFlyers(
                prev.baseline,
                nextFlyers,
                nextFlyers.map((f, i) => prev.baseline.flyers[f.id]?.sortOrder ?? i)
              ),
            }));
          }
        },
      });
      const backups = await getActiveMigrationBackups();
      setMigrationBackupCount(backups.length);
      if (result.stoppedReason) {
        setStorageNotice(result.stoppedReason);
        notify(
          result.migrated > 0
            ? `تم نقل ${result.migrated} صورة بأمان وتوقفت البقية (${result.remaining}): ${result.stoppedReason}`
            : result.stoppedReason,
          'error'
        );
      } else if (result.migrated === 0) {
        notify('لا توجد صور Base64 تحتاج إلى نقل — جميع الصور مفصولة بالفعل.');
      } else {
        notify(
          `تم نقل ${result.migrated} صورة إلى Firebase Storage بنجاح (تبقّى ${result.remaining} للنقل التدريجي).`
        );
      }
    } finally {
      inFlightProductWritesRef.current = Math.max(0, inFlightProductWritesRef.current - 1);
      inFlightFlyerWritesRef.current = Math.max(0, inFlightFlyerWritesRef.current - 1);
      setIsMigratingImages(false);
    }
  }, [isCloudAdmin, isMigratingImages, isSyncingCloud, notify, commitProducts, commitFlyers, updateDeltaSyncState]);

  const handleRollbackMigratedImages = useCallback(async () => {
    const backups = await getActiveMigrationBackups();
    if (backups.length === 0) {
      notify('لا توجد نسخ احتياطية للرجوع عنها حالياً.');
      return;
    }
    let restoredProds = 0;
    let restoredFlyers = 0;
    const prodBackups = new Map(
      backups.filter((b) => b.kind === 'products').map((b) => [b.itemId, b])
    );
    const flyerBackups = new Map(
      backups.filter((b) => b.kind === 'flyers').map((b) => [b.itemId, b])
    );

    if (prodBackups.size > 0) {
      const nextProds = productsRef.current.map((p) => {
        const b = prodBackups.get(p.id);
        if (b && p.imageUrl === b.migratedUrl) {
          restoredProds += 1;
          return { ...p, imageUrl: b.originalImageUrl };
        }
        return p;
      });
      if (restoredProds > 0) commitProducts(nextProds);
    }
    if (flyerBackups.size > 0) {
      const nextFlyers = flyersRef.current.map((f) => {
        const b = flyerBackups.get(f.id);
        if (b && f.imageUrl === b.migratedUrl) {
          restoredFlyers += 1;
          return { ...f, imageUrl: b.originalImageUrl };
        }
        return f;
      });
      if (restoredFlyers > 0) commitFlyers(nextFlyers);
    }
    for (const b of backups) {
      await markMigrationBackupRolledBack(b);
    }
    setMigrationBackupCount(0);
    if (restoredProds + restoredFlyers > 0) {
      markPendingCloudSync();
      notify(
        `تم التراجع محلياً واستعادة ${restoredProds + restoredFlyers} صورة أصلية دون أي فقدان. اضغط «مزامنة الآن» فقط إذا أردت إرسالها للسحابة.`
      );
    } else {
      notify('تم تحديث سجل النسخ الاحتياطية (لم تكن هناك صور مطابقة للرجوع عنها).');
    }
  }, [notify, commitProducts, commitFlyers, markPendingCloudSync]);

  const handleApplyReviewedSellingMethods = async () => {
    const currentProducts = productsRef.current;
    let changedCount = 0;
    const nextProducts = currentProducts.map((product) => {
      if (isValidSellingMethod(product.sellingMethod)) return product;
      const reviewed = REVIEWED_PRODUCT_SELLING_METHODS[product.id];
      if (!reviewed) return product;
      changedCount += 1;
      return { ...product, sellingMethod: reviewed };
    });

    if (changedCount === 0) {
      notify('جميع المنتجات المعتمدة تحتوي بالفعل على طريقة بيع محددة.');
      return;
    }

    commitProducts(nextProducts);
    markPendingCloudSync();
    notify(`تم تحديث ${changedCount} منتج محلياً — اضغط «مزامنة الآن» لإرسال التغييرات إلى السحابة.`);
  };

  const handleConnectOwnerGoogle = async () => {
    setCloudAuthError(null);
    setIsConnectingCloud(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      if (!result.user.emailVerified || result.user.email?.toLowerCase() !== OWNER_EMAIL) {
        await signOut(auth);
        const msg = 'هذا الحساب غير مصرح له بإدارة المتجر. يرجى اختيار حساب المالك المسجّل.';
        setCloudAuthError(msg);
        notify(msg, 'error');
        return;
      }
      setFirebaseUser(result.user);
      setAuthReady(true);
      notify(
        'تم ربط حساب Google للمالك بنجاح! لن يتم إرسال أي كتابة تلقائياً — اضغط «مزامنة الآن» عندما تكون جاهزاً.'
      );
    } catch (err) {
      const code = (err as { code?: string })?.code;
      let msg = 'تعذّر الاتصال بحساب Google. يرجى المحاولة مرة أخرى.';
      if (code === 'auth/popup-blocked') {
        msg = 'المتصفح منع نافذة تسجيل الدخول. يرجى السماح بالنوافذ المنبثقة أو فتح الرابط في تبويب جديد.';
      } else if (code === 'auth/popup-closed-by-user') {
        msg = 'تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.';
      } else if (code === 'auth/unauthorized-domain') {
        msg = 'هذا النطاق غير مضاف في إعدادات Google Sign-In. يرجى فتح الرابط الرئيسي للتطبيق.';
      } else if (code === 'auth/operation-not-supported-in-this-environment') {
        msg = 'يرجى فتح الموقع في متصفح خارجي (Chrome أو Safari) لإتمام ربط حساب Google.';
      } else if (code === 'auth/network-request-failed') {
        msg = 'تعذّر الاتصال بالإنترنت. تحقق من الشبكة وحاول مرة أخرى.';
      }
      setCloudAuthError(msg);
      notify(msg, 'error');
    } finally {
      setIsConnectingCloud(false);
    }
  };

  const handleAuthenticated = () => {
    setIsSessionUnlocked(true);
    notify('تم التحقق من الجلسة بنجاح — مرحباً بك في لوحة تحكم الإدارة.');
  };

  const handleMoveFlyer = (flyerId: string, direction: 'prev' | 'next') => {
    const currentFlyers = flyersRef.current;
    const idx = currentFlyers.findIndex((f) => f.id === flyerId);
    if (idx === -1) return;
    const targetIdx = direction === 'prev' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= currentFlyers.length) return;
    const next = [...currentFlyers];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    commitFlyers(next);
    markPendingCloudSync();
  };

  const handleReorderFlyer = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const currentFlyers = flyersRef.current;
    const sourceIdx = currentFlyers.findIndex((f) => f.id === sourceId);
    const targetIdx = currentFlyers.findIndex((f) => f.id === targetId);
    if (sourceIdx === -1 || targetIdx === -1) return;
    const next = [...currentFlyers];
    const [moved] = next.splice(sourceIdx, 1);
    next.splice(targetIdx, 0, moved);
    commitFlyers(next);
    markPendingCloudSync();
  };

  const handleSaveFlyer = (updated: OfferFlyer) => {
    const currentFlyers = flyersRef.current;
    const next = currentFlyers.map((f) => (f.id === updated.id ? updated : f));
    commitFlyers(next);
    setEditingFlyerIndex(null);
    updateDeltaSyncState((prev) => {
      const nextDeletes = removePendingDeletes(prev.pendingDeletes, 'flyers', [updated.id]);
      return nextDeletes === prev.pendingDeletes ? prev : { ...prev, pendingDeletes: nextDeletes };
    });
    auditAdminAction({
      action: 'flyer_updated',
      targetId: updated.id,
      details: `تحديث صفحة المجلة «${updated.title}».`,
    });
    markPendingCloudSync();
    if (updated.imageUrl.length > 300000) {
      notify('تم الحفظ محلياً فقط لأن حجم الصورة كبير جداً للسحابة.', 'error');
      return;
    }
    notify('تم تحديث صفحة المجلة محلياً — اضغط «مزامنة الآن» لإرسال التغيير.');
  };

  const handleLogout = () => {
    void logoutServerAdminAPI();
    setIsSessionUnlocked(false);
    setSecurityAlertCount(0);
    void signOut(auth);
    setQuickEditProduct(null);
    setIsReorderMode(false);
    setIsFlyerReorderMode(false);
    setEditingFlyerIndex(null);
    setActiveView('storefront');
    notify('تم تسجيل الخروج وإبطال جلسة الإدارة بأمان.');
  };

  const handleToggleStoreClosed = () => {
    const currentSettings = settingsRef.current;
    const nextClosed = !currentSettings.isStoreClosed;
    const currentClosedMessage =
      currentSettings.closedMessage?.trim() || 'الرجاء الانتظار لحين وضع العروض';
    auditAdminAction({
      action: 'store_lock_toggled',
      severity: 'warning',
      details: nextClosed ? 'تفعيل القفل الكامل للموقع أمام الزوار' : 'فتح الموقع للزبائن',
    });
    commitSettings(
      {
        ...currentSettings,
        isStoreClosed: nextClosed,
        closedMessage: currentClosedMessage,
      },
      nextClosed
        ? 'تم قفل الموقع محلياً — اضغط «مزامنة الآن» لتطبيق القفل على صفحة الزبائن.'
        : isOfferCountdownEnded
          ? previewLimitedHasAnyActive
            ? `تم فتح القفل اليدوي محلياً (عداد العرض منتهٍ) — يتبقى للزبائن ${previewLimitedLongLabel}. اضغط «مزامنة الآن» لإرسال التغيير.`
            : 'تم فتح القفل اليدوي محلياً (عداد العرض منتهٍ). اضغط «مزامنة الآن» لإرسال التغيير.'
          : 'تم تشغيل الموقع محلياً — اضغط «مزامنة الآن» لإظهار جميع العروض للزبائن.'
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F0F5FB] text-[#1E0303]">
      <Navbar
        storeName={settings.storeName}
        activeView={activeView}
        storeTab={effectiveStoreTab}
        hideStoreLinks={isClosedScreenForCustomer}
        hideMagazineLink={isFlyersHiddenForCustomer}
        showAdminButton={isAdminUnlocked}
        isClosedLimitedMode={isClosedLimitedModeForCustomer}
        limitedModeLabel={limitedScopeLabel}
        onSelectStoreTab={(tab) => handleSelectStoreTab(tab)}
        onNavigateStore={() => {
          setActiveView('storefront');
          setStoreTab(
            isClosedLimitedModeForCustomer ||
              isFlyersHiddenForCustomer ||
              (isAdminUnlocked && isStoreClosed)
              ? 'products'
              : 'magazine'
          );
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenAdmin={() => {
          setActiveView('admin');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        onOpenQr={() => setIsQrModalOpen(true)}
        onScrollToSection={handleScrollToSection}
      />

      {activeView === 'admin' ? (
        isAdminUnlocked ? (
          <div className="flex-1 bg-[#F0F5FB]">
            <AdminDashboard
              products={products}
              categories={categories}
              settings={settings}
              onSaveProduct={handleSaveProduct}
              onDeleteProduct={handleDeleteProduct}
              onToggleProductActive={handleToggleProductActive}
              onDeleteExpiredProducts={handleDeleteExpiredProducts}
              onSaveCategory={handleSaveCategory}
              onToggleCategoryHidden={handleToggleCategoryHidden}
              onDeleteCategory={handleDeleteCategory}
              onMoveCategory={handleMoveCategory}
              onReorderCategory={handleReorderCategory}
              onMoveProduct={handleMoveProductRelative}
              onReorderProduct={handleReorderProduct}
              onSaveSettings={(nextSettings, successMessage) => {
                const currentSettings = settingsRef.current;
                auditAdminAction({
                  action: 'settings_updated',
                  severity: nextSettings.isStoreClosed !== currentSettings.isStoreClosed ? 'warning' : 'info',
                  details:
                    nextSettings.isStoreClosed !== currentSettings.isStoreClosed
                      ? nextSettings.isStoreClosed
                        ? 'تفعيل قفل الموقع'
                        : 'إلغاء قفل الموقع'
                      : 'تحديث إعدادات المتجر أو توقيت العرض',
                });
                commitSettings(nextSettings, successMessage);
              }}
              savedCountLabels={savedCountLabels}
              onSaveCountLabel={handleSaveCountLabel}
              onRemoveSavedCountLabel={handleRemoveSavedCountLabel}
              onImportBackup={handleImportBackup}
              onResetDemoData={handleResetDemoData}
              onSyncAllToCloud={handleSyncAllToCloud}
              onApplyReviewedSellingMethods={handleApplyReviewedSellingMethods}
              isSyncingCloud={isSyncingCloud}
              isCloudAdmin={isCloudAdmin}
              cloudAdminEmail={firebaseUser?.email ?? null}
              cloudAuthError={cloudAuthError}
              cloudSyncError={cloudSyncError}
              isConnectingCloud={isConnectingCloud}
              onConnectOwnerGoogle={handleConnectOwnerGoogle}
              pendingCloudSync={hasPendingCloudSync || deltaPlan.counts.totalWrites > 0}
              deltaCounts={deltaPlan.counts}
              failedSyncCount={deltaSyncState.failedKeys.length}
              lastSyncStats={deltaSyncState.lastSyncStats}
              baselineReady={baselineReady}
              base64ImageCount={base64ImageStats.totalCount}
              base64ImageKB={Math.round(base64ImageStats.estimatedBytes / 1024)}
              migrationBackupCount={migrationBackupCount}
              isMigratingImages={isMigratingImages}
              storageNotice={storageNotice}
              onMigrateImagesToStorage={handleMigrateImagesToStorage}
              onRollbackMigratedImages={handleRollbackMigratedImages}
              hasOutdatedCloudCatalog={hasOutdatedCloudCatalog}
              isOfferCountdownEnded={isOfferCountdownEnded}
              requestedTab={requestedAdminTab}
              flyers={flyers}
              onToggleFlyersHidden={handleToggleFlyersHidden}
              onDeleteFlyers={handleDeleteAllFlyers}
              onDeleteAllProducts={handleDeleteAllProducts}
              onRestoreDefaultProducts={handleRestoreDefaultProducts}
              onOpenStorefrontForEdit={() => {
                setActiveView('storefront');
                setStoreTab('products');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onRestoreServerBackup={handleRestoreServerBackup}
              securityAlertCount={securityAlertCount}
              onSecurityAlertsChanged={setSecurityAlertCount}
              onLogout={handleLogout}
              onNotify={notify}
            />
          </div>
        ) : (
          <AdminAuthGate
            storeName={settings.storeName}
            onAuthenticated={handleAuthenticated}
            onBackToStore={() => setActiveView('storefront')}
          />
        )
      ) : !settingsSynced && !isAdminUnlocked ? (
        <main className="flex flex-1 items-center justify-center bg-[#FAF6F2] px-4 py-24">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="h-9 w-9 animate-spin rounded-full border-3 border-[#E6DDD5] border-t-[#B80000]" />
            <p className="text-sm font-semibold text-[#523E3A]">جارٍ التحقق من حالة العروض...</p>
          </div>
        </main>
      ) : (
        <main className="relative flex-1">
          {/* Transparent background golden emblem watermark across the storefront */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-0 flex items-center justify-center overflow-hidden pt-16 print-hide"
          >
            <img
              src="/assets/emran_bg_watermark.png"
              alt=""
              decoding="async"
              className="w-[240px] sm:w-[320px] lg:w-[380px] h-auto object-contain opacity-[0.14] select-none"
            />
          </div>

          {/* Owner-only Banner when store is manually locked or auto-closed by countdown */}
          {isAdminUnlocked && isStoreEffectivelyClosed && (
            <div className="relative z-10 border-b border-[#B80000]/35 bg-[#FDF0F0]">
              <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
                <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-[#7A0404]">
                  <Lock className="h-4 w-4 shrink-0 text-[#B80000]" />
                  <span>
                    {isStoreClosed
                      ? `الموقع مقفل حالياً أمام الآخرين — صفحة الزبائن مفتوحة لك وحدك بجميع العروض والأقسام لتعديل اللازم قبل إعادة فتحه (رسالة القفل للآخرين: «${closedMessage}»).`
                      : previewLimitedHasAnyActive
                        ? `انتهى وقت عداد العرض — يتبقى للزبائن حالياً ${previewLimitedLongLabel} فقط، وباقي الأقسام والمجلة مخفية عنهم. أنت تشاهد كامل العروض كمدير.`
                        : 'انتهى وقت عداد العرض ولا توجد أصناف نشطة حالياً في العروض الخاصة أو الخضار والفواكه — يظهر للزبائن حالياً إشعار انتهاء العروض بالكامل. أنت تشاهد كامل العروض كمدير.'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isOfferCountdownEnded && !isStoreClosed && (
                    <button
                      type="button"
                      onClick={() => {
                        setRequestedAdminTab({ tab: 'settings', nonce: Date.now() });
                        setActiveView('admin');
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#B80000] px-4 py-2 text-xs font-bold text-white hover:bg-[#7A0404] cursor-pointer whitespace-nowrap"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      <span>تعديل وقت العرض لفتحه</span>
                    </button>
                  )}
                  {isStoreClosed && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveView('admin');
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#B80000]/30 bg-white px-3.5 py-2 text-xs font-bold text-[#7A0404] hover:bg-[#FDE047]/30 cursor-pointer whitespace-nowrap"
                      >
                        <span>العودة للوحة الإدارة</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleToggleStoreClosed}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#4D8B1E] px-4 py-2 text-xs font-bold text-white hover:bg-[#3A6B15] cursor-pointer whitespace-nowrap"
                      >
                        <Unlock className="h-3.5 w-3.5" />
                        <span>{isOfferCountdownEnded ? 'فتح القفل اليدوي' : 'تشغيل الموقع وإظهار العروض'}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Hero Campaign Section — EMRAN BIG SALE winter snow theme matching the magazine flyers */}
          <section className="emran-hero-gradient relative z-10 overflow-hidden text-white">
            <img
              src={HERO_IMAGE}
              alt={`عرض منتجات متجر ${settings.storeName}`}
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover opacity-18 mix-blend-luminosity"
            />
            <div className="absolute inset-0 bg-gradient-to-l from-[#7A0404]/82 via-[#9B0303]/55 to-[#1E0303]/78" />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
            >
              <img
                src="/assets/emran_bg_watermark.png"
                alt=""
                decoding="async"
                className="h-[82%] max-h-[380px] sm:max-h-[450px] w-auto object-contain opacity-[0.20] drop-shadow-[0_0_24px_rgba(253,224,71,0.16)] select-none"
              />
            </div>
            <div className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
            <SnowOverlay />

            <div className="relative mx-auto max-w-7xl px-4 pt-5 pb-16 sm:px-6 sm:pt-8 sm:pb-24 lg:px-8 lg:pt-10 lg:pb-28">
              <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between md:gap-8">
                <div className="flex-1 min-w-0">
                  {/* Top row on mobile keeps the logo big in the top-left corner opposite the badge & headline */}
                  <div className="flex items-start justify-between gap-2 sm:gap-5">
                    <div className="min-w-0 flex-1 max-w-2xl pt-2 sm:pt-1">
                      <div className="mb-3 flex flex-wrap items-center gap-2.5">
                        {isClosedScreenForCustomer ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FDE047]/45 bg-[#1E0303]/60 px-3 py-1 text-[11px] sm:text-xs font-bold text-[#FDE047] backdrop-blur-xs">
                            <Lock className="h-3.5 w-3.5" />
                            <span>
                              {isFullClosedForCustomer ? 'الموقع مقفل حالياً' : 'انتهت العروض الحالية'}
                            </span>
                          </span>
                        ) : isClosedLimitedModeForCustomer ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FDE047]/45 bg-[#1E0303]/60 px-3 py-1 text-[11px] sm:text-xs font-bold text-[#FDE047] backdrop-blur-xs">
                            <Lock className="h-3.5 w-3.5" />
                            <span>{limitedScopeLabel} فقط</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/12 px-3 py-1 text-[11px] sm:text-xs font-bold tracking-wider text-white backdrop-blur-xs">
                            <Snowflake className="h-3.5 w-3.5 text-[#FDE047]" />
                            <span dir="ltr">EMRAN BIG SALE · 19–20 / 12</span>
                          </span>
                        )}
                        <p className="text-xs sm:text-sm font-bold tracking-[0.12em] text-[#FDE047]">
                          {settings.storeSubtitle}
                        </p>
                      </div>
                      <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-extrabold leading-[1.2] tracking-tight text-white [text-wrap:balance] drop-shadow-[0_2px_10px_rgba(30,3,3,0.45)]">
                        {`أحدث عروض وأسعار ${settings.storeName} بين يديك`}
                      </h1>
                    </div>

                    {/* Mobile logo — larger, top-left corner, no white card box */}
                    <div
                      onClick={handleSecretAdminTap}
                      className="md:hidden relative shrink-0 -mt-2 -ml-1 flex items-center justify-center select-none"
                    >
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -inset-4 rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.96)_0%,rgba(255,255,255,0.88)_58%,rgba(255,255,255,0.32)_82%,transparent_100%)]"
                      />
                      <img
                        src="/assets/emran_hero_logo_nobg.png"
                        alt={`شعار ${settings.storeName}`}
                        decoding="async"
                        draggable={false}
                        className="relative w-[132px] sm:w-[162px] h-auto object-contain drop-shadow-[0_2px_6px_rgba(255,255,255,0.85)] select-none"
                      />
                    </div>
                  </div>

                  {isClosedScreenForCustomer ? (
                    <div className="mt-3.5 space-y-2.5">
                      <div className="inline-flex max-w-xl items-center gap-2 rounded-xl border border-[#FDE047]/45 bg-[#1E0303]/60 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-white backdrop-blur-xs shadow-sm">
                        {isFullClosedForCustomer ? (
                          <Lock className="h-4 w-4 shrink-0 text-[#FDE047]" />
                        ) : (
                          <Clock className="h-4 w-4 shrink-0 text-[#FDE047]" />
                        )}
                        <span>
                          {isFullClosedForCustomer
                            ? closedMessage
                            : 'انتهى وقت العرض العام ولا توجد أصناف متاحة حالياً — ترقّبوا العروض القادمة قريباً.'}
                        </span>
                      </div>
                      {!isFullClosedForCustomer && settings.showOfferCountdown !== false && (
                        <div>
                          <OfferCountdown
                            variant="hero"
                            startAt={settings.offerStartAt}
                            endAt={settings.offerEndAt}
                          />
                        </div>
                      )}
                    </div>
                  ) : isClosedLimitedModeForCustomer ? (
                    <div className="mt-3.5 space-y-2.5">
                      <div className="inline-flex max-w-xl items-center gap-2 rounded-xl border border-[#FDE047]/45 bg-[#1E0303]/60 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-white backdrop-blur-xs shadow-sm">
                        <Clock className="h-4 w-4 shrink-0 text-[#FDE047]" />
                        <span>
                          انتهى وقت العرض العام — يتوفر حالياً {limitedScopeLongLabel} فقط.
                        </span>
                      </div>
                      {settings.showOfferCountdown !== false && (
                        <div>
                          <OfferCountdown
                            variant="hero"
                            startAt={settings.offerStartAt}
                            endAt={settings.offerEndAt}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {offerWindowText && (
                        <div className="mt-3 inline-flex items-center gap-2 rounded-xl border border-[#FDE047]/45 bg-[#1E0303]/55 px-3.5 py-2 text-xs sm:text-sm font-bold text-white backdrop-blur-xs shadow-sm">
                          <Clock className="h-4 w-4 shrink-0 text-[#FDE047]" />
                          <span>وقت العرض: {offerWindowText}</span>
                        </div>
                      )}
                      {settings.showOfferCountdown !== false && (
                        <div className="mt-3.5">
                          <OfferCountdown
                            variant="hero"
                            startAt={settings.offerStartAt}
                            endAt={settings.offerEndAt}
                          />
                        </div>
                      )}
                    </>
                  )}

                  <p className="mt-4 text-sm sm:text-base leading-7 text-white/90 max-w-xl">
                    {isClosedScreenForCustomer
                      ? isFullClosedForCustomer
                        ? 'تم إغلاق جميع الأقسام والعروض مؤقتاً من قِبل الإدارة بانتظار تحديث العروض الجديدة.'
                        : 'نشكر ثقتكم بمتجرنا، وسنعود لكم قريباً بأحدث العروض والتخفيضات الطازجة.'
                      : isClosedLimitedModeForCustomer
                        ? `يمكنكم الآن تصفّح أصناف ${limitedScopeLongLabel} بانتظار إطلاق نشرة العروض القادمة.`
                        : 'تصفّح جميع المنتجات الطازجة والمواد التموينية والعروض الخاصة مباشرة من كاميرا هاتفك دون الحاجة لتحميل أي تطبيق أو إنشاء حساب.'}
                  </p>

                  <div className="mt-7 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
                    {!isClosedScreenForCustomer &&
                      !isClosedLimitedModeForCustomer &&
                      !isFlyersHiddenForCustomer && (
                      <button
                        type="button"
                        onClick={() => handleSelectStoreTab('magazine')}
                        className="inline-flex min-w-0 items-center justify-center gap-1.5 sm:gap-2 rounded-xl bg-white px-3 sm:px-6 py-3 text-xs sm:text-sm font-extrabold text-[#8F0303] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#FEF3C7] cursor-pointer"
                      >
                        <Images className="h-4 w-4 shrink-0 text-[#B80000]" />
                        <span className="truncate">
                          <span className="sm:hidden">مجلة العروض</span>
                          <span className="hidden sm:inline">مجلة عروض عمران مول</span>{' '}
                          <span className="tabular-nums">({flyers.length})</span>
                        </span>
                      </button>
                    )}
                    {!isClosedScreenForCustomer && (
                      <button
                        type="button"
                        onClick={() =>
                          isClosedLimitedModeForCustomer
                            ? handleScrollToSection('catalog')
                            : handleSelectStoreTab('products')
                        }
                        className={`relative overflow-hidden inline-flex min-w-0 items-center justify-center gap-1.5 sm:gap-2 rounded-xl px-3 sm:px-5 py-3 text-xs sm:text-sm transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
                          isClosedLimitedModeForCustomer
                            ? 'col-span-2 sm:col-span-1 bg-white font-extrabold text-[#8F0303] shadow-sm hover:bg-[#FEF3C7]'
                            : `${FROST_BUTTON_SURFACE_CLASS} font-extrabold`
                        }`}
                      >
                        {!isClosedLimitedModeForCustomer && <IceRefractionOverlay />}
                        <LayoutGrid
                          className={`relative h-4 w-4 shrink-0 ${
                            isClosedLimitedModeForCustomer ? 'text-[#B80000]' : 'text-[#0369A1]'
                          }`}
                        />
                        <span className="relative truncate drop-shadow-[0_1px_0_rgba(255,255,255,0.85)]">
                          {isClosedLimitedModeForCustomer
                            ? limitedScopeLabel
                            : 'تصفح جميع المنتجات'}{' '}
                          <span className="tabular-nums">({visibleProducts.length})</span>
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsQrModalOpen(true)}
                      className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 rounded-xl border border-white/30 bg-[#1E0303]/25 px-5 py-2.5 sm:py-3 text-xs sm:text-sm font-semibold text-white backdrop-blur-xs transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/15 cursor-pointer whitespace-nowrap"
                    >
                      <QrCode className="h-4 w-4 shrink-0 text-[#FDE047]" />
                      <span>رمز QR للمتجر</span>
                    </button>
                  </div>
                </div>

                {/* Desktop / tablet logo — larger, anchored top-left, blended seamlessly with no boxy card */}
                <div
                  onClick={handleSecretAdminTap}
                  className="hidden md:flex shrink-0 self-start -mt-4 lg:-mt-6 -ml-2 items-center justify-center relative select-none"
                >
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-10 rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.97)_0%,rgba(255,255,255,0.90)_56%,rgba(255,255,255,0.34)_80%,transparent_100%)]"
                  />
                  <img
                    src="/assets/emran_hero_logo_nobg.png"
                    alt={`شعار ${settings.storeName}`}
                    decoding="async"
                    draggable={false}
                    className="relative w-[250px] lg:w-[320px] xl:w-[350px] h-auto object-contain drop-shadow-[0_2px_10px_rgba(255,255,255,0.9)] transition-transform duration-300 hover:scale-[1.03] select-none"
                  />
                </div>
              </div>
            </div>

            {/* Layered snowy drift divider transitioning into the frosty ice-blue catalog */}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 leading-none" aria-hidden="true">
              <svg
                viewBox="0 0 1440 72"
                preserveAspectRatio="none"
                className="block h-10 w-full sm:h-14"
              >
                <path
                  d="M0,36 C180,68 360,8 560,34 C760,60 980,6 1180,32 C1310,48 1390,26 1440,20 L1440,72 L0,72 Z"
                  fill="rgba(255,255,255,0.28)"
                />
                <path
                  d="M0,48 C220,16 440,68 680,44 C920,20 1180,64 1440,36 L1440,72 L0,72 Z"
                  fill="#F0F5FB"
                />
              </svg>
            </div>
          </section>

          {isClosedScreenForCustomer ? (
            <section
              id="closed-store-notice"
              className="relative z-10 mx-auto max-w-4xl px-4 py-12 sm:px-6 sm:py-16 lg:px-8"
            >
              <div className="rounded-3xl border border-[#DCE6F2] bg-white p-6 sm:p-10 text-center shadow-sm">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FDF0F0] text-[#B80000]">
                  {isFullClosedForCustomer ? (
                    <Lock className="h-8 w-8" />
                  ) : (
                    <Clock className="h-8 w-8" />
                  )}
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-extrabold text-[#1E0303]">
                  {isFullClosedForCustomer
                    ? closedMessage
                    : 'انتهت العروض الحالية بانتظار إطلاق العروض الجديدة'}
                </h2>
                <p className="mx-auto mt-2.5 max-w-xl text-sm leading-6 text-[#523E3A]">
                  {isFullClosedForCustomer
                    ? 'تم قفل الموقع مؤقتاً من قِبل الإدارة — جميع الأقسام والمنتجات ومجلة العروض متوقفة حالياً لحين وضع العروض الجديدة.'
                    : 'انتهى وقت العروض ولا توجد حالياً أصناف نشطة في العروض الخاصة أو قسم الخضار والفواكه — ترقّبوا عروض عمران مول القادمة قريباً.'}
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsQrModalOpen(true)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#B80000] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#7A0404] cursor-pointer"
                  >
                    <QrCode className="h-4 w-4" />
                    <span>رمز QR للمتجر</span>
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <>
              {/* Top Standalone Switcher: hidden in limited countdown mode or when magazine is hidden from customers */}
              {!isClosedLimitedModeForCustomer && !isFlyersHiddenForCustomer && (
                <section id="store-tabs" className="sticky top-16 z-30 border-b border-[#DCE6F2] bg-white/95 backdrop-blur-md">
                  <div className="mx-auto max-w-7xl px-3 py-2.5 sm:px-6 sm:py-3 lg:px-8">
                    <div
                      className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:gap-2.5"
                      role="tablist"
                      aria-label="أقسام عرض الموقع"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveStoreTab === 'magazine'}
                        onClick={() => handleSelectStoreTab('magazine', false)}
                        className={`relative overflow-hidden flex min-w-0 sm:flex-none items-center justify-center gap-1.5 sm:gap-2 rounded-xl px-2.5 sm:px-5 py-2.5 sm:py-3 text-xs sm:text-sm font-extrabold leading-tight transition-all cursor-pointer ${
                          effectiveStoreTab === 'magazine'
                            ? 'bg-[#B80000] text-white shadow-sm'
                            : 'emran-cta-glow border border-[#BAE6FD]/70 bg-gradient-to-l from-[#0284C7] via-[#0369A1] to-[#1E3A8A] text-white hover:brightness-110'
                        }`}
                      >
                        {effectiveStoreTab !== 'magazine' && <ButtonSnowOverlay />}
                        <Images
                          className={`relative h-4 w-4 shrink-0 ${
                            effectiveStoreTab === 'magazine' ? 'text-white' : 'text-[#FDE047]'
                          }`}
                        />
                        <span className="relative truncate drop-shadow-[0_1px_2px_rgba(12,35,64,0.35)]">
                          <span className="sm:hidden">مجلة عمران مول</span>
                          <span className="hidden sm:inline">مجلة عروض عمران مول</span>
                        </span>
                        <span
                          className={`relative shrink-0 text-[11px] sm:text-xs font-bold tabular-nums ${
                            effectiveStoreTab === 'magazine' ? 'text-white/85' : 'text-[#E0F2FE]'
                          }`}
                        >
                          ({flyers.length})
                        </span>
                        {isAdminUnlocked && settings.isFlyersHidden && (
                          <span className="relative shrink-0 rounded bg-amber-300 px-1.5 py-0.5 text-[10px] font-extrabold text-[#1E0303]">
                            مخفية
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        role="tab"
                        aria-selected={effectiveStoreTab === 'products'}
                        onClick={() => handleSelectStoreTab('products', false)}
                        className={`relative overflow-hidden flex min-w-0 sm:flex-none items-center justify-center gap-1.5 sm:gap-2 rounded-xl px-2.5 sm:px-5 py-2.5 sm:py-3 text-xs sm:text-sm font-extrabold leading-tight transition-all cursor-pointer ${
                          effectiveStoreTab === 'products'
                            ? 'bg-[#2B0404] text-white shadow-sm'
                            : FROST_BUTTON_SURFACE_CLASS
                        }`}
                      >
                        {effectiveStoreTab !== 'products' && <IceRefractionOverlay />}
                        <LayoutGrid
                          className={`relative h-4 w-4 shrink-0 ${
                            effectiveStoreTab === 'products' ? 'text-white' : 'text-[#0369A1]'
                          }`}
                        />
                        <span
                          className={`relative truncate ${
                            effectiveStoreTab === 'products'
                              ? ''
                              : 'drop-shadow-[0_1px_0_rgba(255,255,255,0.9)]'
                          }`}
                        >
                          تصفح جميع المنتجات
                        </span>
                        <span
                          className={`relative shrink-0 text-[11px] sm:text-xs font-bold tabular-nums ${
                            effectiveStoreTab === 'products' ? 'text-white/85' : 'text-[#0369A1]'
                          }`}
                        >
                          ({visibleProducts.length})
                        </span>
                      </button>
                    </div>
                  </div>
                </section>
              )}

              {!isClosedLimitedModeForCustomer &&
              !isFlyersHiddenForCustomer &&
              effectiveStoreTab === 'magazine' ? (
            /* Standalone Tab 1: مجلة عروض عمران مول */
            <section id="posters-gallery" className="relative z-10 bg-transparent">
              <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
                <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    {offerWindowText && (
                      <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#B80000] mb-1">
                        <Snowflake className="h-3.5 w-3.5" />
                        <span>{offerWindowText}</span>
                      </p>
                    )}
                    <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#1E0303]">
                      مجلة عروض عمران مول
                    </h2>
                    <p className="mt-1.5 text-sm text-[#523E3A]">
                      تصفّح جميع بوسترات وصور العروض الخاصة الأصلية كما هي — اضغط على أي صورة للتكبير والتنقل بينها.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <span className="text-xs sm:text-sm font-semibold text-[#7D6660] tabular-nums">
                      {flyers.length} صفحة إعلانية
                    </span>
                    {isAdminUnlocked && (
                      <button
                        type="button"
                        onClick={handleToggleFlyersHidden}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                          settings.isFlyersHidden
                            ? 'border-[#4D8B1E] bg-[#4D8B1E] text-white hover:bg-[#3A6D14]'
                            : 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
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
                    )}
                    {isAdminUnlocked && (
                      <button
                        type="button"
                        onClick={() => setIsFlyerReorderMode((v) => !v)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                          isFlyerReorderMode
                            ? 'border-[#1E0303] bg-[#1E0303] text-[#FDE047]'
                            : 'border-[#B80000]/40 bg-[#FDF0F0] text-[#B80000] hover:bg-[#B80000] hover:text-white'
                        }`}
                      >
                        <ArrowUpDown className="h-4 w-4" />
                        <span>{isFlyerReorderMode ? 'إنهاء ترتيب الصفحات' : 'ترتيب صفحات المجلة'}</span>
                      </button>
                    )}
                    <WinterSnowButton
                      tone="frost"
                      onClick={() => handleSelectStoreTab('products')}
                      icon={<LayoutGrid className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />}
                    >
                      تصفح جميع المنتجات
                    </WinterSnowButton>
                  </div>
                </div>

                {isAdminUnlocked && settings.isFlyersHidden && (
                  <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-bold text-amber-900 flex items-center gap-2">
                    <EyeOff className="h-4 w-4 shrink-0 text-amber-700" />
                    <span>مجلة عروض عمران مول مخفية حالياً عن الزبائن — أنت تشاهدها كمدير ويمكنك إظهارها في أي وقت من الزر أعلاه.</span>
                  </div>
                )}

                {isAdminUnlocked && isFlyerReorderMode && (
                  <div className="mb-5 rounded-xl border border-[#B80000]/30 bg-[#FDF6F6] px-4 py-2.5 text-xs font-bold text-[#7A0404] flex items-center gap-2">
                    <GripVertical className="h-4 w-4 shrink-0" />
                    <span>اسحب أي صفحة أو استخدم الأسهم (→ ←) لإعادة ترتيب صفحات المجلة، أو اضغط «استبدال» لتغيير الصورة نفسها — يُحفظ التغيير تلقائياً للزبائن.</span>
                  </div>
                )}

                {flyers.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#D6C9BE] bg-white px-6 py-12 text-center">
                    <p className="font-display text-base sm:text-lg font-bold text-[#1E0303]">
                      لا توجد صفحات في مجلة العروض حالياً
                    </p>
                    <p className="mt-1.5 text-sm text-[#7D6660]">
                      يمكنك تصفح الأقسام والمنتجات المتوفرة منفصلة أو العودة لاحقاً عند نشر المجلة الجديدة.
                    </p>
                    <div className="mt-5 flex justify-center">
                      <WinterSnowButton
                        tone="frost"
                        onClick={() => handleSelectStoreTab('products')}
                        icon={<LayoutGrid className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />}
                      >
                        تصفح جميع المنتجات
                      </WinterSnowButton>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 sm:gap-5">
                    {flyers.map((flyer, index) => {
                      const isDragOver = dragOverFlyerId === flyer.id && dragFlyerId !== flyer.id;
                      const ownerReordering = isAdminUnlocked && isFlyerReorderMode;
                      return (
                        <article
                          key={flyer.id}
                          draggable={ownerReordering}
                          onDragStart={ownerReordering ? () => setDragFlyerId(flyer.id) : undefined}
                          onDragOver={
                            ownerReordering
                              ? (e) => {
                                  e.preventDefault();
                                  if (dragFlyerId && dragFlyerId !== flyer.id) {
                                    setDragOverFlyerId(flyer.id);
                                  }
                                }
                              : undefined
                          }
                          onDrop={
                            ownerReordering
                              ? (e) => {
                                  e.preventDefault();
                                  if (dragFlyerId && dragFlyerId !== flyer.id) {
                                    handleReorderFlyer(dragFlyerId, flyer.id);
                                  }
                                  setDragFlyerId(null);
                                  setDragOverFlyerId(null);
                                }
                              : undefined
                          }
                          onDragEnd={
                            ownerReordering
                              ? () => {
                                  setDragFlyerId(null);
                                  setDragOverFlyerId(null);
                                }
                              : undefined
                          }
                          onClick={() => setActiveFlyerIndex(index)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setActiveFlyerIndex(index);
                            }
                          }}
                          role="button"
                          tabIndex={0}
                          aria-label={`فتح بوستر ${flyer.title}`}
                          className={`group flex flex-col overflow-hidden rounded-xl border bg-white text-right transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C60000] ${
                            ownerReordering
                              ? isDragOver
                                ? 'border-2 border-[#B80000] ring-2 ring-[#B80000]/30 shadow-lg cursor-grabbing scale-[1.01]'
                                : 'border-dashed border-[#B80000]/60 shadow-sm cursor-grab'
                              : 'border-[#E6DDD5] hover:-translate-y-0.5 hover:border-[#C60000]/50 hover:shadow-[0_14px_30px_-14px_rgba(122,4,4,0.22)] cursor-pointer'
                          }`}
                        >
                          <div className="relative aspect-[1131/1600] w-full overflow-hidden bg-[#380202]">
                            <img
                              src={flyer.imageUrl}
                              alt={flyer.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />

                            {isAdminUnlocked && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditingFlyerIndex(index);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.stopPropagation();
                                  }
                                }}
                                aria-label={`استبدال صورة ${flyer.title}`}
                                title="استبدال الصورة أو تعديل العنوان"
                                className="absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1 rounded-md bg-[#1E0303]/85 px-2.5 py-1.5 text-[11px] font-bold leading-none text-white shadow-sm backdrop-blur-xs transition-colors hover:bg-[#B80000] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FDE047]"
                              >
                                <ImagePlus className="h-3.5 w-3.5" />
                                <span>استبدال</span>
                              </button>
                            )}

                            {ownerReordering && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                onKeyDown={(e) => e.stopPropagation()}
                                className="absolute inset-x-2 bottom-2 z-10 flex items-center justify-between gap-1.5 rounded-lg bg-[#1E0303]/90 px-2 py-1.5 text-white shadow-md backdrop-blur-xs"
                              >
                                <button
                                  type="button"
                                  disabled={index === 0}
                                  onClick={() => handleMoveFlyer(flyer.id, 'prev')}
                                  aria-label={`تقديم صفحة ${index + 1}`}
                                  title="تقديم للأمام"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-white/15 hover:bg-[#B80000] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-colors"
                                >
                                  <ChevronRight className="h-4 w-4" />
                                </button>
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FDE047] select-none tabular-nums">
                                  <GripVertical className="h-3.5 w-3.5" />
                                  #{index + 1}
                                </span>
                                <button
                                  type="button"
                                  disabled={index === flyers.length - 1}
                                  onClick={() => handleMoveFlyer(flyer.id, 'next')}
                                  aria-label={`تأخير صفحة ${index + 1}`}
                                  title="تأخير للخلف"
                                  className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-white/15 hover:bg-[#B80000] disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-colors"
                                >
                                  <ChevronLeft className="h-4 w-4" />
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="p-3 sm:p-3.5">
                            <p className="text-xs sm:text-sm font-bold text-[#1E0303] line-clamp-1 group-hover:text-[#B80000] transition-colors">
                              {flyer.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#7D6660] line-clamp-1 tabular-nums">
                              صفحة {index + 1} من {flyers.length}
                            </p>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          ) : (
            /* Standalone Tab 2: Search, Categories & Separate Product Cards */
            <>
              <section id="categories-bar" className="relative z-20 border-b border-[#E6DDD5] bg-white">
                <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8 space-y-4">
                  {/* Smart Search & Filters Row */}
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <SmartSearchBar
                      value={searchQuery}
                      onChange={(nextVal) => {
                        setSearchQuery(nextVal);
                        if (!nextVal.trim()) setLastImageSearch(null);
                      }}
                      onSubmitSearch={handleSubmitSmartSearch}
                      products={visibleProducts}
                      categories={displayCategories}
                      categoryMap={categoryMap}
                      currency={settings.currency}
                      onSelectProduct={handleOpenProductFromSearch}
                      onImageSearchResults={({ analysis, matches }) => {
                        setLastImageSearch({ analysis, matches });
                      }}
                      onChannelUsed={handleRecordChannel}
                      isImageModalOpen={isImageSearchOpen}
                      onSetImageModalOpen={setIsImageSearchOpen}
                    />

                    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap lg:flex-nowrap lg:items-center lg:gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSmartFilters((v) => !v)}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                          showSmartFilters || activeFilterCount > 0
                            ? 'border-[#1E0303] bg-[#1E0303] text-[#FDE047]'
                            : 'border-[#E6DDD5] bg-white text-[#1E0303] hover:border-[#B80000]'
                        }`}
                      >
                        <SlidersHorizontal className="h-4 w-4 shrink-0" />
                        <span>فلاتر ذكية</span>
                        {activeFilterCount > 0 && (
                          <span className="rounded-full bg-[#B80000] px-1.5 py-0.5 text-[10px] font-black text-white tabular-nums leading-none">
                            {activeFilterCount}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setSmartFilters((prev) => ({ ...prev, onlyFavorites: !prev.onlyFavorites }))
                        }
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                          smartFilters.onlyFavorites
                            ? 'border-[#B80000] bg-[#B80000] text-white'
                            : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#B80000] hover:text-[#B80000]'
                        }`}
                      >
                        <Heart className={`h-4 w-4 shrink-0 ${smartFilters.onlyFavorites ? 'fill-current' : ''}`} />
                        <span>المفضلة ({favoriteIds.length})</span>
                      </button>

                      {knownBranches.length > 0 && (
                        <select
                          value={selectedBranchFilter}
                          onChange={(e) => setSelectedBranchFilter(e.target.value)}
                          aria-label="تصفية حسب الفرع"
                          className={`min-w-0 rounded-xl border px-3 py-2.5 text-xs sm:text-sm font-semibold focus:border-amber-600 focus:outline-none cursor-pointer ${
                            selectedBranchFilter !== 'all'
                              ? 'border-amber-500 bg-amber-50 text-amber-900'
                              : 'border-[#E6DDD5] bg-white text-[#1E0303]'
                          }`}
                        >
                          <option value="all">جميع الفروع</option>
                          <option value="exclusive">عروض فرع محدد فقط</option>
                          {knownBranches.map((branch) => (
                            <option key={branch} value={branch}>
                              متاح في: {branch}
                            </option>
                          ))}
                        </select>
                      )}

                      <select
                        value={sortOption}
                        onChange={(e) => setSortOption(e.target.value as SortOption)}
                        aria-label="ترتيب المنتجات"
                        className={`min-w-0 rounded-xl border border-[#E6DDD5] bg-white px-3 py-2.5 text-xs sm:text-sm font-medium text-[#1E0303] focus:border-[#C60000] focus:outline-none cursor-pointer ${
                          knownBranches.length > 0 ? 'col-span-2 sm:col-span-1' : ''
                        }`}
                      >
                        <option value="manual">الترتيب الافتراضي</option>
                        <option value="price-asc">السعر: من الأقل للأعلى</option>
                        <option value="price-desc">السعر: من الأعلى للأقل</option>
                        <option value="name">الاسم: أ - ي</option>
                      </select>

                      {isAdminUnlocked && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = !isReorderMode;
                            setIsReorderMode(next);
                            if (next) setSortOption('manual');
                          }}
                          className={`col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            isReorderMode
                              ? 'border-[#1E0303] bg-[#1E0303] text-[#FDE047]'
                              : 'border-[#B80000]/40 bg-[#FDF0F0] text-[#B80000] hover:bg-[#B80000] hover:text-white'
                          }`}
                        >
                          <ArrowUpDown className="h-4 w-4" />
                          <span>{isReorderMode ? 'إنهاء الترتيب' : 'ترتيب الأقسام والأصناف'}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Active Natural Language Intent Summary */}
                  {parsedSearchQuery.hasNaturalIntent && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-950">
                      <Sparkles className="h-4 w-4 shrink-0 text-[#0369A1]" />
                      <span className="font-bold">فهمنا طلبك تلقائياً:</span>
                      {parsedSearchQuery.intentLabels.map((label) => (
                        <span
                          key={label}
                          className="rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-[#0369A1] border border-sky-200"
                        >
                          {label}
                        </span>
                      ))}
                      {parsedSearchQuery.cleanQuery && (
                        <span className="text-[11px] text-sky-800">
                          كلمة البحث: «{parsedSearchQuery.cleanQuery}»
                        </span>
                      )}
                    </div>
                  )}

                  {/* Expandable Smart Filters Panel */}
                  {showSmartFilters && (
                    <div className="rounded-2xl border border-[#E6DDD5] bg-[#FAF6F2] p-4 space-y-3">
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div className="space-y-1">
                          <label htmlFor="flt-min-price" className="block text-[11px] font-bold text-[#523E3A]">
                            أقل سعر ({settings.currency})
                          </label>
                          <input
                            id="flt-min-price"
                            type="number"
                            min="0"
                            step="0.1"
                            inputMode="decimal"
                            value={smartFilters.minPrice}
                            onChange={(e) =>
                              setSmartFilters((prev) => ({ ...prev, minPrice: e.target.value }))
                            }
                            placeholder="0"
                            className="w-full rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs tabular-nums text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label htmlFor="flt-max-price" className="block text-[11px] font-bold text-[#523E3A]">
                            أعلى سعر ({settings.currency})
                          </label>
                          <input
                            id="flt-max-price"
                            type="number"
                            min="0"
                            step="0.1"
                            inputMode="decimal"
                            value={smartFilters.maxPrice}
                            onChange={(e) =>
                              setSmartFilters((prev) => ({ ...prev, maxPrice: e.target.value }))
                            }
                            placeholder="مثال: 5"
                            className="w-full rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs tabular-nums text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-2 space-y-1">
                          <label htmlFor="flt-brand" className="block text-[11px] font-bold text-[#523E3A]">
                            العلامة التجارية
                          </label>
                          <select
                            id="flt-brand"
                            value={smartFilters.brand}
                            onChange={(e) =>
                              setSmartFilters((prev) => ({ ...prev, brand: e.target.value }))
                            }
                            className="w-full rounded-lg border border-[#E6DDD5] bg-white px-3 py-2 text-xs text-[#1E0303] focus:border-[#B80000] focus:outline-none"
                          >
                            <option value="all">جميع العلامات التجارية</option>
                            {availableBrands.map((b) => (
                              <option key={b} value={b}>
                                {b}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setOnlySpecial((v) => !v)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                            onlySpecial
                              ? 'border-[#B80000] bg-[#B80000] text-white'
                              : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#B80000]'
                          }`}
                        >
                          العروض الخاصة
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSmartFilters((prev) => ({
                              ...prev,
                              onlyDiscounted: !prev.onlyDiscounted,
                            }))
                          }
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                            smartFilters.onlyDiscounted
                              ? 'border-[#B80000] bg-[#B80000] text-white'
                              : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#B80000]'
                          }`}
                        >
                          المخفضة فقط
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSmartFilters((prev) => ({ ...prev, onlyNew: !prev.onlyNew }))
                          }
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                            smartFilters.onlyNew
                              ? 'border-[#4D8B1E] bg-[#4D8B1E] text-white'
                              : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#4D8B1E]'
                          }`}
                        >
                          المضافة حديثاً
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setSmartFilters((prev) => ({
                              ...prev,
                              onlyAvailablePriced: !prev.onlyAvailablePriced,
                            }))
                          }
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                            smartFilters.onlyAvailablePriced
                              ? 'border-[#1E0303] bg-[#1E0303] text-white'
                              : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#1E0303]'
                          }`}
                        >
                          المتوفرة بسعر واضح
                        </button>

                        {(activeFilterCount > 0 || searchQuery.trim() || sortOption !== 'manual') && (
                          <button
                            type="button"
                            onClick={handleResetAllFilters}
                            className="mr-auto inline-flex items-center gap-1 rounded-lg border border-[#B80000]/30 bg-white px-3 py-1.5 text-xs font-bold text-[#B80000] hover:bg-[#FDF0F0] cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>مسح جميع الفلاتر</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Scrollable Category Tabs (only Special Offers & Produce when closed) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-[#1E0303]">
                        الأقسام المتاحة ({displayCategories.length})
                      </span>
                      {displayCategories.length > 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            categoryRailRef.current?.scrollBy({ left: -200, behavior: 'smooth' });
                          }}
                          className="inline-flex items-center gap-1 rounded-full bg-[#FDF0F0] px-2.5 py-1 text-[11px] font-bold text-[#B80000] hover:bg-[#B80000] hover:text-white transition-colors cursor-pointer"
                        >
                          <span>اسحب لليسار لباقي الأقسام</span>
                          <ChevronLeft className="h-3.5 w-3.5 emran-swipe-hint shrink-0" />
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <div
                        ref={categoryRailRef}
                        className={`flex items-center gap-2 overflow-x-auto no-scrollbar touch-pan-x pb-0.5 ${
                          displayCategories.length > 2 ? 'pl-10' : ''
                        }`}
                        role="tablist"
                        aria-label="أقسام المنتجات"
                      >
                        {!(isClosedLimitedModeForCustomer && displayCategories.length === 1) && (
                          <button
                            type="button"
                            role="tab"
                            aria-selected={selectedCategoryId === 'all'}
                            onClick={() => {
                              setSelectedCategoryId('all');
                              if (isReorderMode) setReorderScope('items');
                            }}
                            className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              selectedCategoryId === 'all'
                                ? 'bg-[#2B0404] text-white'
                                : 'bg-[#F3ECE6] text-[#523E3A] hover:bg-[#E6DDD5] hover:text-[#1E0303]'
                            }`}
                          >
                            {isClosedLimitedModeForCustomer ? 'جميع المتاح' : 'جميع الأقسام'} (
                            {
                              visibleProducts.filter(
                                (p) => (!onlySpecial || p.isSpecialOffer) && matchesBranchFilter(p)
                              ).length
                            }
                            )
                          </button>
                        )}
                        {displayCategories.map((cat) => {
                          const catCount = categoryCounts.get(cat.id) || 0;
                          const isSpecialTab =
                            cat.id === 'cat-special' || cat.name.trim() === 'العروض الخاصة';
                          const isSingleLimited =
                            isClosedLimitedModeForCustomer && displayCategories.length === 1;
                          const isSelected = isSingleLimited
                            ? selectedCategoryId === 'all' || selectedCategoryId === cat.id
                            : selectedCategoryId === cat.id;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              role="tab"
                              aria-selected={isSelected}
                              onClick={() => {
                                setSelectedCategoryId(cat.id);
                                if (isReorderMode) setReorderScope('items');
                              }}
                              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                isSelected
                                  ? isSpecialTab
                                    ? 'bg-[#1E0303] text-[#FDE047] shadow-xs'
                                    : 'bg-[#B80000] text-white'
                                  : isAdminUnlocked && cat.isHidden
                                    ? 'border border-dashed border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                    : isSpecialTab
                                      ? 'border border-[#B80000]/35 bg-[#FDF0F0] text-[#7A0404] hover:bg-[#B80000] hover:text-white'
                                      : 'bg-[#F3ECE6] text-[#523E3A] hover:bg-[#E6DDD5] hover:text-[#1E0303]'
                              }`}
                            >
                              {isAdminUnlocked && cat.isHidden ? (
                                <EyeOff className="h-3.5 w-3.5 shrink-0" />
                              ) : (
                                isSpecialTab && <Sparkles className="h-3.5 w-3.5 shrink-0" />
                              )}
                              <span>{cat.name}</span>
                              {catCount > 0 && (
                                <span
                                  className={`text-[11px] font-bold tabular-nums ${
                                    isSelected
                                      ? isSpecialTab
                                        ? 'text-[#FDE047]/85'
                                        : 'text-white/85'
                                      : 'text-[#7D6660]'
                                  }`}
                                >
                                  ({catCount})
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {displayCategories.length > 2 && (
                        <>
                          {/* Soft left edge fade + scroll button signaling more categories */}
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-0 left-0 w-14 bg-gradient-to-r from-white via-white/85 to-transparent"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              categoryRailRef.current?.scrollBy({ left: -200, behavior: 'smooth' });
                            }}
                            aria-label="عرض باقي الأقسام"
                            className="absolute left-0 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full border border-[#B80000]/30 bg-white text-[#B80000] shadow-sm hover:bg-[#B80000] hover:text-white transition-colors cursor-pointer"
                          >
                            <ChevronLeft className="h-4 w-4 emran-swipe-hint" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Owner-only Reorder Panel */}
                  {isAdminUnlocked && isReorderMode && (
                    <div className="space-y-3 rounded-xl border border-[#B80000]/30 bg-[#FDF6F6] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex rounded-lg border border-[#E6DDD5] bg-white p-0.5">
                          <button
                            type="button"
                            onClick={() => setReorderScope('items')}
                            className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                              reorderScope === 'items'
                                ? 'bg-[#B80000] text-white'
                                : 'text-[#523E3A] hover:text-[#1E0303]'
                            }`}
                          >
                            ترتيب أصناف {selectedCategoryId === 'all' ? 'الكل' : `(${categoryMap.get(selectedCategoryId) || 'القسم'})`}
                          </button>
                          <button
                            type="button"
                            onClick={() => setReorderScope('categories')}
                            className={`rounded-md px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                              reorderScope === 'categories'
                                ? 'bg-[#1E0303] text-[#FDE047]'
                                : 'text-[#523E3A] hover:text-[#1E0303]'
                            }`}
                          >
                            ترتيب الأقسام نفسها
                          </button>
                        </div>

                        <p className="text-[11px] sm:text-xs font-medium text-[#7A0404]">
                          {reorderScope === 'items'
                            ? 'اختر أي قسم من الأعلى ثم اسحب أصنافه أو استخدم الأسهم (→ ←) — يُحفظ تلقائياً للزبائن.'
                            : 'اسحب أي قسم أو استخدم الأسهم (→ ←) لتغيير ترتيب الأقسام.'}
                        </p>
                      </div>

                      {reorderScope === 'categories' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {categories.map((cat, idx) => {
                            const isDragOver = dragOverCategoryId === cat.id && dragCategoryId !== cat.id;
                            return (
                              <div
                                key={cat.id}
                                draggable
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
                                    handleReorderCategory(dragCategoryId, cat.id);
                                  }
                                  setDragCategoryId(null);
                                  setDragOverCategoryId(null);
                                }}
                                onDragEnd={() => {
                                  setDragCategoryId(null);
                                  setDragOverCategoryId(null);
                                }}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs sm:text-sm font-semibold transition-all cursor-grab ${
                                  isDragOver
                                    ? 'border-[#B80000] bg-[#B80000] text-white scale-105'
                                    : 'border-[#E6DDD5] bg-white text-[#1E0303] shadow-2xs'
                                }`}
                              >
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveCategory(cat.id, 'prev')}
                                  aria-label={`تقديم قسم ${cat.name}`}
                                  className="flex h-6 w-6 items-center justify-center rounded bg-[#F3ECE6] text-[#1E0303] hover:bg-[#B80000] hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ChevronRight className="h-3.5 w-3.5" />
                                </button>
                                <span className="px-1 whitespace-nowrap">
                                  <span className="ml-1 text-[11px] opacity-65 tabular-nums">{idx + 1}.</span>
                                  {cat.name}
                                </span>
                                <button
                                  type="button"
                                  disabled={idx === categories.length - 1}
                                  onClick={() => handleMoveCategory(cat.id, 'next')}
                                  aria-label={`تأخير قسم ${cat.name}`}
                                  className="flex h-6 w-6 items-center justify-center rounded bg-[#F3ECE6] text-[#1E0303] hover:bg-[#B80000] hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ChevronLeft className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </section>

              <section id="catalog" className="relative z-10 mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
                {isAdminUnlocked && hasOutdatedCloudCatalog && (
                  <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-[#B80000]/40 bg-[#FDF0F0] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-sm font-extrabold text-[#7A0404]">
                        النسخة القديمة لا تزال محفوظة على السحابة
                      </p>
                      <p className="mt-0.5 text-xs leading-5 text-[#523E3A]">
                        عروض 19–20/12 الجديدة (103 منتج موزعة على أقسامها و23 صفحة مجلة) جاهزة — اضغط الزر لاستبدال العروض القديمة وحذفها من السحابة فوراً لكل الزبائن.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isSyncingCloud}
                      onClick={handleResetDemoData}
                      className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[#B80000] px-4 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#7A0404] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      {isSyncingCloud ? 'جارٍ النشر...' : 'نشر العروض الجديدة الآن (103 منتج)'}
                    </button>
                  </div>
                )}

                <div className="mb-6 flex flex-wrap items-baseline justify-between gap-4">
                  <div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1E0303]">
                      {selectedCategoryId === 'all'
                        ? isClosedLimitedModeForCustomer
                          ? limitedScopeLongLabel
                          : onlySpecial
                            ? 'العروض الخاصة موزعة حسب الأقسام'
                            : 'جميع المنتجات والعروض منفصلة حسب القسم'
                        : categoryMap.get(selectedCategoryId) || 'المنتجات'}
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-[#7D6660]">
                      {isClosedLimitedModeForCustomer
                        ? `المتاح حالياً للزبائن: ${limitedScopeLongLabel} فقط — اضغط على أي منتج لعرض تفاصيله.`
                        : offerWindowText
                          ? `وقت العرض: ${offerWindowText} — اضغط على أي منتج لعرض تفاصيله.`
                          : 'اضغط على أي منتج لعرض تفاصيله.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {isAdminUnlocked && selectedCategoryId !== 'all' && (() => {
                      const activeCat = categories.find((c) => c.id === selectedCategoryId);
                      if (!activeCat) return null;
                      return (
                        <button
                          type="button"
                          onClick={() => handleToggleCategoryHidden(activeCat.id)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                            activeCat.isHidden
                              ? 'border-[#4D8B1E] bg-[#4D8B1E] text-white hover:bg-[#3A6D14]'
                              : 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          }`}
                        >
                          {activeCat.isHidden ? (
                            <>
                              <Eye className="h-3.5 w-3.5" />
                              <span>القسم مخفي — إظهار للزبائن</span>
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3.5 w-3.5" />
                              <span>إخفاء هذا القسم عن الزبائن</span>
                            </>
                          )}
                        </button>
                      );
                    })()}
                    {!isClosedLimitedModeForCustomer && !isFlyersHiddenForCustomer && (
                      <WinterSnowButton
                        onClick={() => handleSelectStoreTab('magazine')}
                        icon={<Images className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />}
                      >
                        العودة لمجلة عروض عمران مول
                      </WinterSnowButton>
                    )}
                    <span className="text-xs sm:text-sm text-[#7D6660] tabular-nums whitespace-nowrap shrink-0">
                      {filteredProducts.length} {filteredProducts.length === 1 ? 'صنف' : 'أصناف'}
                    </span>
                  </div>
                </div>

                {lastImageSearch && lastImageSearch.analysis.detectedName && (
                  <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-0.5 text-xs sm:text-sm text-sky-950">
                      <p className="font-extrabold">
                        نتائج البحث بالصورة: «{lastImageSearch.analysis.detectedName}»
                        {lastImageSearch.analysis.brand ? ` · ${lastImageSearch.analysis.brand}` : ''}
                      </p>
                      <p className="text-xs text-sky-800">
                        {lastImageSearch.matches.length > 0
                          ? `تم العثور على ${lastImageSearch.matches.length} منتج مشابه أو مطابق تقريبياً.`
                          : 'لم نجد منتجاً مطابقاً تماماً، نعرض لك أقرب البدائل المتوفرة.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setIsImageSearchOpen(true)}
                        className="rounded-lg bg-[#0369A1] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#075985] cursor-pointer"
                      >
                        عرض نسب التشابه
                      </button>
                      <button
                        type="button"
                        onClick={() => setLastImageSearch(null)}
                        className="rounded-lg border border-sky-300 bg-white px-3 py-2 text-xs font-bold text-sky-900 hover:bg-sky-100 cursor-pointer"
                      >
                        إخفاء
                      </button>
                    </div>
                  </div>
                )}

                {filteredProducts.length === 0 ? (
                  <div className="space-y-8">
                    <div className="rounded-2xl border border-dashed border-[#D6C9BE] bg-white px-6 py-12 text-center">
                      <p className="font-display text-base sm:text-lg font-bold text-[#1E0303]">
                        {isClosedLimitedModeForCustomer &&
                        visibleProducts.length === 0 &&
                        !searchQuery.trim()
                          ? 'لا توجد أصناف متاحة حالياً في العروض الخاصة أو الخضار والفواكه'
                          : visibleProducts.length === 0 &&
                              !searchQuery.trim() &&
                              selectedCategoryId === 'all' &&
                              !isAdminUnlocked
                            ? 'لا توجد عروض فعّالة حالياً'
                            : selectedCategoryId === 'cat-special'
                              ? 'قسم العروض الخاصة جاهز!'
                              : searchQuery.trim()
                                ? `لم نجد تطابقاً تاماً لعبارة «${searchQuery.trim()}»`
                                : 'لا توجد أصناف مطابقة للفلاتر الحالية'}
                      </p>
                      <p className="mt-1.5 text-sm text-[#7D6660]">
                        {isClosedLimitedModeForCustomer &&
                        visibleProducts.length === 0 &&
                        !searchQuery.trim()
                          ? 'العروض العامة مغلقة حالياً — ترقّبوا إضافة أصناف العروض الخاصة والخضار والفواكه قريباً!'
                          : visibleProducts.length === 0 &&
                              !searchQuery.trim() &&
                              selectedCategoryId === 'all' &&
                              !isAdminUnlocked
                            ? 'انتهت العروض الحالية أو تم إخفاؤها مؤقتاً — ترقّبوا إطلاق عروض عمران مول الجديدة قريباً!'
                            : selectedCategoryId === 'cat-special'
                              ? isAdminUnlocked
                                ? 'يمكنك نقل أي منتج إلى قسم «العروض الخاصة» عبر زر «تعديل» على المنتج أو إضافة منتج جديد من لوحة الإدارة.'
                                : 'ترقّبوا أقوى العروض الخاصة هنا قريباً!'
                              : alternativeMatches.length > 0
                                ? 'لكن إليك بدائل حقيقية مشابهة متوفرة حالياً في عمران مول بالأسفل (ليست مطابقة تماماً).'
                                : 'جرّب البحث بكلمة أخرى أو تصفّح جميع الأقسام المتاحة.'}
                      </p>
                      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                        {!(
                          visibleProducts.length === 0 &&
                          !searchQuery.trim() &&
                          selectedCategoryId === 'all'
                        ) && (
                          <button
                            type="button"
                            onClick={handleResetAllFilters}
                            className="rounded-lg bg-[#B80000] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7A0404] cursor-pointer"
                          >
                            عرض جميع المنتجات
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setIsAssistantOpen(true)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] px-4 py-2.5 text-sm font-bold text-[#1E0303] hover:border-[#B80000] cursor-pointer"
                        >
                          <Sparkles className="h-4 w-4 text-[#B80000]" />
                          <span>اسأل مساعد عمران مول الذكي</span>
                        </button>
                      </div>
                    </div>

                    {alternativeMatches.length > 0 && (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200 pb-2.5">
                          <div className="flex items-center gap-2">
                            <span className="h-6 w-1.5 rounded-full bg-[#0369A1]" aria-hidden="true" />
                            <h3 className="font-display text-lg sm:text-xl font-extrabold text-[#1E0303]">
                              بدائل مقترحة ومنتجات مشابهة
                            </h3>
                          </div>
                          <span className="text-xs font-semibold text-[#0369A1]">
                            منتجات حقيقية متوفرة حالياً — قد تختلف عن طلبك
                          </span>
                        </div>
                        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:gap-6">
                          {alternativeMatches.map(({ product, reason, matchPercent }) => (
                            <ProductCard
                              key={product.id}
                              product={product}
                              categoryName={categoryMap.get(product.categoryId) || 'منتجات متنوعة'}
                              currency={settings.currency}
                              storeName={settings.storeName}
                              publicUrl={settings.publicUrl}
                              isFavorite={favoriteIdSet.has(product.id)}
                              onToggleFavorite={handleToggleFavorite}
                              suggestionBadge={reason}
                              similarityPercent={matchPercent}
                              onSelect={(p) => handleOpenProductFromSearch(p, true)}
                              onQuickEdit={isAdminUnlocked ? (p) => setQuickEditProduct(p) : undefined}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : shouldGroupByCategory ? (
                  <div className="space-y-10">
                    {groupedByCategory.map((section) => {
                      const sectionIds = section.items.map((p) => p.id);
                      const ownerReordering = isAdminUnlocked && isReorderMode && reorderScope === 'items';
                      const sectionCategory = categories.find((c) => c.id === section.id);
                      const isSectionHidden = Boolean(sectionCategory?.isHidden);
                      return (
                        <div key={section.id} className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DDD5] pb-2.5">
                            <div className="flex flex-wrap items-center gap-2.5">
                              <span className="h-6 w-1.5 rounded-full bg-[#B80000]" aria-hidden="true" />
                              <h3 className="font-display text-lg sm:text-xl font-extrabold text-[#1E0303]">
                                {section.name}
                              </h3>
                              <span className="rounded-md bg-[#F3ECE6] px-2 py-0.5 text-xs font-bold text-[#523E3A] tabular-nums">
                                {section.items.length} {section.items.length === 1 ? 'صنف' : 'أصناف'}
                              </span>
                              {isAdminUnlocked && isSectionHidden && (
                                <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                                  مخفي عن الزبائن
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {isAdminUnlocked && sectionCategory && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleCategoryHidden(section.id)}
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                                    isSectionHidden
                                      ? 'border-[#4D8B1E] bg-[#4D8B1E] text-white hover:bg-[#3A6D14]'
                                      : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                  }`}
                                >
                                  {isSectionHidden ? (
                                    <>
                                      <Eye className="h-3.5 w-3.5" />
                                      <span>إظهار للزبائن</span>
                                    </>
                                  ) : (
                                    <>
                                      <EyeOff className="h-3.5 w-3.5" />
                                      <span>إخفاء القسم عن الزبائن</span>
                                    </>
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedCategoryId(section.id);
                                  document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
                                }}
                                className="text-xs font-bold text-[#B80000] hover:text-[#7A0404] cursor-pointer whitespace-nowrap"
                              >
                                عرض هذا القسم فقط
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:gap-6">
                            {section.items.map((product, idx) => (
                              <ProductCard
                                key={product.id}
                                product={product}
                                categoryName={section.name}
                                currency={settings.currency}
                                storeName={settings.storeName}
                                publicUrl={settings.publicUrl}
                                isFavorite={favoriteIdSet.has(product.id)}
                                onToggleFavorite={handleToggleFavorite}
                                onSelect={(p) => handleOpenProductFromSearch(p, false)}
                                onQuickEdit={isAdminUnlocked ? (p) => setQuickEditProduct(p) : undefined}
                                isReorderMode={ownerReordering}
                                reorderPosition={ownerReordering ? idx + 1 : undefined}
                                canMovePrev={idx > 0}
                                canMoveNext={idx < section.items.length - 1}
                                onMovePrev={() => handleMoveProductRelative(product.id, 'prev', sectionIds)}
                                onMoveNext={() => handleMoveProductRelative(product.id, 'next', sectionIds)}
                                isDragOver={dragOverProductId === product.id && dragProductId !== product.id}
                                onDragStart={() => setDragProductId(product.id)}
                                onDragOver={() => {
                                  if (dragProductId && dragProductId !== product.id) {
                                    setDragOverProductId(product.id);
                                  }
                                }}
                                onDrop={() => {
                                  if (dragProductId && dragProductId !== product.id) {
                                    handleReorderProduct(dragProductId, product.id);
                                  }
                                  setDragProductId(null);
                                  setDragOverProductId(null);
                                }}
                                onDragEnd={() => {
                                  setDragProductId(null);
                                  setDragOverProductId(null);
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-10">
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:gap-6">
                      {filteredProducts.map((product, idx) => {
                        const visibleIds = filteredProducts.map((p) => p.id);
                        const ownerReordering = isAdminUnlocked && isReorderMode && reorderScope === 'items';
                        const matchInfo = searchQuery.trim() ? matchMetaMap.get(product.id) : undefined;
                        return (
                          <ProductCard
                            key={product.id}
                            product={product}
                            categoryName={categoryMap.get(product.categoryId) || 'منتجات متنوعة'}
                            currency={settings.currency}
                            storeName={settings.storeName}
                            publicUrl={settings.publicUrl}
                            isFavorite={favoriteIdSet.has(product.id)}
                            onToggleFavorite={handleToggleFavorite}
                            suggestionBadge={matchInfo?.isFuzzy ? matchInfo.reason : undefined}
                            onSelect={(p) => handleOpenProductFromSearch(p, Boolean(searchQuery.trim()))}
                            onQuickEdit={isAdminUnlocked ? (p) => setQuickEditProduct(p) : undefined}
                            isReorderMode={ownerReordering}
                            reorderPosition={ownerReordering ? idx + 1 : undefined}
                            canMovePrev={idx > 0}
                            canMoveNext={idx < filteredProducts.length - 1}
                            onMovePrev={() => handleMoveProductRelative(product.id, 'prev', visibleIds)}
                            onMoveNext={() => handleMoveProductRelative(product.id, 'next', visibleIds)}
                            isDragOver={dragOverProductId === product.id && dragProductId !== product.id}
                            onDragStart={() => setDragProductId(product.id)}
                            onDragOver={() => {
                              if (dragProductId && dragProductId !== product.id) {
                                setDragOverProductId(product.id);
                              }
                            }}
                            onDrop={() => {
                              if (dragProductId && dragProductId !== product.id) {
                                handleReorderProduct(dragProductId, product.id);
                              }
                              setDragProductId(null);
                              setDragOverProductId(null);
                            }}
                            onDragEnd={() => {
                              setDragProductId(null);
                              setDragOverProductId(null);
                            }}
                          />
                        );
                      })}
                    </div>

                    {searchQuery.trim() && alternativeMatches.length > 0 && (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200 pb-2.5">
                          <div className="flex items-center gap-2">
                            <span className="h-6 w-1.5 rounded-full bg-[#0369A1]" aria-hidden="true" />
                            <h3 className="font-display text-base sm:text-lg font-extrabold text-[#1E0303]">
                              منتجات مشابهة وبدائل قد تهمك
                            </h3>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:gap-6">
                          {alternativeMatches.map(({ product, reason, matchPercent }) => (
                            <ProductCard
                              key={product.id}
                              product={product}
                              categoryName={categoryMap.get(product.categoryId) || 'منتجات متنوعة'}
                              currency={settings.currency}
                              storeName={settings.storeName}
                              publicUrl={settings.publicUrl}
                              isFavorite={favoriteIdSet.has(product.id)}
                              onToggleFavorite={handleToggleFavorite}
                              suggestionBadge={reason}
                              similarityPercent={matchPercent}
                              onSelect={(p) => handleOpenProductFromSearch(p, true)}
                              onQuickEdit={isAdminUnlocked ? (p) => setQuickEditProduct(p) : undefined}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
            </>
          )}

          {/* Store Info Band */}
          <section id="about-store" className="relative z-10 border-t border-[#DCE6F2] bg-[#E6EFF8]">
            <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
              <div className="grid gap-8 md:grid-cols-3">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#B80000]">
                    <MapPin className="h-4 w-4" />
                    <span>موقع المتجر</span>
                  </div>
                  <p className="text-sm font-semibold text-[#1E0303] leading-6">
                    {settings.address}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#4D8B1E]">
                    <Clock className="h-4 w-4" />
                    <span>أوقات العمل</span>
                  </div>
                  <p className="text-sm font-semibold text-[#1E0303] leading-6">
                    {settings.openingHours}
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#B80000]">
                    <Phone className="h-4 w-4" />
                    <span>للاستفسار والتواصل</span>
                  </div>
                  <p className="text-sm font-semibold text-[#1E0303] tabular-nums" dir="ltr">
                    {settings.phone}
                  </p>
                </div>
              </div>
            </div>
          </section>
        </main>
      )}

      {/* Signature Crimson Flyer Strip + Deep Burgundy-Espresso Footer */}
      <div className="relative z-10 border-t border-white/15 bg-gradient-to-l from-[#B80000] via-[#8F0303] to-[#B80000] text-white print-hide">
        <div className="mx-auto flex max-w-7xl items-center justify-center gap-3 px-4 py-2.5 text-center text-xs sm:text-sm font-bold">
          <Snowflake className="h-3.5 w-3.5 text-[#FDE047] shrink-0" />
          <span>سفرتكم عَمرانة ... مع عِمران مول</span>
          <Snowflake className="h-3.5 w-3.5 text-[#FDE047] shrink-0" />
        </div>
      </div>
      <footer className="relative z-10 border-t border-[#3E0202] bg-[#1E0303] text-white print-hide">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-4 px-4 py-7 text-center sm:flex-row sm:px-6 sm:text-right lg:px-8">
          <div>
            <p className="font-display text-base font-extrabold">{settings.storeName}</p>
            <p className="text-xs text-[#D6C9BE] mt-0.5">
              © {new Date().getFullYear()} {settings.storeName} - {settings.storeSubtitle} — جميع الحقوق محفوظة
            </p>
          </div>

          <div className="flex items-center gap-6 text-xs font-medium text-[#E6DDD5]">
            {!isClosedScreenForCustomer && !isClosedLimitedModeForCustomer && (
              <button
                type="button"
                onClick={() => handleSelectStoreTab('magazine')}
                className="hover:text-[#FDE047] transition-colors cursor-pointer"
              >
                مجلة عروض عمران مول
              </button>
            )}
            {!isClosedScreenForCustomer && (
              <button
                type="button"
                onClick={() =>
                  isClosedLimitedModeForCustomer
                    ? handleScrollToSection('catalog')
                    : handleSelectStoreTab('products')
                }
                className="hover:text-[#FDE047] transition-colors cursor-pointer"
              >
                {isClosedLimitedModeForCustomer ? limitedScopeLabel : 'المنتجات والأقسام'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsQrModalOpen(true)}
              className="hover:text-[#FDE047] transition-colors cursor-pointer"
            >
              رمز QR
            </button>
            {isAdminUnlocked && (
              <button
                type="button"
                onClick={() => {
                  setActiveView('admin');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="hover:text-[#FDE047] transition-colors cursor-pointer"
              >
                لوحة الإدارة
              </button>
            )}
          </div>
        </div>
      </footer>

      {/* Product Details Modal */}
      <ProductDetailModal
        product={selectedProduct}
        categoryName={
          selectedProduct ? categoryMap.get(selectedProduct.categoryId) || 'منتجات متنوعة' : ''
        }
        currency={settings.currency}
        storeName={settings.storeName}
        publicUrl={settings.publicUrl}
        isFavorite={selectedProduct ? favoriteIdSet.has(selectedProduct.id) : false}
        onToggleFavorite={handleToggleFavorite}
        onAddToShoppingList={(prod, qty) =>
          handleAddToShoppingList({ label: prod.name, product: prod, quantity: qty })
        }
        relatedMatches={selectedProductRelated}
        onSelectProduct={(p) => handleOpenProductFromSearch(p, true)}
        offerWindowText={isClosedLimitedModeForCustomer ? '' : offerWindowText}
        onClose={() => setSelectedProduct(null)}
      />

      {/* Emran Mall Smart Assistant Floating Widget */}
      {activeView === 'storefront' && !isClosedScreenForCustomer && (
        <SmartAssistantWidget
          isOpen={isAssistantOpen}
          onToggleOpen={setIsAssistantOpen}
          products={visibleProducts}
          categoryMap={categoryMap}
          currency={settings.currency}
          storeName={settings.storeName}
          shoppingList={shoppingList}
          onAddToShoppingList={handleAddToShoppingList}
          onUpdateShoppingQuantity={handleUpdateShoppingQuantity}
          onToggleShoppingItem={handleToggleShoppingItem}
          onRemoveShoppingItem={handleRemoveShoppingItem}
          onClearShoppingList={handleClearShoppingList}
          onSelectProduct={handleOpenProductFromSearch}
          onChannelUsed={handleRecordChannel}
          onFallbackSearch={(q) => {
            setStoreTab('products');
            setSearchQuery(q);
            handleSubmitSmartSearch(q, 'text');
            window.setTimeout(() => {
              document.getElementById('categories-bar')?.scrollIntoView({ behavior: 'smooth' });
            }, 80);
          }}
        />
      )}

      {/* Owner-only Quick Edit Modal from Storefront */}
      {isAdminUnlocked && (
        <ProductFormModal
          isOpen={quickEditProduct !== null}
          editingProduct={quickEditProduct}
          categories={categories}
          allProducts={products}
          knownBranches={knownBranches}
          savedCountLabels={savedCountLabels}
          onSaveCountLabel={handleSaveCountLabel}
          onRemoveSavedCountLabel={handleRemoveSavedCountLabel}
          currency={settings.currency}
          onClose={() => setQuickEditProduct(null)}
          onSave={(updated) => {
            handleSaveProduct(updated);
            setQuickEditProduct(null);
          }}
        />
      )}

      {/* Owner-only Replace/Edit Flyer Modal */}
      {isAdminUnlocked && (
        <FlyerEditModal
          flyer={editingFlyerIndex !== null ? flyers[editingFlyerIndex] ?? null : null}
          pageNumber={editingFlyerIndex !== null ? editingFlyerIndex + 1 : null}
          onClose={() => setEditingFlyerIndex(null)}
          onSave={handleSaveFlyer}
        />
      )}

      {/* Full-Screen Offer Flyer Lightbox with Next / Previous Navigation */}
      {activeFlyerIndex !== null && flyers[activeFlyerIndex] && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E0303]/90 backdrop-blur-xs p-3 sm:p-6"
          onClick={() => setActiveFlyerIndex(null)}
          role="dialog"
          aria-modal="true"
          aria-label={flyers[activeFlyerIndex].title}
        >
          <div
            className="relative flex max-h-[94vh] w-full max-w-3xl flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Bar */}
            <div className="flex w-full items-center justify-between gap-3 text-white">
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-bold truncate">
                  {flyers[activeFlyerIndex].title}
                </p>
                <p className="text-xs text-white/75 tabular-nums">
                  صفحة {activeFlyerIndex + 1} من {flyers.length}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isAdminUnlocked && (
                  <button
                    type="button"
                    onClick={() => {
                      const idx = activeFlyerIndex;
                      setActiveFlyerIndex(null);
                      setEditingFlyerIndex(idx);
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[#B80000] px-4 text-xs font-bold text-white shadow-lg hover:bg-[#7A0404] cursor-pointer"
                  >
                    <ImagePlus className="h-4 w-4" />
                    <span>استبدال الصورة</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveFlyerIndex(null)}
                  aria-label="إغلاق البوستر"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#1E0303] shadow-lg hover:bg-[#B80000] hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Image + Nav Arrows */}
            <div className="relative flex w-full items-center justify-center">
              <button
                type="button"
                onClick={() =>
                  setActiveFlyerIndex(
                    (activeFlyerIndex - 1 + flyers.length) % flyers.length
                  )
                }
                aria-label="البوستر السابق"
                className="absolute right-2 sm:-right-12 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#1E0303] shadow-lg hover:bg-[#B80000] hover:text-white cursor-pointer"
              >
                <ChevronRight className="h-5 w-5" />
              </button>

              <img
                src={flyers[activeFlyerIndex].imageUrl}
                alt={flyers[activeFlyerIndex].title}
                referrerPolicy="no-referrer"
                className="max-h-[78vh] w-auto rounded-2xl object-contain shadow-2xl"
              />

              <button
                type="button"
                onClick={() =>
                  setActiveFlyerIndex((activeFlyerIndex + 1) % flyers.length)
                }
                aria-label="البوستر التالي"
                className="absolute left-2 sm:-left-12 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#1E0303] shadow-lg hover:bg-[#B80000] hover:text-white cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-white/85">
              {flyers[activeFlyerIndex].subtitle}
            </div>
          </div>
        </div>
      )}

      {/* QR Code Modal */}
      {isQrModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E0303]/70 backdrop-blur-[2px] p-4"
          onClick={() => setIsQrModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="رمز QR للمتجر"
        >
          <div
            className="relative max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-5 sm:p-8 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setIsQrModalOpen(false)}
              aria-label="إغلاق"
              className="print-hide absolute top-4 left-4 flex h-10 w-10 items-center justify-center rounded-full border border-[#E6DDD5] bg-white text-[#1E0303] hover:bg-[#7A0404] hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="mb-6 print-hide">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1E0303]">
                رمز QR الخاص بمتجر {settings.storeName}
              </h2>
              <p className="mt-1 text-sm text-[#523E3A]">
                شارك الرمز مع الزبائن أو اطبعه داخل المتجر وعلى الفواتير والإعلانات.
              </p>
            </div>

            <QRCodePanel
              storeName={settings.storeName}
              storeSubtitle={settings.storeSubtitle}
              publicUrl={settings.publicUrl}
            />
          </div>
        </div>
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          className="fixed bottom-5 left-1/2 z-[70] -translate-x-1/2 px-3 w-full max-w-md sm:max-w-lg print-hide"
          role="status"
          aria-live="polite"
        >
          <div
            className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-xs sm:text-sm font-semibold text-white shadow-xl text-center leading-5 ${
              toast.tone === 'error' ? 'bg-[#B80000]' : 'bg-[#2B0404]'
            }`}
          >
            {toast.tone === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#86EFAC]" />
            )}
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
