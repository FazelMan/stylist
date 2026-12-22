import { normalizeFa } from '@stylist/contracts';
import { canonicalText } from './canonical';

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
