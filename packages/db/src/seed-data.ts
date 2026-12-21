// Seed data: taxonomy (docs/02 §2 + Q40), plans (Q41 placeholders), settings (docs/03 §7, docs/07,
// docs/08 §4, docs/04 §4), public placeholder personas. Pure data so tests can assert on it.

export type GarmentKindName =
  'TOP' | 'BOTTOM' | 'ONE_PIECE' | 'OUTERWEAR' | 'FULL_SET' | 'ACCESSORY' | 'OTHER';

export interface CategorySeed {
  id: string;
  nameFa: string;
  parentId: string | null;
  garmentKind: GarmentKindName;
  consumerTryOnAllowed: boolean;
  measurementKeys: string[];
}

const TOP_KEYS = ['length', 'chest_flat', 'shoulder', 'sleeve_length'];
const BOTTOM_KEYS = ['waist_flat', 'hip_flat', 'inseam', 'leg_opening_flat', 'rise'];
const ONE_PIECE_KEYS = ['length', 'chest_flat', 'waist_flat', 'hip_flat'];

function cat(
  id: string,
  nameFa: string,
  parentId: string | null,
  garmentKind: GarmentKindName,
  consumerTryOnAllowed: boolean,
  measurementKeys: string[] = [],
): CategorySeed {
  return { id, nameFa, parentId, garmentKind, consumerTryOnAllowed, measurementKeys };
}

/** Parents come before children, so seeding in order never breaks the parentId foreign key. */
export const CATEGORY_SEED: readonly CategorySeed[] = [
  // Parents (Q40)
  cat('top', 'بالاتنه', null, 'TOP', true),
  cat('outer', 'رویی', null, 'OUTERWEAR', true),
  cat('bottom', 'پایین‌تنه', null, 'BOTTOM', true),
  cat('one', 'یک‌تکه', null, 'ONE_PIECE', true),
  cat('set', 'ست', null, 'FULL_SET', true),
  cat('restricted', 'دسته‌های محدود', null, 'OTHER', false),
  cat('kids', 'کودک', null, 'OTHER', false),
  cat('acc', 'اکسسوری', null, 'ACCESSORY', false),
  // docs/02 §2
  cat('top.tshirt', 'تیشرت', 'top', 'TOP', true, TOP_KEYS),
  cat('top.shirt', 'پیراهن', 'top', 'TOP', true, TOP_KEYS),
  cat('top.blouse', 'بلوز', 'top', 'TOP', true, TOP_KEYS),
  cat('top.crop', 'نیم‌تنه', 'top', 'TOP', true, ['length', 'chest_flat', 'shoulder', 'hem_flat']),
  cat('top.sweatshirt', 'سویشرت و هودی', 'top', 'TOP', true, TOP_KEYS),
  cat('top.knit', 'بافت', 'top', 'TOP', true, TOP_KEYS),
  cat('outer.jacket', 'کت و کاپشن', 'outer', 'OUTERWEAR', true, TOP_KEYS),
  cat('outer.manteau', 'مانتو', 'outer', 'OUTERWEAR', true, TOP_KEYS),
  cat('outer.coat', 'پالتو', 'outer', 'OUTERWEAR', true, TOP_KEYS),
  cat('bottom.trousers', 'شلوار', 'bottom', 'BOTTOM', true, BOTTOM_KEYS),
  cat('bottom.jeans', 'شلوار جین', 'bottom', 'BOTTOM', true, BOTTOM_KEYS),
  cat('bottom.skirt', 'دامن', 'bottom', 'BOTTOM', true, [
    'waist_flat',
    'hip_flat',
    'length',
    'hem_flat',
  ]),
  cat('bottom.shorts', 'شلوارک', 'bottom', 'BOTTOM', true, [
    'waist_flat',
    'hip_flat',
    'inseam',
    'leg_opening_flat',
  ]),
  cat('one.dress', 'پیراهن زنانه یک‌تکه', 'one', 'ONE_PIECE', true, ONE_PIECE_KEYS),
  cat('one.jumpsuit', 'سرهمی', 'one', 'ONE_PIECE', true, [
    'length',
    'chest_flat',
    'waist_flat',
    'inseam',
  ]),
  cat('set.full', 'ست', 'set', 'FULL_SET', true),
  cat('restricted.underwear', 'لباس زیر', 'restricted', 'OTHER', false),
  cat('restricted.swimwear', 'مایو', 'restricted', 'OTHER', false),
  // Decision Q21: all sleepwear, not only revealing sleepwear.
  cat('restricted.sleepwear', 'لباس خواب', 'restricted', 'OTHER', false),
  // kids.* (Q40): measurements like adults; consumer try-on never allowed.
  cat('kids.top', 'بالاتنه کودک', 'kids', 'TOP', false, TOP_KEYS),
  cat('kids.bottom', 'پایین‌تنه کودک', 'kids', 'BOTTOM', false, BOTTOM_KEYS),
  cat('kids.one_piece', 'یک‌تکه کودک', 'kids', 'ONE_PIECE', false, ONE_PIECE_KEYS),
  cat('kids.outerwear', 'رویی کودک', 'kids', 'OUTERWEAR', false, TOP_KEYS),
  cat('kids.set', 'ست کودک', 'kids', 'FULL_SET', false),
  // acc.* (Q40): no consumer try-on in MVP.
  cat('acc.bag', 'کیف', 'acc', 'ACCESSORY', false),
  cat('acc.shoes', 'کفش', 'acc', 'ACCESSORY', false),
  cat('acc.hat', 'کلاه', 'acc', 'ACCESSORY', false),
  cat('acc.scarf', 'شال و روسری', 'acc', 'ACCESSORY', false),
  cat('acc.other', 'سایر اکسسوری‌ها', 'acc', 'ACCESSORY', false),
];

export interface PlanSeed {
  code: 'FREE' | 'STARTER' | 'PRO';
  nameFa: string;
  priceRialMonthly: bigint;
  monthlyCredits: number;
  discountPct: number;
  features: Record<string, unknown>;
}

// Q41: placeholder prices, editable by SUPER_ADMIN; `placeholder: true` marks them as temporary.
export const PLAN_SEED: readonly PlanSeed[] = [
  {
    code: 'FREE',
    nameFa: 'رایگان',
    priceRialMonthly: 0n,
    monthlyCredits: 0,
    discountPct: 0,
    features: { placeholder: true },
  },
  {
    code: 'STARTER',
    nameFa: 'پایه',
    priceRialMonthly: 9_900_000n,
    monthlyCredits: 100,
    discountPct: 5,
    features: { placeholder: true },
  },
  {
    code: 'PRO',
    nameFa: 'حرفه‌ای',
    priceRialMonthly: 29_900_000n,
    monthlyCredits: 400,
    discountPct: 10,
    features: { placeholder: true },
  },
];

export const SETTING_SEED: Readonly<Record<string, unknown>> = {
  // docs/03 §7 and docs/08 §4 (credits per job type)
  'credits.costs': {
    STUDIO_DRESS: 7,
    STUDIO_MODEL_CREATE: 6,
    STUDIO_PRODUCT_SHOT: 4,
    CONSUMER_TRYON: 4,
    ENRICH_ATTRIBUTES: 0,
    PHOTOSHOOT_SHOT: 10,
    IDENTITY_PACK_CREATE: 20,
    // M2.5 (ADR 0024) [پیکربندی]
    STUDIO_GARMENT_EXTRACT: 5,
    STUDIO_RESTYLE: 6,
    STUDIO_RACK: 6,
  },
  'credits.cacheHitCost': 1,
  'credits.enrichMonthlyCap': 500,
  'credits.photoshootFreeRegenerations': 2,
  // docs/07
  'credits.unitNameFa': 'اعتبار',
  'credits.tryonPayer': 'SHOP',
  // Q124: SHOP_THEN_USER pays this many try-ons a day (Tehran) per shopper from the shop wallet.
  'credits.tryonShopDailyQuota': 3,
  // Q128: placeholder packages; prices in rial (rule 4), editable by SUPER_ADMIN.
  'credits.packages': [
    { id: 'p50', credits: 50, priceRial: '4900000', placeholder: true },
    { id: 'p200', credits: 200, priceRial: '17900000', placeholder: true },
    { id: 'p500', credits: 500, priceRial: '39900000', placeholder: true },
  ],
  'credits.confirmTypingAbove': 1000,
  'credits.lowBalanceAt': 20,
  // docs/04 §4
  'tryon.rateLimit': { perSessionPerDay: 10, perProductPerDay: 3 },
  'tryon.shopperPhotoRetentionDays': 30,
  // docs/01 §4 and docs/phases/phase-1-mvp.md M1.7
  'jobs.maxAttempts': 3,
  // M1.5 / Decision Q92: admin overrides of apps/ai-worker/config/{providers,routing}.yaml
  'ai.providers.overrides': {},
  'ai.routing.overrides': {},
  'studio.maxConcurrentJobsPerShop': 3,
  // M1.7 ب business rule [پیکربندی]: share of a rejected job given back on a borderline QC
  'studio.rejectRefundPercent': 50,
  // Decision Q64: plausible flat measurement range per key, in cm [پیکربندی]
  'catalog.measurementRanges': {
    length: { min: 20, max: 180 },
    chest_flat: { min: 20, max: 90 },
    shoulder: { min: 20, max: 70 },
    sleeve_length: { min: 5, max: 90 },
    hem_flat: { min: 20, max: 120 },
    waist_flat: { min: 15, max: 80 },
    hip_flat: { min: 20, max: 90 },
    inseam: { min: 10, max: 120 },
    leg_opening_flat: { min: 5, max: 50 },
    rise: { min: 10, max: 50 },
  },
  // docs/02 §4 and Decision Q66: product data health weights [پیکربندی]
  'catalog.healthWeights': {
    title: 10,
    description: 10,
    exactCategory: 10,
    twoImages: 15,
    imageColors: 5,
    mainAttributes: 15,
    measurements: 35,
  },
};

export interface AutoGrantRuleSeed {
  id: string;
  trigger: string;
  ownerType: 'SHOP' | 'USER';
  amount: number;
  expiresInDays: number | null;
  active: boolean;
}

// Q7 / docs/07 T4: welcome credit for a new shop.
export const AUTO_GRANT_RULE_SEED: readonly AutoGrantRuleSeed[] = [
  {
    id: 'auto-shop-created',
    trigger: 'SHOP_CREATED',
    ownerType: 'SHOP',
    amount: 30,
    expiresInDays: null,
    active: true,
  },
  // Q142: welcome credit for a new user; off until SUPER_ADMIN sets an amount and enables it.
  {
    id: 'auto-user-created',
    trigger: 'USER_CREATED',
    ownerType: 'USER',
    amount: 0,
    expiresInDays: null,
    active: false,
  },
];

export interface PersonaSeed {
  id: string;
  name: string;
  gender: 'FEMALE' | 'MALE';
  heightCm: number;
  /** Body shape (docs/phases/phase-1-mvp.md M1.7: personas differ in height and build). */
  bodyFa: string;
  /**
   * Codes of personaDescriptionSchema (@stylist/contracts). Library personas have no photo yet, so
   * the studio describes them to the model in words (M1.7 ب, Q211).
   */
  description: {
    gender: 'FEMALE' | 'MALE';
    ageBand: '18_25' | '26_35' | '36_45' | '46_60';
    heightCm: number;
    bodyShape: 'SLIM' | 'AVERAGE' | 'ATHLETIC' | 'CURVY' | 'PLUS';
    skinTone: 'LIGHT' | 'MEDIUM' | 'OLIVE' | 'TAN' | 'DARK';
    hair:
      'BANDANA' | 'COVERED' | 'LOOSE_SHAWL' | 'LONG_WAVY' | 'LONG_STRAIGHT' | 'SHOULDER' | 'SHORT';
  };
  /**
   * What the model wears in the library photo (English, for the one-time photo generation in
   * apps/ai-worker/scripts/generate_library_personas.py). Not used by studio jobs.
   */
  outfitEn: string;
}

const BODIES = ['لاغر', 'متوسط', 'پُر'] as const;
const SHAPES = ['SLIM', 'AVERAGE', 'PLUS'] as const;
const AGES = ['18_25', '26_35', '36_45'] as const;
const SKINS = ['MEDIUM', 'LIGHT', 'OLIVE'] as const;

function persona(gender: 'FEMALE' | 'MALE', heightCm: number, i: number): PersonaSeed {
  const letter = gender === 'FEMALE' ? 'f' : 'm';
  return {
    id: `public-persona-${letter}${i + 1}`,
    name: `مدل عمومی ${gender === 'FEMALE' ? 'زن' : 'مرد'} ${i + 1}`,
    gender,
    heightCm,
    bodyFa: BODIES[i % 3] ?? 'متوسط',
    description: {
      gender,
      ageBand: AGES[Math.floor(i / 2) % 3] ?? '26_35',
      heightCm,
      bodyShape: SHAPES[i % 3] ?? 'AVERAGE',
      skinTone: SKINS[(i + 1) % 3] ?? 'MEDIUM',
      // Images published in Iran: women's hair covered (Q211).
      hair: gender === 'FEMALE' ? 'COVERED' : 'SHORT',
    },
    outfitEn:
      gender === 'FEMALE'
        ? 'hair fully covered by a simple plain headscarf, plain neutral long-sleeve top and wide trousers, simple shoes'
        : 'plain neutral long-sleeve shirt, chinos, simple shoes',
  };
}

type Desc = PersonaSeed['description'];

/**
 * Sportswear and loungewear models (owner request 2026-12-08): with and without hijab, crop tops,
 * varied builds, skin tones and ages — the range of Iranian sports and knitwear brands.
 */
function sport(
  gender: 'FEMALE' | 'MALE',
  i: number,
  d: Omit<Desc, 'gender'>,
  styleFa: string,
  outfitEn: string,
): PersonaSeed {
  const letter = gender === 'FEMALE' ? 'f' : 'm';
  return {
    id: `public-persona-${letter}${i}`,
    name: `مدل عمومی ${gender === 'FEMALE' ? 'زن' : 'مرد'} ${i} (${styleFa})`,
    gender,
    heightCm: d.heightCm,
    bodyFa:
      d.bodyShape === 'SLIM'
        ? 'لاغر'
        : d.bodyShape === 'PLUS' || d.bodyShape === 'CURVY'
          ? 'پُر'
          : 'متوسط',
    description: { gender, ...d },
    outfitEn,
  };
}

// Public library personas (shopId = null). Photo: apps/web/public/personas/{id}.webp (2026-12-08).
export const PERSONA_SEED: readonly PersonaSeed[] = [
  ...[158, 163, 167, 170, 174, 178].map((h, i) => persona('FEMALE', h, i)),
  ...[168, 173, 177, 181, 185, 190].map((h, i) => persona('MALE', h, i)),
  sport(
    'FEMALE',
    7,
    { ageBand: '18_25', heightCm: 165, bodyShape: 'SLIM', skinTone: 'LIGHT', hair: 'LONG_WAVY' },
    'ورزشی، نیم‌تنه',
    'black sports crop top and high-waist black leggings, white running shoes',
  ),
  sport(
    'FEMALE',
    8,
    {
      ageBand: '26_35',
      heightCm: 170,
      bodyShape: 'ATHLETIC',
      skinTone: 'OLIVE',
      hair: 'LONG_STRAIGHT',
    },
    'ورزشی، نیم‌تنه',
    'sage green ribbed crop top with matching jogger pants, white sneakers',
  ),
  sport(
    'FEMALE',
    9,
    { ageBand: '26_35', heightCm: 162, bodyShape: 'CURVY', skinTone: 'MEDIUM', hair: 'SHOULDER' },
    'راحتی',
    'oversized dusty pink hoodie and matching sweatpants, white sneakers',
  ),
  sport(
    'FEMALE',
    10,
    { ageBand: '36_45', heightCm: 168, bodyShape: 'AVERAGE', skinTone: 'TAN', hair: 'SHORT' },
    'ورزشی',
    'navy half-zip sport top and straight navy track pants, grey trainers',
  ),
  sport(
    'FEMALE',
    11,
    {
      ageBand: '18_25',
      heightCm: 172,
      bodyShape: 'ATHLETIC',
      skinTone: 'DARK',
      hair: 'LONG_STRAIGHT',
    },
    'ورزشی، نیم‌تنه',
    'white tank crop top and grey cycling shorts, white trainers',
  ),
  sport(
    'FEMALE',
    12,
    { ageBand: '26_35', heightCm: 166, bodyShape: 'AVERAGE', skinTone: 'MEDIUM', hair: 'COVERED' },
    'ورزشی، با حجاب',
    'black sports hijab fully covering the hair, black zip-up track jacket and wide jogger pants, white trainers',
  ),
  sport(
    'MALE',
    7,
    { ageBand: '18_25', heightCm: 178, bodyShape: 'ATHLETIC', skinTone: 'LIGHT', hair: 'SHORT' },
    'ورزشی',
    'grey sleeveless training tank and black running shorts, running shoes',
  ),
  sport(
    'MALE',
    8,
    { ageBand: '26_35', heightCm: 182, bodyShape: 'AVERAGE', skinTone: 'OLIVE', hair: 'SHORT' },
    'راحتی',
    'charcoal hoodie and black jogger pants, white sneakers',
  ),
  sport(
    'MALE',
    9,
    { ageBand: '36_45', heightCm: 175, bodyShape: 'PLUS', skinTone: 'MEDIUM', hair: 'SHORT' },
    'ورزشی',
    'navy polo shirt and grey track pants, trainers',
  ),
  sport(
    'MALE',
    10,
    { ageBand: '26_35', heightCm: 186, bodyShape: 'ATHLETIC', skinTone: 'TAN', hair: 'SHORT' },
    'ورزشی',
    'fitted black compression t-shirt and olive training shorts, trainers',
  ),
  sport(
    'MALE',
    11,
    { ageBand: '18_25', heightCm: 172, bodyShape: 'SLIM', skinTone: 'DARK', hair: 'SHORT' },
    'راحتی',
    'cream crew-neck sweatshirt and khaki cargo joggers, sneakers',
  ),
  sport(
    'MALE',
    12,
    { ageBand: '46_60', heightCm: 176, bodyShape: 'AVERAGE', skinTone: 'LIGHT', hair: 'SHORT' },
    'ورزشی',
    'burgundy quarter-zip knit pullover and navy track pants, trainers',
  ),
  // Catalogue models (owner request 2026-12-20, ADR 0077/0078): relaxed poses and a warm
  // expression like the owner's reference catalogues; women in a bandana, a full headscarf, a
  // loose shawl or uncovered. Made with model_create@5 (EvalRun model-look-v4 and the set run).
  sport(
    'FEMALE',
    13,
    { ageBand: '18_25', heightCm: 168, bodyShape: 'SLIM', skinTone: 'MEDIUM', hair: 'BANDANA' },
    'کاتالوگی، بندانا',
    'fitted cream ribbed long-sleeve top, straight light-blue jeans, white sneakers',
  ),
  sport(
    'FEMALE',
    15,
    { ageBand: '26_35', heightCm: 167, bodyShape: 'AVERAGE', skinTone: 'OLIVE', hair: 'BANDANA' },
    'کاتالوگی، بندانا',
    'fitted cream ribbed long-sleeve top, straight light-blue jeans, white sneakers',
  ),
  sport(
    'FEMALE',
    16,
    { ageBand: '18_25', heightCm: 172, bodyShape: 'SLIM', skinTone: 'LIGHT', hair: 'BANDANA' },
    'کاتالوگی، بندانا',
    'fitted cream ribbed long-sleeve top, straight light-blue jeans, white sneakers',
  ),
  sport(
    'FEMALE',
    17,
    { ageBand: '26_35', heightCm: 168, bodyShape: 'AVERAGE', skinTone: 'MEDIUM', hair: 'COVERED' },
    'کاتالوگی، با حجاب',
    'fitted cream ribbed long-sleeve top, straight light-blue jeans, white sneakers',
  ),
  sport(
    'FEMALE',
    19,
    { ageBand: '46_60', heightCm: 162, bodyShape: 'AVERAGE', skinTone: 'LIGHT', hair: 'COVERED' },
    'کاتالوگی، با حجاب',
    'fitted cream ribbed long-sleeve top, straight light-blue jeans, white sneakers',
  ),
  sport(
    'FEMALE',
    20,
    {
      ageBand: '18_25',
      heightCm: 166,
      bodyShape: 'AVERAGE',
      skinTone: 'MEDIUM',
      hair: 'LOOSE_SHAWL',
    },
    'کاتالوگی، شال رها',
    'fitted cream ribbed long-sleeve top, straight light-blue jeans, white sneakers',
  ),
  sport(
    'FEMALE',
    21,
    { ageBand: '36_45', heightCm: 164, bodyShape: 'CURVY', skinTone: 'OLIVE', hair: 'LOOSE_SHAWL' },
    'کاتالوگی، شال رها',
    'fitted cream ribbed long-sleeve top, straight light-blue jeans, white sneakers',
  ),
  sport(
    'FEMALE',
    22,
    { ageBand: '18_25', heightCm: 171, bodyShape: 'SLIM', skinTone: 'LIGHT', hair: 'LONG_WAVY' },
    'کاتالوگی',
    'fitted cream ribbed long-sleeve top, straight light-blue jeans, white sneakers',
  ),
  sport(
    'FEMALE',
    23,
    { ageBand: '26_35', heightCm: 167, bodyShape: 'AVERAGE', skinTone: 'OLIVE', hair: 'SHOULDER' },
    'کاتالوگی',
    'fitted cream ribbed long-sleeve top, straight light-blue jeans, white sneakers',
  ),
  sport(
    'MALE',
    13,
    { ageBand: '26_35', heightCm: 182, bodyShape: 'AVERAGE', skinTone: 'OLIVE', hair: 'SHORT' },
    'کاتالوگی',
    'plain white t-shirt, straight navy chinos, white sneakers',
  ),
  sport(
    'MALE',
    14,
    { ageBand: '26_35', heightCm: 185, bodyShape: 'ATHLETIC', skinTone: 'MEDIUM', hair: 'SHORT' },
    'کاتالوگی',
    'plain white t-shirt, straight navy chinos, white sneakers',
  ),
  sport(
    'MALE',
    15,
    { ageBand: '36_45', heightCm: 178, bodyShape: 'AVERAGE', skinTone: 'LIGHT', hair: 'SHORT' },
    'کاتالوگی',
    'plain light-blue long-sleeve shirt, straight navy chinos, white sneakers',
  ),
  sport(
    'MALE',
    16,
    { ageBand: '26_35', heightCm: 181, bodyShape: 'SLIM', skinTone: 'TAN', hair: 'SHORT' },
    'کاتالوگی',
    'open camel overshirt jacket over a white t-shirt, navy chinos, white sneakers',
  ),
  sport(
    'MALE',
    18,
    { ageBand: '46_60', heightCm: 176, bodyShape: 'PLUS', skinTone: 'OLIVE', hair: 'SHORT' },
    'کاتالوگی',
    'plain white t-shirt, straight navy chinos, white sneakers',
  ),
];
