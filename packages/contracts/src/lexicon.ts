import type { Locale } from './markets';
import { normalizeFa } from './search';

/**
 * M3.7 (ADR 0035): multilingual query understanding. A word or phrase of another market's
 * language that names a category, color, gender or the word «size» is mapped to the Persian word
 * the rule-based parser already understands, so the filters are the same taxonomy ids and the
 * same canonical colors in every market. Words that are not in the list stay as they were and
 * are matched as free text (the index has per-language analyzers for them).
 */
const LEXICON: Record<Exclude<Locale, 'fa'>, Record<string, string>> = {
  ar: {
    فستان: 'پیراهن زنانه یک‌تکه',
    معطف: 'پالتو',
    جاكيت: 'کاپشن',
    سترة: 'کاپشن',
    جينز: 'جین',
    بنطلون: 'شلوار',
    سروال: 'شلوار',
    تنورة: 'دامن',
    شورت: 'شلوارک',
    بلوزة: 'بلوز',
    تيشيرت: 'تیشرت',
    'تي شيرت': 'تیشرت',
    هودي: 'هودی',
    حقيبة: 'کیف',
    حذاء: 'کفش',
    شال: 'شال',
    وشاح: 'شال',
    قبعة: 'کلاه',
    أسود: 'مشکی',
    أبيض: 'سفید',
    رمادي: 'طوسی',
    بيج: 'کرم',
    كحلي: 'سرمه‌ای',
    أحمر: 'قرمز',
    عنابي: 'زرشکی',
    أزرق: 'آبی',
    أخضر: 'سبز',
    أصفر: 'زرد',
    وردي: 'صورتی',
    بنفسجي: 'بنفش',
    بني: 'قهوه‌ای',
    برتقالي: 'نارنجی',
    نسائي: 'زنانه',
    رجالي: 'مردانه',
    مقاس: 'سایز',
  },
  tr: {
    elbise: 'پیراهن زنانه یک‌تکه',
    kaban: 'پالتو',
    palto: 'پالتو',
    ceket: 'کاپشن',
    mont: 'کاپشن',
    kot: 'جین',
    jean: 'جین',
    pantolon: 'شلوار',
    etek: 'دامن',
    şort: 'شلوارک',
    bluz: 'بلوز',
    tişört: 'تیشرت',
    sweatshirt: 'هودی',
    kapüşonlu: 'هودی',
    kazak: 'بافت',
    triko: 'بافت',
    çanta: 'کیف',
    ayakkabı: 'کفش',
    şal: 'شال',
    eşarp: 'شال',
    şapka: 'کلاه',
    tulum: 'سرهمی',
    siyah: 'مشکی',
    beyaz: 'سفید',
    gri: 'طوسی',
    bej: 'کرم',
    krem: 'کرم',
    lacivert: 'سرمه‌ای',
    kırmızı: 'قرمز',
    bordo: 'زرشکی',
    mavi: 'آبی',
    yeşil: 'سبز',
    sarı: 'زرد',
    pembe: 'صورتی',
    mor: 'بنفش',
    kahverengi: 'قهوه‌ای',
    turuncu: 'نارنجی',
    kadın: 'زنانه',
    erkek: 'مردانه',
    beden: 'سایز',
  },
  tg: {
    палто: 'پالتو',
    куртка: 'کاپشن',
    ҷинс: 'جین',
    шим: 'شلوار',
    доман: 'دامن',
    шорт: 'شلوارک',
    блузка: 'بلوز',
    футболка: 'تیشرت',
    свитер: 'بافت',
    сумка: 'کیف',
    пойафзол: 'کفش',
    рӯймол: 'شال',
    кулоҳ: 'کلاه',
    сиёҳ: 'مشکی',
    сафед: 'سفید',
    хокистарӣ: 'طوسی',
    сурх: 'قرمز',
    кабуд: 'آبی',
    сабз: 'سبز',
    зард: 'زرد',
    гулобӣ: 'صورتی',
    бунафш: 'بنفش',
    қаҳваранг: 'قهوه‌ای',
    норинҷӣ: 'نارنجی',
    занона: 'زنانه',
    мардона: 'مردانه',
    андоза: 'سایز',
  },
  'fa-AF': {
    پتلون: 'شلوار',
    کاوبای: 'جین',
    جاکت: 'کاپشن',
    بالاپوش: 'پالتو',
    بکس: 'کیف',
    بوت: 'کفش',
    نصواری: 'قهوه‌ای',
    سرخ: 'قرمز',
    گلابی: 'صورتی',
    اندازه: 'سایز',
  },
};

function fold(word: string, locale: Locale): string {
  if (locale === 'tr') return word.toLocaleLowerCase('tr');
  if (locale === 'tg') return word.toLocaleLowerCase('tg');
  return normalizeFa(word);
}

const FOLDED = new Map(
  (Object.keys(LEXICON) as (keyof typeof LEXICON)[]).map((locale) => [
    locale,
    new Map(Object.entries(LEXICON[locale]).map(([k, v]) => [fold(k, locale), v] as const)),
  ]),
);

export interface TranslatedQuery {
  /** The understood words in Persian, for the rule-based parser (filters only). */
  understood: string;
  /** The words that were not understood, as typed: the free text matched in the index. */
  rest: string;
}

/**
 * Splits a query of a market's language into understood words (as Persian, for the filters) and
 * the rest (as typed). Persian queries pass through unchanged as `rest`. Longest phrase first.
 */
export function translateQuery(raw: string, locale: Locale): TranslatedQuery {
  if (locale === 'fa') return { understood: '', rest: raw.trim() };
  const dict = FOLDED.get(locale);
  const words = raw
    .replace(/[^\p{L}\p{N}\p{M}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);
  const understood: string[] = [];
  const rest: string[] = [];
  for (let i = 0; i < words.length;) {
    const two =
      i + 1 < words.length ? fold(`${words[i] ?? ''} ${words[i + 1] ?? ''}`, locale) : null;
    const hit2 = two ? dict?.get(two) : undefined;
    if (hit2) {
      understood.push(hit2);
      i += 2;
      continue;
    }
    const w = words[i] ?? '';
    const hit = dict?.get(fold(w, locale));
    if (hit) understood.push(hit);
    else rest.push(w);
    i += 1;
  }
  return { understood: understood.join(' '), rest: rest.join(' ') };
}
