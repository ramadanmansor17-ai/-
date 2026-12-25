import type { Category, Product } from '../types';
import {
  getProductStatus,
  isAllowedCategoryWhenClosed,
  isProduceCategory,
  isSpecialOffersCategory,
} from './storage';

export interface StoreVisibilityInput {
  categories: Category[];
  products: Product[];
  isStoreClosed: boolean;
  isOfferCountdownEnded: boolean;
  isFlyersHidden?: boolean;
  isAdminUnlocked: boolean;
  nowMs?: number;
}

export interface StoreVisibilityState {
  isStoreEffectivelyClosed: boolean;
  isFullClosedForCustomer: boolean;
  isCountdownLimitedModeForCustomer: boolean;
  isCountdownEmptyForCustomer: boolean;
  isClosedScreenForCustomer: boolean;
  isClosedLimitedModeForCustomer: boolean;
  isFlyersHiddenForCustomer: boolean;
  displayCategories: Category[];
  visibleProducts: Product[];
  hasActiveSpecialLimited: boolean;
  hasActiveProduceLimited: boolean;
  limitedScopeLabel: string;
  limitedScopeLongLabel: string;
  previewHasActiveSpecialLimited: boolean;
  previewHasActiveProduceLimited: boolean;
  previewLimitedLongLabel: string;
  previewLimitedHasAnyActive: boolean;
}

function resolveLimitedLabels(limitedCategories: Category[]): {
  hasSpecial: boolean;
  hasProduce: boolean;
  shortLabel: string;
  longLabel: string;
} {
  const hasSpecial = limitedCategories.some((c) => isSpecialOffersCategory(c));
  const hasProduce = limitedCategories.some((c) => isProduceCategory(c));

  if (hasSpecial && hasProduce) {
    return {
      hasSpecial,
      hasProduce,
      shortLabel: 'العروض الخاصة والخضار والفواكه',
      longLabel: 'العروض الخاصة وقسم الخضار والفواكه',
    };
  }
  if (hasSpecial) {
    return {
      hasSpecial,
      hasProduce,
      shortLabel: 'العروض الخاصة',
      longLabel: 'العروض الخاصة',
    };
  }
  if (hasProduce) {
    return {
      hasSpecial,
      hasProduce,
      shortLabel: 'قسم الخضار والفواكه',
      longLabel: 'قسم الخضار والفواكه',
    };
  }
  return {
    hasSpecial: false,
    hasProduce: false,
    shortLabel: 'العروض الخاصة والخضار والفواكه',
    longLabel: 'العروض الخاصة وقسم الخضار والفواكه',
  };
}

export function computeStoreVisibility(input: StoreVisibilityInput): StoreVisibilityState {
  const {
    categories,
    products,
    isStoreClosed,
    isOfferCountdownEnded,
    isFlyersHidden = false,
    isAdminUnlocked,
    nowMs = Date.now(),
  } = input;

  const activeProductsAll = products.filter((p) => getProductStatus(p, nowMs) === 'active');
  const activeCategoryCounts = new Map<string, number>();
  for (const p of activeProductsAll) {
    activeCategoryCounts.set(p.categoryId, (activeCategoryCounts.get(p.categoryId) || 0) + 1);
  }

  // Allowed categories (Special Offers & Produce) that are not manually hidden
  // and currently have at least 1 active (non-expired, visible) product
  const nonEmptyLimitedCategories = categories.filter(
    (c) =>
      !c.isHidden &&
      isAllowedCategoryWhenClosed(c) &&
      (activeCategoryCounts.get(c.id) || 0) > 0
  );
  const previewLabels = resolveLimitedLabels(nonEmptyLimitedCategories);

  const isStoreEffectivelyClosed = isStoreClosed || isOfferCountdownEnded;
  const isFullClosedForCustomer = isStoreClosed && !isAdminUnlocked;
  const isCountdownLimitedModeForCustomer =
    !isStoreClosed && isOfferCountdownEnded && !isAdminUnlocked;
  const isFlyersHiddenForCustomer = Boolean(isFlyersHidden) && !isAdminUnlocked;

  let displayCategories: Category[];
  if (isFullClosedForCustomer) {
    displayCategories = [];
  } else if (isCountdownLimitedModeForCustomer) {
    displayCategories = nonEmptyLimitedCategories;
  } else if (!isAdminUnlocked) {
    // When store is open for customers, show only categories that are not manually hidden
    // and have at least 1 active (non-expired) product
    displayCategories = categories.filter(
      (c) => !c.isHidden && (activeCategoryCounts.get(c.id) || 0) > 0
    );
  } else {
    displayCategories = categories;
  }

  const isCountdownEmptyForCustomer =
    isCountdownLimitedModeForCustomer && displayCategories.length === 0;
  const isClosedScreenForCustomer = isFullClosedForCustomer || isCountdownEmptyForCustomer;
  const isClosedLimitedModeForCustomer =
    isCountdownLimitedModeForCustomer && displayCategories.length > 0;

  let visibleProducts: Product[];
  if (isClosedScreenForCustomer) {
    visibleProducts = [];
  } else if (!isAdminUnlocked) {
    const visibleCategoryIds = new Set(displayCategories.map((c) => c.id));
    visibleProducts = activeProductsAll.filter((p) => visibleCategoryIds.has(p.categoryId));
  } else if (isAdminUnlocked && isStoreClosed) {
    // When owner locks the site for others, keep ALL offers (including expired/hidden/scheduled) visible on storefront so the owner can edit & renew them directly
    visibleProducts = products;
  } else {
    visibleProducts = activeProductsAll;
  }

  const customerLabels = resolveLimitedLabels(
    isClosedLimitedModeForCustomer ? displayCategories : nonEmptyLimitedCategories
  );

  return {
    isStoreEffectivelyClosed,
    isFullClosedForCustomer,
    isCountdownLimitedModeForCustomer,
    isCountdownEmptyForCustomer,
    isClosedScreenForCustomer,
    isClosedLimitedModeForCustomer,
    isFlyersHiddenForCustomer,
    displayCategories,
    visibleProducts,
    hasActiveSpecialLimited: customerLabels.hasSpecial,
    hasActiveProduceLimited: customerLabels.hasProduce,
    limitedScopeLabel: customerLabels.shortLabel,
    limitedScopeLongLabel: customerLabels.longLabel,
    previewHasActiveSpecialLimited: previewLabels.hasSpecial,
    previewHasActiveProduceLimited: previewLabels.hasProduce,
    previewLimitedLongLabel: previewLabels.longLabel,
    previewLimitedHasAnyActive: nonEmptyLimitedCategories.length > 0,
  };
}
