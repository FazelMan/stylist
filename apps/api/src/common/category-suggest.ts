/** Q198 and M2.7: suggested platform category for a WooCommerce or feed category, by shared words of the names. */

const STOP = new Set(['و', 'ها', 'های', 'برای', 'the', 'and', 'of', 'for']);

/**
 * Words that say who or what kind of shop section, not which garment ("لباس زنانه", "لباس
 * ورزشی مردانه"). Sharing only these is no reason to suggest a category: they used to send every
 * "... زنانه" category to "پیراهن زنانه یک‌تکه" and every "لباس ..." to "لباس خواب".
 */
const GENERIC = new Set([
  'لباس',
  'پوشاک',
  'زنانه',
  'مردانه',
  'بانوان',
  'آقایان',
  'ورزشی',
  'اسپرت',
  'محصولات',
  'جدید',
  'new',
  'women',
  'men',
  'clothing',
]);

/** Children's words: such a category may only be suggested a kids.* leaf (try-on rules, CLAUDE.md). */
const KIDS = new Set([
  'بچه',
  'بچگانه',
  'گانه',
  'کودک',
  'کودکان',
  'پسرانه',
  'دخترانه',
  'نوزاد',
  'kids',
  'baby',
]);

/** Shop words for the platform's names (Iranian shops' usage). */
const SYNONYMS: Record<string, string> = {
  کتانی: 'کفش',
  کتونی: 'کفش',
  اسنیکر: 'کفش',
  پولوشرت: 'تیشرت',
  تونیک: 'بلوز',
  شومیز: 'پیراهن',
  اورال: 'سرهمی',
  اورآل: 'سرهمی',
};

/** Adult category family → the kids leaf of the same kind. */
const KIDS_OF: Record<string, string> = {
  top: 'kids.top',
  bottom: 'kids.bottom',
  outer: 'kids.outerwear',
  one: 'kids.one_piece',
  set: 'kids.set',
};

export function normalize(s: string): string[] {
  return (
    s
      .toLowerCase()
      .replace(/ي/g, 'ی')
      .replace(/ك/g, 'ک')
      // A zero-width non-joiner joins the parts of one word ("تی‌شرت", "پیراهن‌های").
      .replace(/‌/g, '')
      .replace(/[‏‎]/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .map((w) => w.replace(/(ها|های)$/u, ''))
      .filter((w) => w.length > 1 && !STOP.has(w))
      .map((w) => SYNONYMS[w] ?? w)
  );
}

type Category = { id: string; nameFa: string; isLeaf: boolean };

function best(words: ReadonlySet<string>, categories: readonly Category[]): string | null {
  let top: { id: string; score: number } | null = null;
  for (const c of categories) {
    if (!c.isLeaf) continue;
    const candidate = new Set([...normalize(c.nameFa), ...normalize(c.id.replace(/[._]/g, ' '))]);
    let shared = 0;
    let garment = false;
    for (const w of words) {
      if (!candidate.has(w)) continue;
      shared++;
      if (!GENERIC.has(w)) garment = true;
    }
    // At least one garment word in common; the generic ones only rank ("پیراهن زنانه" → dress).
    if (!garment) continue;
    const score = shared / Math.max(words.size, candidate.size);
    if (!top || score > top.score) top = { id: c.id, score };
  }
  return top?.id ?? null;
}

export function suggestCategory(name: string, categories: readonly Category[]): string | null {
  const all = normalize(name);
  const kids = all.some((w) => KIDS.has(w));
  const words = new Set(all.filter((w) => !KIDS.has(w)));
  if (words.size === 0) return null;
  if (!kids)
    return best(
      words,
      categories.filter((c) => !c.id.startsWith('kids.')),
    );
  // A children's category: a kids leaf, or the kids leaf of the adult garment's family; never an
  // adult or restricted leaf.
  const kidsLeaves = categories.filter((c) => c.id.startsWith('kids.'));
  const direct = best(words, kidsLeaves);
  if (direct) return direct;
  const adult = best(
    words,
    categories.filter((c) => !c.id.startsWith('kids.') && !c.id.startsWith('restricted.')),
  );
  const family = adult?.split('.')[0];
  const mapped = family ? KIDS_OF[family] : undefined;
  return mapped && kidsLeaves.some((c) => c.id === mapped && c.isLeaf) ? mapped : null;
}
