import { normalizeFa } from '@stylist/contracts';

/**
 * Rewrites a shopper's free text into the plain Persian the rule parser reads (owner, 1405/09/23:
 * «کاربر ممکنه با هر لحن و سبکی و زبانی، حتی فینگلیش، بنویسه»):
 * - Finglish: «shalvar mardoone sefid mikham» → «شلوار مردانه سفید میخوام»;
 * - English: «white men's pants under 2m» → «سفید مردانه شلوار زیر 2 میلیون»;
 * - spoken or misspelt Persian: «پیرهن»، «واسه»، «سوئیشرت»، «واسه شوهرم».
 * Deterministic, offline and free (CLAUDE.md rule 9: works when the international internet is
 * cut). Persian text the parser already reads comes out unchanged, so applying it twice is safe.
 * An unknown Latin word stays as it is (a brand or model name is still searched).
 */
export function canonicalText(raw: string): string {
  let s = ` ${normalizeFa(raw)} `
    // «men's», «women’s»: the possessive is part of the word.
    .replace(/[’'`]/g, '')
    .replace(/[-_/]/g, ' ')
    // «pants,» → «pants ,» (never between digits: «1,200,000» and «2.5» stay whole).
    .replace(/(\p{L})([,.!?;:،؟]+)/gu, '$1 $2 ')
    // «2m», «2.5 mil», «2 milion» after a number: millions.
    .replace(/(\d+(?:\.\d+)?)\s*(?:m|mil|mln|mill)(?=[\s,.!?]|$)/g, '$1 میلیون ')
    .replace(/(\d+(?:\.\d+)?)\s*(?:t|tmn|tman)(?=[\s,.!?]|$)/g, '$1 تومان ');
  // «I (already) have black shoes» → «black shoes دارم» (the parser reads «… دارم»).
  s = s.replace(
    /\b(?:i\s+)?(?:already\s+)?(?:have|got|own)\s+(?:a\s+|an\s+|some\s+)?([a-z][a-z\s]*?)(?=\s+(?:and|but|so)\b|[,.;!?]|\s*$)/g,
    ' $1 دارم ',
  );
  for (const [re, to] of LATIN_PHRASES) s = s.replace(re, ` ${to} `);
  const out = s
    .split(/\s+/)
    .filter(Boolean)
    .map((token, i, all) => {
      // «شلوار جین مام استایل» is a cut of jeans, not a request for an outfit.
      if (token === 'استایل' && all[i - 1] === 'مام') return token;
      return /^[a-z]+$/.test(token) ? latinWord(token) : (PERSIAN[token] ?? token);
    })
    .filter((token) => token !== '');
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

/** Letter sizes stay Latin: the parser reads «L»، «XL» and «3XL» itself. */
const SIZE = /^(?:xxs|xs|s|m|l|xl|xxl|xxxl|[2-5]xl)$/;

function latinWord(token: string): string {
  if (SIZE.test(token)) return token;
  const hit = LATIN[token] ?? LATIN[skeleton(token)];
  return hit ?? token;
}

/**
 * One key for the many spellings of a Finglish word: «mardoone»، «mardune» and «mardooneh» are all
 * «mardune»; «shalwar» is «shalvar»; «meshky» is «meshki».
 */
export function skeleton(word: string): string {
  return word
    .replace(/w/g, 'v')
    .replace(/q/g, 'gh')
    .replace(/ee|ea/g, 'i')
    .replace(/oo|ou|uu/g, 'u')
    .replace(/y$/, 'i')
    .replace(/(.)\1+/g, '$1')
    .replace(/([ae])h$/, '$1');
}

/** Multi-word phrases first, on the whole text. */
const LATIN_PHRASES: [RegExp, string][] = [
  [/\b(?:t|tee|ti)\s+(?:shirt|shirts|shert|sherts)\b/g, 'تیشرت'],
  [/\bkot\s+(?:o\s+|va\s+|and\s+)?shal[vw]ar\b/g, 'کت و شلوار'],
  [/\bshal[vw]ar\s+(?:lee|li|jin|jean|jeans)\b/g, 'شلوار جین'],
  [/\bup\s+to\b/g, 'تا'],
  [/\b(?:less|cheaper|lower)\s+than\b/g, 'زیر'],
  [/\b(?:more|higher|over)\s+than\b/g, 'بالای'],
  [/\bno\s+more\s+than\b/g, 'تا'],
  [/\bat\s+most\b/g, 'تا'],
];

function entries(to: string, ...words: string[]): [string, string][] {
  return words.flatMap((w) => [
    [w, to],
    [skeleton(w), to],
  ]);
}

/** Latin words (English and Finglish) → the Persian word the parser knows. '' drops the word. */
const LATIN: Record<string, string> = Object.fromEntries([
  // Garments.
  ...entries('شلوار', 'shalvar', 'shalwar', 'pants', 'pant', 'trousers', 'trouser', 'slacks'),
  ...entries('شلوار جین', 'jeans', 'jean', 'jin', 'denim'),
  ...entries('شلوارک', 'shortak', 'shorts'),
  ...entries('دامن', 'daman', 'damen', 'skirt', 'skirts'),
  ...entries('مانتو', 'manto', 'mantoo', 'manteau', 'roopoosh', 'rupush'),
  ...entries('تیشرت', 'tishert', 'tshirt', 'tshirts', 'teeshirt', 'tee', 'tees'),
  ...entries('هودی', 'hoodie', 'hoodies', 'hudi', 'hoody'),
  ...entries('جاگر', 'jogger', 'joggers', 'joger', 'jogers', 'jagger'),
  ...entries('کارگو', 'cargo', 'cargos', 'kargo'),
  ...entries('سویشرت', 'sweatshirt', 'sweatshirts', 'soishert', 'suishert', 'sueishert', 'sweater'),
  ...entries('بلوز', 'blouse', 'blouses', 'boluz', 'boloz', 'buluz'),
  ...entries('شومیز', 'shomiz', 'shumiz'),
  ...entries('پیراهن', 'pirhan', 'pirahan', 'pirhen', 'shirt', 'shirts'),
  ...entries('پیراهن زنانه یک تکه', 'dress', 'dresses', 'gown'),
  ...entries('کراپ', 'crop', 'krap', 'croptop'),
  ...entries('بافت', 'baft', 'knit', 'knitwear', 'cardigan'),
  ...entries('کت', 'kot', 'blazer', 'jacket', 'jackets'),
  ...entries('کاپشن', 'kapshan', 'kapshen', 'puffer', 'parka'),
  ...entries('پالتو', 'palto', 'coat', 'coats', 'overcoat'),
  ...entries('کت و شلوار', 'suit', 'suits'),
  ...entries('شال', 'shal', 'shawl', 'scarf', 'scarves'),
  ...entries('روسری', 'rusari', 'roosari', 'rosari', 'headscarf'),
  ...entries('کیف', 'kif', 'bag', 'bags', 'handbag', 'purse'),
  ...entries('کفش', 'kafsh', 'shoes', 'shoe', 'heels', 'loafers'),
  ...entries('کتونی', 'kotoni', 'katani', 'sneakers', 'sneaker', 'trainers'),
  ...entries('ست', 'set', 'outfit', 'outfits', 'look', 'combo'),
  ...entries('ست', 'style', 'estile', 'estail', 'estayl', 'estyle', 'estil', 'tip'),
  ...entries('لباس', 'lebas', 'lebaas', 'clothes', 'clothing', 'wear'),
  // Gender.
  ...entries(
    'مردانه',
    'mardane',
    'mardaneh',
    'mardune',
    'mardoone',
    'pesarane',
    'pesarune',
    'men',
    'mens',
    'man',
    'male',
    'boy',
    'boys',
    'guy',
    'guys',
    'gentleman',
    'gentlemen',
    'husband',
    'husbands',
    'brother',
    'brothers',
    'dad',
    'dads',
    'father',
    'boyfriend',
    'shohar',
    'shoharam',
    'dadasham',
    'babam',
    'agha',
    'aghaei',
    'aghayan',
    'aghayun',
  ),
  ...entries(
    'زنانه',
    'zanane',
    'zananeh',
    'zanune',
    'zanoone',
    'dokhtarane',
    'dokhtarune',
    'women',
    'womens',
    'woman',
    'female',
    'girl',
    'girls',
    'lady',
    'ladies',
    'wife',
    'wifes',
    'sister',
    'sisters',
    'mom',
    'moms',
    'mother',
    'mum',
    'girlfriend',
    'khaharam',
    'mamanam',
    'khanumam',
    'khanum',
    'khanom',
    'khanoom',
    'banovan',
  ),
  ...entries('یونیسکس', 'unisex'),
  // Occasions.
  ...entries('ختم', 'khatm', 'funeral', 'mourning', 'memorial', 'aza', 'azadari', 'khaksepari'),
  ...entries('محرم', 'moharram', 'muharram'),
  ...entries('خواستگاری', 'khastegari', 'khasegari', 'proposal'),
  ...entries('یلدا', 'yalda'),
  ...entries('عید', 'eid', 'eyd', 'nowruz', 'norooz', 'noruz', 'norouz'),
  ...entries('دورهمی', 'dorehami', 'gathering'),
  ...entries('قرار', 'date', 'gharar'),
  ...entries('کافه', 'cafe', 'kafe'),
  ...entries('کوه', 'kooh', 'kuh', 'hiking', 'mountain'),
  ...entries('ساحل', 'beach', 'sahel'),
  ...entries('فارغ التحصیلی', 'graduation'),
  ...entries('خونه', 'home', 'khune', 'khoone', 'loungewear'),
  ...entries('تابستانی', 'summer', 'tabestan', 'tabestani', 'tabestuni', 'tabestooni'),
  ...entries('زمستانی', 'winter', 'zemestan', 'zemestani', 'zemestuni', 'zemestooni'),
  ...entries('پاییزی', 'autumn', 'fall', 'paeez', 'paiiz', 'paeezi', 'paizi'),
  ...entries('بهاری', 'spring', 'bahar', 'bahari'),
  ...entries('کلاسیک', 'classic', 'kelasik', 'vintage'),
  ...entries('مینیمال', 'minimal', 'minimalist'),
  ...entries('خیابونی', 'street', 'streetwear', 'khiabuni', 'khiaboni'),
  ...entries(
    'مهمانی',
    'mehmuni',
    'mehmooni',
    'mehmani',
    'party',
    'parti',
    'jashn',
    'birthday',
    'tavalod',
  ),
  ...entries('عروسی', 'arusi', 'aroosi', 'arousi', 'wedding', 'aghd', 'namzadi'),
  ...entries('رسمی', 'rasmi', 'formal', 'majlesi', 'ceremony'),
  ...entries(
    'اداری',
    'edare',
    'edari',
    'office',
    'work',
    'jalase',
    'meeting',
    'interview',
    'mosahebe',
  ),
  ...entries('دانشگاه', 'daneshgah', 'uni', 'university', 'college', 'campus', 'kelas', 'madrese'),
  ...entries(
    'ورزش',
    'varzesh',
    'varzeshi',
    'sport',
    'sports',
    'gym',
    'bashgah',
    'running',
    'workout',
  ),
  ...entries('سفر', 'safar', 'travel', 'trip', 'vacation', 'mosaferat'),
  ...entries('روزمره', 'ruzmare', 'rozmare', 'casual', 'daily', 'everyday', 'esport', 'kazhual'),
  ...entries('پوشیده', 'pushide', 'pooshide', 'hijab', 'hejab', 'mohajabe', 'modest', 'covered'),
  // Colors.
  ...entries('مشکی', 'meshki', 'siah', 'siyah', 'black'),
  ...entries('سفید', 'sefid', 'white'),
  ...entries('طوسی', 'tusi', 'tosi', 'khakestari', 'gray', 'grey', 'charcoal'),
  ...entries('کرم', 'krem', 'kerem', 'cream', 'beige', 'bej', 'nokhodi'),
  ...entries('سرمه ای', 'sormei', 'sormeyi', 'sormeii', 'navy'),
  ...entries('قرمز', 'ghermez', 'red'),
  ...entries('زرشکی', 'zereshki', 'maroon', 'burgundy'),
  ...entries('آبی', 'abi', 'blue'),
  ...entries('سبز', 'sabz', 'green', 'olive'),
  ...entries('زرد', 'zard', 'yellow'),
  ...entries('صورتی', 'surati', 'soorati', 'pink'),
  ...entries('بنفش', 'banafsh', 'purple'),
  ...entries('قهوه ای', 'ghahvei', 'ghahveyi', 'ghahveii', 'brown'),
  ...entries('نارنجی', 'narenji', 'orange'),
  // Fit.
  ...entries('اورسایز', 'oversize', 'oversized', 'overseiz', 'ovresaiz'),
  ...entries('جذب', 'jazb', 'slim', 'tight', 'fitted', 'skinny'),
  ...entries('گشاد', 'gashad', 'loose', 'baggy', 'wide'),
  // Price and size words.
  ...entries('زیر', 'zir', 'zire', 'under', 'below', 'max', 'maximum'),
  ...entries('تا', 'ta', 'within'),
  ...entries('بین', 'bein', 'beyn', 'between'),
  ...entries('بالای', 'bala', 'balaye', 'above', 'over', 'min', 'minimum'),
  ...entries('و', 'va', 'and'),
  ...entries('نیم', 'nim', 'half'),
  ...entries(
    'میلیون',
    'milion',
    'million',
    'millions',
    'milyon',
    'melyon',
    'melyun',
    'meliun',
    'melion',
  ),
  ...entries('هزار', 'hezar', 'hezaar', 'thousand'),
  ...entries('تومان', 'toman', 'tomen', 'tooman', 'tomans', 'tomn', 'tmn'),
  ...entries('سایز', 'size', 'saiz', 'sayz', 'saize'),
  ...entries('فری', 'free', 'freesize'),
  ...entries('یک', 'yek', 'one'),
  ...entries('دو', 'two'),
  ...entries('سه', 'three'),
  ...entries('چهار', 'chahar', 'char', 'four'),
  ...entries('پنج', 'panj', 'five'),
  ...entries('شش', 'shesh', 'shish', 'six'),
  ...entries('هفت', 'haft', 'seven'),
  ...entries('هشت', 'hasht', 'eight'),
  ...entries('نه', 'noh', 'nine'),
  ...entries('ده', 'dah', 'ten'),
  ...entries('صد', 'sad', 'hundred'),
  ...entries('پانصد', 'pansad', 'punsad'),
  // «… دارم».
  ...entries('دارم', 'daram', 'dram'),
  // Words with no meaning for the parser.
  ...entries('برای', 'baraye', 'barayeh', 'bara', 'vase', 'vaseh', 'vasse', 'vaase', 'for'),
  ...entries('شیک', 'shik', 'chic', 'stylish', 'fancy', 'elegant'),
  ...entries('ارزان', 'arzun', 'arzan', 'cheap', 'budget'),
  ...entries('ارزانترین', 'arzuntarin', 'arzoontarin', 'arzantarin', 'cheapest'),
  ...entries('گرانترین', 'geruntarin', 'geroontarin', 'gerantarin'),
  ...entries('جدیدترین', 'jadidtarin', 'newest', 'latest'),
  ...entries(
    '',
    'guest',
    'of',
    'in',
    'i',
    'im',
    'me',
    'my',
    'a',
    'an',
    'the',
    'want',
    'wanna',
    'need',
    'looking',
    'please',
    'plz',
    'pls',
    'some',
    'something',
    'with',
    'to',
    'is',
    'mikham',
    'mikhastam',
    'mikhay',
    'mikhaim',
    'lazem',
    'darin',
    'ye',
    'yeh',
    'yechi',
    'chiz',
    'chizi',
    'ham',
    'hamin',
    'lotfan',
    'salam',
    'hi',
    'hello',
  ),
]);

/**
 * Spoken or misspelt Persian words → the form the parser reads. Only whole words; a word that
 * is already standard is not a key, so the rewrite is idempotent.
 */
const PERSIAN: Record<string, string> = {
  پیرهن: 'پیراهن',
  پیرن: 'پیراهن',
  واسه: 'برای',
  واسی: 'برای',
  برا: 'برای',
  سوئیشرت: 'سویشرت',
  سویشرتی: 'سویشرت',
  تیشرتی: 'تیشرت',
  مانتوی: 'مانتو',
  شلواری: 'شلوار',
  اسلش: 'شلوار',
  تیپ: 'ست',
  استایل: 'ست',
  کتانی: 'کتونی',
  کرمی: 'کرم',
  ذغالی: 'طوسی',
  ملیون: 'میلیون',
  // Who it is for.
  شوهرم: 'مردانه',
  بابام: 'مردانه',
  پدرم: 'مردانه',
  برادرم: 'مردانه',
  داداشم: 'مردانه',
  خانمم: 'زنانه',
  خانومم: 'زنانه',
  زنم: 'زنانه',
  مامانم: 'زنانه',
  مادرم: 'زنانه',
  خواهرم: 'زنانه',
  آبجیم: 'زنانه',
};
