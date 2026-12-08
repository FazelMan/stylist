/** Q198 and M2.7: suggested platform category for a WooCommerce or feed category, by shared words of the names. */

const STOP = new Set(['و', 'ها', 'های', 'برای', 'the', 'and', 'of', 'for']);

export function normalize(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[‌‏‎]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/(ها|های)$/u, ''))
    .filter((w) => w.length > 1 && !STOP.has(w));
}

export function suggestCategory(
  name: string,
  categories: readonly { id: string; nameFa: string; isLeaf: boolean }[],
): string | null {
  const words = new Set(normalize(name));
  if (words.size === 0) return null;
  let best: { id: string; score: number } | null = null;
  for (const c of categories) {
    if (!c.isLeaf) continue;
    const candidate = new Set([...normalize(c.nameFa), ...normalize(c.id.replace(/[._]/g, ' '))]);
    let shared = 0;
    for (const w of words) if (candidate.has(w)) shared++;
    if (shared === 0) continue;
    const score = shared / Math.max(words.size, candidate.size);
    if (!best || score > best.score) best = { id: c.id, score };
  }
  return best?.id ?? null;
}
