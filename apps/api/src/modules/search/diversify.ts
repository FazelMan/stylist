/**
 * ADR 0057: one shop does not fill a page. Each further item of the same shop counts its score
 * times `decay` once more (the 2nd × 0.8, the 3rd × 0.64, …), and the list is ordered again by
 * that score. The same neutral rule for every shop, platform or radar; never a paid field.
 */

// [پیکربندی] How much each further item of one shop gives up on the first pages.
export const SHOP_DECAY = 0.8;
// [پیکربندی] Pages of a text search ordered this way; later pages keep the plain order.
export const DIVERSE_PAGES = 4;
// [پیکربندی] Stylist candidates of one slot: shops in turn more strongly than a results page.
export const STYLIST_SHOP_DECAY = 0.7;

export function diversify<T>(
  items: readonly T[],
  shopOf: (item: T) => string,
  scoreOf: (item: T, index: number) => number,
  decay = SHOP_DECAY,
): T[] {
  const seen = new Map<string, number>();
  return items
    .map((item, index) => {
      const shop = shopOf(item);
      const k = seen.get(shop) ?? 0;
      seen.set(shop, k + 1);
      return { item, index, score: scoreOf(item, index) * decay ** k };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((x) => x.item);
}

/** A score from the place in a list (first 1, last near 0), for lists ordered without one. */
export const byPlace = (count: number) => (_: unknown, index: number) =>
  1 - index / Math.max(1, count);
