import fa from './fa.json';

/** Attributes described in an image alt, in this order (M1.8 task 4). */
const ALT_KEYS = [
  'fit',
  'length_class',
  'leg_shape',
  'sleeve_type',
  'neckline',
  'pattern',
] as const;
const MAX_ALT = 160;

type ValueLabels = Record<string, Record<string, string>>;

function label(key: string, value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const values = (fa.attributes.values as ValueLabels)[key];
  return values?.[value] ?? null;
}

const faDigits = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] ?? d);

/**
 * Alt text of a product image (M1.8 task 4): title, category, the image's color and the
 * merchant-confirmed attributes only (the storefront never receives AI values, Q77/Q170).
 * Deterministic, Persian, no measurement.
 */
export function productImageAlt(p: {
  title: string;
  categoryName?: string | null;
  colorName?: string | null;
  attributes: readonly { key: string; value: unknown }[];
  /** 1-based image number. */
  n: number;
}): string {
  const values = new Map(p.attributes.map((a) => [a.key, a.value]));
  const material = values.get('material');
  const fabric =
    Array.isArray(material) && material.length > 0
      ? (material as { name?: unknown }[])
          .map((m) => (typeof m.name === 'string' ? m.name : null))
          .filter((x): x is string => !!x)
          .join(' و ')
      : null;
  const details = [
    p.categoryName,
    p.colorName ? `${fa.storefront.altColor} ${p.colorName}` : null,
    fabric ? `${fa.storefront.altMaterial} ${fabric}` : null,
    ...ALT_KEYS.map((k) => {
      const v = label(k, values.get(k));
      return v ? `${(fa.attributes.keys as Record<string, string>)[k] ?? k} ${v}` : null;
    }),
  ].filter((x): x is string => !!x && x.trim().length > 0);
  const head = [p.title.trim(), ...details].join('، ');
  const tail = ` — ${fa.storefront.altImage} ${faDigits(p.n)}`;
  const room = MAX_ALT - tail.length;
  return (head.length > room ? `${head.slice(0, room - 1).trimEnd()}…` : head) + tail;
}
