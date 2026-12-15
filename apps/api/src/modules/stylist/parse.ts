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
  ['BOTTOM', ['شلوار', 'دامن', 'جین', 'جاگر', 'اسلش', 'کارگو', 'گرمکن']],
  ['OUTER', ['مانتو', 'کت', 'کاپشن', 'پالتو']],
  ['TOP', ['پیراهن', 'بلوز', 'تیشرت', 'تی‌شرت', 'شومیز', 'هودی', 'سویشرت', 'سوییشرت']],
];

/**
 * Pieces a shopper names, with the word that also describes them (owner, 1405/09/24: «یه استایل
 * جاگر و یه هودی خفن پسرونه میخوام» is a jogger and a hoodie, not «a hoodie»). The first word
 * found for a slot wins; a style word («جاگر») is looked for in that slot's titles.
 */
const PIECES: { words: string[]; category: string; style: string | null }[] = [
  { words: ['جاگر'], category: 'bottom.trousers', style: 'جاگر' },
  { words: ['اسلش'], category: 'bottom.trousers', style: 'اسلش' },
  { words: ['کارگو'], category: 'bottom.trousers', style: 'کارگو' },
  { words: ['گرمکن'], category: 'bottom.trousers', style: 'گرمکن' },
  { words: ['شلوارک', 'شورتک'], category: 'bottom.shorts', style: null },
  { words: ['شلوار جین', 'شلوار لی', 'جین'], category: 'bottom.jeans', style: null },
  { words: ['دامن'], category: 'bottom.skirt', style: null },
  { words: ['هودی'], category: 'top.sweatshirt', style: 'هودی' },
  { words: ['سویشرت', 'سوییشرت'], category: 'top.sweatshirt', style: null },
  { words: ['تیشرت', 'تی شرت', 'تی‌شرت'], category: 'top.tshirt', style: null },
  { words: ['شومیز'], category: 'top.blouse', style: null },
  { words: ['بافت', 'ژاکت'], category: 'top.knit', style: null },
  { words: ['کاپشن', 'بادگیر'], category: 'outer.jacket', style: null },
  { words: ['مانتو'], category: 'outer.manteau', style: null },
  { words: ['کتونی', 'کفش', 'اسنیکر'], category: 'acc.shoes', style: null },
  { words: ['کیف'], category: 'acc.bag', style: null },
  { words: ['شال', 'روسری'], category: 'acc.scarf', style: null },
  { words: ['شلوار'], category: 'bottom.trousers', style: null },
];

/** Every piece named in the text, one per slot, in the order of the list above. */
function namedPieces(text: string): { category: string; style: string | null }[] {
  const padded = ` ${text} `;
  const out = new Map<StylistSlot, { category: string; style: string | null }>();
  for (const p of PIECES) {
    const hit = p.words.some((w) => {
      const word = normalizeFa(w);
      // A whole word, or one joined to a suffix by a ZWNJ («هودی‌ها»); never a word's start alone
      // («کیف» is not in «کیفیت»).
      return padded.includes(` ${word} `) || padded.includes(` ${word}\u200c`);
    });
    const slot = slotForCategory(p.category);
    if (hit && slot && !out.has(slot)) out.set(slot, { category: p.category, style: p.style });
  }
  return [...out.values()];
}

/**
 * A request for a child's clothes, read by the rules (owner, 1405/09/24: «برای پسر ۵ ساله‌ام لباس
 * میخوام» got women's outfits while the expert was out of its daily free requests). The stylist
 * dresses adults only (CLAUDE.md); the expert reads the same (ADR 0061, its prompt's for_child),
 * and either one is enough. Kept narrow: «بچه‌ها» («the guys»), «پسرونه» as a style, «پسرم» or
 * «دخترم» without an age and a teenager are not a child.
 */
const CHILD_WORDS = [
  'کودک',
  'کودکان',
  'کودکانه',
  'کودکم',
  'نوزاد',
  'نوزادی',
  'نوزادم',
  'سیسمونی',
  'خردسال',
  'بچگانه',
  'بچگونه',
  'بچه گانه',
  'بچه گونه',
  'پسربچه',
  'دختربچه',
  'پسر بچه',
  'دختر بچه',
  'بچه ام',
  'بچه م',
  'بچم',
  'لباس بچه',
].map((w) => ` ${normalizeFa(w)} `);
// No «یک»/«یه»: «ضمانت یه ساله» is a warranty.
const AGE_WORDS: Record<string, number> = {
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
};
/** Up to this age a shopper's «… ساله» is a child (kids' sizes end at 12). */
const CHILD_MAX_AGE = 12;

export function childRequest(raw: string): boolean {
  const text = normalizeFa(canonicalText(raw));
  if (!text) return false;
  const padded = ` ${text} `;
  if (CHILD_WORDS.some((w) => padded.includes(w))) return true;
  // «برای بچه»، «برای یه بچه»، not «برای بچه‌ها».
  if (/ برای (?:یه |یک )?بچه (?!ها)/.test(padded)) return true;
  for (const m of text.matchAll(/(?:^| )(\d{1,3}|[^\s\d]+) ?(?:ساله|سالشه|سالمه|سالش)(?= |$)/g)) {
    const word = m[1] ?? '';
    const age = /^\d+$/.test(word) ? Number(word) : AGE_WORDS[word];
    if (age !== undefined && age >= 1 && age <= CHILD_MAX_AGE) return true;
  }
  return false;
}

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
  // The pieces the shopper asks for («یه شال میخوام», «یه جاگر و یه هودی»), unless they are ones
  // they already have: what the search parser found, then every other piece named in the text.
  // The named pieces first (the more specific «شلوار جین» over «شلوار»); the search parser's
  // category only for a slot none of them fills.
  const first = q.category ?? stylistOnlyCategory(text, q.gender);
  const pieces = namedPieces(text);
  const firstSlot = first ? slotForCategory(first) : null;
  if (first && !pieces.some((p) => slotForCategory(p.category) === firstSlot)) {
    pieces.unshift({ category: first, style: null });
  }
  const items: string[] = [];
  const styles: Record<string, string> = {};
  const slots = new Set<StylistSlot>();
  for (const p of pieces) {
    const slot = slotForCategory(p.category);
    if (!slot || owned.has(slot)) continue;
    if (slots.has(slot)) {
      // The same slot named twice: keep the first piece, but take a style word for it.
      const kept = items.find((c) => slotForCategory(c) === slot);
      if (kept && p.style && !styles[kept] && kept === p.category) styles[kept] = p.style;
      continue;
    }
    if (items.length >= 3) break;
    slots.add(slot);
    items.push(p.category);
    if (p.style) styles[p.category] = p.style;
  }
  if (items.length > 0) out.items = items;
  if (Object.keys(styles).length > 0) out.styles = styles;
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
