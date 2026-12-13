import { type Gender, normalizeFa } from '@stylist/contracts';
import { canonicalText } from './canonical';

/**
 * Rule-based query understanding (M2.1 task 3): price («زیر یک میلیون»، «تا ۵۰۰ تومن»، «بین ۳۰۰ و
 * ۵۰۰ هزار»)، gender, color, category, fit and size. What is understood leaves the free text; the
 * rest is matched with BM25. No LLM (open question in PROGRESS: off by default).
 */
export interface ParsedSearch {
  text: string;
  category: string | null;
  gender: Gender | null;
  color: string | null;
  size: string | null;
  fit: 'SLIM' | 'REGULAR' | 'RELAXED' | 'OVERSIZED' | null;
  minRial: bigint | null;
  maxRial: bigint | null;
}

export interface ParserContext {
  /** Category id → Persian name, from the taxonomy. */
  categories: readonly { id: string; nameFa: string }[];
}

const UNITS: Record<string, number> = {
  یک: 1,
  یه: 1,
  دو: 2,
  سه: 3,
  چهار: 4,
  پنج: 5,
  شش: 6,
  شیش: 6,
  هفت: 7,
  هشت: 8,
  نه: 9,
  ده: 10,
  یازده: 11,
  دوازده: 12,
  سیزده: 13,
  چهارده: 14,
  پانزده: 15,
  پونزده: 15,
  شانزده: 16,
  هفده: 17,
  هجده: 18,
  نوزده: 19,
  بیست: 20,
  سی: 30,
  چهل: 40,
  پنجاه: 50,
  شصت: 60,
  هفتاد: 70,
  هشتاد: 80,
  نود: 90,
  صد: 100,
  یکصد: 100,
  دویست: 200,
  سیصد: 300,
  چهارصد: 400,
  پانصد: 500,
  پونصد: 500,
  ششصد: 600,
  هفتصد: 700,
  هشتصد: 800,
  نهصد: 900,
};
const MULTIPLIERS: Record<string, number> = {
  هزار: 1_000,
  k: 1_000,
  میلیون: 1_000_000,
  ملیون: 1_000_000,
  میلیارد: 1_000_000_000,
};
const CURRENCIES = new Set(['تومن', 'تومان', 'تومنی', 'تومانی', 'ریال', 'ت']);

const GENDERS: Record<string, Gender> = {
  زنانه: 'FEMALE',
  خانم: 'FEMALE',
  خانوم: 'FEMALE',
  خانمها: 'FEMALE',
  بانوان: 'FEMALE',
  دخترانه: 'FEMALE',
  // Spoken forms (owner's test, 1405/09/23: «یه شال دخترونه میخوام»).
  زنونه: 'FEMALE',
  دخترونه: 'FEMALE',
  مردانه: 'MALE',
  اقا: 'MALE',
  آقا: 'MALE',
  اقایان: 'MALE',
  آقایان: 'MALE',
  پسرانه: 'MALE',
  مردونه: 'MALE',
  پسرونه: 'MALE',
  یونیسکس: 'UNISEX',
  unisex: 'UNISEX',
};

/** Color words: the canonical seller-facing name (matched through the synonym analyzer). */
const COLORS: Record<string, string> = {
  مشکی: 'مشکی',
  سیاه: 'مشکی',
  سفید: 'سفید',
  طوسی: 'طوسی',
  خاکستری: 'طوسی',
  کرم: 'کرم',
  بژ: 'کرم',
  'سرمه ای': 'سرمه‌ای',
  'سورمه ای': 'سرمه‌ای',
  سرمه‌ای: 'سرمه‌ای',
  قرمز: 'قرمز',
  زرشکی: 'زرشکی',
  آبی: 'آبی',
  سبز: 'سبز',
  زرد: 'زرد',
  صورتی: 'صورتی',
  بنفش: 'بنفش',
  'قهوه ای': 'قهوه‌ای',
  نارنجی: 'نارنجی',
  یشمی: 'یشمی',
  نخودی: 'نخودی',
  black: 'مشکی',
  white: 'سفید',
};

const FITS: Record<string, NonNullable<ParsedSearch['fit']>> = {
  اوورسایز: 'OVERSIZED',
  اورسایز: 'OVERSIZED',
  'اور سایز': 'OVERSIZED',
  oversize: 'OVERSIZED',
  oversized: 'OVERSIZED',
  گشاد: 'OVERSIZED',
  جذب: 'SLIM',
  اسلیم: 'SLIM',
  slim: 'SLIM',
  تنگ: 'SLIM',
  راحت: 'RELAXED',
  ریلکس: 'RELAXED',
  relaxed: 'RELAXED',
};

/**
 * Extra names of unambiguous categories. «پیراهن» is left out on purpose: shoppers use it for both
 * a shirt and a dress, so it stays free text.
 */
const CATEGORY_ALIASES: Record<string, string> = {
  روپوش: 'outer.manteau',
  هودی: 'top.sweatshirt',
  سویشرت: 'top.sweatshirt',
  'تی شرت': 'top.tshirt',
  تیشرت: 'top.tshirt',
  جین: 'bottom.jeans',
  'شلوار لی': 'bottom.jeans',
  کاپشن: 'outer.jacket',
  شومیز: 'top.blouse',
  کراپ: 'top.crop',
  شورتک: 'bottom.shorts',
  روسری: 'acc.scarf',
  شال: 'acc.scarf',
  کتونی: 'acc.shoes',
  کفش: 'acc.shoes',
  'کت و شلوار': 'set.full',
  manteau: 'outer.manteau',
  hoodie: 'top.sweatshirt',
  tshirt: 'top.tshirt',
  't shirt': 'top.tshirt',
  jeans: 'bottom.jeans',
  skirt: 'bottom.skirt',
};
/** Taxonomy names that are too broad or ambiguous to filter on. */
const NOT_A_FILTER = new Set(['ست', 'top', 'پیراهن']);

const SIZE_WORDS: Record<string, string> = {
  فری: 'FREE',
  free: 'FREE',
  فریسایز: 'FREE',
};
const SIZE_RE = /^(xxs|xs|s|m|l|xl|xxl|xxxl|[2-5]xl|\d{2,3})$/i;
/** Letter sizes understood without the word «سایز» («تیشرت L»). */
const LETTER_SIZE_RE = /^(xxs|xs|s|m|l|xl|xxl|xxxl|[2-5]xl)$/i;
/** A bare two-digit number after a garment is a size («جین ۳۸»), never a price. */
const NUMERIC_SIZE = { min: 26, max: 58 };

/** Words that carry no meaning for matching once the filters are taken out. */
const FILLERS = new Set([
  'برای',
  'با',
  'و',
  'یه',
  'از',
  'به',
  'که',
  'رو',
  'را',
  'قیمت',
  'خرید',
  'ارزان',
  'ارزون',
  'مدل',
  'سایز',
  'رنگ',
  'جدید',
]);

interface Amount {
  value: number;
  multiplier: number | null;
  rial: boolean;
  end: number;
}

function numberToken(t: string): number | null {
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  return UNITS[t] ?? null;
}

/** An amount starting at token i: «یک و نیم میلیون»، «۵۰۰ هزار تومن»، «1,200,000». */
function amountAt(tokens: string[], i: number): Amount | null {
  let total = 0;
  let current = 0;
  let seen = false;
  let multiplier: number | null = null;
  let rial = false;
  let j = i;
  let last: 'num' | 'mult' | null = null;
  let lastValue = 0;
  while (j < tokens.length) {
    const t = tokens[j] ?? '';
    const n = numberToken(t);
    if (n !== null) {
      if (last === 'num' && !(lastValue >= 100 && n < lastValue) && !(lastValue >= 20 && n < 10)) {
        break;
      }
      current += n;
      lastValue = n;
      seen = true;
      last = 'num';
      j++;
      continue;
    }
    if (t === 'نیم' && seen) {
      current += 0.5;
      last = 'num';
      lastValue = 0.5;
      j++;
      continue;
    }
    if (t === 'نیم' && !seen) {
      current = 0.5;
      seen = true;
      last = 'num';
      lastValue = 0.5;
      j++;
      continue;
    }
    const m = MULTIPLIERS[t];
    if (m !== undefined && seen) {
      total += (current === 0 ? 1 : current) * m;
      current = 0;
      multiplier = m;
      last = 'mult';
      j++;
      continue;
    }
    if (t === 'و' && seen) {
      const next = tokens[j + 1] ?? '';
      const nextN = numberToken(next);
      // «صد و پنجاه»، «دو میلیون و پانصد هزار»، «یک و نیم»; never «۵۰۰ و ۸۰۰» (a range).
      if (
        next === 'نیم' ||
        (nextN !== null && last === 'mult') ||
        (nextN !== null &&
          last === 'num' &&
          lastValue >= 20 &&
          nextN < lastValue &&
          !/\d/.test(next))
      ) {
        j++;
        continue;
      }
      break;
    }
    break;
  }
  if (!seen) return null;
  const cur = tokens[j];
  if (cur !== undefined && CURRENCIES.has(cur)) {
    rial = cur === 'ریال';
    j++;
  }
  return { value: total + current, multiplier, rial, end: j };
}

/** Toman by default; a bare small number is thousands of toman («تا ۵۰۰ تومن» = 500,000). */
function toRial(a: Amount): bigint {
  let v = a.value;
  if (a.rial) return BigInt(Math.round(v));
  if (a.multiplier === null && v < 10_000) v *= 1_000;
  return BigInt(Math.round(v * 10));
}

function matchPhrase(tokens: string[], i: number, phrase: string[]): boolean {
  return phrase.every((p, k) => tokens[i + k] === p);
}

const MAX_WORDS = [
  ['زیر'],
  ['کمتر', 'از'],
  ['ارزانتر', 'از'],
  ['ارزان', 'تر', 'از'],
  ['تا'],
  ['حداکثر'],
  ['زیر', 'قیمت'],
];
const MIN_WORDS = [
  ['بالای'],
  ['بالاتر', 'از'],
  ['بیشتر', 'از'],
  ['حداقل'],
  ['گرانتر', 'از'],
  ['گران', 'تر', 'از'],
];

export function parseQuery(raw: string, ctx: ParserContext): ParsedSearch {
  const out: ParsedSearch = {
    text: '',
    category: null,
    gender: null,
    color: null,
    size: null,
    fit: null,
    minRial: null,
    maxRial: null,
  };
  // Finglish, English and spoken Persian first (owner, 1405/09/23).
  let text = ` ${canonicalText(raw)
    .replace(/[٫]/g, '.')
    .replace(/(\d)[,٬](?=\d{3})/g, '$1')
    .replace(/(\d)(k)\b/gi, '$1 k')
    .replace(/[^\p{L}\p{N}.\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()} `;

  // Multi-word dictionaries first (longest match), on the joined text.
  const takePhrase = <T>(dict: Record<string, T>, set: (v: T) => void) => {
    const norm = new Map(Object.entries(dict).map(([k, v]) => [normalizeFa(k), v] as const));
    const keys = [...norm.keys()].sort((a, b) => b.length - a.length);
    for (const k of keys) {
      const needle = ` ${k} `;
      const v = norm.get(k);
      if (v !== undefined && text.includes(needle)) {
        set(v);
        text = text.replace(needle, ' ');
        return;
      }
    }
  };

  // Category: the taxonomy's own names (longest first), then aliases.
  const names: Record<string, string> = {};
  for (const c of ctx.categories) {
    const n = normalizeFa(c.nameFa);
    if (!NOT_A_FILTER.has(n) && !NOT_A_FILTER.has(c.id)) names[n] = c.id;
  }
  for (const [k, v] of Object.entries(CATEGORY_ALIASES)) names[normalizeFa(k)] ??= v;
  takePhrase(names, (v) => (out.category = v));
  takePhrase(FITS, (v) => (out.fit = v));
  takePhrase(COLORS, (v) => (out.color = v));
  takePhrase(GENDERS, (v) => (out.gender = v));

  const tokens = text.trim().split(' ').filter(Boolean);
  const keep: string[] = [];
  for (let i = 0; i < tokens.length;) {
    const t = tokens[i] ?? '';
    // Size: «سایز L»، «سایز ۳۸»، «فری سایز».
    if (
      t === 'سایز' &&
      tokens[i + 1] &&
      (SIZE_RE.test(tokens[i + 1] ?? '') || SIZE_WORDS[tokens[i + 1] ?? ''])
    ) {
      const s = tokens[i + 1] ?? '';
      out.size = SIZE_WORDS[s] ?? s.toUpperCase();
      i += 2;
      continue;
    }
    if (SIZE_WORDS[t] && tokens[i + 1] === 'سایز') {
      out.size = SIZE_WORDS[t] ?? null;
      i += 2;
      continue;
    }
    // Ranges: «بین A و B»، «از A تا B».
    if (t === 'بین' || t === 'از') {
      const a = amountAt(tokens, i + 1);
      const sep = t === 'بین' ? 'و' : 'تا';
      if (a && tokens[a.end] === sep) {
        const b = amountAt(tokens, a.end + 1);
        if (b) {
          const left = { ...a };
          if (left.multiplier === null && b.multiplier !== null) {
            left.value *= b.multiplier;
            left.multiplier = b.multiplier;
          }
          left.rial = b.rial;
          out.minRial = toRial(left);
          out.maxRial = toRial(b);
          i = b.end;
          continue;
        }
      }
    }
    const max = MAX_WORDS.find((w) => matchPhrase(tokens, i, w));
    if (max) {
      const a = amountAt(tokens, i + max.length);
      if (a) {
        out.maxRial = toRial(a);
        i = a.end;
        continue;
      }
    }
    const min = MIN_WORDS.find((w) => matchPhrase(tokens, i, w));
    if (min) {
      const a = amountAt(tokens, i + min.length);
      if (a) {
        out.minRial = toRial(a);
        i = a.end;
        continue;
      }
    }
    // «۵۰۰ هزار به بالا».
    const bare = amountAt(tokens, i);
    if (bare && tokens[bare.end] === 'به' && tokens[bare.end + 1] === 'بالا') {
      out.minRial = toRial(bare);
      i = bare.end + 2;
      continue;
    }
    if (bare && (bare.multiplier !== null || CURRENCIES.has(tokens[bare.end - 1] ?? ''))) {
      // «مانتو ۵۰۰ تومنی»: a price with no direction is dropped from the text, not guessed.
      i = bare.end;
      continue;
    }
    // Bare sizes: a letter size anywhere, a two-digit size only once a category is known.
    if (out.size === null && LETTER_SIZE_RE.test(t)) {
      out.size = t.toUpperCase();
      i++;
      continue;
    }
    if (
      out.size === null &&
      out.category !== null &&
      /^\d{2}$/.test(t) &&
      Number(t) >= NUMERIC_SIZE.min &&
      Number(t) <= NUMERIC_SIZE.max
    ) {
      out.size = t;
      i++;
      continue;
    }
    keep.push(t);
    i++;
  }
  if (out.minRial !== null && out.maxRial !== null && out.minRial > out.maxRial) {
    [out.minRial, out.maxRial] = [out.maxRial, out.minRial];
  }
  out.text = keep.filter((t) => !FILLERS.has(t)).join(' ');
  return out;
}
