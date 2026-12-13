import {
  slotForCategory,
  type StylistNeed,
  type StylistOccasion,
  type StylistSlot,
  normalizeFa,
} from '@stylist/contracts';
import { parseQuery } from '../search';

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
  ['UNIVERSITY', ['دانشگاه', 'دانشگاهی', 'کلاس', 'مدرسه']],
  ['SPORT', ['ورزش', 'باشگاه', 'پیاده‌روی', 'پیاده روی', 'دویدن', 'کوه']],
  ['TRAVEL', ['سفر', 'مسافرت', 'تعطیلات']],
  ['CASUAL', ['روزمره', 'بیرون', 'دورهمی', 'کژوال', 'خرید', 'کافه', 'گردش']],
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
  const text = normalizeFa(raw);
  if (!text) return {};
  const out: Partial<StylistNeed> = {};
  const q = parseQuery(raw, { categories });
  if (q.maxRial !== null) out.budgetRial = q.maxRial.toString();
  if (q.gender === 'FEMALE' || q.gender === 'MALE') out.gender = q.gender;
  if (q.color) out.colors = [q.color];
  const occasion = OCCASIONS.find(([, words]) => words.some((w) => text.includes(normalizeFa(w))));
  if (occasion) out.occasion = occasion[0];
  if (MODEST.some((w) => text.includes(normalizeFa(w)))) out.coverage = 'MODEST';
  // «کفش مشکی دارم»، «شال دارم»: those slots are not filled.
  const owned = new Set<StylistSlot>();
  for (const m of text.matchAll(/([^\s،,.]+)(?:\s+[^\s،,.]+)?\s+(?:دارم|هست)/g)) {
    const word = m[1] ?? '';
    const hit = OWNED.find(([, words]) => words.some((w) => word.startsWith(normalizeFa(w))));
    if (hit) owned.add(hit[0]);
  }
  if (owned.size > 0) out.owned = [...owned];
  // The piece the shopper asks for («یه شال میخوام»), unless it is one they already have.
  const slot = q.category ? slotForCategory(q.category) : null;
  if (q.category && slot && !owned.has(slot)) out.items = [q.category];
  return out;
}
