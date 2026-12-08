// Synthetic search corpus for the M2.1 quality gate (nDCG@10) and the 500k-document benchmark.
// Deterministic (seeded): the same seed always yields the same documents, so CI scores are stable.
// Titles are written the way sellers write them (synonyms, Arabic ي/ك, missing ZWNJ, Finglish), while
// grading reads the structured truth kept beside each document, never the text.
import type { SearchDoc } from '../../src/modules/search/search-indexer.service';

export type Fit = 'SLIM' | 'REGULAR' | 'RELAXED' | 'OVERSIZED';
export type Gender = 'FEMALE' | 'MALE' | 'UNISEX';

/** What a document really is (the "label" a human judge would read off the product). */
export interface Truth {
  category: string;
  gender: Gender;
  color: string;
  fit: Fit | null;
  material: string | null;
  pattern: string | null;
  occasion: string | null;
  sizes: string[];
  priceRial: number;
}

export interface CorpusItem {
  doc: SearchDoc;
  truth: Truth;
}

/** mulberry32: small, fast, deterministic. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface CategorySpec {
  id: string;
  path: string[];
  /** Persian name in the taxonomy (categoryText). */
  name: string;
  /** Ways sellers name it in titles. */
  nouns: string[];
  genders: Gender[];
  /** Price range in toman. */
  price: [number, number];
  sizes: string[];
}

const LETTER_SIZES = ['S', 'M', 'L', 'XL', 'XXL'];
const PANTS_SIZES = ['36', '38', '40', '42', '44', '46'];

export const CATEGORIES: readonly CategorySpec[] = [
  {
    id: 'outer.manteau',
    path: ['outer', 'outer.manteau'],
    name: 'مانتو',
    nouns: ['مانتو', 'مانتوی', 'روپوش', 'مانتو'],
    genders: ['FEMALE'],
    price: [700_000, 4_500_000],
    sizes: ['S', 'M', 'L', 'XL', 'FREE'],
  },
  {
    id: 'outer.jacket',
    path: ['outer', 'outer.jacket'],
    name: 'کت و کاپشن',
    nouns: ['کت', 'کاپشن', 'ژاکت', 'jacket'],
    genders: ['FEMALE', 'MALE', 'UNISEX'],
    price: [1_200_000, 7_000_000],
    sizes: LETTER_SIZES,
  },
  {
    id: 'outer.coat',
    path: ['outer', 'outer.coat'],
    name: 'پالتو',
    nouns: ['پالتو', 'پالتوی', 'کت بلند'],
    genders: ['FEMALE', 'MALE'],
    price: [2_500_000, 9_000_000],
    sizes: LETTER_SIZES,
  },
  {
    id: 'top.tshirt',
    path: ['top', 'top.tshirt'],
    name: 'تیشرت',
    nouns: ['تیشرت', 'تی‌شرت', 'تی شرت', 'tshirt'],
    genders: ['FEMALE', 'MALE', 'UNISEX'],
    price: [250_000, 1_200_000],
    sizes: LETTER_SIZES,
  },
  {
    id: 'top.shirt',
    path: ['top', 'top.shirt'],
    name: 'پیراهن',
    nouns: ['پیراهن', 'پیرهن'],
    genders: ['FEMALE', 'MALE'],
    price: [450_000, 2_000_000],
    sizes: LETTER_SIZES,
  },
  {
    id: 'top.blouse',
    path: ['top', 'top.blouse'],
    name: 'بلوز',
    nouns: ['بلوز', 'شومیز'],
    genders: ['FEMALE'],
    price: [400_000, 1_800_000],
    sizes: ['S', 'M', 'L', 'XL', 'FREE'],
  },
  {
    id: 'top.sweatshirt',
    path: ['top', 'top.sweatshirt'],
    name: 'سویشرت و هودی',
    nouns: ['هودی', 'سویشرت', 'سوییشرت', 'hoodie'],
    genders: ['FEMALE', 'MALE', 'UNISEX'],
    price: [600_000, 2_500_000],
    sizes: LETTER_SIZES,
  },
  {
    id: 'top.knit',
    path: ['top', 'top.knit'],
    name: 'بافت',
    nouns: ['بافت', 'پلیور', 'ژاکت بافت'],
    genders: ['FEMALE', 'MALE', 'UNISEX'],
    price: [500_000, 2_800_000],
    sizes: ['S', 'M', 'L', 'XL', 'FREE'],
  },
  {
    id: 'top.crop',
    path: ['top', 'top.crop'],
    name: 'نیم‌تنه',
    nouns: ['نیم تنه', 'نیم‌تنه', 'کراپ', 'کراپ تاپ'],
    genders: ['FEMALE'],
    price: [250_000, 900_000],
    sizes: ['S', 'M', 'L', 'FREE'],
  },
  {
    id: 'bottom.trousers',
    path: ['bottom', 'bottom.trousers'],
    name: 'شلوار',
    nouns: ['شلوار', 'پنتس', 'شلوار پارچه ای'],
    genders: ['FEMALE', 'MALE'],
    price: [500_000, 2_200_000],
    sizes: PANTS_SIZES,
  },
  {
    id: 'bottom.jeans',
    path: ['bottom', 'bottom.jeans'],
    name: 'شلوار جین',
    nouns: ['شلوار جین', 'جین', 'شلوار لی', 'jeans'],
    genders: ['FEMALE', 'MALE', 'UNISEX'],
    price: [700_000, 3_000_000],
    sizes: PANTS_SIZES,
  },
  {
    id: 'bottom.skirt',
    path: ['bottom', 'bottom.skirt'],
    name: 'دامن',
    nouns: ['دامن', 'دامن'],
    genders: ['FEMALE'],
    price: [400_000, 2_000_000],
    sizes: ['S', 'M', 'L', 'FREE'],
  },
  {
    id: 'bottom.shorts',
    path: ['bottom', 'bottom.shorts'],
    name: 'شلوارک',
    nouns: ['شلوارک', 'شورتک'],
    genders: ['FEMALE', 'MALE', 'UNISEX'],
    price: [250_000, 900_000],
    sizes: LETTER_SIZES,
  },
  {
    id: 'one.dress',
    path: ['one', 'one.dress'],
    name: 'پیراهن زنانه یک‌تکه',
    nouns: ['پیراهن مجلسی', 'لباس مجلسی', 'ماکسی', 'پیراهن بلند'],
    genders: ['FEMALE'],
    price: [1_000_000, 6_000_000],
    sizes: ['S', 'M', 'L', 'XL', 'FREE'],
  },
  {
    id: 'one.jumpsuit',
    path: ['one', 'one.jumpsuit'],
    name: 'سرهمی',
    nouns: ['سرهمی', 'اورال'],
    genders: ['FEMALE', 'UNISEX'],
    price: [800_000, 3_000_000],
    sizes: ['S', 'M', 'L', 'FREE'],
  },
  {
    id: 'set.full',
    path: ['set', 'set.full'],
    name: 'ست',
    nouns: ['ست', 'ست کامل', 'کت و شلوار'],
    genders: ['FEMALE', 'MALE'],
    price: [1_500_000, 8_000_000],
    sizes: LETTER_SIZES,
  },
];

/** Canonical color (as sellers save variants) → words sellers put in titles. */
export const COLORS: Record<string, string[]> = {
  مشکی: ['مشکی', 'مشكي', 'سیاه'],
  سفید: ['سفید', 'سفيد'],
  طوسی: ['طوسی', 'خاکستری'],
  کرم: ['کرم', 'بژ'],
  سرمه‌ای: ['سرمه ای', 'سرمه‌ای', 'سورمه ای'],
  قرمز: ['قرمز'],
  زرشکی: ['زرشکی'],
  آبی: ['آبی', 'آبي'],
  سبز: ['سبز'],
  صورتی: ['صورتی'],
  قهوه‌ای: ['قهوه ای', 'قهوه‌ای'],
  یشمی: ['یشمی'],
};

const FIT_WORDS: Record<Fit, string[]> = {
  OVERSIZED: ['اوورسایز', 'اورسایز', 'oversize', 'گشاد'],
  SLIM: ['جذب', 'اسلیم'],
  RELAXED: ['راحت', 'ریلکس'],
  REGULAR: [''],
};

export const MATERIALS: Record<string, string[]> = {
  لینن: ['لینن', 'linen'],
  نخی: ['نخی', 'کتان', 'پنبه'],
  مخمل: ['مخمل'],
  چرم: ['چرم', 'چرمی'],
  کرپ: ['کرپ'],
  ابریشم: ['ابریشم', 'حریر'],
  پشمی: ['پشمی', 'پشم'],
  جین: ['جین'],
};

const PATTERNS: Record<string, string> = {
  STRIPED: 'راه راه',
  CHECKED: 'چهارخانه',
  FLORAL: 'گلدار',
  SOLID: '',
};

const OCCASIONS: Record<string, string> = {
  FORMAL: 'رسمی',
  OFFICE: 'اداری',
  PARTY: 'مجلسی',
  CASUAL: 'روزمره',
  SPORT: 'اسپرت',
};

const STYLE_WORDS = [
  'اولد مانی',
  'مینیمال',
  'وینتیج',
  'کژوال',
  'طرح جدید',
  'کره ای',
  'ترک',
  'ایرانی',
];

const DESCRIPTIONS = [
  'دوخت تمیز و پارچه درجه یک، مناسب استفاده روزانه.',
  'ارسال به سراسر کشور، امکان تعویض تا ۷ روز.',
  'تولید داخل، قواره استاندارد.',
  'جنس عالی و رنگ ثابت، شستشو با آب سرد.',
  null,
];

const SHOPS = Array.from({ length: 400 }, (_, i) => ({
  id: `evshop${String(i).padStart(4, '0')}`,
  slug: `ev-shop-${String(i)}`,
  name: `مزون ${['رز', 'یاس', 'نیلوفر', 'آوا', 'ترمه', 'پرنیان', 'سارا', 'مهتاب'][i % 8] ?? ''} ${String(i)}`,
  city: ['تهران', 'مشهد', 'اصفهان', 'شیراز', 'تبریز'][i % 5] ?? 'تهران',
  score: 0.3 + ((i * 37) % 70) / 100,
}));

const GENDER_TEXT: Record<Gender, string> = {
  FEMALE: 'زنانه',
  MALE: 'مردانه',
  UNISEX: 'یونیسکس',
};

function pick<T>(r: () => number, list: readonly T[]): T {
  const v = list[Math.floor(r() * list.length)];
  if (v === undefined) throw new Error('empty list');
  return v;
}

/** One document; `i` keeps ids unique and the same across runs with the same seed. */
export function corpusItem(i: number, r: () => number, now: Date): CorpusItem {
  const cat = pick(r, CATEGORIES);
  const gender = pick(r, cat.genders);
  const color = pick(r, Object.keys(COLORS));
  const fit: Fit | null = r() < 0.55 ? pick(r, ['SLIM', 'REGULAR', 'RELAXED', 'OVERSIZED']) : null;
  const material =
    cat.id === 'bottom.jeans' ? 'جین' : r() < 0.6 ? pick(r, Object.keys(MATERIALS)) : null;
  const pattern = r() < 0.35 ? pick(r, Object.keys(PATTERNS)) : null;
  const occasion = r() < 0.35 ? pick(r, Object.keys(OCCASIONS)) : null;
  const [lo, hi] = cat.price;
  const toman = Math.round((lo + r() * (hi - lo)) / 10_000) * 10_000;
  const priceRial = toman * 10;
  const sizes = cat.sizes.filter(() => r() < 0.6);
  if (sizes.length === 0) sizes.push(pick(r, cat.sizes));

  // Title in a seller's words; some fields left out of the title (they live in attributes).
  const words: string[] = [pick(r, cat.nouns)];
  if (material && r() < 0.8) words.push(pick(r, MATERIALS[material] ?? []));
  if (fit && fit !== 'REGULAR' && r() < 0.7) words.push(pick(r, FIT_WORDS[fit]));
  if (pattern && pattern !== 'SOLID' && r() < 0.7) words.push(PATTERNS[pattern] ?? '');
  if (r() < 0.35) words.push(pick(r, STYLE_WORDS));
  if (occasion && r() < 0.5) words.push(OCCASIONS[occasion] ?? '');
  if (r() < 0.5) words.push(pick(r, COLORS[color] ?? [color]));
  if (r() < 0.4) words.push(GENDER_TEXT[gender]);
  if (r() < 0.3) words.push(`کد ${String(100 + Math.floor(r() * 900))}`);
  const title = words.filter((w) => w.length > 0).join(' ');

  const attributes: string[] = [];
  if (fit) attributes.push(`fit:${fit}`);
  if (pattern) attributes.push(`pattern:${pattern}`);
  if (occasion) attributes.push(`occasion:${occasion}`);
  const attrText = [
    GENDER_TEXT[gender],
    fit
      ? ({ SLIM: 'جذب', REGULAR: 'معمولی', RELAXED: 'راحت', OVERSIZED: 'اورسایز' } as const)[fit]
      : '',
    pattern ? PATTERNS[pattern] : '',
    occasion ? OCCASIONS[occasion] : '',
  ]
    .filter(Boolean)
    .join(' ');

  const shop = pick(r, SHOPS);
  const ageDays = Math.floor(r() * 180);
  const updated = new Date(now.getTime() - ageDays * 86_400_000);
  const id = `ev${String(i).padStart(7, '0')}`;
  const doc: SearchDoc = {
    productId: id,
    shopId: shop.id,
    shopSlug: shop.slug,
    shopName: shop.name,
    market: 'IR',
    shopCity: shop.city,
    title,
    description: pick(r, DESCRIPTIONS),
    categoryText: cat.name,
    attributeText: attrText,
    colorText: color,
    categoryId: cat.id,
    categoryPath: cat.path,
    gender,
    ageGroup: 'ADULT',
    attributes,
    colors: [color],
    sizes,
    minPrice: priceRial,
    maxPrice: priceRial,
    image: null,
    imageCount: 1,
    healthScore: 0.4 + r() * 0.6,
    shopScore: shop.score,
    clusterId: null,
    collapseKey: id,
    createdAt: updated.toISOString(),
    updatedAt: updated.toISOString(),
    indexedAt: now.toISOString(),
  };
  return {
    doc,
    truth: {
      category: cat.id,
      gender,
      color,
      fit,
      material,
      pattern,
      occasion,
      sizes,
      priceRial,
    },
  };
}

/** `n` documents from `seed`, generated lazily (500k documents do not fit comfortably at once). */
export function* corpus(n: number, seed = 20261207, now = new Date()): Generator<CorpusItem> {
  const r = rng(seed);
  for (let i = 0; i < n; i++) yield corpusItem(i, r, now);
}
