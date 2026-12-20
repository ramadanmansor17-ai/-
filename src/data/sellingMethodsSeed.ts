import type { SellingMethod } from '../types';

/**
 * Explicitly audited selling methods for the existing Emran Mall catalog products.
 * Keyed strictly by exact product ID — never inferred from product name or weight.
 *
 * Examples:
 * - prod-rice-shahd (3.5 كغم) -> 'bag' (sold as a full bag, NOT by kg)
 * - prod-oil-safwa (1.3 لتر) -> 'pack' (sold as a full bottle/pack, NOT by liter)
 * - prod-lamb-syrian -> 'kg' (sold by weight in kg, allows 0.5, 1.25, etc.)
 */
export const REVIEWED_PRODUCT_SELLING_METHODS: Readonly<Record<string, SellingMethod>> = {
  // ==================== 1. الديلي ====================
  'prod-siniora-alquds': 'kg',
  'prod-roast-alnimah': 'kg',

  // ==================== 2. الملحمة ====================
  'prod-lamb-syrian': 'kg',
  'prod-kid-syrian': 'kg',
  'prod-roast-beef': 'kg',
  'prod-veal-leg': 'kg',
  'prod-minced-meat': 'kg',

  // ==================== 3. المحمص ====================
  'prod-walnuts': 'kg',
  'prod-coconut': 'kg',
  'prod-peanuts-raw': 'kg',
  'prod-dates-albasha': 'pack',
  'prod-hot-drink-layan': 'pack',
  'prod-coffee-bonny': 'pack',
  'prod-nescafe-goodday': 'pack',
  'prod-capp-goodday': 'pack',

  // ==================== 4. الألبان والأجبان ====================
  'prod-laban-haritna': 'pack',
  'prod-labneh-haritna': 'kg',
  'prod-jameed-haritna': 'pack',
  'prod-mozzarella-haleebna': 'kg',
  'prod-edam-gouda': 'kg',
  'prod-kashkaval': 'kg',
  'prod-cheese-lacrima': 'pack',
  'prod-laban-dana': 'pack',
  'prod-jameed-alyoum': 'pack',
  'prod-milk-hammoudeh': 'pack',
  'prod-feta-halal': 'kg',
  'prod-cheese-hazar': 'pack',
  'prod-cream-red-rose': 'pack',
  'prod-cheese-almarai-tri': 'pack',
  'prod-cheese-almarai-slices': 'pack',
  'prod-cheese-almarai-squares': 'pack',
  'prod-milk-almarai-pow': 'pack',
  'prod-milk-nido-plus': 'pack',
  'prod-milk-nido': 'bag',

  // ==================== 5. المعلبات ====================
  'prod-tuna-mayar': 'pack',
  'prod-tuna-durra': 'pack',
  'prod-tuna-sunbell': 'pack',
  'prod-foul-karam': 'pack',
  'prod-chickpeas-lacasa': 'pack',
  'prod-corn-finechef': 'pack',
  'prod-sauce-heinz': 'pack',
  'prod-olives-koala': 'pack',
  'prod-mayo-lacasa': 'pack',
  'prod-ketchup-shalan': 'pack',

  // ==================== 6. السكاكر ====================
  'prod-halawa-najah': 'pack',
  'prod-cornflakes-prime': 'pack',
  'prod-cupcake-lusine': 'pack',
  'prod-chips-corn': 'pack',
  'prod-biscuit-twist': 'pack',
  'prod-maamoul-yasmeen': 'pack',
  'prod-choc-durra': 'pack',

  // ==================== 7. المنظفات والعناية ومستلزمات المنزل ====================
  'prod-tissue-fine': 'carton',
  'prod-tissue-comfort': 'pack',
  'prod-tissue-soft': 'pack',
  'prod-wipes-babylife': 'pack',
  'prod-dish-hypex': 'pack',
  'prod-softener-bono': 'pack',
  'prod-oxi-1250': 'bag',
  'prod-oxi-5kg': 'bag',
  'prod-flash-orig': 'pack',
  'prod-giant-gel': 'pack',
  'prod-shower-loyal': 'pack',
  'prod-shampoo-noura': 'pack',
  'prod-shampoo-sunsilk': 'pack',
  'prod-diapers-finebaby': 'bag',
  'prod-shampoo-babymagic': 'pack',
  'prod-roasting-rz': 'pack',
  'prod-tablecloth-raneem': 'pack',

  // ==================== 8. المجمدات ====================
  'prod-frozen-shoulder': 'kg',
  'prod-fish-loot': 'kg',
  'prod-fish-denis': 'kg',
  'prod-frozen-spleen': 'kg',
  'prod-siniora-zinger': 'pack',
  'prod-siniora-breast': 'bag',

  // ==================== 9. الأرز والسكر ====================
  'prod-rice-tiger': 'bag',
  'prod-rice-shahd': 'bag',
  'prod-rice-mahmood': 'bag',
  'prod-rice-sunbird': 'bag',
  'prod-rice-karam': 'bag',
  'prod-rice-abualbint': 'bag',
  'prod-rice-sahtain': 'bag',
  'prod-sugar-alosra': 'bag',
  'prod-sugar-sunbird': 'bag',

  // ==================== 10. الزيوت ====================
  'prod-oil-durra': 'pack',
  'prod-oil-safwa': 'pack',
  'prod-oil-leeza': 'pack',
  'prod-oil-olive-jaz': 'pack',
  'prod-oil-shahrazad': 'pack',
  'prod-oil-karam': 'pack',

  // ==================== 11. العصائر والمطعمات ====================
  'prod-milk-almarai-flav': 'pack',
  'prod-juice-mizo-900': 'pack',
  'prod-juice-trend': 'pack',
  'prod-juice-vimto': 'pack',
  'prod-juice-mizo-330': 'pack',
  'prod-juice-teeba-235': 'pack',
  'prod-juice-teeba-1l': 'pack',
  'prod-soda-blue': 'pack',
  'prod-energy-sting': 'pack',
  'prod-barbican': 'pack',

  // ==================== 12. المواد التموينية ====================
  'prod-flour-kuwaiti': 'bag',
  'prod-pasta-yamama': 'pack',
  'prod-tahini-najah': 'pack',
  'prod-stock-alalali': 'pack',
};

export function getReviewedSellingMethod(productId: string): SellingMethod | undefined {
  return Object.prototype.hasOwnProperty.call(REVIEWED_PRODUCT_SELLING_METHODS, productId)
    ? REVIEWED_PRODUCT_SELLING_METHODS[productId]
    : undefined;
}
