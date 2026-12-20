import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  Search,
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
} from 'lucide-react';
import type {
  ActiveView,
  Category,
  OfferFlyer,
  Product,
  SortOption,
  StoreSettings,
} from './types';
import { DEFAULT_CATEGORIES, INITIAL_PRODUCTS, OFFER_FLYERS } from './data/seed';
import {
  collectKnownBranches,
  getProductStatus,
  getTodayISO,
  isAdminSessionUnlocked,
  loadCategories,
  loadFlyers,
  loadProducts,
  loadSettings,
  normalizeBranchList,
  saveCategories,
  saveFlyers,
  saveProducts,
  saveSettings,
  setAdminSessionUnlocked,
} from './utils/storage';
import { formatOfferWindowArabic } from './utils/offerTimer';
import { OfferCountdown } from './components/OfferCountdown';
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
  subscribeProducts,
  subscribeStoreSettings,
  syncFullCatalogToCloud,
  recordDailyVisit,
} from './lib/storeSync';
import { Navbar } from './components/Navbar';
import { ProductCard } from './components/ProductCard';
import { ProductDetailModal } from './components/ProductDetailModal';
import { ProductFormModal } from './components/ProductFormModal';
import { FlyerEditModal } from './components/FlyerEditModal';
import { QRCodePanel } from './components/QRCodePanel';
import { AdminAuthGate } from './components/AdminAuthGate';
import { AdminDashboard } from './components/AdminDashboard';
import { SnowOverlay } from './components/SnowOverlay';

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

  // Real-time catalog subscriptions (paused for non-admin visitors while locked)
  const shouldSubscribeCatalog = settingsSynced && (!settings.isStoreClosed || isCloudAdmin);
  useEffect(() => {
    if (!shouldSubscribeCatalog) return;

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
  }, [shouldSubscribeCatalog]);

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

  const categoryMap = useMemo(() => {
    const map = new Map<string, string>();
    categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categories]);

  const knownBranches = useMemo(
    () => collectKnownBranches(settings.branches, products),
    [settings.branches, products]
  );

  const offerWindowText = useMemo(
    () => formatOfferWindowArabic(settings.offerStartAt, settings.offerEndAt),
    [settings.offerStartAt, settings.offerEndAt]
  );

  // Customer-facing visible products (auto-hides inactive, expired & upcoming offers)
  const visibleProducts = useMemo(() => {
    return products.filter((p) => getProductStatus(p) === 'active');
  }, [products]);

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

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = visibleProducts.filter((p) => {
      if (selectedCategoryId !== 'all' && p.categoryId !== selectedCategoryId) return false;
      if (onlySpecial && !p.isSpecialOffer) return false;
      if (!matchesBranchFilter(p)) return false;
      if (q) {
        const catName = categoryMap.get(p.categoryId) || '';
        const branchText = (p.availableBranches ?? []).join(' ');
        const match =
          p.name.toLowerCase().includes(q) ||
          catName.toLowerCase().includes(q) ||
          branchText.toLowerCase().includes(q) ||
          (p.description || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });

    if (sortOption === 'manual') {
      return list;
    }

    return [...list].sort((a, b) => {
      if (sortOption === 'price-asc') {
        if (a.price <= 0 && b.price > 0) return 1;
        if (b.price <= 0 && a.price > 0) return -1;
        return a.price - b.price;
      }
      if (sortOption === 'price-desc') return b.price - a.price;
      if (sortOption === 'name') return a.name.localeCompare(b.name, 'ar');
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [visibleProducts, selectedCategoryId, onlySpecial, matchesBranchFilter, searchQuery, sortOption, categoryMap]);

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
    selectedCategoryId === 'all' && sortOption === 'manual' && !searchQuery.trim();

  const groupedByCategory = useMemo(() => {
    if (!shouldGroupByCategory) return [];
    const buckets = new Map<string, Product[]>();
    filteredProducts.forEach((p) => {
      const list = buckets.get(p.categoryId) || [];
      list.push(p);
      buckets.set(p.categoryId, list);
    });

    const sections: Array<{ id: string; name: string; items: Product[] }> = [];
    categories.forEach((cat) => {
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
  }, [shouldGroupByCategory, filteredProducts, categories, categoryMap]);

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
    setStoreTab(tab);
    if (activeView !== 'storefront') {
      setActiveView('storefront');
    }
    if (shouldScroll) {
      window.setTimeout(() => {
        document.getElementById('store-tabs')?.scrollIntoView({ behavior: 'smooth' });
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

    // Remember newly entered branch names inside settings.branches automatically
    if (product.availableBranches && product.availableBranches.length > 0) {
      const currentBranches = normalizeBranchList(settings.branches, 20);
      const mergedBranches = normalizeBranchList(
        [...currentBranches, ...product.availableBranches],
        20
      );
      if (mergedBranches.length > currentBranches.length) {
        commitSettings({ ...settings, branches: mergedBranches });
      }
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

  const isStoreClosed = Boolean(settings.isStoreClosed);
  const closedMessage = settings.closedMessage?.trim() || 'الرجاء الانتظار لحين وضع العروض';
  const hideOffersForCustomer = isStoreClosed && !isAdminUnlocked;

  const handleToggleStoreClosed = () => {
    const nextClosed = !isStoreClosed;
    commitSettings(
      {
        ...settings,
        isStoreClosed: nextClosed,
        closedMessage,
      },
      nextClosed
        ? 'تم قفل الموقع وإخفاء العروض أمام جميع الزبائن.'
        : 'تم تشغيل الموقع وإظهار جميع العروض للزبائن.'
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F0F5FB] text-[#1E0303]">
      <Navbar
        storeName={settings.storeName}
        activeView={activeView}
        storeTab={storeTab}
        hideStoreLinks={hideOffersForCustomer}
        onSelectStoreTab={(tab) => handleSelectStoreTab(tab)}
        onNavigateStore={() => {
          setActiveView('storefront');
          setStoreTab('magazine');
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
              onImportBackup={handleImportBackup}
              onResetDemoData={handleResetDemoData}
              onSyncAllToCloud={handleSyncAllToCloud}
              isSyncingCloud={isSyncingCloud}
              isCloudAdmin={isCloudAdmin}
              cloudAdminEmail={firebaseUser?.email ?? null}
              cloudAuthError={cloudAuthError}
              isConnectingCloud={isConnectingCloud}
              onConnectOwnerGoogle={handleConnectOwnerGoogle}
              hasOutdatedCloudCatalog={hasOutdatedCloudCatalog}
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
      ) : hideOffersForCustomer ? (
        /* Full-page Styled Waiting Screen shown to ALL customers when the store is locked */
        <main className="relative flex flex-1 items-center justify-center overflow-hidden bg-gradient-to-b from-[#9B0303] via-[#5A0202] to-[#1B0202] px-4 py-16 text-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
          >
            <img
              src="/assets/emran_bg_watermark.png"
              alt=""
              decoding="async"
              className="h-[72%] max-h-[460px] w-auto object-contain opacity-[0.16] select-none"
            />
          </div>
          <SnowOverlay subtle />
          <div className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-[#C60000]/35 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-white/10 blur-3xl" />

          <div className="relative w-full max-w-xl rounded-3xl border border-white/15 bg-white/8 px-6 py-12 text-center shadow-2xl backdrop-blur-md sm:px-10 sm:py-14">
            <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-2xl border border-[#FDE047]/35 bg-[#1E0303]/55 text-[#FDE047] shadow-lg">
              <Clock className="h-9 w-9" />
            </div>

            <div className="mb-3 flex items-center justify-center gap-3">
              <span className="h-px w-8 bg-gradient-to-l from-[#F4B400] to-transparent" aria-hidden="true" />
              <p className="text-xs sm:text-sm font-bold tracking-[0.14em] text-[#FDE047]">
                {settings.storeName} · {settings.storeSubtitle}
              </p>
              <span className="h-px w-8 bg-gradient-to-r from-[#F4B400] to-transparent" aria-hidden="true" />
            </div>

            <h1 className="font-display text-2xl sm:text-4xl font-extrabold leading-snug text-white">
              {closedMessage}
            </h1>

            <p className="mx-auto mt-4 max-w-md text-sm sm:text-base leading-relaxed text-[#F5EBE2]/85">
              نعمل حالياً على تحديث الأسعار وتجهيز أقوى العروض الخاصة بكم. تفضّلوا بزيارة هذه الصفحة مجدداً قريباً!
            </p>

            <div className="mx-auto mt-8 h-px w-24 bg-white/20" aria-hidden="true" />

            <div className="mt-6 flex flex-col items-center justify-center gap-3 text-xs sm:text-sm text-[#F5EBE2]/85 sm:flex-row sm:gap-6">
              {settings.phone && (
                <div className="inline-flex items-center gap-2">
                  <Phone className="h-4 w-4 text-[#FDE047]" />
                  <span dir="ltr" className="tabular-nums font-semibold">
                    {settings.phone}
                  </span>
                </div>
              )}
              {settings.openingHours && (
                <div className="inline-flex items-center gap-2">
                  <MapPin className="h-4 w-4 text-[#FDE047]" />
                  <span>{settings.openingHours}</span>
                </div>
              )}
            </div>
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

          {/* Owner-only Banner when store is locked */}
          {isAdminUnlocked && isStoreClosed && (
            <div className="relative z-10 border-b border-[#B80000]/35 bg-[#FDF0F0]">
              <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
                <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-[#7A0404]">
                  <Lock className="h-4 w-4 shrink-0 text-[#B80000]" />
                  <span>
                    الموقع مقفل حالياً أمام الزبائن وتظهر لهم رسالة: «{closedMessage}» — أنت تشاهد العروض كمدير فقط لتجهيزها.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleToggleStoreClosed}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#4D8B1E] px-4 py-2 text-xs font-bold text-white hover:bg-[#3A6B15] cursor-pointer whitespace-nowrap"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  <span>تشغيل الموقع وإظهار العروض</span>
                </button>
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
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/12 px-3 py-1 text-[11px] sm:text-xs font-bold tracking-wider text-white backdrop-blur-xs">
                          <Snowflake className="h-3.5 w-3.5 text-[#FDE047]" />
                          <span dir="ltr">EMRAN BIG SALE · 19–20 / 12</span>
                        </span>
                        <p className="text-xs sm:text-sm font-bold tracking-[0.12em] text-[#FDE047]">
                          {settings.storeSubtitle}
                        </p>
                      </div>
                      <h1 className="font-display text-2xl sm:text-4xl lg:text-5xl font-extrabold leading-[1.2] tracking-tight text-white [text-wrap:balance] drop-shadow-[0_2px_10px_rgba(30,3,3,0.45)]">
                        أحدث عروض وأسعار {settings.storeName} بين يديك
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

                  <p className="mt-4 text-sm sm:text-base leading-7 text-white/90 max-w-xl">
                    تصفّح جميع المنتجات الطازجة والمواد التموينية والعروض الخاصة مباشرة من كاميرا هاتفك دون الحاجة لتحميل أي تطبيق أو إنشاء حساب.
                  </p>

                  <div className="mt-7 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleSelectStoreTab('magazine')}
                      className="inline-flex items-center gap-2 rounded-xl bg-white px-6 py-3 text-sm font-extrabold text-[#8F0303] shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#FEF3C7] cursor-pointer whitespace-nowrap"
                    >
                      <Images className="h-4 w-4 text-[#B80000]" />
                      <span>مجلة عروض عمران مول ({flyers.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSelectStoreTab('products')}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/35 bg-[#1E0303]/35 px-5 py-3 text-sm font-semibold text-white backdrop-blur-xs transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/15 cursor-pointer whitespace-nowrap"
                    >
                      <LayoutGrid className="h-4 w-4 text-[#FDE047]" />
                      <span>المنتجات منفصلة ({visibleProducts.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsQrModalOpen(true)}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-[#1E0303]/25 px-5 py-3 text-sm font-semibold text-white backdrop-blur-xs transition-all duration-200 hover:-translate-y-0.5 hover:bg-white/15 cursor-pointer whitespace-nowrap"
                    >
                      <QrCode className="h-4 w-4 text-[#FDE047]" />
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

          {/* Top Standalone Switcher: مجلة عروض عمران مول (First) vs المنتجات والأقسام */}
          <section id="store-tabs" className="sticky top-16 z-30 border-b border-[#DCE6F2] bg-white/95 backdrop-blur-md">
            <div className="mx-auto max-w-7xl px-4 py-3 sm:px-6 lg:px-8">
              <div
                className="flex items-center gap-2 overflow-x-auto no-scrollbar"
                role="tablist"
                aria-label="أقسام عرض الموقع"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={storeTab === 'magazine'}
                  onClick={() => handleSelectStoreTab('magazine', false)}
                  className={`flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    storeTab === 'magazine'
                      ? 'bg-[#B80000] text-white shadow-sm'
                      : 'bg-[#F3ECE6] text-[#523E3A] hover:bg-[#E6DDD5] hover:text-[#1E0303]'
                  }`}
                >
                  <Images className="h-4 w-4 shrink-0" />
                  <span>مجلة عروض عمران مول</span>
                  <span
                    className={`text-xs font-bold tabular-nums ${
                      storeTab === 'magazine' ? 'text-white/85' : 'text-[#7D6660]'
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
                  className={`flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    storeTab === 'products'
                      ? 'bg-[#2B0404] text-white shadow-sm'
                      : 'bg-[#F3ECE6] text-[#523E3A] hover:bg-[#E6DDD5] hover:text-[#1E0303]'
                  }`}
                >
                  <LayoutGrid className="h-4 w-4 shrink-0" />
                  <span>المنتجات والأقسام منفصلة</span>
                  <span
                    className={`text-xs font-bold tabular-nums ${
                      storeTab === 'products' ? 'text-white/85' : 'text-[#7D6660]'
                    }`}
                  >
                    ({visibleProducts.length})
                  </span>
                </button>
              </div>
            </div>
          </section>

          {storeTab === 'magazine' ? (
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
                    <button
                      type="button"
                      onClick={() => handleSelectStoreTab('products')}
                      className="rounded-lg border border-[#E6DDD5] bg-white px-4 py-2 text-xs sm:text-sm font-bold text-[#1E0303] hover:border-[#B80000] hover:text-[#B80000] cursor-pointer whitespace-nowrap"
                    >
                      تصفح المنتجات منفصلة
                    </button>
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
                  {/* Search & Sort Row */}
                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                    <div className="relative flex-1 max-w-lg">
                      <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7D6660]" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="ابحث عن منتج بالاسم (مثال: أرز، حليب، جبنة)..."
                        className="w-full rounded-lg border border-[#E6DDD5] bg-[#FAF6F2] py-2.5 pr-10 pl-10 text-sm text-[#1E0303] transition-colors focus:border-[#C60000] focus:bg-white focus:outline-none"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="مسح البحث"
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-[#7D6660] hover:text-[#1E0303] cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setOnlySpecial((v) => !v)}
                        className={`rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          onlySpecial
                            ? 'border-[#B80000] bg-[#B80000] text-white'
                            : 'border-[#E6DDD5] bg-white text-[#523E3A] hover:border-[#B80000] hover:text-[#B80000]'
                        }`}
                      >
                        العروض الخاصة فقط
                      </button>

                      <select
                        value={sortOption}
                        onChange={(e) => setSortOption(e.target.value as SortOption)}
                        aria-label="ترتيب المنتجات"
                        className="rounded-lg border border-[#E6DDD5] bg-white px-3.5 py-2.5 text-xs sm:text-sm font-medium text-[#1E0303] focus:border-[#C60000] focus:outline-none shrink-0 cursor-pointer"
                      >
                        <option value="manual">الترتيب الافتراضي</option>
                        <option value="price-asc">السعر: من الأقل للأعلى</option>
                        <option value="price-desc">السعر: من الأعلى للأقل</option>
                        <option value="name">الاسم: أ - ي</option>
                      </select>

                      {knownBranches.length > 0 && (
                        <select
                          value={selectedBranchFilter}
                          onChange={(e) => setSelectedBranchFilter(e.target.value)}
                          aria-label="تصفية حسب الفرع"
                          className={`rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm font-semibold focus:border-amber-600 focus:outline-none shrink-0 cursor-pointer ${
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

                      {isAdminUnlocked && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = !isReorderMode;
                            setIsReorderMode(next);
                            if (next) setSortOption('manual');
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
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

                  {/* Scrollable Category Tabs — always visible so owner can switch categories while reordering */}
                  <div
                    className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5"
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
                      جميع الأقسام ({visibleProducts.filter((p) => (!onlySpecial || p.isSpecialOffer) && matchesBranchFilter(p)).length})
                    </button>
                    {categories.map((cat) => {
                      const catCount = categoryCounts.get(cat.id) || 0;
                      const isSpecialTab = cat.id === 'cat-special' || cat.name.trim() === 'العروض الخاصة';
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
                        ? onlySpecial
                          ? 'العروض الخاصة موزعة حسب الأقسام'
                          : 'جميع المنتجات والعروض منفصلة حسب القسم'
                        : categoryMap.get(selectedCategoryId) || 'المنتجات'}
                    </h2>
                    <p className="mt-1 text-xs sm:text-sm text-[#7D6660]">
                      {offerWindowText
                        ? `وقت العرض: ${offerWindowText} — اضغط على أي منتج لعرض تفاصيله.`
                        : 'اضغط على أي منتج لعرض تفاصيله.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleSelectStoreTab('magazine')}
                      className="text-xs sm:text-sm font-bold text-[#B80000] hover:text-[#7A0404] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                    >
                      العودة لمجلة عروض عمران مول
                    </button>
                    <span className="text-xs sm:text-sm text-[#7D6660] tabular-nums whitespace-nowrap shrink-0">
                      {filteredProducts.length} {filteredProducts.length === 1 ? 'صنف' : 'أصناف'}
                    </span>
                  </div>
                </div>

                {filteredProducts.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#D6C9BE] bg-white px-6 py-16 text-center">
                    <p className="font-display text-base font-bold text-[#1E0303]">
                      {selectedCategoryId === 'cat-special'
                        ? 'قسم العروض الخاصة جاهز!'
                        : 'لا توجد أصناف مطابقة لبحثك حالياً'}
                    </p>
                    <p className="mt-1.5 text-sm text-[#7D6660]">
                      {selectedCategoryId === 'cat-special'
                        ? isAdminUnlocked
                          ? 'يمكنك نقل أي منتج إلى قسم «العروض الخاصة» عبر زر «تعديل» على المنتج أو إضافة منتج جديد من لوحة الإدارة.'
                          : 'ترقّبوا أقوى العروض الخاصة هنا قريباً!'
                        : 'جرّب البحث بكلمة أخرى أو تصفّح جميع الأقسام المتاحة.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategoryId('all');
                        setOnlySpecial(false);
                        setSelectedBranchFilter('all');
                      }}
                      className="mt-5 rounded-lg bg-[#B80000] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#7A0404] cursor-pointer"
                    >
                      عرض جميع المنتجات
                    </button>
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
                                onSelect={setSelectedProduct}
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
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:gap-6">
                    {filteredProducts.map((product, idx) => {
                      const visibleIds = filteredProducts.map((p) => p.id);
                      const ownerReordering = isAdminUnlocked && isReorderMode && reorderScope === 'items';
                      return (
                        <ProductCard
                          key={product.id}
                          product={product}
                          categoryName={categoryMap.get(product.categoryId) || 'منتجات متنوعة'}
                          currency={settings.currency}
                          onSelect={setSelectedProduct}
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
            {!hideOffersForCustomer && (
              <>
                <button
                  type="button"
                  onClick={() => handleSelectStoreTab('magazine')}
                  className="hover:text-[#FDE047] transition-colors cursor-pointer"
                >
                  مجلة عروض عمران مول
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectStoreTab('products')}
                  className="hover:text-[#FDE047] transition-colors cursor-pointer"
                >
                  المنتجات والأقسام
                </button>
                <button
                  type="button"
                  onClick={() => setIsQrModalOpen(true)}
                  className="hover:text-[#FDE047] transition-colors cursor-pointer"
                >
                  رمز QR
                </button>
              </>
            )}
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
        offerWindowText={offerWindowText}
        onClose={() => setSelectedProduct(null)}
      />

      {/* Owner-only Quick Edit Modal from Storefront */}
      {isAdminUnlocked && (
        <ProductFormModal
          isOpen={quickEditProduct !== null}
          editingProduct={quickEditProduct}
          categories={categories}
          knownBranches={knownBranches}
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
