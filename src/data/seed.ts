import type { Category, OfferFlyer, Product, StoreSettings } from '../types.ts';
import { DEFAULT_OFFER_END_AT, DEFAULT_OFFER_START_AT } from '../utils/offerTimer.ts';
import { getReviewedSellingMethod } from './sellingMethodsSeed.ts';

export type { OfferFlyer };

const SALE_CREATED_AT = '2026-12-19';
const SALE_END_DATE = '2026-12-20';
const SALE_NOTE =
  'ضمن عروض EMRAN BIG SALE الموسمية — وقت العرض من 19/12 يوم السبت إلى 20/12 مساء يوم الأحد.';

export const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'عمران مول',
  storeSubtitle: 'Emran mall',
  currency: 'JD',
  phone: '077-515-1590',
  address: 'العرض متوفر بجميع أفرع عمران مول — سفرتكم عَمرانة مع عِمران مول',
  openingHours: 'يومياً من 8:00 صباحاً حتى 12:00 منتصف الليل',
  publicUrl:
    typeof window !== 'undefined'
      ? window.location.origin + window.location.pathname
      : 'https://emran-mall.example.com',
  isStoreClosed: false,
  closedMessage: 'الرجاء الانتظار لحين وضع العروض',
  offerStartAt: DEFAULT_OFFER_START_AT,
  offerEndAt: DEFAULT_OFFER_END_AT,
  showOfferCountdown: true,
  isFlyersHidden: false,
};

export const OFFER_FLYERS: OfferFlyer[] = [
  {
    id: 'flyer-cover',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0033_acdd92e4.jpg',
    title: 'غلاف مجلة العروض — 19 و20 ديسمبر',
    subtitle: 'من 19/12 يوم السبت إلى 20/12 مساء يوم الأحد',
  },
  {
    id: 'flyer-meat-syrian',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0060_3a605de4.jpg',
    title: 'عروض الملحمة — خروف وجدي سوري',
    subtitle: 'خروف سوري وجدي سوري طازج',
    categoryId: 'cat-butchery',
  },
  {
    id: 'flyer-meat-1',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0035_928c14eb.jpg',
    title: 'عروض اللحوم الطازجة والمجمدة (1)',
    subtitle: 'روز بيف مستورد وكتف مجمد',
    categoryId: 'cat-butchery',
  },
  {
    id: 'flyer-meat-2',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0053_bfc4a6fb.jpg',
    title: 'عروض اللحوم الطازجة (2)',
    subtitle: 'فخد عجل مستورد ولحم مفروم ناعم/خشن',
    categoryId: 'cat-butchery',
  },
  {
    id: 'flyer-seafood',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0030_71f6ccb7.jpg',
    title: 'عروض الأسماك والطحل المجمدة',
    subtitle: 'سمك لوت، سمك دنيس، طحل مجمدة',
    categoryId: 'cat-frozen',
  },
  {
    id: 'flyer-deli',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0048_842e7e2e.jpg',
    title: 'عروض السنيورة واللحوم الباردة',
    subtitle: 'صدر دجاج، زنجر، روست النعمة، سنيورة القدس',
    categoryId: 'cat-deli',
  },
  {
    id: 'flyer-dairy-1',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0061_c1f837af.jpg',
    title: 'عروض الألبان والأجبان (1)',
    subtitle: 'حارتنا، موزريلا حليبنا، قشقوان، ايدام / قودا',
    categoryId: 'cat-dairy',
  },
  {
    id: 'flyer-dairy-2',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0046_99b3b561.jpg',
    title: 'عروض الألبان والأجبان (2)',
    subtitle: 'دانا، لاكريما، حمودة، اليوم، فيتا حلل، مطعمات المراعي',
    categoryId: 'cat-dairy',
  },
  {
    id: 'flyer-dairy-3',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0042_a515f576.jpg',
    title: 'عروض الأجبان والقشطة (3)',
    subtitle: 'ريد روز، هزار، شرائح ومثلثات ومربعات المراعي',
    categoryId: 'cat-dairy',
  },
  {
    id: 'flyer-rice',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0055_fe18214f.jpg',
    title: 'عروض الأرز والحبوب',
    subtitle: 'الشهد، تايجر، صن بيرد، محمود، أبو البنت، كرم',
    categoryId: 'cat-rice-sugar',
  },
  {
    id: 'flyer-sugar-milk',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0041_90512690.jpg',
    title: 'عروض السكر والأرز والحليب المجفف',
    subtitle: 'الأسرة، صحتين، صن بيرد، المراعي، نيدو، نيدو بلص',
    categoryId: 'cat-rice-sugar',
  },
  {
    id: 'flyer-oils',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0063_20433375.jpg',
    title: 'عروض الزيوت النباتية وزيت الزيتون',
    subtitle: 'صفوة، الدرة، الجزيرة، ليزا، كرم، شهرزاد',
    categoryId: 'cat-oils',
  },
  {
    id: 'flyer-pantry-mix',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0064_d6eede83.jpg',
    title: 'عروض المواد التموينية والطحينية والحلاوة',
    subtitle: 'اليمامة، كويتي، لاكاسا، النجاح، العلالي، حلاوة النجاح',
    categoryId: 'cat-pantry',
  },
  {
    id: 'flyer-canned-tuna',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0031_3b99ab87.jpg',
    title: 'عروض التونا والفول المعلب',
    subtitle: 'الدرة، ميار، فول كرم، صن بل وايت',
    categoryId: 'cat-canned',
  },
  {
    id: 'flyer-canned-sauces',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0062_e50da5eb.jpg',
    title: 'عروض الذرة والصلصات والزيتون',
    subtitle: 'فاين شيف، كوالا، هاينز، الشعلان، لاكاسا',
    categoryId: 'cat-canned',
  },
  {
    id: 'flyer-juices',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0040_774195ab.jpg',
    title: 'عروض العصائر والمشروبات',
    subtitle: 'ترند، ميزو 900 و330 مل، فيمتو رياضي، طيبة',
    categoryId: 'cat-juices',
  },
  {
    id: 'flyer-drinks-coffee',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0057_55140159.jpg',
    title: 'عروض مشروبات الطاقة والقهوة',
    subtitle: 'ستنغ، بلو، بوني، بابريكان، نسكافية وكابتشينو غودي',
    categoryId: 'cat-roastery',
  },
  {
    id: 'flyer-nuts-dates',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0059_57717a39.jpg',
    title: 'عروض المكسرات والتمور والمشروبات الساخنة',
    subtitle: 'جوز هند، جوز قلب، فستق عبيد ني، تمر الباشا، ليان',
    categoryId: 'cat-roastery',
  },
  {
    id: 'flyer-sweets',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0056_de28e789.jpg',
    title: 'عروض السكاكر والبسكويت والشوكولا',
    subtitle: 'لوزين، برايم، تويست، شيبس ذرة، الدرة، ياسمين',
    categoryId: 'cat-candy',
  },
  {
    id: 'flyer-paper-clean',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0029_96e74a57.jpg',
    title: 'عروض المناديل وسوائل الجلي',
    subtitle: 'كومفورت XXL، فاين فلافي، بيبي لايف، سوفت، بونو، هايبكس',
    categoryId: 'cat-detergents',
  },
  {
    id: 'flyer-detergents',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0054_b18dfc5e.jpg',
    title: 'عروض مساحيق الغسيل والمعقمات',
    subtitle: 'أوكسي 5 كغم و1.250 كغم، فلاش الأصلي، جل العملاق',
    categoryId: 'cat-detergents',
  },
  {
    id: 'flyer-personal-care',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0038_8668c1e6.jpg',
    title: 'عروض العناية الشخصية والأطفال',
    subtitle: 'نورا، لويال، فاين بيبي، صانسيلك، بيبي ماجيك',
    categoryId: 'cat-detergents',
  },
  {
    id: 'flyer-household',
    imageUrl: '/assets/aistudio/IMG-20261219-WA0058_0073b3f9.jpg',
    title: 'عروض المستلزمات المنزلية',
    subtitle: 'أكياس شوي ار زي ومفارش سفرة رنيم',
    categoryId: 'cat-detergents',
  },
];

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat-special', name: 'العروض الخاصة', createdAt: '2026-12-01' },
  { id: 'cat-produce', name: 'الخضار والفواكه', createdAt: '2026-12-01' },
  { id: 'cat-deli', name: 'الديلي', createdAt: '2026-12-01' },
  { id: 'cat-butchery', name: 'الملحمة', createdAt: '2026-12-01' },
  { id: 'cat-roastery', name: 'المحمص', createdAt: '2026-12-01' },
  { id: 'cat-dairy', name: 'الألبان والأجبان', createdAt: '2026-12-01' },
  { id: 'cat-canned', name: 'المعلبات', createdAt: '2026-12-01' },
  { id: 'cat-candy', name: 'السكاكر', createdAt: '2026-12-01' },
  { id: 'cat-detergents', name: 'المنظفات', createdAt: '2026-12-01' },
  { id: 'cat-frozen', name: 'المجمدات', createdAt: '2026-12-01' },
  { id: 'cat-rice-sugar', name: 'الأرز والسكر', createdAt: '2026-12-01' },
  { id: 'cat-oils', name: 'الزيوت', createdAt: '2026-12-01' },
  { id: 'cat-juices', name: 'العصائر والمطعمات', createdAt: '2026-12-01' },
  { id: 'cat-pantry', name: 'المواد التموينية', createdAt: '2026-12-01' },
];

export const UNIT_SUGGESTIONS = [
  'كيلو',
  'علبة',
  'باكيت',
  'كيس',
  'عبوة',
  'حبة',
  'عدد 3',
  'عدد 4',
  'عدد 6',
  'لتر',
  'عرض',
  'طرد',
];

export const CURRENCY_SUGGESTIONS = ['JD', 'د.أ', 'ر.س', 'د.إ', 'ج.م', 'ل.س', 'د.ل', 'د.ك', 'ر.ق', '$'];

function makeOffer(
  id: string,
  name: string,
  price: number,
  categoryId: string,
  fallbackKind: NonNullable<Product['fallbackKind']>,
  imageSlug: string | null,
  unit?: string,
  extra?: Partial<Product>
): Product {
  const missingPrice = price <= 0;
  const missingImage = !imageSlug;
  const isPending = Boolean(extra?.needsDetails) || missingPrice || missingImage;
  const missingParts: string[] = [];
  if (missingPrice) missingParts.push('السعر');
  if (missingImage) missingParts.push('الصورة');
  if (extra?.needsDetails && !unit) missingParts.push('الوحدة/الوزن');

  const baseDesc = missingParts.length
    ? `ملاحظة للإدارة: بانتظار استكمال (${missingParts.join('، ')}) من لوحة الإدارة.\n\n${SALE_NOTE}`
    : SALE_NOTE;

  return {
    id,
    name,
    price,
    categoryId,
    fallbackKind,
    imageUrl: imageSlug ? `/assets/offers/${imageSlug}.jpg` : '',
    sellingMethod: extra?.sellingMethod ?? getReviewedSellingMethod(id),
    unit: unit || undefined,
    weight: extra?.weight,
    origin: extra?.origin,
    description: extra?.description ? `${extra.description}\n\n${SALE_NOTE}` : baseDesc,
    offerStartDate: SALE_CREATED_AT,
    offerEndDate: SALE_END_DATE,
    isActive: true,
    isSpecialOffer: true,
    isNew: true,
    needsDetails: isPending,
    createdAt: SALE_CREATED_AT,
    updatedAt: SALE_CREATED_AT,
  };
}

export const INITIAL_PRODUCTS: Product[] = [
  // ==================== 1. الديلي ====================
  makeOffer('prod-siniora-alquds', 'سنيورة القدس', 3.19, 'cat-deli', 'meat', 'siniora_alquds', 'كيلو'),
  makeOffer('prod-roast-alnimah', 'روست النعمة', 3.99, 'cat-deli', 'meat', 'roast_alnimah', 'كيلو'),

  // ==================== 2. الملحمة ====================
  makeOffer('prod-lamb-syrian', 'خروف سوري', 7.49, 'cat-butchery', 'meat', 'lamb_syrian', 'كيلو', {
    weight: '1 كجم',
    origin: 'سوري',
  }),
  makeOffer('prod-kid-syrian', 'جدي سوري', 8.49, 'cat-butchery', 'meat', 'kid_syrian', 'كيلو', {
    weight: '1 كجم',
    origin: 'سوري',
  }),
  makeOffer('prod-roast-beef', 'روز بيف مستورد', 8.99, 'cat-butchery', 'meat', 'roast_beef', 'كيلو', {
    weight: '1 كجم',
    origin: 'مستورد',
    description: 'روز بيف مستورد فاخر محضّر من أجود قطع اللحم الطري، مثالي للشوي والولائم.',
  }),
  makeOffer('prod-veal-leg', 'فخد عجل مستورد', 5.99, 'cat-butchery', 'meat', 'veal_leg', 'كيلو', {
    weight: '1 كجم',
    origin: 'مستورد',
  }),
  makeOffer('prod-minced-meat', 'لحم مفروم ناعم / خشن', 4.85, 'cat-butchery', 'meat', 'minced_meat', 'كيلو', {
    weight: '1 كجم',
  }),

  // ==================== 3. المحمص ====================
  makeOffer('prod-walnuts', 'جوز قلب', 4.79, 'cat-roastery', 'nuts', 'walnuts_heart', 'كيلو'),
  makeOffer('prod-coconut', 'جوز هند', 2.29, 'cat-roastery', 'nuts', 'coconut_shredded', 'كيلو'),
  makeOffer('prod-peanuts-raw', 'فستق عبيد ني', 1.75, 'cat-roastery', 'nuts', 'peanuts_raw', 'كيلو'),
  makeOffer('prod-dates-albasha', 'تمر بولسترين الباشا', 1.59, 'cat-roastery', 'nuts', 'dates_albasha', '900 غم', {
    weight: '900 غم',
  }),
  makeOffer('prod-hot-drink-layan', 'مشروب ساخن كاسات ليان', 1.0, 'cat-roastery', 'beverage', 'hot_drink_layan', 'عدد 5'),
  makeOffer('prod-coffee-bonny', 'قهوة باردة بوني', 0.65, 'cat-roastery', 'beverage', 'coffee_bonny_iced', 'علبة'),
  makeOffer('prod-nescafe-goodday', 'نسكافية غودي', 3.39, 'cat-roastery', 'beverage', 'nescafe_good_day', 'عدد 30'),
  makeOffer('prod-capp-goodday', 'كابتشينو غودي', 3.39, 'cat-roastery', 'beverage', 'cappuccino_good_day', 'عدد 20'),

  // ==================== 4. الألبان والأجبان ====================
  makeOffer('prod-laban-haritna', 'لبن رايب حارتنا', 2.69, 'cat-dairy', 'dairy', 'laban_haritna', '3.5 كغم', {
    weight: '3.5 كغم',
  }),
  makeOffer('prod-labneh-haritna', 'لبنة حارتنا', 2.19, 'cat-dairy', 'dairy', 'labneh_haritna', 'كيلو'),
  makeOffer('prod-jameed-haritna', 'جميد حارتنا', 0.99, 'cat-dairy', 'dairy', 'jameed_haritna', '900 غم', {
    weight: '900 غم',
  }),
  makeOffer('prod-mozzarella-haleebna', 'جبنة موزريلا حليبنا', 5.85, 'cat-dairy', 'dairy', 'mozzarella_haleebna', 'كيلو'),
  makeOffer('prod-edam-gouda', 'جبنة ايدام / قودا', 4.99, 'cat-dairy', 'dairy', 'edam_gouda_cheese', 'كيلو'),
  makeOffer('prod-kashkaval', 'جبنة قشقوان', 4.99, 'cat-dairy', 'dairy', 'kashkaval_cheese', 'كيلو'),
  makeOffer('prod-cheese-lacrima', 'جبنة دهن لاكريما', 3.79, 'cat-dairy', 'dairy', 'cheese_lacrima', '910 غم', {
    weight: '910 غم',
  }),
  makeOffer('prod-laban-dana', 'لبن رايب دانا', 0.95, 'cat-dairy', 'dairy', 'laban_dana', '1 كغم', {
    weight: '1 كغم',
  }),
  makeOffer('prod-jameed-alyoum', 'جميد سائل اليوم', 1.39, 'cat-dairy', 'dairy', 'jameed_alyoum', '1 كغم', {
    weight: '1 كغم',
  }),
  makeOffer('prod-milk-hammoudeh', 'حليب حمودة', 3.19, 'cat-dairy', 'dairy', 'milk_hammoudeh', '1 لتر × 4', {
    weight: '4 × 1 لتر',
  }),
  makeOffer('prod-feta-halal', 'جبنة فيتا حلل', 3.59, 'cat-dairy', 'dairy', 'cheese_feta_halal', 'كيلو'),
  makeOffer('prod-cheese-hazar', 'جبنة هزار شيدر أو كريمي', 0.59, 'cat-dairy', 'dairy', 'cheese_hazar', '200 غم', {
    weight: '200 غم',
  }),
  makeOffer('prod-cream-red-rose', 'قشطة ريد روز', 0.95, 'cat-dairy', 'dairy', 'cream_red_rose', 'عدد 3'),
  makeOffer('prod-cheese-almarai-tri', 'جبنة مثلثات المراعي', 1.49, 'cat-dairy', 'dairy', 'cheese_almarai_tri', '16 قطعة'),
  makeOffer('prod-cheese-almarai-slices', 'جبنة شرائح المراعي', 1.29, 'cat-dairy', 'dairy', 'cheese_almarai_slices', '200 غم', {
    weight: '200 غم',
  }),
  makeOffer('prod-cheese-almarai-squares', 'جبنة المراعي مربعات', 0.89, 'cat-dairy', 'dairy', 'cheese_almarai_squares', '6 قطع'),
  makeOffer('prod-milk-almarai-pow', 'حليب المراعي مجفف', 3.89, 'cat-dairy', 'pantry', 'milk_almarai_powder', '720 غم', {
    weight: '720 غم',
  }),
  makeOffer('prod-milk-nido-plus', 'حليب نيدو بلص - علبة', 16.49, 'cat-dairy', 'pantry', 'milk_nido_plus_tin', '1.8 كغم', {
    weight: '1.8 كغم',
  }),
  makeOffer('prod-milk-nido', 'حليب نيدو', 8.99, 'cat-dairy', 'pantry', 'milk_nido_pouch', '1.8 كغم', {
    weight: '1.8 كغم',
  }),

  // ==================== 5. المعلبات ====================
  makeOffer('prod-tuna-mayar', 'تونا ميار', 0.49, 'cat-canned', 'canned', 'tuna_mayar', 'علبة'),
  makeOffer('prod-tuna-durra', 'تونا الدرة', 2.39, 'cat-canned', 'canned', 'tuna_durra', 'عدد 3'),
  makeOffer('prod-tuna-sunbell', 'تونا صن بل وايت', 0.85, 'cat-canned', 'canned', 'tuna_sun_bell', 'علبة'),
  makeOffer('prod-foul-karam', 'فول كرم حبة كبيرة', 0.89, 'cat-canned', 'canned', 'foul_karam', 'عدد 3'),
  makeOffer('prod-chickpeas-lacasa', 'حمص حب لاكاسا', 0.99, 'cat-canned', 'canned', 'chickpeas_lacasa', 'عدد 3'),
  makeOffer('prod-corn-finechef', 'ذرة عائلي فاين شيف', 2.09, 'cat-canned', 'canned', 'corn_family_garden', '2.5 كغم', {
    weight: '2.5 كغم',
  }),
  makeOffer('prod-sauce-heinz', 'صلصة هاينز تتراباك', 0.69, 'cat-canned', 'canned', 'sauce_heinz_tetrapak', 'عدد 4'),
  makeOffer('prod-olives-koala', 'زيتون مشرح كوالا', 0.65, 'cat-canned', 'canned', 'olives_koala', 'علبة'),
  makeOffer('prod-mayo-lacasa', 'مايونيز لاكاسا', 1.79, 'cat-canned', 'canned', 'mayo_lacasa', '850 غم', {
    weight: '850 غم',
  }),
  makeOffer('prod-ketchup-shalan', 'كاتشب الشعلان', 0.89, 'cat-canned', 'canned', 'ketchup_alshalan', undefined, {
    needsDetails: true,
  }),

  // ==================== 6. السكاكر ====================
  makeOffer('prod-halawa-najah', 'حلاوة النجاح', 1.89, 'cat-candy', 'sweets', 'halawa_najah', '700 غم', {
    weight: '700 غم',
  }),
  makeOffer('prod-cornflakes-prime', 'كورن فلكس برايم', 0.89, 'cat-candy', 'sweets', 'cornflakes_prime', 'باكيت'),
  makeOffer('prod-cupcake-lusine', 'كب كيك لوزين', 1.59, 'cat-candy', 'sweets', 'cupcake_lusine', 'باكيت'),
  makeOffer('prod-chips-corn', 'أصابع شيبس ذرة', 0.89, 'cat-candy', 'sweets', 'chips_siip_corn', 'باكيت'),
  makeOffer('prod-biscuit-twist', 'بسكويت تويست', 0.85, 'cat-candy', 'sweets', 'biscuit_twist', 'عدد 11'),
  makeOffer('prod-maamoul-yasmeen', 'معمول ياسمين', 0.89, 'cat-candy', 'sweets', 'maamoul_yasmeen', 'باكيت'),
  makeOffer('prod-choc-durra', 'شوكولا دهن الدرة', 0.89, 'cat-candy', 'sweets', 'choc_spread_durra', '300 غم', {
    weight: '300 غم',
  }),

  // ==================== 7. المنظفات والعناية ومستلزمات المنزل ====================
  makeOffer('prod-tissue-fine', 'مناديل فاين فلافي 170 منديل × 12', 4.39, 'cat-detergents', 'detergent', 'tissue_fine_fluffy', '1 طرد', {
    weight: '170 منديل × 12',
  }),
  makeOffer('prod-tissue-comfort', 'مناديل تواليت كومفورت XXL', 2.79, 'cat-detergents', 'detergent', 'tissue_comfort_xxl', 'عدد 8'),
  makeOffer('prod-tissue-soft', 'مناديل سوفت 250 منديل', 1.99, 'cat-detergents', 'detergent', 'tissue_soft_250', 'عدد 3'),
  makeOffer('prod-wipes-babylife', 'مناديل مبللة بيبي لايف 90 منديل', 0.59, 'cat-detergents', 'detergent', 'wipes_baby_life', 'باكيت'),
  makeOffer('prod-dish-hypex', 'سائل جلي هايبكس', 1.69, 'cat-detergents', 'detergent', 'dish_hypex', '1800 مل', {
    weight: '1800 مل',
  }),
  makeOffer('prod-softener-bono', 'مطري ملابس بونو', 0.99, 'cat-detergents', 'detergent', 'softener_bono', '1 لتر', {
    weight: '1 لتر',
  }),
  makeOffer('prod-oxi-1250', 'مسحوق غسيل أوكسي 1.250 كغم', 2.09, 'cat-detergents', 'detergent', 'oxi_detergent_1250', '1.250 كغم', {
    weight: '1.250 كغم',
  }),
  makeOffer('prod-oxi-5kg', 'مسحوق غسيل أوكسي 5 كغم', 5.85, 'cat-detergents', 'detergent', 'oxi_detergent_5kg', '5 كغم', {
    weight: '5 كغم',
  }),
  makeOffer('prod-flash-orig', 'فلاش الأصلي', 1.19, 'cat-detergents', 'detergent', 'flash_original', '1 لتر', {
    weight: '1 لتر',
  }),
  makeOffer('prod-giant-gel', 'جل العملاق', 1.25, 'cat-detergents', 'detergent', 'giant_gel_1kg', '1 كغم', {
    weight: '1 كغم',
  }),
  makeOffer('prod-shower-loyal', 'شاور جل لويال', 1.69, 'cat-detergents', 'personal', 'shower_loyal', '900 مل', {
    weight: '900 مل',
  }),
  makeOffer('prod-shampoo-noura', 'شامبو نورا', 1.75, 'cat-detergents', 'personal', 'shampoo_noura', '1.3 مل', {
    weight: '1.3 مل (يرجى مراجعة الوحدة في الإعلان)',
  }),
  makeOffer('prod-shampoo-sunsilk', 'شامبو صانسيلك', 1.59, 'cat-detergents', 'personal', 'shampoo_sunsilk', '350 مل', {
    weight: '350 مل',
  }),
  makeOffer('prod-diapers-finebaby', 'فوط فاين بيبي جامبو', 5.19, 'cat-detergents', 'personal', 'diapers_fine_baby', 'كيس'),
  makeOffer('prod-shampoo-babymagic', 'شامبو أطفال بيبي ماجيك 750 مل + 250 مل', 2.19, 'cat-detergents', 'personal', 'shampoo_baby_magic', '1 عرض', {
    weight: '750 مل + 250 مل',
  }),
  makeOffer('prod-roasting-rz', 'أكياس شوي ار زي', 1.0, 'cat-detergents', 'household', 'roasting_bags_rz', 'عدد 3'),
  makeOffer('prod-tablecloth-raneem', 'مفارش سفرة رنيم', 1.25, 'cat-detergents', 'household', 'tablecloth_raneem', '1 كغم', {
    weight: '1 كغم',
  }),

  // ==================== 8. المجمدات ====================
  makeOffer('prod-frozen-shoulder', 'كتف مجمد', 6.25, 'cat-frozen', 'meat', 'frozen_shoulder', 'كيلو', {
    weight: '1 كجم',
    description: 'كتف مجمد عالي الجودة مناسب للطبخ البطيء والأطباق الشرقية والولائم العائلية.',
  }),
  makeOffer('prod-fish-loot', 'سمك لوت مجمد', 2.19, 'cat-frozen', 'meat', 'fish_loot', 'كيلو'),
  makeOffer('prod-fish-denis', 'سمك دنيس مجمد', 3.89, 'cat-frozen', 'meat', 'fish_denis', 'كيلو'),
  makeOffer('prod-frozen-spleen', 'طحل مجمدة', 2.49, 'cat-frozen', 'meat', 'frozen_spleen', 'كيلو'),
  makeOffer('prod-siniora-zinger', 'زنجر سنيورة', 2.99, 'cat-frozen', 'meat', 'siniora_zinger', '900 غم', {
    weight: '900 غم',
  }),
  makeOffer('prod-siniora-breast', 'صدر دجاج سنيورة', 5.99, 'cat-frozen', 'meat', 'siniora_chicken_breast', '2 كغم', {
    weight: '2 كغم',
  }),

  // ==================== 9. الأرز والسكر ====================
  makeOffer('prod-rice-tiger', 'أرز تايجر بسمتي', 3.59, 'cat-rice-sugar', 'pantry', 'rice_tiger', '3 كغم', {
    weight: '3 كغم',
  }),
  makeOffer('prod-rice-shahd', 'أرز الشهد روز غولد', 2.99, 'cat-rice-sugar', 'pantry', 'rice_shahd_gold', '3.5 كغم', {
    weight: '3.5 كغم',
  }),
  makeOffer('prod-rice-mahmood', 'أرز محمود بسمتي', 9.29, 'cat-rice-sugar', 'pantry', 'rice_mahmood', '9 كغم', {
    weight: '9 كغم',
  }),
  makeOffer('prod-rice-sunbird', 'أرز صن بيرد', 2.85, 'cat-rice-sugar', 'pantry', 'rice_sun_bird', '3 كغم', {
    weight: '3 كغم',
  }),
  makeOffer('prod-rice-karam', 'أرز كرم بسمتي', 4.59, 'cat-rice-sugar', 'pantry', 'rice_karam', '4 كغم', {
    weight: '4 كغم',
  }),
  makeOffer('prod-rice-abualbint', 'أرز أبو البنت بسمتي', 3.99, 'cat-rice-sugar', 'pantry', 'rice_abu_albint', '4 كغم', {
    weight: '4 كغم',
  }),
  makeOffer('prod-rice-sahtain', 'أرز صحتين متوسط', 2.89, 'cat-rice-sugar', 'pantry', 'rice_sahtain', '3.5 كغم', {
    weight: '3.5 كغم',
  }),
  makeOffer('prod-sugar-alosra', 'سكر الأسرة', 5.29, 'cat-rice-sugar', 'pantry', 'sugar_alosra', '11 كغم', {
    weight: '11 كغم',
  }),
  makeOffer('prod-sugar-sunbird', 'سكر صن بيرد', 1.85, 'cat-rice-sugar', 'pantry', 'sugar_sun_bird', '3.5 كغم', {
    weight: '3.5 كغم',
  }),

  // ==================== 10. الزيوت ====================
  makeOffer('prod-oil-durra', 'زيت الدرة شمس', 7.99, 'cat-oils', 'pantry', 'oil_durra_sunflower', '5 لتر', {
    weight: '5 لتر',
  }),
  makeOffer('prod-oil-safwa', 'زيت صفوة شمس', 2.19, 'cat-oils', 'pantry', 'oil_safwa_sunflower', '1.3 لتر', {
    weight: '1.3 لتر',
  }),
  makeOffer('prod-oil-leeza', 'زيت ليزا شمس', 4.65, 'cat-oils', 'pantry', 'oil_leeza', '2.9 لتر', {
    weight: '2.9 لتر',
  }),
  makeOffer('prod-oil-olive-jaz', 'زيت زيتون الجزيرة', 17.29, 'cat-oils', 'pantry', 'oil_olive_aljazeera', '4 لتر', {
    weight: '4 لتر',
  }),
  makeOffer('prod-oil-shahrazad', 'زيت شهرزاد صويا', 21.29, 'cat-oils', 'pantry', 'oil_shahrazad_soy', '14 لتر', {
    weight: '14 لتر',
  }),
  makeOffer('prod-oil-karam', 'زيت كرم شمس', 18.29, 'cat-oils', 'pantry', 'oil_karam_sunflower', '12 لتر', {
    weight: '12 لتر',
  }),

  // ==================== 11. العصائر والمطعمات ====================
  makeOffer('prod-milk-almarai-flav', 'مطعمات المراعي', 1.15, 'cat-juices', 'dairy', 'milk_almarai_flavored', '150 مل × 6', {
    weight: '6 × 150 مل',
  }),
  makeOffer('prod-juice-mizo-900', 'عصير ميزو 900 مل', 0.99, 'cat-juices', 'beverage', 'juice_mizo_900', 'عدد 3', {
    weight: '900 مل',
  }),
  makeOffer('prod-juice-trend', 'عصير ترند', 0.49, 'cat-juices', 'beverage', 'juice_trend', 'عدد 7'),
  makeOffer('prod-juice-vimto', 'عصير فيمتو رياضي', 0.89, 'cat-juices', 'beverage', 'juice_vimto_sport', 'عدد 4'),
  makeOffer('prod-juice-mizo-330', 'عصير ميزو 330 مل', 1.39, 'cat-juices', 'beverage', 'juice_mizo_330', 'عدد 6', {
    weight: '330 مل',
  }),
  makeOffer('prod-juice-teeba-235', 'عصير طيبة 235 مل', 0.99, 'cat-juices', 'beverage', 'juice_teeba_235', 'عدد 6', {
    weight: '235 مل',
  }),
  makeOffer('prod-juice-teeba-1l', 'عصير طيبة 1 لتر', 0.69, 'cat-juices', 'beverage', 'juice_teeba_1l', '1 لتر', {
    weight: '1 لتر',
  }),
  makeOffer('prod-soda-blue', 'مشروب طاقة بلو', 0.99, 'cat-juices', 'beverage', 'energy_blu', 'عدد 3'),
  makeOffer('prod-energy-sting', 'مشروب طاقة ستنغ', 0.99, 'cat-juices', 'beverage', 'energy_sting', 'عدد 6'),
  makeOffer('prod-barbican', 'بابريكان', 0.89, 'cat-juices', 'beverage', 'barbican_3', 'عدد 3'),

  // ==================== 12. المواد التموينية ====================
  makeOffer('prod-flour-kuwaiti', 'طحين كويتي', 0.99, 'cat-pantry', 'pantry', 'flour_kuwaiti', '1 كغم', {
    weight: '1 كغم',
  }),
  makeOffer('prod-pasta-yamama', 'معكرونة اليمامة', 0.99, 'cat-pantry', 'pantry', 'pasta_alyamama', 'عدد 11'),
  makeOffer('prod-tahini-najah', 'طحينية النجاح', 1.99, 'cat-pantry', 'pantry', 'tahini_alnajah', '850 غم', {
    weight: '850 غم',
  }),
  makeOffer('prod-stock-alalali', 'مرقة دجاج العلالي', 1.99, 'cat-pantry', 'pantry', 'stock_alalali', 'باكيت'),
];
