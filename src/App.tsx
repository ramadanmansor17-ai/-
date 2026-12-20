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
  getProductStatus,
  getTodayISO,
  isAdminSessionUnlocked,
  isAllowedCategoryWhenClosed,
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
  setAdminSessionUnlocked,
} from './utils/storage';
import { formatOfferWindowArabic, getOfferCountdownSnapshot } from './utils/offerTimer';
import { OfferCountdown } from './components/OfferCountdown';
import { ButtonSnowOverlay, WinterSnowButton } from './components/WinterSnowButton';
import { auth, googleProvider, OWNER_EMAIL } from './lib/firebase';
import {
  deleteCategoryCloud,
  deleteProductCloud,
  deleteProductsBatchCloud,
  saveCategoriesOrderCloud,
  saveCategoryCloud,
  saveFlyerCloud,
  saveFlyersOrderCloud,
  saveProductCloud,
  saveProductsOrderCloud,
  saveStoreSettingsCloud,
  subscribeCategories,
  subscribeFlyers,
  subscribeLimitedCategoriesWhenClosed,
  subscribeLimitedProductsWhenClosed,
  subscribeProducts,
  subscribeStoreSettings,
  syncFullCatalogToCloud,
  updateProductSellingMethodsBatchCloud,
  recordDailyVisit,
  recordProductSearchSelection,
  recordSearchChannelUsage,
  recordSearchQueryStat,
} from './lib/storeSync';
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
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);
  const [isConnectingCloud, setIsConnectingCloud] = useState(false);
  const [cloudAuthError, setCloudAuthError] = useState<string | null>(null);
  const [isSessionUnlocked, setIsSessionUnlocked] = useState<boolean>(() => isAdminSessionUnlocked());
  const [countdownNowMs, setCountdownNowMs] = useState<number>(() => Date.now());
  const [closedModeCategories, setClosedModeCategories] = useState<Category[]>([]);
  const [closedModeProducts, setClosedModeProducts] = useState<Product[]>([]);
  const [closedCloudSynced, setClosedCloudSynced] = useState(false);
  const [requestedAdminTab, setRequestedAdminTab] = useState<{
    tab: AdminTab;
    nonce: number;
  } | null>(null);

  const cloudCategoryIdsRef = useRef<Set<string>>(new Set());
  const cloudProductIdsRef = useRef<Set<string>>(new Set());
  const cloudFlyerIdsRef = useRef<Set<string>>(new Set());

  const isCloudAdmin = Boolean(
    authReady &&
      firebaseUser &&
      firebaseUser.emailVerified &&
      firebaseUser.email?.toLowerCase() === OWNER_EMAIL
  );
  const isAdminUnlocked = isSessionUnlocked;

  const offerSnapshot = useMemo(
    () => getOfferCountdownSnapshot(settings.offerStartAt, settings.offerEndAt, countdownNowMs),
    [settings.offerStartAt, settings.offerEndAt, countdownNowMs]
  );
  const isOfferCountdownEnded = offerSnapshot.phase === 'ended';
  const isStoreClosed = Boolean(settings.isStoreClosed);
  const isStoreEffectivelyClosed = isStoreClosed || isOfferCountdownEnded;
  const closedMessage = settings.closedMessage?.trim() || 'الرجاء الانتظار لحين وضع العروض';
  const isClosedLimitedModeForCustomer = isStoreEffectivelyClosed && !isAdminUnlocked;

  const [activeView, setActiveView] = useState<ActiveView>('storefront');
  const [storeTab, setStoreTab] = useState<'magazine' | 'products'>('magazine');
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

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Keep latest navigation & overlay state available to the mobile back-button handler
  const navStateRef = useRef({
    activeView,
    storeTab,
    selectedCategoryId,
    isClosedLimitedModeForCustomer,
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
    storeTab,
    selectedCategoryId,
    isClosedLimitedModeForCustomer,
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
        setStoreTab(s.isClosedLimitedModeForCustomer ? 'products' : 'magazine');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (s.storeTab === 'products' && s.selectedCategoryId !== 'all') {
        setSelectedCategoryId('all');
      } else if (s.storeTab === 'products' && !s.isClosedLimitedModeForCustomer) {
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

  // Real-time public subscription for store lock status & public contact settings
  useEffect(() => {
    const unsubscribe = subscribeStoreSettings(
      (cloudSettings) => {
        if (cloudSettings) {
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
  }, []);

  // Automatically transition storefront to closed mode the instant the offer countdown finishes
  useEffect(() => {
    const snap = getOfferCountdownSnapshot(settings.offerStartAt, settings.offerEndAt);
    if (snap.phase === 'unscheduled' || snap.phase === 'ended') {
      setCountdownNowMs(Date.now());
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
  }, [settings.offerStartAt, settings.offerEndAt, countdownNowMs]);

  // Real-time catalog subscriptions:
  // - Open store or Cloud Admin: full catalog + magazine flyers
  // - Closed store for public visitors: ONLY Special Offers & Vegetables & Fruits (flyers stay unsubscribed)
  const shouldSubscribeFullCatalog = settingsSynced && (!settings.isStoreClosed || isCloudAdmin);
  useEffect(() => {
    if (!settingsSynced) return;

    if (shouldSubscribeFullCatalog) {
      setClosedCloudSynced(false);
      const unsubCategories = subscribeCategories((cloudCategories) => {
        cloudCategoryIdsRef.current = new Set(cloudCategories.map((c) => c.id));
        if (cloudCategories.length > 0) {
          const specialDef = DEFAULT_CATEGORIES.find((c) => c.id === 'cat-special');
          const hasSpecial =
            !specialDef ||
            cloudCategories.some(
              (c) => c.id === specialDef.id || c.name.trim() === specialDef.name.trim()
            );
          const merged = hasSpecial || !specialDef ? cloudCategories : [specialDef, ...cloudCategories];
          setCategories(merged);
          saveCategories(merged);
        }
      });

      const unsubProducts = subscribeProducts((cloudProducts) => {
        cloudProductIdsRef.current = new Set(cloudProducts.map((p) => p.id));
        if (cloudProducts.length > 0) {
          setProducts(cloudProducts);
          saveProducts(cloudProducts);
        }
      });

      const unsubFlyers = subscribeFlyers((cloudFlyers) => {
        cloudFlyerIdsRef.current = new Set(cloudFlyers.map((f) => f.id));
        if (cloudFlyers.length > 0) {
          setFlyers(cloudFlyers);
          saveFlyers(cloudFlyers);
        }
      });

      return () => {
        unsubCategories();
        unsubProducts();
        unsubFlyers();
      };
    }

    // Store is locked in Firestore and viewer is not Google-authenticated Cloud Admin:
    // subscribe ONLY to Special Offers & Vegetables & Fruits without overwriting local full backup.
    let catsLoaded = false;
    let prodsLoaded = false;
    const markSynced = () => {
      if (catsLoaded && prodsLoaded) setClosedCloudSynced(true);
    };

    const unsubLimitedCats = subscribeLimitedCategoriesWhenClosed(
      (cloudCats) => {
        catsLoaded = true;
        setClosedModeCategories(cloudCats);
        markSynced();
      },
      () => {
        catsLoaded = true;
        markSynced();
      }
    );

    const unsubLimitedProds = subscribeLimitedProductsWhenClosed(
      (cloudProds) => {
        prodsLoaded = true;
        setClosedModeProducts(cloudProds);
        markSynced();
      },
      () => {
        prodsLoaded = true;
        markSynced();
      }
    );

    return () => {
      unsubLimitedCats();
      unsubLimitedProds();
    };
  }, [settingsSynced, shouldSubscribeFullCatalog]);

  // Keyboard navigation for the full-screen posters lightbox
  useEffect(() => {
    if (activeFlyerIndex === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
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

  // Persist changes safely to localStorage
  const commitProducts = useCallback(
    (next: Product[]) => {
      setProducts(next);
      const ok = saveProducts(next);
      if (!ok) {
        notify('امتلأت مساحة التخزين المحلية. يرجى تصدير نسخة احتياطية أو تقليل حجم الصور.', 'error');
      }
    },
    [notify]
  );

  const commitCategories = useCallback((next: Category[]) => {
    setCategories(next);
    saveCategories(next);
  }, []);

  const commitFlyers = useCallback(
    (next: OfferFlyer[]) => {
      setFlyers(next);
      const ok = saveFlyers(next);
      if (!ok) {
        notify('امتلأت مساحة التخزين المحلية. يرجى استخدام صورة أصغر حجماً أو رابط صورة.', 'error');
      }
    },
    [notify]
  );

  const commitSettings = useCallback(
    (next: StoreSettings, onCloudSuccessMessage?: string) => {
      setSettings(next);
      saveSettings(next);
      if (isCloudAdmin) {
        void saveStoreSettingsCloud(next)
          .then(() => {
            if (onCloudSuccessMessage) notify(onCloudSuccessMessage);
          })
          .catch(() => {
            notify('تعذّر حفظ حالة الموقع على السحابة. يرجى التحقق من الاتصال وإعادة المحاولة.', 'error');
          });
      } else if (onCloudSuccessMessage) {
        notify('اضغط «ربط حساب Google للمالك» أعلى لوحة الإدارة ليصل القفل لكل الزبائن.', 'error');
      }
    },
    [isCloudAdmin, notify]
  );

  const allowedClosedCategories = useMemo(
    () => categories.filter((c) => isAllowedCategoryWhenClosed(c)),
    [categories]
  );

  const displayCategories = useMemo(() => {
    if (!isClosedLimitedModeForCustomer) return categories;
    if (isStoreClosed && !isCloudAdmin && closedCloudSynced) {
      return closedModeCategories.length > 0 ? closedModeCategories : allowedClosedCategories;
    }
    return allowedClosedCategories;
  }, [
    isClosedLimitedModeForCustomer,
    categories,
    isStoreClosed,
    isCloudAdmin,
    closedCloudSynced,
    closedModeCategories,
    allowedClosedCategories,
  ]);

  const allowedClosedCategoryIdSet = useMemo(
    () => new Set(displayCategories.map((c) => c.id)),
    [displayCategories]
  );

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    displayCategories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [displayCategories]);

  const sourceProductsForCustomer = useMemo(() => {
    if (isClosedLimitedModeForCustomer && isStoreClosed && !isCloudAdmin && closedCloudSynced) {
      return closedModeProducts;
    }
    return products;
  }, [
    isClosedLimitedModeForCustomer,
    isStoreClosed,
    isCloudAdmin,
    closedCloudSynced,
    closedModeProducts,
    products,
  ]);

  const knownBranches = useMemo(
    () => collectKnownBranches(settings.branches, sourceProductsForCustomer),
    [settings.branches, sourceProductsForCustomer]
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

  // Customer-facing visible products (auto-hides inactive, expired, upcoming, and — when closed — anything outside Special Offers & Produce)
  const visibleProducts = useMemo(() => {
    return sourceProductsForCustomer.filter((p) => {
      if (getProductStatus(p) !== 'active') return false;
      if (isClosedLimitedModeForCustomer) {
        return allowedClosedCategoryIdSet.has(p.categoryId);
      }
      return true;
    });
  }, [sourceProductsForCustomer, isClosedLimitedModeForCustomer, allowedClosedCategoryIdSet]);

  // Ensure customers in closed mode are immediately scoped to Products (no Magazine/hidden category/hidden modal)
  useEffect(() => {
    if (!isClosedLimitedModeForCustomer) return;
    setStoreTab('products');
    setActiveFlyerIndex(null);
    setLastImageSearch(null);
    setOnlySpecial(false);
    if (selectedCategoryId !== 'all' && !allowedClosedCategoryIdSet.has(selectedCategoryId)) {
      setSelectedCategoryId('all');
    }
    if (selectedProduct && !allowedClosedCategoryIdSet.has(selectedProduct.categoryId)) {
      setSelectedProduct(null);
    }
  }, [isClosedLimitedModeForCustomer, allowedClosedCategoryIdSet, selectedCategoryId, selectedProduct]);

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
    const hasRemovedLegacy = products.some((p) => LEGACY_REMOVED_IDS.has(p.id));
    const missingNewEdition =
      !products.some((p) => p.id === 'prod-lamb-syrian') ||
      !flyers.some((f) => f.id === 'flyer-meat-syrian');
    return hasRemovedLegacy || (missingNewEdition && products.length > 0 && cloudProductIdsRef.current.size > 0);
  }, [products, flyers]);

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
    const resolvedTab = isClosedLimitedModeForCustomer ? 'products' : tab;
    setStoreTab(resolvedTab);
    if (activeView !== 'storefront') {
      setActiveView('storefront');
    }
    if (shouldScroll) {
      window.setTimeout(() => {
        document
          .getElementById(isClosedLimitedModeForCustomer ? 'catalog' : 'store-tabs')
          ?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    }
  };

  // Admin handlers
  const handleSaveProduct = (product: Product) => {
    const exists = products.some((p) => p.id === product.id);
    const next = exists
      ? products.map((p) => (p.id === product.id ? product : p))
      : [product, ...products];
    const targetSortOrder = Math.max(0, next.findIndex((p) => p.id === product.id));
    commitProducts(next);

    // Remember newly entered branch names & custom count phrases automatically inside settings
    let nextSettings = settings;
    let shouldUpdateSettings = false;
    if (product.availableBranches && product.availableBranches.length > 0) {
      const currentBranches = normalizeBranchList(settings.branches, 20);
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
      const currentLabels = normalizeSavedCountLabels(settings.savedCountLabels, 30);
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

    if (isCloudAdmin) {
      if (product.imageUrl.length > 300000) {
        notify('تم الحفظ محلياً فقط لأن حجم الصورة كبير جداً للسحابة. يرجى اختيار صورة أصغر.', 'error');
        return;
      }
      const catIndex = categories.findIndex((c) => c.id === product.categoryId);
      const catObj = catIndex >= 0 ? categories[catIndex] : undefined;
      const categoryToEnsure =
        catObj && !cloudCategoryIdsRef.current.has(catObj.id)
          ? { category: catObj, sortOrder: catIndex }
          : undefined;

      void saveProductCloud(
        product,
        targetSortOrder,
        cloudProductIdsRef.current.has(product.id),
        categoryToEnsure
      )
        .then(() => {
          cloudProductIdsRef.current.add(product.id);
          if (catObj) cloudCategoryIdsRef.current.add(catObj.id);
        })
        .catch(() => {
          notify('تعذّر مزامنة المنتج مع السحابة. يرجى المحاولة مرة أخرى.', 'error');
        });
    }
    notify(exists ? 'تم حفظ تعديلات المنتج وظهوره للزبائن.' : 'تمت إضافة المنتج ونشره للزبائن.');
  };

  const handleDeleteProduct = (productId: string) => {
    commitProducts(products.filter((p) => p.id !== productId));
    if (isCloudAdmin && cloudProductIdsRef.current.has(productId)) {
      void deleteProductCloud(productId)
        .then(() => {
          cloudProductIdsRef.current.delete(productId);
        })
        .catch(() => {
          notify('تعذّر حذف المنتج من السحابة.', 'error');
        });
    }
    notify('تم حذف المنتج.');
  };

  const handleToggleProductActive = (productId: string) => {
    const target = products.find((p) => p.id === productId);
    if (!target) return;
    const updatedProduct: Product = {
      ...target,
      isActive: !target.isActive,
      updatedAt: new Date().toISOString(),
    };
    const next = products.map((p) => (p.id === productId ? updatedProduct : p));
    const sortOrder = Math.max(0, next.findIndex((p) => p.id === productId));
    commitProducts(next);

    if (isCloudAdmin) {
      const catIndex = categories.findIndex((c) => c.id === updatedProduct.categoryId);
      const catObj = catIndex >= 0 ? categories[catIndex] : undefined;
      const categoryToEnsure =
        catObj && !cloudCategoryIdsRef.current.has(catObj.id)
          ? { category: catObj, sortOrder: catIndex }
          : undefined;
      void saveProductCloud(
        updatedProduct,
        sortOrder,
        cloudProductIdsRef.current.has(productId),
        categoryToEnsure
      ).catch(() => {
        notify('تعذّر تحديث حالة المنتج على السحابة.', 'error');
      });
    }
    notify('تم تحديث حالة ظهور المنتج.');
  };

  const handleDeleteExpiredProducts = () => {
    const expiredIds = products
      .filter((p) => getProductStatus(p) === 'expired')
      .map((p) => p.id);
    const next = products.filter((p) => getProductStatus(p) !== 'expired');
    commitProducts(next);
    if (isCloudAdmin) {
      const cloudExpired = expiredIds.filter((id) => cloudProductIdsRef.current.has(id));
      if (cloudExpired.length > 0) {
        void deleteProductsBatchCloud(cloudExpired)
          .then(() => {
            cloudExpired.forEach((id) => cloudProductIdsRef.current.delete(id));
          })
          .catch(() => {
            notify('تعذّر حذف بعض العروض المنتهية من السحابة.', 'error');
          });
      }
    }
    notify('تم حذف جميع العروض المنتهية.');
  };

  const handleSaveCategory = (category: Category) => {
    const exists = categories.some((c) => c.id === category.id);
    const next = exists
      ? categories.map((c) => (c.id === category.id ? category : c))
      : [...categories, category];
    const sortOrder = Math.max(0, next.findIndex((c) => c.id === category.id));
    commitCategories(next);
    if (isCloudAdmin) {
      void saveCategoryCloud(category, sortOrder)
        .then(() => {
          cloudCategoryIdsRef.current.add(category.id);
        })
        .catch(() => {
          notify('تعذّر حفظ القسم على السحابة.', 'error');
        });
    }
  };

  const handleDeleteCategory = (categoryId: string) => {
    if (categories.length <= 1) return;
    const remaining = categories.filter((c) => c.id !== categoryId);
    const fallbackId = remaining[0].id;
    commitCategories(remaining);
    const updatedProducts = products.map((p) =>
      p.categoryId === categoryId ? { ...p, categoryId: fallbackId } : p
    );
    commitProducts(updatedProducts);
    if (selectedCategoryId === categoryId) setSelectedCategoryId('all');

    if (isCloudAdmin) {
      void (async () => {
        try {
          await saveCategoriesOrderCloud(remaining);
          await saveProductsOrderCloud(updatedProducts);
          if (cloudCategoryIdsRef.current.has(categoryId)) {
            await deleteCategoryCloud(categoryId);
            cloudCategoryIdsRef.current.delete(categoryId);
          }
        } catch {
          notify('تعذّر تحديث الأقسام على السحابة.', 'error');
        }
      })();
    }
    notify('تم حذف القسم ونقل منتجاته بنجاح.');
  };

  const handleMoveCategory = (categoryId: string, direction: 'prev' | 'next') => {
    const idx = categories.findIndex((c) => c.id === categoryId);
    if (idx === -1) return;
    const targetIdx = direction === 'prev' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const next = [...categories];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    commitCategories(next);
    if (isCloudAdmin) {
      void saveCategoriesOrderCloud(next).catch(() => {
        notify('تعذّر حفظ ترتيب الأقسام على السحابة.', 'error');
      });
    }
  };

  const handleReorderCategory = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const sourceIdx = categories.findIndex((c) => c.id === sourceId);
    const targetIdx = categories.findIndex((c) => c.id === targetId);
    if (sourceIdx === -1 || targetIdx === -1) return;
    const next = [...categories];
    const [moved] = next.splice(sourceIdx, 1);
    next.splice(targetIdx, 0, moved);
    commitCategories(next);
    if (isCloudAdmin) {
      void saveCategoriesOrderCloud(next).catch(() => {
        notify('تعذّر حفظ ترتيب الأقسام على السحابة.', 'error');
      });
    }
  };

  const handleMoveProductRelative = (
    productId: string,
    direction: 'prev' | 'next',
    visibleIds: string[]
  ) => {
    const posInVisible = visibleIds.indexOf(productId);
    if (posInVisible === -1) return;
    const neighborPos = direction === 'prev' ? posInVisible - 1 : posInVisible + 1;
    if (neighborPos < 0 || neighborPos >= visibleIds.length) return;
    const neighborId = visibleIds[neighborPos];
    const idxA = products.findIndex((p) => p.id === productId);
    const idxB = products.findIndex((p) => p.id === neighborId);
    if (idxA === -1 || idxB === -1) return;
    const next = [...products];
    [next[idxA], next[idxB]] = [next[idxB], next[idxA]];
    commitProducts(next);
    if (isCloudAdmin) {
      void saveProductsOrderCloud(next).catch(() => {
        notify('تعذّر حفظ ترتيب الأصناف على السحابة.', 'error');
      });
    }
  };

  const handleReorderProduct = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const sourceIdx = products.findIndex((p) => p.id === sourceId);
    const targetIdx = products.findIndex((p) => p.id === targetId);
    if (sourceIdx === -1 || targetIdx === -1) return;
    const next = [...products];
    const [moved] = next.splice(sourceIdx, 1);
    next.splice(targetIdx, 0, moved);
    commitProducts(next);
    if (isCloudAdmin) {
      void saveProductsOrderCloud(next).catch(() => {
        notify('تعذّر حفظ ترتيب الأصناف على السحابة.', 'error');
      });
    }
  };

  const handleImportBackup = (data: {
    categories: Category[];
    products: Product[];
    settings: StoreSettings;
  }) => {
    commitCategories(data.categories);
    commitProducts(data.products);
    commitSettings(data.settings);
    if (isCloudAdmin) {
      const nextProdIds = new Set(data.products.map((p) => p.id));
      const staleProdIds = Array.from(cloudProductIdsRef.current).filter((id) => !nextProdIds.has(id));
      void syncFullCatalogToCloud(data.settings, data.categories, data.products, flyers, staleProdIds)
        .then(() => {
          cloudCategoryIdsRef.current = new Set(data.categories.map((c) => c.id));
          cloudProductIdsRef.current = nextProdIds;
          notify('تمت مزامنة النسخة المستوردة مع السحابة.');
        })
        .catch(() => {
          notify('تعذّر رفع النسخة المستوردة للسحابة.', 'error');
        });
    }
  };

  const handleResetDemoData = () => {
    const nextCategories = categories.length > 0 ? [...categories] : [...DEFAULT_CATEGORIES];
    for (const def of DEFAULT_CATEGORIES) {
      if (!nextCategories.some((c) => c.id === def.id || c.name.trim() === def.name.trim())) {
        if (def.id === 'cat-special') {
          nextCategories.unshift(def);
        } else {
          nextCategories.push(def);
        }
      }
    }
    commitCategories(nextCategories);
    commitProducts(INITIAL_PRODUCTS);
    commitFlyers(OFFER_FLYERS);
    if (isCloudAdmin) {
      const nextProdIds = new Set(INITIAL_PRODUCTS.map((p) => p.id));
      const nextFlyerIds = new Set(OFFER_FLYERS.map((f) => f.id));
      const staleProdIds = Array.from(cloudProductIdsRef.current).filter((id) => !nextProdIds.has(id));
      const staleFlyerIds = Array.from(cloudFlyerIdsRef.current).filter((id) => !nextFlyerIds.has(id));
      setIsSyncingCloud(true);
      void syncFullCatalogToCloud(
        settings,
        nextCategories,
        INITIAL_PRODUCTS,
        OFFER_FLYERS,
        staleProdIds,
        staleFlyerIds
      )
        .then(() => {
          cloudCategoryIdsRef.current = new Set(nextCategories.map((c) => c.id));
          cloudProductIdsRef.current = nextProdIds;
          cloudFlyerIdsRef.current = nextFlyerIds;
          notify('تم استبدال العروض القديمة بنشرة 19–20/12 الجديدة (23 صفحة و103 منتج) على السحابة بنجاح.');
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
            notify('تعذّر الحفظ على السحابة بسبب الصلاحيات. تأكد من ربط حساب Google للمالك ثم حاول مجدداً.', 'error');
          } else {
            notify('تم تحديث العروض محلياً، لكن تعذّرت مزامنتها مع السحابة. تحقق من الاتصال وحاول مجدداً.', 'error');
          }
        })
        .finally(() => {
          setIsSyncingCloud(false);
        });
      return;
    }
    notify('تم تطبيق العروض محلياً فقط — اربط حساب Google للمالك أعلى لوحة الإدارة ثم اضغط «نشر العروض الجديدة الآن».', 'error');
  };

  const handleSyncAllToCloud = async () => {
    if (!isCloudAdmin) {
      notify('يرجى تسجيل الدخول بحساب المالك أولاً.', 'error');
      return;
    }
    setIsSyncingCloud(true);
    try {
      const nextProductIds = new Set(products.map((p) => p.id));
      const nextFlyerIds = new Set(flyers.map((f) => f.id));
      const staleProductIds = Array.from(cloudProductIdsRef.current).filter(
        (id) => !nextProductIds.has(id)
      );
      const staleFlyerIds = Array.from(cloudFlyerIdsRef.current).filter(
        (id) => !nextFlyerIds.has(id)
      );
      await syncFullCatalogToCloud(
        settings,
        categories,
        products,
        flyers,
        staleProductIds,
        staleFlyerIds
      );
      cloudCategoryIdsRef.current = new Set(categories.map((c) => c.id));
      cloudProductIdsRef.current = nextProductIds;
      cloudFlyerIdsRef.current = nextFlyerIds;
      notify('تم رفع جميع العروض والأقسام والمجلة إلى السحابة بنجاح.');
    } catch {
      notify('تعذّر رفع البيانات إلى السحابة. يرجى المحاولة مرة أخرى.', 'error');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  const handleApplyReviewedSellingMethods = async () => {
    const updates: Array<{ id: string; sellingMethod: SellingMethod }> = [];
    const nextProducts = products.map((product) => {
      if (isValidSellingMethod(product.sellingMethod)) return product;
      const reviewed = REVIEWED_PRODUCT_SELLING_METHODS[product.id];
      if (!reviewed) return product;
      updates.push({ id: product.id, sellingMethod: reviewed });
      return { ...product, sellingMethod: reviewed };
    });

    if (updates.length === 0) {
      notify('جميع المنتجات المعتمدة تحتوي بالفعل على طريقة بيع محددة.');
      return;
    }

    commitProducts(nextProducts);

    if (isCloudAdmin) {
      setIsSyncingCloud(true);
      try {
        await updateProductSellingMethodsBatchCloud(updates);
        notify(`تم حفظ طرق البيع المعتمدة لـ ${updates.length} منتج في السحابة بنجاح.`);
      } catch {
        notify('تم الحفظ محلياً، لكن تعذّر تحديث السحابة حالياً. حاول مجدداً.', 'error');
      } finally {
        setIsSyncingCloud(false);
      }
      return;
    }

    notify(
      `تم تحديث ${updates.length} منتج محلياً — اربط حساب Google للمالك لحفظ التحديث في السحابة.`
    );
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
      notify('تم تفعيل المزامنة السحابية بنجاح! يمكنك الآن قفل الموقع أو تشغيله لجميع الزبائن.');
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
    setAdminSessionUnlocked(true);
    notify('مرحباً بك في لوحة تحكم الإدارة.');
  };

  const handleMoveFlyer = (flyerId: string, direction: 'prev' | 'next') => {
    const idx = flyers.findIndex((f) => f.id === flyerId);
    if (idx === -1) return;
    const targetIdx = direction === 'prev' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= flyers.length) return;
    const next = [...flyers];
    [next[idx], next[targetIdx]] = [next[targetIdx], next[idx]];
    commitFlyers(next);
    if (isCloudAdmin) {
      void saveFlyersOrderCloud(next).catch(() => {
        notify('تعذّر حفظ ترتيب المجلة على السحابة.', 'error');
      });
    }
  };

  const handleReorderFlyer = (sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    const sourceIdx = flyers.findIndex((f) => f.id === sourceId);
    const targetIdx = flyers.findIndex((f) => f.id === targetId);
    if (sourceIdx === -1 || targetIdx === -1) return;
    const next = [...flyers];
    const [moved] = next.splice(sourceIdx, 1);
    next.splice(targetIdx, 0, moved);
    commitFlyers(next);
    if (isCloudAdmin) {
      void saveFlyersOrderCloud(next).catch(() => {
        notify('تعذّر حفظ ترتيب المجلة على السحابة.', 'error');
      });
    }
  };

  const handleSaveFlyer = (updated: OfferFlyer) => {
    const next = flyers.map((f) => (f.id === updated.id ? updated : f));
    const sortOrder = Math.max(0, next.findIndex((f) => f.id === updated.id));
    commitFlyers(next);
    setEditingFlyerIndex(null);
    if (isCloudAdmin) {
      if (updated.imageUrl.length > 300000) {
        notify('تم الحفظ محلياً فقط لأن حجم الصورة كبير جداً للسحابة.', 'error');
        return;
      }
      void saveFlyerCloud(updated, sortOrder, cloudFlyerIdsRef.current.has(updated.id))
        .then(() => {
          cloudFlyerIdsRef.current.add(updated.id);
        })
        .catch(() => {
          notify('تعذّر حفظ صفحة المجلة على السحابة.', 'error');
        });
    }
    notify('تم تحديث صفحة المجلة وحفظها بنجاح.');
  };

  const handleLogout = () => {
    setIsSessionUnlocked(false);
    setAdminSessionUnlocked(false);
    void signOut(auth);
    setQuickEditProduct(null);
    setIsReorderMode(false);
    setIsFlyerReorderMode(false);
    setEditingFlyerIndex(null);
    setActiveView('storefront');
    notify('تم تسجيل الخروج بنجاح.');
  };

  const handleToggleStoreClosed = () => {
    const nextClosed = !isStoreClosed;
    commitSettings(
      {
        ...settings,
        isStoreClosed: nextClosed,
        closedMessage,
      },
      nextClosed
        ? 'تم قفل الموقع — يتبقى للزبائن فقط العروض الخاصة وقسم الخضار والفواكه.'
        : isOfferCountdownEnded
          ? 'تم فتح القفل اليدوي، لكن عداد العرض منتهٍ حالياً — حدّث وقت العرض لفتح كامل الموقع.'
          : 'تم تشغيل الموقع وإظهار جميع العروض للزبائن.'
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F0F5FB] text-[#1E0303]">
      <Navbar
        storeName={settings.storeName}
        activeView={activeView}
        storeTab={storeTab}
        isClosedLimitedMode={isClosedLimitedModeForCustomer}
        onSelectStoreTab={(tab) => handleSelectStoreTab(tab)}
        onNavigateStore={() => {
          setActiveView('storefront');
          setStoreTab(isClosedLimitedModeForCustomer ? 'products' : 'magazine');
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
              onDeleteCategory={handleDeleteCategory}
              onMoveCategory={handleMoveCategory}
              onReorderCategory={handleReorderCategory}
              onMoveProduct={handleMoveProductRelative}
              onReorderProduct={handleReorderProduct}
              onSaveSettings={commitSettings}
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
              isConnectingCloud={isConnectingCloud}
              onConnectOwnerGoogle={handleConnectOwnerGoogle}
              hasOutdatedCloudCatalog={hasOutdatedCloudCatalog}
              isOfferCountdownEnded={isOfferCountdownEnded}
              requestedTab={requestedAdminTab}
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
                      ? `الموقع مقفل حالياً يدوياً أمام الزبائن — يتبقى لهم فقط العروض الخاصة وقسم الخضار والفواكه، والباقي مخفي عنهم (رسالة القفل: «${closedMessage}»). أنت تشاهد كامل العروض كمدير.`
                      : 'انتهى وقت عداد العرض وتم إغلاق الموقع تلقائياً أمام الزبائن — يتبقى لهم فقط العروض الخاصة وقسم الخضار والفواكه، والباقي مخفي عنهم. أنت تشاهد كامل العروض كمدير.'}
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
                    <button
                      type="button"
                      onClick={handleToggleStoreClosed}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#4D8B1E] px-4 py-2 text-xs font-bold text-white hover:bg-[#3A6B15] cursor-pointer whitespace-nowrap"
                    >
                      <Unlock className="h-3.5 w-3.5" />
                      <span>{isOfferCountdownEnded ? 'فتح القفل اليدوي' : 'تشغيل الموقع وإظهار العروض'}</span>
                    </button>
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

            <div className="relative mx-auto max-w-7xl px-4 pt-8 pb-16 sm:px-6 sm:pt-12 sm:pb-24 lg:px-8 lg:pt-14 lg:pb-28">
              <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between md:gap-8">
                <div className="flex-1 min-w-0">
                  {/* Top row on mobile keeps the logo big in the top-left corner opposite the badge & headline */}
                  <div className="flex items-start justify-between gap-2 sm:gap-5">
                    <div className="min-w-0 flex-1 max-w-2xl pt-2 sm:pt-1">
                      <div className="mb-3 flex flex-wrap items-center gap-2.5">
                        {!isClosedLimitedModeForCustomer ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/12 px-3 py-1 text-[11px] sm:text-xs font-bold tracking-wider text-white backdrop-blur-xs">
                            <Snowflake className="h-3.5 w-3.5 text-[#FDE047]" />
                            <span dir="ltr">EMRAN BIG SALE · 19–20 / 12</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FDE047]/45 bg-[#1E0303]/60 px-3 py-1 text-[11px] sm:text-xs font-bold text-[#FDE047] backdrop-blur-xs">
                            <Lock className="h-3.5 w-3.5" />
                            <span>العروض الخاصة والخضار والفواكه فقط</span>
                          </span>
                        )}
                        <p className="text-xs sm:text-sm font-bold tracking-[0.12em] text-[#FDE047]">
                          {settings.storeSubtitle}
                        </p>
                      </div>
                      <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-extrabold leading-[1.2] tracking-tight text-white [text-wrap:balance] drop-shadow-[0_2px_10px_rgba(30,3,3,0.45)]">
                        {isClosedLimitedModeForCustomer
                          ? `العروض الخاصة وقسم الخضار والفواكه في ${settings.storeName}`
                          : `أحدث عروض وأسعار ${settings.storeName} بين يديك`}
                      </h1>
                    </div>

                    {/* Mobile logo — larger, top-left corner, no white card box */}
                    <div className="md:hidden relative shrink-0 -mt-2 -ml-1 flex items-center justify-center">
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -inset-4 rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.96)_0%,rgba(255,255,255,0.88)_58%,rgba(255,255,255,0.32)_82%,transparent_100%)]"
                      />
                      <img
                        src="/assets/emran_hero_logo_nobg.png"
                        alt={`شعار ${settings.storeName}`}
                        decoding="async"
                        className="relative w-[132px] sm:w-[162px] h-auto object-contain drop-shadow-[0_2px_6px_rgba(255,255,255,0.85)]"
                      />
                    </div>
                  </div>

                  {isClosedLimitedModeForCustomer ? (
                    <div className="mt-3.5 space-y-2.5">
                      <div className="inline-flex max-w-xl items-center gap-2 rounded-xl border border-[#FDE047]/45 bg-[#1E0303]/60 px-3.5 py-2.5 text-xs sm:text-sm font-bold text-white backdrop-blur-xs shadow-sm">
                        {isStoreClosed ? (
                          <Lock className="h-4 w-4 shrink-0 text-[#FDE047]" />
                        ) : (
                          <Clock className="h-4 w-4 shrink-0 text-[#FDE047]" />
                        )}
                        <span>
                          {isStoreClosed
                            ? `${closedMessage} — يتوفر حالياً العروض الخاصة وقسم الخضار والفواكه فقط.`
                            : 'انتهى وقت العرض العام — يتوفر حالياً العروض الخاصة وقسم الخضار والفواكه فقط.'}
                        </span>
                      </div>
                      {!isStoreClosed && settings.showOfferCountdown !== false && (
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
                    {isClosedLimitedModeForCustomer
                      ? 'يمكنكم الآن تصفّح أصناف العروض الخاصة وقسم الخضار والفواكه الطازجة بانتظار إطلاق نشرة العروض القادمة.'
                      : 'تصفّح جميع المنتجات الطازجة والمواد التموينية والعروض الخاصة مباشرة من كاميرا هاتفك دون الحاجة لتحميل أي تطبيق أو إنشاء حساب.'}
                  </p>

                  <div className="mt-7 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
                    {!isClosedLimitedModeForCustomer && (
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
                    <button
                      type="button"
                      onClick={() =>
                        isClosedLimitedModeForCustomer
                          ? handleScrollToSection('catalog')
                          : handleSelectStoreTab('products')
                      }
                      className={`inline-flex min-w-0 items-center justify-center gap-1.5 sm:gap-2 rounded-xl px-3 sm:px-5 py-3 text-xs sm:text-sm font-semibold transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
                        isClosedLimitedModeForCustomer
                          ? 'col-span-2 sm:col-span-1 bg-white font-extrabold text-[#8F0303] shadow-sm hover:bg-[#FEF3C7]'
                          : 'border border-white/35 bg-[#1E0303]/35 text-white backdrop-blur-xs hover:bg-white/15'
                      }`}
                    >
                      <LayoutGrid
                        className={`h-4 w-4 shrink-0 ${
                          isClosedLimitedModeForCustomer ? 'text-[#B80000]' : 'text-[#FDE047]'
                        }`}
                      />
                      <span className="truncate">
                        {isClosedLimitedModeForCustomer
                          ? 'العروض الخاصة والخضار والفواكه'
                          : 'المنتجات منفصلة'}{' '}
                        <span className="tabular-nums">({visibleProducts.length})</span>
                      </span>
                    </button>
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
                <div className="hidden md:flex shrink-0 self-start -mt-4 lg:-mt-6 -ml-2 items-center justify-center relative">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-10 rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.97)_0%,rgba(255,255,255,0.90)_56%,rgba(255,255,255,0.34)_80%,transparent_100%)]"
                  />
                  <img
                    src="/assets/emran_hero_logo_nobg.png"
                    alt={`شعار ${settings.storeName}`}
                    decoding="async"
                    className="relative w-[250px] lg:w-[320px] xl:w-[350px] h-auto object-contain drop-shadow-[0_2px_10px_rgba(255,255,255,0.9)] transition-transform duration-300 hover:scale-[1.03]"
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

          {/* Top Standalone Switcher: hidden in closed mode so magazine tab disappears completely */}
          {!isClosedLimitedModeForCustomer && (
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
                    aria-selected={storeTab === 'magazine'}
                    onClick={() => handleSelectStoreTab('magazine', false)}
                    className={`relative overflow-hidden flex min-w-0 sm:flex-none items-center justify-center gap-1.5 sm:gap-2 rounded-xl px-2.5 sm:px-5 py-2.5 sm:py-3 text-xs sm:text-sm font-extrabold leading-tight transition-all cursor-pointer ${
                      storeTab === 'magazine'
                        ? 'bg-[#B80000] text-white shadow-sm'
                        : 'emran-cta-glow border border-[#BAE6FD]/70 bg-gradient-to-l from-[#0284C7] via-[#0369A1] to-[#1E3A8A] text-white hover:brightness-110'
                    }`}
                  >
                    {storeTab !== 'magazine' && <ButtonSnowOverlay />}
                    <Images
                      className={`relative h-4 w-4 shrink-0 ${
                        storeTab === 'magazine' ? 'text-white' : 'text-[#FDE047]'
                      }`}
                    />
                    <span className="relative truncate drop-shadow-[0_1px_2px_rgba(12,35,64,0.35)]">
                      <span className="sm:hidden">مجلة عمران مول</span>
                      <span className="hidden sm:inline">مجلة عروض عمران مول</span>
                    </span>
                    <span
                      className={`relative shrink-0 text-[11px] sm:text-xs font-bold tabular-nums ${
                        storeTab === 'magazine' ? 'text-white/85' : 'text-[#E0F2FE]'
                      }`}
                    >
                      ({flyers.length})
                    </span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={storeTab === 'products'}
                    onClick={() => handleSelectStoreTab('products', false)}
                    className={`relative overflow-hidden flex min-w-0 sm:flex-none items-center justify-center gap-1.5 sm:gap-2 rounded-xl px-2.5 sm:px-5 py-2.5 sm:py-3 text-xs sm:text-sm font-extrabold leading-tight transition-all cursor-pointer ${
                      storeTab === 'products'
                        ? 'bg-[#2B0404] text-white shadow-sm'
                        : 'emran-cta-glow border border-[#BAE6FD]/70 bg-gradient-to-l from-[#0284C7] via-[#0369A1] to-[#1E3A8A] text-white hover:brightness-110'
                    }`}
                  >
                    {storeTab !== 'products' && <ButtonSnowOverlay />}
                    <LayoutGrid
                      className={`relative h-4 w-4 shrink-0 ${
                        storeTab === 'products' ? 'text-white' : 'text-[#FDE047]'
                      }`}
                    />
                    <span className="relative truncate drop-shadow-[0_1px_2px_rgba(12,35,64,0.35)]">
                      <span className="sm:hidden">المنتجات منفصلة</span>
                      <span className="hidden sm:inline">المنتجات والأقسام منفصلة</span>
                    </span>
                    <span
                      className={`relative shrink-0 text-[11px] sm:text-xs font-bold tabular-nums ${
                        storeTab === 'products' ? 'text-white/85' : 'text-[#E0F2FE]'
                      }`}
                    >
                      ({visibleProducts.length})
                    </span>
                  </button>
                </div>
              </div>
            </section>
          )}

          {!isClosedLimitedModeForCustomer && storeTab === 'magazine' ? (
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
                      onClick={() => handleSelectStoreTab('products')}
                      icon={<LayoutGrid className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />}
                    >
                      تصفح المنتجات منفصلة
                    </WinterSnowButton>
                  </div>
                </div>

                {isAdminUnlocked && isFlyerReorderMode && (
                  <div className="mb-5 rounded-xl border border-[#B80000]/30 bg-[#FDF6F6] px-4 py-2.5 text-xs font-bold text-[#7A0404] flex items-center gap-2">
                    <GripVertical className="h-4 w-4 shrink-0" />
                    <span>اسحب أي صفحة أو استخدم الأسهم (→ ←) لإعادة ترتيب صفحات المجلة، أو اضغط «استبدال» لتغيير الصورة نفسها — يُحفظ التغيير تلقائياً للزبائن.</span>
                  </div>
                )}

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
                        {displayCategories.map((cat) => {
                          const catCount = categoryCounts.get(cat.id) || 0;
                          const isSpecialTab =
                            cat.id === 'cat-special' || cat.name.trim() === 'العروض الخاصة';
                          const isSelected = selectedCategoryId === cat.id;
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
                                  : isSpecialTab
                                    ? 'border border-[#B80000]/35 bg-[#FDF0F0] text-[#7A0404] hover:bg-[#B80000] hover:text-white'
                                    : 'bg-[#F3ECE6] text-[#523E3A] hover:bg-[#E6DDD5] hover:text-[#1E0303]'
                              }`}
                            >
                              {isSpecialTab && <Sparkles className="h-3.5 w-3.5 shrink-0" />}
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
                          ? 'العروض الخاصة وقسم الخضار والفواكه'
                          : onlySpecial
                            ? 'العروض الخاصة موزعة حسب الأقسام'
                            : 'جميع المنتجات والعروض منفصلة حسب القسم'
                        : categoryMap.get(selectedCategoryId) || 'المنتجات'}
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-[#7D6660]">
                      {isClosedLimitedModeForCustomer
                        ? 'المتاح حالياً للزبائن: العروض الخاصة وقسم الخضار والفواكه فقط — اضغط على أي منتج لعرض تفاصيله.'
                        : offerWindowText
                          ? `وقت العرض: ${offerWindowText} — اضغط على أي منتج لعرض تفاصيله.`
                          : 'اضغط على أي منتج لعرض تفاصيله.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {!isClosedLimitedModeForCustomer && (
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
                          : selectedCategoryId === 'cat-special'
                            ? isAdminUnlocked
                              ? 'يمكنك نقل أي منتج إلى قسم «العروض الخاصة» عبر زر «تعديل» على المنتج أو إضافة منتج جديد من لوحة الإدارة.'
                              : 'ترقّبوا أقوى العروض الخاصة هنا قريباً!'
                            : alternativeMatches.length > 0
                              ? 'لكن إليك بدائل حقيقية مشابهة متوفرة حالياً في عمران مول بالأسفل (ليست مطابقة تماماً).'
                              : 'جرّب البحث بكلمة أخرى أو تصفّح جميع الأقسام المتاحة.'}
                      </p>
                      <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                        {!(isClosedLimitedModeForCustomer && visibleProducts.length === 0 && !searchQuery.trim()) && (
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
                      return (
                        <div key={section.id} className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DDD5] pb-2.5">
                            <div className="flex items-center gap-2.5">
                              <span className="h-6 w-1.5 rounded-full bg-[#B80000]" aria-hidden="true" />
                              <h3 className="font-display text-lg sm:text-xl font-extrabold text-[#1E0303]">
                                {section.name}
                              </h3>
                              <span className="rounded-md bg-[#F3ECE6] px-2 py-0.5 text-xs font-bold text-[#523E3A] tabular-nums">
                                {section.items.length} {section.items.length === 1 ? 'صنف' : 'أصناف'}
                              </span>
                            </div>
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
            {!isClosedLimitedModeForCustomer && (
              <button
                type="button"
                onClick={() => handleSelectStoreTab('magazine')}
                className="hover:text-[#FDE047] transition-colors cursor-pointer"
              >
                مجلة عروض عمران مول
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                isClosedLimitedModeForCustomer
                  ? handleScrollToSection('catalog')
                  : handleSelectStoreTab('products')
              }
              className="hover:text-[#FDE047] transition-colors cursor-pointer"
            >
              {isClosedLimitedModeForCustomer ? 'العروض الخاصة والخضار والفواكه' : 'المنتجات والأقسام'}
            </button>
            <button
              type="button"
              onClick={() => setIsQrModalOpen(true)}
              className="hover:text-[#FDE047] transition-colors cursor-pointer"
            >
              رمز QR
            </button>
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
      {activeView === 'storefront' && (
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
