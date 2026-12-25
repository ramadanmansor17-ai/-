export interface Category {
  id: string;
  name: string;
  /** When true, hides this entire category and its products from customers */
  isHidden?: boolean;
  createdAt: string;
}

export type SellingMethod =
  | 'piece'
  | 'bag'
  | 'pack'
  | 'carton'
  | 'cup'
  | 'sack'
  | 'tin'
  | 'can'
  | 'shrink'
  | 'bottle'
  | 'kg'
  | 'gram'
  | 'liter'
  | 'meter'
  | 'other';

export interface Product {
  id: string;
  /** Mandatory: product image URL or compressed data URL (may be empty string when separated into /productImages/{imageRef}) */
  imageUrl: string;
  /** Optional: document ID in /productImages holding the Base64 image separately from editable metadata */
  imageRef?: string;
  /** Optional: 64-bit hex hash of the product image for IndexedDB caching and Delta Sync change detection */
  imageHash?: string;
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
  /** Mandatory in admin form: explicit way the customer buys this product (independent from package weight) */
  sellingMethod?: SellingMethod;
  /** Custom unit label when sellingMethod === 'other' */
  customSellingUnit?: string;
  /** When true, hides the selling method label from customer-facing views while keeping cart rules active */
  hideSellingMethodFromCustomer?: boolean;
  /** When sellingMethod === 'kg' and the displayed offer price applies to less than 1 kg (e.g. 250g), stores that gram weight (1..999) */
  priceBaseGrams?: number;
  /** Optional integer count (>= 2, max 999) when the displayed offer price covers multiple units of the selling method (e.g., 4 bags for 1 JD) */
  sellingUnitCount?: number;
  /** Optional custom wording shown alongside the count (e.g., أكياس بدينار) */
  sellingUnitCountLabel?: string;
  /** Optional: legacy display label / multi-pack note (e.g. عدد 3, 16 قطعة) */
  unit?: string;
  /** Optional: long description / details */
  description?: string;
  /** Optional: country of origin */
  origin?: string;
  /** Optional: fixed package weight or volume (e.g. 3.5 كغم, 1 لتر, 500 غرام) — never used as selling unit */
  weight?: string;
  /** Optional: ISO date string YYYY-MM-DD */
  offerStartDate?: string;
  /** Optional: ISO date string YYYY-MM-DD */
  offerEndDate?: string;
  /** Optional: list of branch names where this offer is exclusively valid (empty/omitted = all branches) */
  availableBranches?: string[];
  /** Optional: brand / manufacturer name for smart search & filtering */
  brand?: string;
  /** Optional: colloquial / alternative names and synonyms for smart search */
  aliases?: string[];
  /** Optional: manually linked similar/alternative product IDs */
  relatedProductIds?: string[];
  /** Optional: when true, hides product from search results & autocomplete */
  hideFromSearch?: boolean;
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
  /** Saved custom wording presets used alongside product unit counts */
  savedCountLabels?: string[];
  /** Optional local date-time string YYYY-MM-DDTHH:mm (Jordan time UTC+3) */
  offerStartAt?: string;
  /** Optional local date-time string YYYY-MM-DDTHH:mm (Jordan time UTC+3) */
  offerEndAt?: string;
  /** When false, hides the countdown timer from storefront visitors */
  showOfferCountdown?: boolean;
  /** When true, hides the Emran Mall magazine flyers section & tab from customers */
  isFlyersHidden?: boolean;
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

export type SearchChannel = 'text' | 'voice' | 'image' | 'assistant';

export interface DailySearchStats {
  date: string;
  textCount: number;
  voiceCount: number;
  imageCount: number;
  assistantCount: number;
  updatedAt?: string;
}

export interface SearchQueryStat {
  id: string;
  query: string;
  count: number;
  zeroResultCount: number;
  lastChannel: SearchChannel;
  updatedAt?: string;
}

export interface ProductSearchStat {
  productId: string;
  name: string;
  count: number;
  updatedAt?: string;
}

export interface ImageSearchAnalysis {
  isProductImage: boolean;
  detectedName: string;
  brand: string;
  categoryHint: string;
  keywords: string[];
  descriptionAr: string;
  confidence: number;
}

export type ActiveView = 'storefront' | 'admin';
export type AdminTab =
  | 'products'
  | 'categories'
  | 'visits'
  | 'search'
  | 'qr'
  | 'security'
  | 'settings';
export type SortOption = 'manual' | 'newest' | 'price-asc' | 'price-desc' | 'name';
export type ProductStatus = 'active' | 'expired' | 'upcoming' | 'hidden';

export type SecuritySeverity = 'info' | 'warning' | 'critical';

export interface SecurityAuditLog {
  id: string;
  timestamp: string;
  category:
    | 'auth'
    | 'admin_action'
    | 'waf_block'
    | 'rate_limit'
    | 'upload_guard'
    | 'cart_guard'
    | 'backup';
  action: string;
  actor: string;
  ip: string;
  severity: SecuritySeverity;
  targetId?: string;
  details: string;
}

export interface SecurityAlertItem {
  id: string;
  timestamp: string;
  severity: 'warning' | 'critical';
  title: string;
  message: string;
  category: string;
  ip: string;
  acknowledged: boolean;
}

export interface BackupSummaryItem {
  id: string;
  createdAt: string;
  trigger: 'auto' | 'manual' | 'pre-restore';
  productCount: number;
  categoryCount: number;
  flyerCount: number;
  hasAnalytics?: boolean;
  integrityVerified?: boolean;
  sizeBytes: number;
  sha256: string;
}

export interface SecurityOverviewData {
  twoFactorEnabled: boolean;
  recoveryCodesRemaining: number;
  activeSessionCount: number;
  idleTimeoutMinutes: number;
  envPasswordOverride?: boolean;
  envPasswordSource?: 'ADMIN_PASSWORD' | 'ADMIN_PASSWORD_HASH' | null;
  logs: SecurityAuditLog[];
  alerts: SecurityAlertItem[];
  backups: BackupSummaryItem[];
}

export interface VerifiedCartLine {
  id: string;
  productId?: string;
  label: string;
  available: boolean;
  reason?: string;
  sellingMethod: SellingMethod;
  quantity: number;
  serverUnitPrice: number;
  serverLineTotal: number;
  priceTampered: boolean;
}

export interface ServerCartValidationResult {
  valid: boolean;
  storeClosed: boolean;
  currency: string;
  serverTotal: number;
  activeItemsCount: number;
  tamperedItemsCount: number;
  items: VerifiedCartLine[];
  warnings: string[];
}
