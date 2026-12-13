import {
  slotForCategory,
  type StylistNeed,
  type StylistOccasion,
  type StylistSlot,
  normalizeFa,
} from '@stylist/contracts';
import { canonicalText, parseQuery } from '../search';

/**
 * Rule-based understanding of a stylist request (M3.1 step 1, ADR 0029): budget, gender and color
 * through the search parser (M2.1), occasion, coverage and «… دارم» through word lists. What is
 * not understood stays empty and the API asks for it. [تأیید شود] An LLM parse (Model Router,
 * capability `stylist_parse`) is an open question; it may only fill what the rules left empty.
 */
const OCCASIONS: [StylistOccasion, string[]][] = [
  ['WEDDING_GUEST', ['عروسی', 'عقد', 'نامزدی']],
  ['PARTY', ['مهمونی', 'مهمانی', 'پارتی', 'جشن', 'تولد', 'شب‌نشینی', 'شب نشینی']],
  ['FORMAL', ['رسمی', 'مراسم', 'مجلسی']],
  ['OFFICE', ['اداره', 'اداری', 'محل کار', 'سر کار', 'جلسه', 'شرکت', 'مصاحبه']],
  ['UNIVERSITY', ['دانشگاه', 'دانشگاهی', 'دانشجویی', 'کلاس', 'مدرسه']],
  ['SPORT', ['ورزش', 'باشگاه', 'پیاده‌روی', 'پیاده روی', 'دویدن', 'کوه']],
  ['TRAVEL', ['سفر', 'مسافرت', 'تعطیلات']],
  ['CASUAL', ['روزمره', 'بیرون', 'دورهمی', 'کژوال', 'خرید', 'کافه', 'گردش', 'اسپرت', 'اسپورت']],
];
const MODEST = ['پوشیده', 'محجبه', 'حجاب', 'باحجاب'];
const OWNED: [StylistSlot, string[]][] = [
  ['SHOES', ['کفش', 'کتونی', 'صندل', 'بوت']],
  ['BAG', ['کیف']],
  ['SCARF', ['شال', 'روسری']],
  ['BOTTOM', ['شلوار', 'دامن', 'جین']],
  ['OUTER', ['مانتو', 'کت', 'کاپشن', 'پالتو']],
  ['TOP', ['پیراهن', 'بلوز', 'تیشرت', 'تی‌شرت', 'شومیز']],
];

export function parseStylistText(
  raw: string,
  categories: readonly { id: string; nameFa: string }[],
): Partial<StylistNeed> {
  // Finglish, English and spoken Persian become plain Persian first (owner, 1405/09/23).
  const text = normalizeFa(canonicalText(raw));
  if (!text) return {};
  const out: Partial<StylistNeed> = {};
  const q = parseQuery(text, { categories });
  if (q.maxRial !== null) out.budgetRial = q.maxRial.toString();
  if (q.gender === 'FEMALE' || q.gender === 'MALE') out.gender = q.gender;
  if (q.color) out.colors = [q.color];
  const occasion = OCCASIONS.find(([, words]) => words.some((w) => text.includes(normalizeFa(w))));
  if (occasion) out.occasion = occasion[0];
  if (MODEST.some((w) => text.includes(normalizeFa(w)))) out.coverage = 'MODEST';
  // «کفش مشکی دارم»، «شال دارم»: those slots are not filled.
  const owned = new Set<StylistSlot>();
  // Either of the two words before «دارم»: «کفش مشکی دارم» and «مشکی کفش دارم» (from English).
  for (const m of text.matchAll(/([^\s،,.]+)(?:\s+([^\s،,.]+))?\s+(?:دارم|هست)/g)) {
    for (const word of [m[1] ?? '', m[2] ?? '']) {
      const hit = OWNED.find(([, words]) => words.some((w) => word.startsWith(normalizeFa(w))));
      if (hit) {
        owned.add(hit[0]);
        break;
      }
    }
  }
  if (owned.size > 0) out.owned = [...owned];
  // The piece the shopper asks for («یه شال میخوام»), unless it is one they already have.
  const category = q.category ?? stylistOnlyCategory(text, q.gender);
  const slot = category ? slotForCategory(category) : null;
  if (category && slot && !owned.has(slot)) out.items = [category];
  return out;
}

/**
 * Names clear enough for an outfit but too broad for a search filter (the M2.1 quality gate drops
 * to zero when «کت» or «پیراهن» filters a search): «کت» is a jacket, «پیراهن مردانه» a shirt.
 */
function stylistOnlyCategory(text: string, gender: string | null): string | null {
  const words = ` ${text} `;
  if (words.includes(' کت ') && !words.includes(' کت و شلوار ')) return 'outer.jacket';
  if (gender === 'MALE' && words.includes(' پیراهن ')) return 'top.shirt';
  return null;
}
