import { type Gender, type SearchLookId, normalizeFa } from '@stylist/contracts';
import { canonicalText } from './canonical';
import { nearestWord } from './query-parser';

/**
 * What people wear for an occasion or in a style, for the public search (ADR 0087). Shoppers ask
 * «یه استایل واسه مراسم خاکسپاری آقا», but shops title a product «پیراهن آستین بلند مشکی»: the
 * words never meet. A look is the bridge: garments, colors and title words to leave out, all
 * [پیکربندی] and all rules (no AI, no cost, works offline). It never changes a product's data, and
 * the page says the choice is ours, not the shop's.
 */
export interface Piece {
  /** Also the name of the matched query (`matched_queries`). */
  id: string;
  gender: 'FEMALE' | 'MALE';
  /** Titles that start with one of these. */
  starts: readonly string[];
  /** Or products filed here (a shop may title a dress by its model name only). */
  categories?: readonly string[];
  /** The title must also have one of these. */
  any?: readonly string[];
  /** … and none of these. */
  not?: readonly string[];
  /** Not filed here (a knitted polo a shop calls «پیراهن» is a T-shirt). */
  notCategories?: readonly string[];
}

type PieceRule = Omit<Piece, 'id' | 'gender'>;

const LOUD = [
  'چاپ',
  'چاپی',
  'چاپدار',
  'گلدوزی',
  'طرحدار',
  'طرح دار',
  'طرح گل',
  'گلدار',
  'گل دار',
  'خالدار',
  'خال دار',
  'خال خالی',
  'رودوزی',
  'نرودوزی',
  'خامه دوزی',
  'گل دوزی',
  'ابروبادی',
  'ابر و بادی',
  'زاپدار',
  'زاپ',
  'زاپ دار',
  'دمپا ریش',
  'نایک',
  'مکرومه',
  'آبرنگی',
] as const;
const SHINY = ['پولکی', 'لمه', 'ساتن', 'تور', 'توری', 'گیپور', 'ارگانزا', 'دکلته'] as const;
const PATTERNED = [
  'راه راه',
  'چهارخونه',
  'چهارخانه',
  'چهار خانه',
  'خطدار',
  'طرح جناقی',
  'پلنگی',
] as const;
const BARE = [
  'کراپ',
  'تاپ',
  'شلوارک',
  'دکلته',
  'مینی',
  'بندی',
  'حلقه ای',
  'هالتر',
  'هالتری',
  'کات اوت',
  'نیم تنه',
  'رکابی',
  'شورت',
] as const;
const SPORTY = [
  'هودی',
  'سویشرت',
  'سوئیشرت',
  'سوئی شرت',
  'سوییت شرت',
  'اسلش',
  'دورس',
  'جاگر',
  'گرمکن',
  'کارگو',
  'لگ',
  'تیشرت',
  'تی شرت',
  'تیشرتی',
] as const;
const GROOM = ['دامادی', 'داماد', 'عروس'] as const;
/** Words of warm garments: no answer for summer. */
const WARM = [
  'پالتو',
  'کاپشن',
  'پافر',
  'اورکت',
  'بافت',
  'پشمی',
  'پلیور',
  'پولیور',
  'پولیورموهر',
  'هودی',
  'سویشرت',
  'سوئیشرت',
  'سوئی شرت',
  'سوییت شرت',
  'مخمل',
  'فوتر',
  'تدی',
  'یقه اسکی',
  'دورس',
  'چرم',
  'جیر',
  'پاییزه',
  'زمستانه',
  'موهر',
  'آستردار',
  'آستر دار',
  'ژاکت',
  'کاردیگان',
  'خز',
  'بارانی',
] as const;
/** Words of light garments: no answer for winter. */
const LIGHT = [
  ...BARE,
  'آستین کوتاه',
  'لینن',
  'خنک',
  'حصیری',
  'تابستانه',
  'تابستونه',
  'بدون آستین',
  'آستین سه ربع',
  'صندل',
  'حریر',
  'پولوشرت',
] as const;

/** Trousers fit for a formal place, named by their cloth or cut (many shops file joggers here). */
const DRESS_CLOTH = [
  'پارچه ای',
  'فاستونی',
  'کرپ',
  'رسمی',
  'پیلی',
  'پیلی دار',
  'دوپیلی',
  'دمپا',
  'راسته',
  'کلاسیک',
  'پاکتی',
  'کتان',
  'گاباردین',
  'واید',
  'پلازو',
  'پالازو',
] as const;
const JEANS = ['جین', 'لی'] as const;

const R = {
  suitM: {
    starts: ['کت و شلوار', 'ست کت و شلوار'],
    categories: ['set.full'],
    any: ['کت'],
    // A white suit is the groom's.
    not: ['سفید'],
  },
  groomSuit: {
    starts: ['کت و شلوار', 'ست کت و شلوار'],
    categories: ['set.full'],
    any: ['کت'],
  },
  suitF: {
    starts: ['کت و شلوار', 'ست کت و شلوار', 'کت و دامن', 'ست کت و دامن', 'کت شلوار', 'کت دامن'],
    categories: ['set.full'],
    any: ['کت'],
  },
  setF: { starts: ['ست'], categories: ['set.full'], not: ['کت و شلوار', 'کت و دامن'] },
  setM: { starts: ['ست'], categories: ['set.full'], any: ['ست'], not: ['کت و شلوار'] },
  shirtLong: {
    starts: ['پیراهن'],
    categories: ['top.shirt'],
    not: ['آستین کوتاه', 'جین', 'شکت', 'پشمی', 'دوجیب', 'دو جیب', 'چهارخونه', 'چهارخانه', 'حصیری'],
    notCategories: ['top.tshirt'],
  },
  shirt: { starts: ['پیراهن'], categories: ['top.shirt'], not: ['شکت'] },
  shirtLight: {
    starts: ['پیراهن'],
    any: ['آستین کوتاه', 'لینن', 'حصیری', 'نخی', 'کتان', 'خنک', 'تابستانه'],
  },
  dressTrousers: {
    starts: ['شلوار'],
    any: DRESS_CLOTH,
    not: [...JEANS, ...SPORTY, 'بارانی', 'بگ', 'بگی', 'نیم بگ', 'چرم', 'کج راه', 'کوتاه'],
  },
  trousers: {
    starts: ['شلوار'],
    categories: ['bottom.trousers'],
    not: [...JEANS, 'شلوارک', 'لگ', 'ست'],
  },
  softTrousers: {
    starts: ['شلوار', 'اسلش', 'جاگر', 'گرمکن', 'لگ', 'لگینگ'],
    not: [
      ...DRESS_CLOTH,
      ...JEANS,
      'پارچه',
      'پاگون',
      'پاگون دار',
      'چرم',
      'بارانی',
      'جیر',
      'مخمل',
      'لینن',
      'ساتن',
      'پلیسه',
      'بگ',
      'بگی',
      'نرو دوزی',
      'BAG',
      'رسمی',
      'لنین',
      'فوتر',
      'پشمی',
      'کبریتی',
      'شمعی',
      'کمربند',
    ],
  },
  jeans: { starts: ['شلوار جین', 'شلوار لی', 'شلوارجین', 'جین'] },
  streetTrousers: {
    starts: ['شلوار'],
    any: ['بگ', 'بگی', 'نیم بگ', 'کارگو', 'اسلش', 'واید', 'جاگر', 'BAG', 'شش جیب'],
    not: ['پارچه ای'],
  },
  blazer: {
    starts: ['کت', 'بلیزر', 'تک کت'],
    not: [
      'شمعی',
      'لوزی دوزی',
      'جکت',
      'کت و',
      'کت جین',
      'کت کراپ',
      'کراپ',
      'چرم',
      'جیر',
      'کلاهدار',
      'کت شلوار',
      'کت بافت',
      'سافاری',
    ],
  },
  overshirt: { starts: ['شکت', 'اورشرت', 'ژاکت پیراهنی', 'کت پیراهنی'] },
  bomber: {
    starts: ['بامبر', 'بامبرجکت', 'جکت', 'کت چرم', 'کت جین', 'کاپشن چرم', 'کاپشن خلبانی'],
    not: ['دامن'],
  },
  puffer: { starts: ['کاپشن', 'پافر', 'اورکت', 'پافر جکت'], not: ['کراپ'] },
  coat: {
    starts: ['پالتو', 'نیم پالتو', 'بارانی', 'ترنچ', 'ترنچ کت', 'ترنچکت', 'پانچو'],
    categories: ['outer.coat'],
  },
  rainwear: { starts: ['بارانی', 'بادگیر', 'ترنچ', 'ترنچ کت', 'ترنچکت', 'کاپشن', 'اورکت'] },
  manteau: { starts: ['مانتو', 'روپوش', 'عبا'], categories: ['outer.manteau'] },
  shomiz: { starts: ['شومیز'], not: ['شومیز کوتاه'] },
  blouse: { starts: ['شومیز', 'بلوز'], categories: ['top.blouse'], not: ['سویشرت'] },
  plainBlouse: { starts: ['شومیز', 'بلوز آستین بلند', 'بلوز یقه'] },
  tunic: { starts: ['تونیک', 'سارافون'] },
  dress: {
    starts: ['سارافون', 'ماکسی', 'پیراهن', 'لباس مجلسی', 'لباس شب', 'دکلته'],
    categories: ['one.dress'],
    not: ['جین', 'چهارخونه', 'شلوار'],
  },
  jumpsuit: { starts: ['سرهمی', 'اورال'], categories: ['one.jumpsuit'] },
  partyTop: {
    starts: ['تاپ', 'بلوز', 'بادی', 'کراپ', 'کت'],
    any: [...SHINY, 'حریر', 'مجلسی', 'مخمل', 'پاپیونی', 'آبشاری', 'یقه آبشاری', 'ژاکارد'],
  },
  top: { starts: ['تاپ', 'بادی', 'کراپ', 'نیم تنه'], categories: ['top.crop'], not: ['کت', 'وست'] },
  skirt: { starts: ['دامن'], categories: ['bottom.skirt'], not: ['کت', 'بامبر', 'ست'] },
  knit: {
    starts: ['پلیور', 'پولیور', 'بافت', 'ژاکت', 'کاردیگان'],
    not: ['تونیک', 'تاپ', 'وست', 'دامن'],
  },
  // «وست» is a padded body warmer in most shops; only used by the formal looks.
  vest: {
    starts: ['جلیقه', 'ژیله', 'وست رسمی', 'وست پارچه ای'],
    not: ['شمعی', 'جین', 'کلاهدار', 'کلاه دار', 'بافت', 'پافر'],
  },
  tshirt: { starts: ['تیشرت', 'تی شرت', 'تیشرت شلوارک'] },
  polo: { starts: ['پولوشرت', 'پولو شرت'] },
  hoodie: {
    starts: ['هودی', 'سویشرت', 'سوئیشرت', 'سوئی شرت', 'سوییت شرت', 'سوییشرت', 'دورس'],
  },
  shorts: { starts: ['شلوارک', 'شورتک'] },
  sportSet: { starts: ['ست', 'گرمکن'], any: ['ورزشی', 'اسپرت', 'دورس', 'هودی', 'تیشرت'] },
  dressShoes: { starts: ['کفش'], not: ['اسپرت', 'ورزشی', 'کتونی'] },
  sneakers: { starts: ['کتونی', 'کتانی', 'اسنیکر', 'کفش اسپرت', 'کفش ورزشی'] },
  shoes: { starts: ['کفش', 'کتونی', 'بوت', 'صندل', 'اسنیکر'], categories: ['acc.shoes'] },
  boots: { starts: ['بوت', 'نیم بوت'] },
  bag: { starts: ['کیف'], categories: ['acc.bag'] },
  scarf: { starts: ['شال', 'روسری', 'دستمال گردن', 'مقنعه'], not: ['خال دار'] },
  headscarf: { starts: ['شال', 'روسری', 'مقنعه'] },
  hat: { starts: ['کلاه', 'شالگردن', 'شال گردن', 'دستکش'] },
  belt: { starts: ['کمربند'] },
} satisfies Record<string, PieceRule>;
type PieceName = keyof typeof R;

export interface Look {
  /** Whole words, as the parser leaves them (spaces for ZWNJ, no punctuation). */
  words: readonly string[];
  female: readonly PieceName[];
  male: readonly PieceName[];
  /** Title words that never fit. */
  avoid?: readonly string[];
  /** Title words by which a shop itself marks such a product: these come first. */
  marks?: readonly string[];
  /** The value of the seller's «occasion» attribute that means the same. */
  attribute?: string;
  /** Only these colors, unless the shopper names one. */
  colors?: readonly string[];
  /** When nothing is left in `colors`: these, said to be the closest. Empty: any color. */
  colorsNext?: readonly string[];
  /** Only plain cloth, by the seller's «pattern» attribute. */
  plain?: true;
  /** Its `avoid` also holds beside another look («عروسی تابستانی», «دانشگاه، پوشیده»). */
  modifier?: true;
  /** Nothing in the catalog is made for it: the pieces are only the closest. */
  approximate?: true;
}

/**
 * In order: the first look with a word in the query wins («مهمونی خودمونی» before «مهمونی»,
 * «خاکسپاری» before «مراسم»).
 */
export const LOOKS: Record<SearchLookId, Look> = {
  GIFT: {
    words: ['هدیه', 'کادو', 'کادویی', 'سوغاتی', 'gift'],
    female: ['shomiz', 'knit', 'bag', 'scarf', 'skirt', 'blazer'],
    male: ['shirtLong', 'knit', 'belt', 'polo', 'dressShoes', 'blazer'],
    marks: ['هدیه', 'کادویی'],
    avoid: ['زاپدار', 'زاپ', ...GROOM],
  },
  MOURNING: {
    words: [
      'ختم',
      'مجلس ختم',
      'خاکسپاری',
      'خاک سپاری',
      'تدفین',
      'تشییع',
      'تشییع جنازه',
      'ترحیم',
      'عزا',
      'عزاداری',
      'عزادار',
      'سوگ',
      'سوگواری',
      'تعزیه',
      'فاتحه',
      'فاتحه خوانی',
      'چهلم',
      'شب هفت',
      'سالگرد فوت',
      'فوت',
      'سر خاک',
      'سر مزار',
      'مزار',
      'قبرستان',
      'بهشت زهرا',
      'محرم',
      'صفر',
      'عاشورا',
      'تاسوعا',
      'اربعین',
      'هیئت',
      'هیات',
      'روضه',
      'شهادت',
      'شب قدر',
      'شبهای قدر',
    ],
    female: [
      'manteau',
      'shomiz',
      'coat',
      'dressTrousers',
      'plainBlouse',
      'suitF',
      'headscarf',
      'blazer',
      'knit',
      'skirt',
      'dressShoes',
    ],
    male: ['shirtLong', 'dressTrousers', 'blazer', 'suitM', 'coat', 'knit', 'dressShoes'],
    colors: ['مشکی'],
    colorsNext: ['سرمه ای تیره', 'مدادی تیره', 'ذغالی تیره', 'ذغالی', 'طوسی تیره', 'سرمه ای'],
    plain: true,
    avoid: [
      ...LOUD,
      ...SHINY,
      ...PATTERNED,
      ...BARE,
      ...SPORTY,
      ...GROOM,
      'آستین کوتاه',
      'سفید',
      'قرمز',
      'کوتاه زنانه',
      'دو رنگ',
    ],
  },
  MATERNITY: {
    words: ['بارداری', 'باردار', 'حاملگی', 'حامله', 'maternity'],
    female: ['tunic', 'manteau', 'blouse', 'softTrousers', 'dress'],
    male: [],
    avoid: [
      'کراپ',
      'جذب',
      'تنگ',
      'کمربند',
      'کمربند دار',
      'کمردار',
      'کمرجذب',
      'اسلیم',
      'لگ',
      'جین',
      'پیراهن',
    ],
    marks: ['بارداری'],
    approximate: true,
  },
  GROOM: {
    words: ['داماد', 'دامادی', 'groom'],
    female: [],
    male: ['groomSuit'],
    marks: ['دامادی', 'داماد'],
  },
  YALDA: {
    words: ['کریسمس', 'christmas', 'یلدا', 'شب یلدا', 'شب چله', 'چله', 'yalda'],
    female: ['dress', 'shomiz', 'blouse', 'knit', 'skirt', 'partyTop', 'suitF', 'blazer', 'hoodie'],
    male: ['shirtLong', 'knit', 'blazer', 'hoodie', 'polo'],
    colors: ['قرمز', 'زرشکی', 'قرمز تیره', 'عنابی', 'اناری', 'جگری'],
    colorsNext: [],
    avoid: ['نایک', 'شلوارک', 'زاپدار', ...GROOM, 'آستین کوتاه'],
    marks: ['یلدا', 'یلدایی'],
  },
  VALENTINE: {
    words: ['ولنتاین', 'ولنتاینی', 'سپندارمذگان', 'valentine', 'valentines'],
    female: ['dress', 'shomiz', 'skirt', 'partyTop', 'knit', 'blouse', 'blazer'],
    male: ['shirtLong', 'knit', 'blazer', 'polo'],
    colors: ['قرمز', 'زرشکی', 'قرمز تیره', 'صورتی', 'سرخابی', 'گلبهی', 'عنابی'],
    colorsNext: [],
    avoid: ['نایک', 'شلوارک', 'زاپدار', ...GROOM],
  },
  ENGAGEMENT: {
    words: [
      'خواستگاری',
      'خاستگاری',
      'بله برون',
      'بله بران',
      'بعله برون',
      'عقد محضری',
      'محضری',
      'محضر',
      'معارفه',
      'آشنایی خانواده',
    ],
    female: [
      'suitF',
      'shomiz',
      'dress',
      'skirt',
      'manteau',
      'blazer',
      'dressTrousers',
      'dressShoes',
    ],
    male: ['suitM', 'shirtLong', 'blazer', 'dressTrousers', 'dressShoes'],
    avoid: [
      'شمعی',
      'لمه',
      ...LOUD,
      ...PATTERNED,
      ...BARE,
      ...SPORTY,
      ...GROOM,
      'جین',
      'آستین کوتاه',
      'پولکی',
      'چرم',
    ],
    marks: ['مجلسی'],
    attribute: 'FORMAL',
  },
  WEDDING: {
    words: [
      'عروسی',
      'مراسم عروسی',
      'عقد',
      'عقدکنان',
      'نامزدی',
      'حنابندون',
      'حنابندان',
      'حنا بندون',
      'پاتختی',
      'جهاز برون',
      'تالار',
      'ساقدوش',
      'سفره عقد',
      'سر سفره عقد',
      'ساقدوشی',
      'wedding',
      'bridesmaid',
    ],
    female: [
      'dress',
      'suitF',
      'partyTop',
      'skirt',
      'jumpsuit',
      'shomiz',
      'dressTrousers',
      'dressShoes',
      'bag',
    ],
    male: ['suitM', 'shirtLong', 'blazer', 'dressTrousers', 'vest', 'dressShoes'],
    // A guest: neither the groom's suit nor everyday clothes.
    avoid: [
      'شمعی',
      ...LOUD.filter((w) => !['گلدوزی', 'خامه دوزی', 'رودوزی', 'گل دوزی'].includes(w)),
      ...PATTERNED,
      ...SPORTY,
      ...GROOM,
      'جین',
      'شلوارک',
      'کتان',
      'آستین کوتاه',
      'پشمی',
      'بارانی',
    ],
    marks: ['مجلسی', 'مهمانی', 'مهمونی', 'لباس شب'],
    attribute: 'PARTY',
  },
  GATHERING: {
    words: [
      'مهمانی خودمانی',
      'مهمونی خودمونی',
      'مهمانی خودمونی',
      'مهمونی خودمانی',
      'دورهمی',
      'دور همی',
      'مهمونی دوستانه',
      'مهمانی دوستانه',
      'خونه مامان بزرگ',
      'مهمونی خانوادگی',
      'مهمانی خانوادگی',
      'مهمونی ساده',
      'عید دیدنی',
      'افطاری',
      'افطار',
    ],
    female: ['shomiz', 'skirt', 'dress', 'jeans', 'knit', 'dressTrousers', 'blouse', 'tunic'],
    male: ['shirt', 'jeans', 'polo', 'knit', 'dressTrousers', 'overshirt', 'blazer'],
    avoid: [...GROOM, 'زاپدار', 'زاپ', 'نایک', 'شلوارک', 'اسلش', 'دکلته'],
  },
  PARTY: {
    words: [
      'مجلسی',
      'مهمانی',
      'مهمونی',
      'مهمان',
      'مهمون',
      'پارتی',
      'جشن',
      'تولد',
      'سالگرد',
      'سالگرد ازدواج',
      'لباس شب',
      'شب نشینی',
      'party',
      'بیبی شاور',
      'تعیین جنسیت',
      'کنسرت',
      'آتلیه',
    ],
    female: [
      'dress',
      'partyTop',
      'skirt',
      'suitF',
      'jumpsuit',
      'shomiz',
      'dressTrousers',
      'dressShoes',
      'bag',
      'blazer',
    ],
    male: ['shirtLong', 'blazer', 'dressTrousers', 'suitM', 'vest', 'dressShoes'],
    avoid: [
      'کتان',
      'شمعی',
      ...LOUD.filter(
        (w) => !['گلدوزی', 'خامه دوزی', 'رودوزی', 'گل دوزی', 'خال خالی', 'گلدار'].includes(w),
      ),
      ...SPORTY,
      ...GROOM,
      'جین',
      'شلوارک',
      'چهارخونه',
      'چهارخانه',
      'آستین کوتاه',
      'پشمی',
      'بارانی',
    ],
    marks: ['مجلسی', 'مهمانی', 'مهمونی', 'لباس شب'],
    attribute: 'PARTY',
  },
  GRADUATION: {
    words: [
      'فارغ التحصیلی',
      'جشن فارغ التحصیلی',
      'دفاع',
      'دفاع پایان نامه',
      'پایان نامه',
      'graduation',
    ],
    female: [
      'suitF',
      'shomiz',
      'blazer',
      'dressTrousers',
      'manteau',
      'skirt',
      'dress',
      'dressShoes',
    ],
    male: ['suitM', 'shirtLong', 'blazer', 'dressTrousers', 'dressShoes', 'vest'],
    avoid: [...LOUD, ...BARE, ...SPORTY, ...GROOM, 'جین', 'آستین کوتاه', 'پولکی'],
    attribute: 'FORMAL',
  },
  OFFICE: {
    words: [
      'کار',
      'اداری',
      'اداره',
      'محل کار',
      'سر کار',
      'سرکار',
      'محیط کار',
      'شرکت',
      'کارمندی',
      'جلسه',
      'جلسه کاری',
      'جلسات',
      'قرار کاری',
      'مصاحبه',
      'مصاحبه کاری',
      'مصاحبه شغلی',
      'استخدام',
      'بانک',
      'دفتر',
      'همایش',
      'سمینار',
      'کنفرانس',
      'office',
      'business',
      'بیزینس',
      'مدیریتی',
      'معلم',
      'معلمی',
      'معلمها',
      'استاد',
      'تدریس',
      'خبرنگار',
      'خبرنگاری',
      'سخنرانی',
      'سخنران',
      'ارائه',
      'کارمند',
      'منشی',
      'وکیل',
      'وکالت',
      'مدیر',
    ],
    female: [
      'manteau',
      'shomiz',
      'dressTrousers',
      'blazer',
      'suitF',
      'coat',
      'skirt',
      'dressShoes',
      'bag',
      'headscarf',
    ],
    male: ['shirtLong', 'dressTrousers', 'blazer', 'suitM', 'knit', 'coat', 'dressShoes', 'belt'],
    avoid: [...LOUD, ...SHINY, ...BARE, ...SPORTY, ...GROOM, 'آستین کوتاه', 'پلنگی', 'چرم زیپ'],
    marks: ['اداری', 'رسمی'],
    attribute: 'OFFICE',
  },
  FORMAL: {
    words: ['رسمی', 'فرمال', 'نیمه رسمی', 'مراسم رسمی', 'formal'],
    female: [
      'suitF',
      'blazer',
      'shomiz',
      'dressTrousers',
      'manteau',
      'skirt',
      'coat',
      'vest',
      'dressShoes',
    ],
    male: ['suitM', 'shirtLong', 'blazer', 'dressTrousers', 'coat', 'vest', 'dressShoes', 'belt'],
    avoid: [...LOUD, ...BARE, ...SPORTY, ...GROOM, 'جین', 'آستین کوتاه', 'پولکی', 'لمه'],
    marks: ['رسمی'],
    attribute: 'FORMAL',
  },
  PILGRIMAGE: {
    words: [
      'زیارت',
      'زیارتی',
      'حرم',
      'مشهد',
      'کربلا',
      'مسجد',
      'نماز',
      'نماز جمعه',
      'مذهبی',
      'قم',
      'حج',
      'عمره',
      'مکه',
      'ماه رمضان',
      'رمضان',
      'رمضون',
      'ماه رمضون',
    ],
    female: ['manteau', 'coat', 'tunic', 'plainBlouse', 'headscarf', 'dressTrousers'],
    male: ['shirtLong', 'dressTrousers', 'knit', 'blazer'],
    avoid: [
      ...LOUD,
      ...SHINY,
      ...BARE,
      'هودی',
      'زاپدار',
      ...GROOM,
      'آستین کوتاه',
      'آستین سه ربع',
      'کوتاه',
    ],
    marks: ['نماز', 'پوشیده'],
    approximate: true,
  },
  MOUNTAIN: {
    words: [
      'اسکی',
      'کوه',
      'کوهنوردی',
      'کوهستان',
      'کوه پیمایی',
      'طبیعت گردی',
      'طبیعت',
      'کمپ',
      'کمپینگ',
      'جنگل',
      'پیست',
      'پیست اسکی',
      'برف',
      'برفی',
      'برف بازی',
      'توچال',
      'دیزین',
      'هایک',
      'hiking',
    ],
    female: ['puffer', 'hoodie', 'softTrousers', 'knit', 'boots', 'hat', 'sneakers'],
    male: ['puffer', 'hoodie', 'softTrousers', 'knit', 'boots', 'hat', 'sneakers'],
    avoid: [
      ...LIGHT,
      ...SHINY,
      'چرم',
      ...GROOM,
      'راه راه',
      'دامن',
      'بافت آستین کوتاه',
      'مخمل',
      'مخمل ژاکارد',
    ],
    marks: ['کوهنوردی'],
  },
  SPORT: {
    words: [
      'ورزش',
      'ورزشی',
      'باشگاه',
      'باشگاهی',
      'بدنسازی',
      'بدن سازی',
      'فیتنس',
      'یوگا',
      'پیلاتس',
      'ایروبیک',
      'دویدن',
      'پیاده روی',
      'پیادهروی',
      'تمرین',
      'فوتبال',
      'والیبال',
      'بسکتبال',
      'تنیس',
      'پادل',
      'دوچرخه سواری',
      'دوچرخه',
      'gym',
      'yoga',
      'fitness',
    ],
    female: ['softTrousers', 'tshirt', 'hoodie', 'sportSet', 'shorts', 'sneakers'],
    male: ['tshirt', 'softTrousers', 'shorts', 'hoodie', 'sportSet', 'sneakers'],
    avoid: [
      'بافت',
      ...SHINY,
      'یقه اسکی',
      'مجلسی',
      'پارچه ای',
      'لینن',
      'پیلی دار',
      'کتان',
      ...GROOM,
      'حریر',
      'کمربند دار',
      'راه راه',
      'کیمونو',
      'ژاکارد',
      'پلیسه',
      'پلیسه دار',
    ],
    // Many shops title a tailored trouser just «شلوار زنانه»: what is surely for sport comes first.
    marks: ['ورزشی', 'اسپرت', 'یوگا', 'اسلش', 'لگ', 'لگینگ', 'جاگر', 'گرمکن', 'دورس'],
    attribute: 'SPORT',
  },
  UNIVERSITY: {
    words: [
      'دانشگاه',
      'دانشگاهی',
      'دانشجویی',
      'دانشجو',
      'کلاس',
      'سر کلاس',
      'کتابخونه',
      'کتابخانه',
      'هنرستان',
      'دبیرستان',
      'مدرسه',
      'campus',
      'student',
    ],
    female: [
      'manteau',
      'jeans',
      'shomiz',
      'trousers',
      'hoodie',
      'knit',
      'blouse',
      'sneakers',
      'headscarf',
    ],
    male: [
      'shirt',
      'jeans',
      'tshirt',
      'trousers',
      'hoodie',
      'knit',
      'overshirt',
      'polo',
      'sneakers',
    ],
    avoid: [
      ...BARE,
      ...SHINY,
      ...GROOM,
      'زاپدار',
      'زاپ',
      'مجلسی',
      'دمپا ریش',
      'فاستونی',
      'خال خالی',
    ],
  },
  BEACH: {
    words: [
      'دریا',
      'ساحل',
      'ساحلی',
      'لب دریا',
      'لب ساحل',
      'کیش',
      'قشم',
      'آنتالیا',
      'دبی',
      'جزیره',
      'استخر',
      'beach',
    ],
    female: ['shorts', 'tshirt', 'top', 'dress', 'shirtLight', 'skirt'],
    male: ['shorts', 'tshirt', 'shirtLight', 'polo'],
    avoid: [...WARM, ...GROOM, 'پولکی', 'لمه', 'آستین بلند', 'پارچه ای', 'کرپ', 'رسمی'],
    marks: ['ساحلی'],
  },
  RAIN: {
    words: [
      'بارون',
      'باران',
      'بارونی',
      'روز بارونی',
      'هوای بارونی',
      'هوای بارانی',
      'rain',
      'rainy',
    ],
    female: ['rainwear', 'hoodie', 'knit', 'boots', 'jeans'],
    male: ['rainwear', 'hoodie', 'knit', 'boots', 'jeans'],
    avoid: [...LIGHT, ...SHINY, ...GROOM, 'مخمل', 'مخمل ژاکارد'],
    marks: ['بارانی', 'ضد آب', 'بادگیر'],
  },
  TRAVEL: {
    words: [
      'سفر',
      'مسافرت',
      'مسافرتی',
      'شمال',
      'تعطیلات',
      'جاده',
      'پیک نیک',
      'پیکنیک',
      'سیزده بدر',
      '13 بدر',
      'سیزدهبدر',
      'فرودگاه',
      'ویلا',
      'ترکیه',
      'استانبول',
      'خارج',
      'travel',
      'picnic',
    ],
    female: ['tshirt', 'trousers', 'jeans', 'hoodie', 'shirtLight', 'manteau', 'sneakers', 'knit'],
    male: ['tshirt', 'trousers', 'jeans', 'hoodie', 'shirt', 'overshirt', 'polo', 'sneakers'],
    avoid: [...SHINY, ...GROOM, 'فاستونی', 'مجلسی', 'کرپ', 'رسمی', 'پیلی دار', 'پارچه ای', 'دکلته'],
  },
  HOME: {
    words: [
      'خونه',
      'خانه',
      'تو خونه',
      'توی خونه',
      'خونگی',
      'خانگی',
      'راحتی',
      'راحتی خونه',
      'منزل',
      'توخونه ای',
      'home',
      'loungewear',
    ],
    female: ['softTrousers', 'tshirt', 'hoodie', 'shorts', 'setF'],
    male: ['softTrousers', 'tshirt', 'shorts', 'hoodie', 'setM'],
    avoid: [
      ...SHINY,
      ...JEANS,
      ...GROOM,
      'کت',
      'بارانی',
      'یقه اسکی',
      'یقه ایستاده',
      'کرپ',
      'پارچه ای',
      'فاستونی',
      'مانتو',
      'پلیسه',
      'پلیسه دار',
      'دامن',
      'رسمی',
      'چرم',
      'پیلی دار',
      'راسته',
      'کتان',
      'مجلسی',
    ],
    marks: ['راحتی', 'خانگی', 'خونگی', 'اسلش', 'جاگر', 'گرمکن', 'دورس'],
    attribute: 'HOME',
  },
  NOWRUZ: {
    words: ['عید', 'نوروز', 'عید نوروز', 'نوروزی', 'سال نو', 'سفره هفت سین', 'nowruz', 'norouz'],
    female: ['manteau', 'shomiz', 'dress', 'dressTrousers', 'skirt', 'blazer', 'suitF', 'bag'],
    male: ['shirt', 'dressTrousers', 'blazer', 'polo', 'knit', 'suitM', 'dressShoes'],
    avoid: [
      ...SPORTY,
      ...GROOM,
      'پشمی',
      'زاپدار',
      'پالتو',
      'کاپشن',
      'فوتر',
      'پاییزه',
      'چرم',
      'موهر',
      'شلوارک',
      'مخمل',
    ],
  },
  DATE: {
    words: [
      'قرار اول',
      'اولین قرار',
      'قرار عاشقانه',
      'سر قرار',
      'قرار',
      'دیت',
      'دیت اول',
      'عاشقانه',
      'کافه',
      'کافه گردی',
      'کافی شاپ',
      'رستوران',
      'سینما',
      'تئاتر',
      'عکاسی',
      'عکاسی فضای باز',
      'date',
      'cafe',
    ],
    female: ['shomiz', 'skirt', 'dress', 'jeans', 'knit', 'blazer', 'dressTrousers', 'bag'],
    male: ['shirt', 'jeans', 'blazer', 'knit', 'polo', 'dressTrousers', 'overshirt', 'dressShoes'],
    avoid: [...GROOM, 'نایک', 'زاپدار', 'شلوارک', 'اسلش', 'لگ', 'گیفت'],
  },
  STREET: {
    words: [
      'اسپرت',
      'اسپورت',
      'خیابونی',
      'خیابانی',
      'استریت',
      'استریت ویر',
      'لش',
      'لشی',
      'رپری',
      'هیپ هاپ',
      'اسکیتی',
      'نوجوانی',
      'street',
      'streetwear',
      'y2k',
      'کره ای',
      'گنگ',
    ],
    female: ['hoodie', 'streetTrousers', 'jeans', 'tshirt', 'bomber', 'sneakers'],
    male: ['hoodie', 'streetTrousers', 'jeans', 'tshirt', 'bomber', 'overshirt', 'sneakers'],
    avoid: [
      ...SHINY,
      ...GROOM,
      'مجلسی',
      'کرپ',
      'رسمی',
      'فاستونی',
      'پیلی',
      'پیلی دار',
      'یقه اسکی',
      'دامن',
    ],
    marks: ['اسپرت'],
    attribute: 'SPORT',
  },
  CLASSIC: {
    words: [
      'کلاسیک',
      'اولد مانی',
      'اولدمانی',
      'الد مانی',
      'جنتلمن',
      'لاکچری',
      'لوکس',
      'کوایت لاکچری',
      'وینتیج',
      'اشرافی',
      'classic',
      'old money',
      'وینتج',
      'دارک آکادمیا',
      'آکادمیا',
      'dark academia',
    ],
    female: [
      'blazer',
      'shomiz',
      'dressTrousers',
      'coat',
      'knit',
      'skirt',
      'suitF',
      'vest',
      'bag',
      'dressShoes',
    ],
    male: [
      'shirtLong',
      'dressTrousers',
      'knit',
      'blazer',
      'coat',
      'vest',
      'polo',
      'dressShoes',
      'belt',
    ],
    avoid: [...LOUD, ...BARE, ...SPORTY, ...GROOM, 'پولکی', 'لمه', 'جین', 'چرم زیپ دار'],
    marks: ['کلاسیک'],
    modifier: true,
  },
  MINIMAL: {
    words: [
      'مینیمال',
      'مینیمالیستی',
      'ساده',
      'بیسیک',
      'سنگین',
      'کلین گرل',
      'clean girl',
      'minimal',
      'basic',
    ],
    female: ['shomiz', 'dressTrousers', 'blazer', 'knit', 'manteau', 'jeans', 'skirt', 'coat'],
    male: ['shirtLong', 'dressTrousers', 'tshirt', 'knit', 'blazer', 'jeans', 'coat'],
    plain: true,
    avoid: [
      ...LOUD,
      ...SHINY,
      ...PATTERNED,
      ...GROOM,
      'نایک',
      'ژاکارد',
      'طرح',
      'پولکی',
      'خال',
      'رنگی',
    ],
    marks: ['ساده', 'بیسیک'],
    modifier: true,
  },
  MODEST: {
    words: ['پوشیده', 'محجبه', 'باحجاب', 'با حجاب', 'حجاب', 'چادری', 'hijab'],
    female: ['manteau', 'coat', 'tunic', 'plainBlouse', 'dressTrousers', 'headscarf', 'skirt'],
    male: ['shirtLong', 'dressTrousers', 'knit'],
    avoid: [...BARE, 'آستین کوتاه', 'آستین سه ربع', 'توری', 'تور', 'کوتاه', 'لگ', 'بدون آستین'],
    marks: ['پوشیده'],
    modifier: true,
  },
  SUMMER: {
    words: [
      'تابستان',
      'تابستانی',
      'تابستانه',
      'تابستون',
      'تابستونی',
      'تابستونه',
      'گرما',
      'هوای گرم',
      'خنک',
      'خنکی',
      'summer',
    ],
    female: ['tshirt', 'shirtLight', 'top', 'shomiz', 'skirt', 'shorts', 'dress'],
    male: ['tshirt', 'shirtLight', 'polo', 'shorts'],
    avoid: [...WARM, 'آستین بلند'],
    marks: ['تابستانه', 'تابستونه', 'خنک', 'لینن'],
    modifier: true,
  },
  WINTER: {
    words: [
      'زمستان',
      'زمستانی',
      'زمستانه',
      'زمستون',
      'زمستونی',
      'زمستونه',
      'سرما',
      'هوای سرد',
      'سرد',
      'گرم',
      'گرم و نرم',
      'winter',
      'warm',
    ],
    female: ['coat', 'puffer', 'knit', 'hoodie', 'boots', 'hat'],
    male: ['coat', 'puffer', 'knit', 'hoodie', 'boots', 'hat'],
    avoid: [...LIGHT, 'بارانی', 'ساتن', 'کراپ'],
    marks: ['زمستانه', 'گرم'],
    modifier: true,
  },
  AUTUMN: {
    words: ['پاییز', 'پاییزی', 'پاییزه', 'پائیز', 'پائیزی', 'autumn', 'fall'],
    female: ['coat', 'blazer', 'knit', 'bomber', 'hoodie', 'manteau', 'boots'],
    male: ['blazer', 'coat', 'knit', 'overshirt', 'bomber', 'hoodie', 'boots'],
    avoid: [...LIGHT, 'پافر'],
    marks: ['پاییزه'],
    modifier: true,
  },
  SPRING: {
    words: ['بهار', 'بهاره', 'بهاری', 'spring'],
    female: ['manteau', 'shomiz', 'blouse', 'jeans', 'dressTrousers', 'skirt', 'dress'],
    male: ['shirt', 'polo', 'tshirt', 'jeans', 'overshirt', 'dressTrousers'],
    avoid: [
      'پالتو',
      'کاپشن',
      'پافر',
      'پشمی',
      'موهر',
      'پاییزه',
      'زمستانه',
      'فوتر',
      'مخمل',
      'یقه اسکی',
      'شلوارک',
    ],
    marks: ['بهاره'],
    modifier: true,
  },
  CEREMONY: {
    words: ['مراسم', 'مجلس'],
    female: ['suitF', 'dress', 'shomiz', 'skirt', 'blazer', 'dressTrousers', 'dressShoes'],
    male: ['suitM', 'shirtLong', 'blazer', 'dressTrousers', 'dressShoes'],
    avoid: [...LOUD, ...SPORTY, ...GROOM, 'جین', 'شلوارک', 'آستین کوتاه'],
    marks: ['مجلسی'],
    attribute: 'CEREMONY',
  },
  EVERYDAY: {
    words: ['روزمره', 'کژوال', 'روزانه', 'بیرون', 'گردش', 'خرید رفتن', 'casual', 'everyday'],
    female: [
      'shomiz',
      'jeans',
      'trousers',
      'knit',
      'blazer',
      'tshirt',
      'skirt',
      'manteau',
      'hoodie',
      'dress',
    ],
    male: ['shirt', 'jeans', 'trousers', 'tshirt', 'knit', 'blazer', 'overshirt', 'hoodie', 'polo'],
    avoid: [...GROOM, 'مجلسی', 'پولکی', 'دکلته'],
    attribute: 'CASUAL',
  },
  // «با شلوار کرم چی بپوشم»: never read from a word (`pairOf`).
  PAIR: {
    words: [],
    female: [
      'shomiz',
      'knit',
      'jeans',
      'trousers',
      'blazer',
      'tshirt',
      'skirt',
      'manteau',
      'sneakers',
    ],
    male: [
      'shirt',
      'knit',
      'jeans',
      'trousers',
      'blazer',
      'tshirt',
      'overshirt',
      'polo',
      'sneakers',
    ],
    avoid: [...GROOM, 'مجلسی', 'پولکی', 'دکلته'],
  },
};

/** Worn in the same place: with trousers on, nobody asks for a second pair. */
const BOTTOMS: readonly PieceName[] = [
  'dressTrousers',
  'trousers',
  'softTrousers',
  'jeans',
  'streetTrousers',
  'skirt',
  'shorts',
];
const TOPS: readonly PieceName[] = [
  'shirtLong',
  'shirt',
  'shirtLight',
  'shomiz',
  'blouse',
  'plainBlouse',
  'tunic',
  'partyTop',
  'top',
  'tshirt',
  'polo',
  'hoodie',
];
const OUTER: readonly PieceName[] = [
  'blazer',
  'overshirt',
  'bomber',
  'puffer',
  'coat',
  'rainwear',
  'manteau',
];
const WHOLE: readonly PieceName[] = [
  'suitM',
  'groomSuit',
  'suitF',
  'setF',
  'setM',
  'sportSet',
  'dress',
  'jumpsuit',
];
const SHOES: readonly PieceName[] = ['shoes', 'dressShoes', 'sneakers', 'boots'];
/** By the first part of the category of the garment they already have. */
const SAME_PLACE: Record<string, readonly PieceName[]> = {
  bottom: [...BOTTOMS, ...WHOLE],
  top: [...TOPS, ...WHOLE],
  outer: [...OUTER, ...WHOLE],
  one: [...BOTTOMS, ...TOPS, ...WHOLE],
  set: [...BOTTOMS, ...OUTER, ...WHOLE],
  shoes: SHOES,
};
/** Garments the taxonomy has no category for, by their first word. */
const PLACE_BY_WORD: Record<string, string> = {
  کت: 'outer',
  بلیزر: 'outer',
  پیراهن: 'top',
  پلیور: 'top',
  پولوشرت: 'top',
  کفش: 'shoes',
  کتونی: 'shoes',
};
export function placeOf(garment: string, category: string | null): string | null {
  const byWord = PLACE_BY_WORD[normalizeFa(garment).split(' ')[0] ?? ''];
  if (category === null || category.startsWith('acc')) return byWord ?? null;
  const place = category.split('.')[0] ?? '';
  return place in SAME_PLACE ? place : null;
}

/** Garments of no outfit: never an answer to «لباس» or «استایل» in general. */
export const NOT_CLOTHES = ['گیفت کارت', 'کارت هدیه', 'عینک', 'تل مو', 'جاسوییچی'] as const;

/** «استایل», «تیپ», «لباس»: the shopper asks how to dress, not for a product by name. */
const STYLE_WORDS = [
  'style',
  'estail',
  'estile',
  'estyle',
  'estayl',
  'tip',
  'استایل',
  'استایلی',
  'استایلم',
  'تیپ',
  'تیپی',
  'اوتفیت',
  'اوت فیت',
  'outfit',
  'outfits',
  'look',
  'ست لباس',
];
const CLOTHES_WORDS = [
  'lebas',
  'clothes',
  'wear',
  'لباس',
  'لباسی',
  'لباسم',
  'لباسهای',
  'لباسها',
  'پوشاک',
  'پوشش',
  'بپوشم',
  'بپوشه',
  'بپوشیم',
  'بپوشن',
  'پوشید',
  'پوشیدن',
];
/** People in the plain form («دخترونه» and «آقا» are read by the parser itself). */
const PEOPLE: Record<string, Gender> = {
  مرد: 'MALE',
  مردا: 'MALE',
  مردها: 'MALE',
  مردان: 'MALE',
  مردای: 'MALE',
  پسر: 'MALE',
  پسرم: 'MALE',
  پسرا: 'MALE',
  پسرها: 'MALE',
  اقایون: 'MALE',
  آقایون: 'MALE',
  آقای: 'MALE',
  آقام: 'MALE',
  باباها: 'MALE',
  پدر: 'MALE',
  بابا: 'MALE',
  برادر: 'MALE',
  داداش: 'MALE',
  شوهر: 'MALE',
  پدربزرگ: 'MALE',
  زن: 'FEMALE',
  زنها: 'FEMALE',
  زنان: 'FEMALE',
  خانما: 'FEMALE',
  خانوما: 'FEMALE',
  خانمی: 'FEMALE',
  دختر: 'FEMALE',
  دخترم: 'FEMALE',
  دخترا: 'FEMALE',
  دخترها: 'FEMALE',
  مادر: 'FEMALE',
  مامان: 'FEMALE',
  خواهر: 'FEMALE',
  عروسمون: 'FEMALE',
  مادربزرگ: 'FEMALE',
  خاله: 'FEMALE',
  عمه: 'FEMALE',
  عمو: 'MALE',
  دایی: 'MALE',
};
/** Close to an occasion, but another thing («لباس عروس» is a gown nobody here sells). */
const NOT_A_SLIP = new Set(['عروس', 'عروسک', 'مانتو', 'شلوار', 'سفید', 'بافت']);
/** Said of the clothes themselves, with no occasion («استایل شیک زنانه»). */
const SMART_WORDS = ['شیک', 'باکلاس', 'با کلاس', 'مرتب'];

/**
 * «عروسی برادرم»، «تولد مامانم»، «ختم پدربزرگم»: whose day it is, not who gets dressed. Left out
 * before the gender is read; «برای شوهرم» with no such word before it still says who it is for.
 */
const HOST =
  /(عروسی|عقد|نامزدی|تولد|جشن|ختم|خاکسپاری|چهلم|سالگرد|ترحیم|تشییع|حنابندون|خواستگاری|بله برون|فارغ التحصیلی|خونه|خانه) (?:(?:پسر|دختر|زن|شوهر|دوست) ?)?(?:برادر|داداش|خواهر|آبجی|ابجی|مامان|مادر|بابا|پدر|پدربزرگ|مادربزرگ|مامان بزرگ|بابابزرگ|بابا بزرگ|دوست|رفیق|عمو|عمه|خاله|دایی|همکار|پسر|دختر|شوهر|خانم|خانوم|فامیل)(?:م|ام|مون|یم)(?=\s|[،,.؟?!]|$)/g;
/** Phrases that mean something else than their words do one by one. */
const PHRASES: readonly (readonly [RegExp, string])[] = [
  // A board of directors is an office, not a religious gathering.
  [/(?<=^|\s)(?:هیئت|هیات) (?:مدیره|علمی|امنا|داوران?)(?=\s|$)/g, 'جلسه'],
  // The bride's mother and the groom's brother are guests.
  [
    /(?<=^|\s)(مادر|پدر|خواهر|برادر|مامان|بابا|داداش|آبجی|خاله|عمه|عمو|دایی|دوست|رفیق) ?(?:عروس|داماد)(?=\s|$)/g,
    '$1 عروسی',
  ],
  // «لباس شب» is an evening dress, «شب عید» is a day of the year.
  [/(?<=^|\s)شب (?=عید(?:\s|$))/g, ''],
];
export const withoutHost = (raw: string): string =>
  PHRASES.reduce(
    (t, [re, to]) => t.replace(re, to),
    normalizeFa(raw).replace(/\u200c/g, ' '),
  ).replace(HOST, '$1 ');

/**
 * «با شلوار کرم چی بپوشم»، «ست کردن شلوار جین»: they have the garment and ask what goes with it.
 * Returns that garment as written and the rest of the request.
 */
const PAIR = [
  /(?<=^|\s)(?:با|رو|روی|زیر) (.+?) (?:چی|چه|چیا)(?=\s)(?=.*(?:بپوش|ست کن|ست می|میاد|می اد|میخوره|می خوره))/,
  /(?<=^|\s)(?:چی|چه رنگی|چه لباسی) (?:به|با) (.+?) (?:میاد|می اد|میخوره|می خوره|بپوش|ست کن|ست می)/,
  /(?<=^|\s)(?:ست کردن|ست کنم با|چی ست کنم با|مناسب ست با|برای ست با) (.+)$/,
] as const;
export function pairOf(raw: string): { garment: string; rest: string } | null {
  const text = withoutHost(raw)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const re of PAIR) {
    const m = re.exec(text);
    const garment = m?.[1]?.replace(/^(?:یه|یک|این|با) /, '').trim();
    if (m && garment) {
      const rest = text
        .replace(garment, ' ')
        .replace(/(?<=^|\s)(?:با|ست|کردن|کنم|کنیم|می|میاد|میخوره|خوره|اد)(?=\s|$)/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return { garment, rest: `استایل ${rest}`.trim() };
    }
  }
  return null;
}

/** Words of a spoken request that say nothing about the garment. */
const SMALL_TALK = new Set(
  'یک یه ی این اون چی چه چیز چیزی چند چطور چجوری کدوم کدام خوب بهتر بهترین مناسب خوشگل قشنگ زیبا شیک باکلاس خاص جذاب ترند جدید مد روز تو توی در داخل سر من ما برم بریم برای واسه میخوام میخام میخواهم خواستم میخواستم دارم داریم داره هست هستم است باشه باشم بشه کنم کنه کن بده بدید بگید بگو لطفا سلام پیشنهاد پیشنهادی معرفی لازم نیاز دنبال دنبالشم میگردم می خوام خوام گردم با و یا هم که رو را از به تا خیلی کمی یکم خودم خودمون دوستم دوستام دوست رفیقم رفیق فامیل فامیلی شب روز عصر صبح ظهر امشب فردا هفته آینده مجلس مراسم جشن اول اولین دوم موقع وقت زمان فصل هوای هوا سال ساله سالگی حدود پوش مدل رنگ سایز قیمت خفن سر تا پا شاد رنگی افراد نفره دونفره لاغر قد اندام مرتب ساده شیک night ladies کامل کل استایل تیپ لباس دانلود عکس فروش فروشگاه اینترنتی ایرانی ارزان ارزون اون همه های ها ای تر ترین رفتن رفتنی اومدن میره میرم بیرون پیدا کردن بپوشم بپوشه بپوشیم پوشیدن دخترونه پسرونه زنونه مردونه زنانه مردانه آقا اقا خانم خانوم پدرم بابام مادرم مامانم دعوتم دعوتیم دعوت مهمانم for and the of in on at my what wear'.split(
    ' ',
  ),
);

const SUFFIX = '(?:م|ت|ش|ی|ای|ها|های|هام|مون|تون|شون|مان)?';
const cache = new Map<string, RegExp>();
function wordRe(word: string): RegExp {
  let re = cache.get(word);
  if (!re) {
    // Short words only as they are («دو» is not «دوش»), longer ones with a spoken ending too.
    const end = word.length >= 4 && /[آ-ی]$/.test(word) ? SUFFIX : '';
    re = new RegExp(`(?<= )${normalizeFa(word)}${end}(?= )`, 'g');
    cache.set(word, re);
  }
  return re;
}
const has = (text: string, word: string) => {
  const re = wordRe(word);
  re.lastIndex = 0;
  return re.test(text);
};

export interface StyleRequest {
  look: SearchLookId | null;
  /** The shopper's own word for it («خاکسپاری»). */
  word: string | null;
  /** Other looks whose `avoid` also holds. */
  modifiers: SearchLookId[];
  gender: Gender | null;
  /** «استایل …»: anything wearable is an answer. */
  style: boolean;
  /** «لباس …». */
  clothes: boolean;
  /** Large sizes («سایز بزرگ», «تپل»). */
  plus: boolean;
  /** An occasion with a slip («خاکسباری»), read as the word it is close to. */
  corrected: { from: string; to: string } | null;
  /** What is left and may name a product («کتان», «گلدار»). */
  rest: string;
}

const PLUS_WORDS = [
  'سایز بزرگ',
  'سایزبزرگ',
  'بیگ سایز',
  'تپل',
  'تپلی',
  'چاق',
  'درشت',
  'درشت اندام',
  'سایز بالا',
  'plus size',
];
export const PLUS_SIZES = [
  '2xl',
  '3xl',
  '4xl',
  '5xl',
  'xxl',
  'xxxl',
  'xxxxl',
  '46',
  '48',
  '50',
  '52',
  '54',
  '56',
  '58',
  '60',
] as const;

/**
 * Reads an occasion or a style from the words the parser left (`text`: spaces only, no prices,
 * colors or sizes) and the raw query (the parser's own rewriting turns «استایل» into «ست»).
 */
export function readStyle(raw: string, text: string): StyleRequest {
  const plainRaw = ` ${normalizeFa(raw)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/مام استایل/g, 'مام')
    .replace(/\s+/g, ' ')
    .trim()} `;
  // «یقه اسکی» is a collar, «اسکی» is a sport.
  let left = ` ${text} `
    .replace(/ یقه اسکی(?= )/g, ' یقه_اسکی')
    .replace(/ (?:دو|2) نفره(?= )/g, '');
  const style = STYLE_WORDS.some((w) => has(plainRaw, w));
  const clothes = CLOTHES_WORDS.some((w) => has(plainRaw, w));
  // «ست» in the text may only be our own rewriting of «استایل».
  if (style && !/ ست /.test(plainRaw)) left = left.replace(/ ست(?= )/g, ' ');

  const plus = PLUS_WORDS.some((w) => has(left, w) || has(plainRaw, w));
  if (plus) for (const w of [...PLUS_WORDS, 'بزرگ']) left = left.replace(wordRe(w), '');

  // One slip in the occasion itself, only when the text plainly asks how to dress.
  let corrected: StyleRequest['corrected'] = null;
  const words = [...new Set(Object.values(LOOKS as Record<string, Look>).flatMap((l) => l.words))];
  if ((style || clothes) && !words.some((w) => has(left, w))) {
    const single = words.filter((w) => !w.includes(' '));
    for (const from of left.trim().split(' ')) {
      const to =
        SMALL_TALK.has(from) || NOT_A_SLIP.has(from) || PEOPLE[from]
          ? null
          : nearestWord(from, single);
      if (to === null) continue;
      corrected = { from, to };
      left = left.replace(` ${from} `, ` ${to} `);
      break;
    }
  }

  let look: SearchLookId | null = null;
  let word: string | null = null;
  const modifiers: SearchLookId[] = [];
  for (const [id, l] of Object.entries(LOOKS) as [SearchLookId, Look][]) {
    const found = [...l.words].sort((a, b) => b.length - a.length).find((w) => has(left, w));
    if (found === undefined) continue;
    if (look === null) {
      look = id;
      word = found;
    } else if (l.modifier) modifiers.push(id);
  }
  // The words of every look are understood now: they name no product.
  for (const l of Object.values<Look>(LOOKS)) {
    for (const w of [...l.words].sort((a, b) => b.length - a.length)) {
      if (has(left, w)) left = left.replace(wordRe(w), '').replace(/ {2,}/g, ' ');
    }
  }
  // «استایل شیک زنانه»: smart clothes, not just any.
  const smart = SMART_WORDS.find((w) => has(plainRaw, w));
  if (look === null && smart !== undefined && (style || clothes)) {
    look = 'CLASSIC';
    word = smart;
  }
  let gender: Gender | null = null;
  for (const t of left.split(' ')) gender ??= PEOPLE[t] ?? null;
  // Some looks are for one of the two only («بارداری»، «داماد»، «محجبه»).
  if (gender === null && look !== null) {
    if (LOOKS[look].male.length === 0) gender = 'FEMALE';
    else if (LOOKS[look].female.length === 0) gender = 'MALE';
    else if (['محجبه', 'باحجاب', 'با حجاب', 'چادری'].some((w) => has(plainRaw, w))) {
      gender = 'FEMALE';
    }
  }
  const rest = left
    .replace(/_/g, ' ')
    .split(' ')
    .filter(
      (t) =>
        t !== '' &&
        !SMALL_TALK.has(t) &&
        PEOPLE[t] === undefined &&
        !CLOTHES_WORDS.includes(t) &&
        !STYLE_WORDS.includes(t) &&
        !/^\d{1,2}$/.test(t),
    )
    .join(' ');
  return { look, word, modifiers, gender, style, clothes, plus, corrected, rest };
}

/**
 * The garments of a look, women's and men's in turn when the shopper named neither. `place`: where
 * the garment they already have is worn (`placeOf`).
 */
export function piecesOf(
  look: SearchLookId,
  gender: Gender | null,
  place: string | null = null,
): Piece[] {
  const l = LOOKS[look];
  const worn = place === null ? [] : (SAME_PLACE[place] ?? []);
  const of = (g: 'FEMALE' | 'MALE') =>
    (g === 'FEMALE' ? l.female : l.male)
      .filter((name) => !worn.includes(name))
      .map((name): Piece => ({ id: `${g}:${name}`, gender: g, ...(R[name] as PieceRule) }));
  if (gender === 'FEMALE') return of('FEMALE');
  if (gender === 'MALE') return of('MALE');
  const [f, m] = [of('FEMALE'), of('MALE')];
  return Array.from({ length: Math.max(f.length, m.length) }).flatMap((_, i) =>
    [f[i], m[i]].filter((p): p is Piece => p !== undefined),
  );
}

/**
 * The garments of a look that are the one the shopper named: «شلوار اداری» is a dress trouser, not
 * any trouser. Empty when the look has none of it.
 */
export function namedPieces(
  pieces: readonly Piece[],
  word: string | null,
  category: string | null,
): Piece[] {
  return pieces.filter(
    (p) =>
      (word !== null && p.starts.includes(word)) ||
      (category !== null && p.categories?.includes(category) === true),
  );
}
/** The same for a garment the taxonomy does not know («کت اداری»): titles that start with it. */
export const onlyNamed = (pieces: readonly Piece[], word: string): Piece[] =>
  namedPieces(pieces, word, null).map((p) => ({ ...p, categories: undefined, starts: [word] }));

/** Title words that rule a product out, for the look and its modifiers. */
export function avoidOf(
  s: Pick<StyleRequest, 'look' | 'modifiers' | 'rest'>,
  raw: string,
): string[] {
  const all = [s.look, ...s.modifiers].flatMap((id) => (id ? (LOOKS[id].avoid ?? []) : []));
  // A word the shopper wrote is wanted («شلوار جین برای مهمونی», «هودی برای دانشگاه»).
  const asked = ` ${normalizeFa(`${raw} ${canonicalText(raw)}`).replace(/\u200c/g, ' ')} `;
  return [...new Set(all.map((w) => normalizeFa(w)))].filter((w) => !has(asked, w));
}

/**
 * One outfit's worth of garments after another: the best shirt, the best trousers, the best
 * jacket, then the second of each; so the first row already dresses the person. `tier` first (a
 * product the shop itself marked, then a surely right color, then the rest).
 */
export function inTurn<T>(
  items: readonly T[],
  pieceOf: (item: T) => string,
  order: readonly string[],
  tierOf: (item: T) => number,
  /** Tiers listed garment by garment instead (every dress, then every skirt …). */
  grouped: readonly number[] = [],
): T[] {
  const out: T[] = [];
  const tiers = new Map<number, T[]>();
  for (const it of items) {
    const t = tierOf(it);
    tiers.set(t, [...(tiers.get(t) ?? []), it]);
  }
  for (const t of [...tiers.keys()].sort((a, b) => a - b)) {
    const piles = new Map<string, T[]>(order.map((id) => [id, []]));
    for (const it of tiers.get(t) ?? []) {
      const id = pieceOf(it);
      piles.set(id, [...(piles.get(id) ?? []), it]);
    }
    const lists = [...piles.values()].filter((p) => p.length > 0);
    if (grouped.includes(t)) {
      out.push(...lists.flat());
      continue;
    }
    for (let i = 0; lists.some((l) => i < l.length); i++) {
      for (const l of lists) {
        const it = l[i];
        if (it !== undefined) out.push(it);
      }
    }
  }
  return out;
}
