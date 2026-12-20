export interface Category {
  id: string;
  name: string;
  createdAt: string;
}

export interface Product {
  id: string;
  /** Mandatory: product image URL or compressed data URL */
  imageUrl: string;
  /** Optional key for styled fallback illustration when image is missing or custom SVG preset */
  fallbackKind?:
    | 'meat'
    | 'produce'
    | 'dairy'
    | 'pantry'
    | 'canned'
    | 'detergent'
    | 'beverage'
    | 'sweets'
    | 'special'
    | 'nuts'
    | 'personal'
    | 'household';
  /** Mandatory: product name */
  name: string;
  /** Mandatory: current selling price (0 when marked as ? on flyer pending owner input) */
  price: number;
  /** Optional: previous price before offer discount */
  oldPrice?: number;
  /** Linked category ID */
  categoryId: string;
  /** Optional: unit (كيلو، حبة، عبوة...) */
  unit?: string;
  /** Optional: long description / details */
  description?: string;
  /** Optional: country of origin */
  origin?: string;
  /** Optional: weight or volume */
  weight?: string;
  /** Optional: ISO date string YYYY-MM-DD */
  offerStartDate?: string;
  /** Optional: ISO date string YYYY-MM-DD */
  offerEndDate?: string;
  /** Optional: list of branch names where this offer is exclusively valid (empty/omitted = all branches) */
  availableBranches?: string[];
  /** Whether the product is active and visible to customers */
  isActive: boolean;
  /** Mark as special featured offer */
  isSpecialOffer: boolean;
  /** Mark as newly added product */
  isNew: boolean;
  /** Flag for items imported with ? (missing price, unit, or image) waiting for owner completion */
  needsDetails?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StoreSettings {
  storeName: string;
  storeSubtitle: string;
  currency: string;
  phone: string;
  address: string;
  openingHours: string;
  publicUrl: string;
  isStoreClosed?: boolean;
  closedMessage?: string;
  branches?: string[];
  /** Optional local date-time string YYYY-MM-DDTHH:mm (Jordan time UTC+3) */
  offerStartAt?: string;
  /** Optional local date-time string YYYY-MM-DDTHH:mm (Jordan time UTC+3) */
  offerEndAt?: string;
  /** When false, hides the countdown timer from storefront visitors */
  showOfferCountdown?: boolean;
}

export interface OfferFlyer {
  id: string;
  imageUrl: string;
  title: string;
  subtitle: string;
  categoryId?: string;
}

export interface CatalogBackup {
  version: number;
  exportedAt: string;
  categories: Category[];
  products: Product[];
  settings: StoreSettings;
  flyers?: OfferFlyer[];
}

export interface DailyVisit {
  date: string;
  count: number;
  updatedAt?: string;
}

export type ActiveView = 'storefront' | 'admin';
export type AdminTab = 'products' | 'categories' | 'visits' | 'qr' | 'settings';
export type SortOption = 'manual' | 'newest' | 'price-asc' | 'price-desc' | 'name';
export type ProductStatus = 'active' | 'expired' | 'upcoming' | 'hidden';
