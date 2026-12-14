/**
 * [پیکربندی] With no size given, the size offered: the same middle size in every piece where the
 * shop has it (owner, 1405/09/24: an XL hoodie came with M trousers). Numeric sizes: the middle.
 */
const SIZE_ORDER = ['L', 'M', 'XL', '2XL', 'XXL', 'S', '3XL', 'XXXL', 'XS', 'FREE', 'فری'];
export function preferredSize(sizes: readonly string[]): string | undefined {
  const upper = new Map(sizes.map((x) => [x.trim().toUpperCase(), x] as const));
  for (const s of SIZE_ORDER) {
    const hit = upper.get(s);
    if (hit !== undefined) return hit;
  }
  const numeric = sizes.filter((x) => /^\d+(\.\d+)?$/.test(x.trim()));
  if (numeric.length > 0) {
    const sorted = [...numeric].sort((a, b) => Number(a) - Number(b));
    return sorted[Math.floor((sorted.length - 1) / 2)];
  }
  return sizes[0];
}
