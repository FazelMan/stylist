import { z } from 'zod';
import { toAsciiDigits } from './common';

// ---------- enums (docs/02 §3) ----------
export const genderSchema = z.enum(['FEMALE', 'MALE', 'UNISEX']);
export type Gender = z.infer<typeof genderSchema>;
export const ageGroupSchema = z.enum(['ADULT', 'TEEN', 'KIDS']);
export type AgeGroup = z.infer<typeof ageGroupSchema>;
export const productStatusSchema = z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']);
export type ProductStatus = z.infer<typeof productStatusSchema>;
export const garmentKindSchema = z.enum([
  'TOP',
  'BOTTOM',
  'ONE_PIECE',
  'OUTERWEAR',
  'FULL_SET',
  'ACCESSORY',
  'OTHER',
]);
export type GarmentKind = z.infer<typeof garmentKindSchema>;
export const dataSourceSchema = z.enum([
  'MERCHANT_MEASURED',
  'MERCHANT_DECLARED',
  'SIZE_CHART',
  'DIGITAL_TWIN', // M4.3 (ADR 0038): from the brand's 3D garment (CLO, Browzwear, Style3D)
  'AI_EXTRACTED',
  'USER_FEEDBACK',
  'UNKNOWN',
]);
export type DataSource = z.infer<typeof dataSourceSchema>;

// ---------- provenance (CLAUDE.md rule 6, Decision Q68) ----------
/** Higher is more trustworthy (docs/02 §1: MERCHANT_MEASURED > MERCHANT_DECLARED > SIZE_CHART > AI). */
export const SOURCE_PRIORITY: Readonly<Record<DataSource, number>> = {
  MERCHANT_MEASURED: 6,
  MERCHANT_DECLARED: 5,
  // M4.3: the brand's own CAD pattern is more exact than a generic size chart, never above the
  // seller's own table.
  DIGITAL_TWIN: 4,
  SIZE_CHART: 3,
  USER_FEEDBACK: 2,
  AI_EXTRACTED: 1,
  UNKNOWN: 0,
};

export const isMerchantSource = (s: DataSource): boolean =>
  s === 'MERCHANT_MEASURED' || s === 'MERCHANT_DECLARED';

/**
 * Whether a value from `incoming` may replace a stored value from `existing`. A value of lower
 * priority never replaces a higher one: AI or a size chart never overwrites what the merchant
 * entered. The merchant is the authority over the merchant's own values, so a merchant write may
 * replace another merchant value (the service keeps MEASURED when the value is unchanged).
 */
export function canOverwrite(existing: DataSource, incoming: DataSource): boolean {
  if (isMerchantSource(incoming)) return true;
  return SOURCE_PRIORITY[incoming] >= SOURCE_PRIORITY[existing];
}

// ---------- categories ----------
export const categorySchema = z.object({
  id: z.string(),
  nameFa: z.string(),
  parentId: z.string().nullable(),
  garmentKind: garmentKindSchema,
  consumerTryOnAllowed: z.boolean(),
  measurementKeys: z.array(z.string()),
  /** true when no category has this one as parent ("exact category", Decision Q66). */
  isLeaf: z.boolean(),
});
export type CategoryView = z.infer<typeof categorySchema>;

// ---------- measurements ----------
export const MEASUREMENT_KEYS = [
  'length',
  'chest_flat',
  'shoulder',
  'sleeve_length',
  'hem_flat',
  'waist_flat',
  'hip_flat',
  'inseam',
  'leg_opening_flat',
  'rise',
] as const;
export type MeasurementKey = (typeof MEASUREMENT_KEYS)[number];
export type MeasurementRanges = Record<string, { min: number; max: number }>;

/** Decision Q64 defaults; the live values come from Setting `catalog.measurementRanges`. */
export const DEFAULT_MEASUREMENT_RANGES: MeasurementRanges = {
  length: { min: 20, max: 180 },
  chest_flat: { min: 20, max: 90 },
  shoulder: { min: 20, max: 70 },
  sleeve_length: { min: 5, max: 90 },
  hem_flat: { min: 20, max: 120 },
  waist_flat: { min: 15, max: 80 },
  hip_flat: { min: 20, max: 90 },
  inseam: { min: 10, max: 120 },
  leg_opening_flat: { min: 5, max: 50 },
  rise: { min: 10, max: 50 },
};

export function isInRange(ranges: MeasurementRanges, key: string, valueCm: number): boolean {
  const r = ranges[key];
  return r !== undefined && valueCm >= r.min && valueCm <= r.max;
}

// ---------- sizes ----------
const ALPHA_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'];
const ALPHA_ALIASES: Record<string, string> = { XXL: '2XL', XXXL: '3XL', XXXXL: '4XL' };
const FREE_ALIASES = ['FREE', 'FREESIZE', 'FREE SIZE', 'فری', 'فری سایز', 'فری‌سایز', 'تک سایز'];
export const SIZE_SYSTEMS = ['ALPHA', 'EU', 'IR', 'FREE'] as const;
export type SizeSystem = (typeof SIZE_SYSTEMS)[number];

/** Normalizes a typed size: ASCII digits, upper case, XXL → 2XL, every "free size" → FREE. */
export function normalizeSize(input: string): string {
  const s = toAsciiDigits(input).trim().replace(/\s+/g, ' ').toUpperCase();
  if (FREE_ALIASES.includes(s)) return 'FREE';
  return ALPHA_ALIASES[s] ?? s;
}

export const sizeSchema = z
  .string()
  .max(12)
  .transform(normalizeSize)
  .pipe(z.string().regex(/^[A-Z0-9][A-Z0-9./-]{0,11}$/, 'VARIANT_SIZE_INVALID'));

/** Default size system for a normalized size. */
export function sizeSystemOf(size: string): SizeSystem {
  if (size === 'FREE') return 'FREE';
  if (ALPHA_ORDER.includes(size)) return 'ALPHA';
  return /^\d+(\.\d)?$/.test(size) ? 'EU' : 'ALPHA';
}

/** Order of a size within its system (larger number = larger size); null when not comparable. */
export function sizeRank(size: string): number | null {
  const s = normalizeSize(size);
  const alpha = ALPHA_ORDER.indexOf(s);
  if (alpha >= 0) return alpha;
  if (/^\d+(\.\d)?$/.test(s)) return 1000 + Number(s);
  return null;
}

/** Sorts sizes smallest first; sizes that cannot be compared keep their order at the end. */
export function sortSizes(sizes: readonly string[]): string[] {
  return [...sizes]
    .map((s, i) => ({ s, i, r: sizeRank(s) }))
    .sort((a, b) => {
      if (a.r === null && b.r === null) return a.i - b.i;
      if (a.r === null) return 1;
      if (b.r === null) return -1;
      return a.r - b.r;
    })
    .map((x) => x.s);
}

export interface MeasurementCell {
  size: string;
  key: string;
  valueCm: number;
}

export interface MeasurementWarning {
  key: string;
  smallerSize: string;
  largerSize: string;
}

/**
 * Task 3: a larger size with a smaller measurement than a smaller size. Only a warning; FREE and
 * sizes that cannot be ordered are not compared (Decision Q64).
 */
export function measurementWarnings(cells: readonly MeasurementCell[]): MeasurementWarning[] {
  const byKey = new Map<string, MeasurementCell[]>();
  for (const c of cells) {
    if (sizeRank(c.size) === null) continue;
    byKey.set(c.key, [...(byKey.get(c.key) ?? []), c]);
  }
  const warnings: MeasurementWarning[] = [];
  for (const [key, list] of byKey) {
    const sorted = [...list].sort((a, b) => (sizeRank(a.size) ?? 0) - (sizeRank(b.size) ?? 0));
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const cur = sorted[i];
      if (prev && cur && cur.valueCm < prev.valueCm) {
        warnings.push({ key, smallerSize: prev.size, largerSize: cur.size });
      }
    }
  }
  return warnings;
}

// ---------- money (CLAUDE.md rule 4: rial BigInt in the API, toman only in the UI) ----------
export const MIN_PRICE_RIAL = 1000n;
const MAX_PRICE_RIAL = 10n ** 14n;

/** Rial amount carried in JSON as a digit string (JSON has no BigInt). */
export const rialSchema = z
  .string()
  .regex(/^\d{1,15}$/, 'PRICE_INVALID')
  .transform((v) => BigInt(v))
  .refine((v) => v >= MIN_PRICE_RIAL && v <= MAX_PRICE_RIAL, 'PRICE_INVALID');

/** Parses a toman amount as typed (Persian digits, commas, spaces); null when not a whole number. */
export function parseToman(input: string): bigint | null {
  const s = toAsciiDigits(input).replace(/[\s,،٬_]/g, '');
  if (!/^\d{1,14}$/.test(s)) return null;
  return BigInt(s);
}

export const tomanToRial = (toman: bigint): bigint => toman * 10n;
/** Whole toman for display; the UI never shows rial (fractions of a toman are dropped). */
export const rialToToman = (rial: bigint | string): bigint => BigInt(rial) / 10n;

// ---------- structured attributes (docs/02 §2, Decision Q67) ----------
export const ATTRIBUTE_ENUMS = {
  fit: ['SLIM', 'REGULAR', 'RELAXED', 'OVERSIZED'],
  length_class: ['CROPPED', 'REGULAR', 'LONGLINE', 'MIDI', 'MAXI'],
  leg_shape: ['SKINNY', 'SLIM', 'STRAIGHT', 'WIDE', 'FLARED', 'BAGGY'],
  neckline: ['ROUND', 'V', 'SQUARE', 'BOAT', 'TURTLE', 'COLLAR', 'HOODED', 'OFF_SHOULDER', 'OTHER'],
  sleeve_type: ['SLEEVELESS', 'SHORT', 'THREE_QUARTER', 'LONG', 'CAP', 'PUFF', 'OTHER'],
  pattern: ['SOLID', 'STRIPED', 'CHECKED', 'FLORAL', 'PRINT', 'LOGO'],
  closure: ['NONE', 'BUTTON', 'ZIPPER', 'TIE', 'HOOK', 'ELASTIC', 'OTHER'],
  pockets: ['NONE', 'SIDE', 'FRONT', 'BACK', 'SIDE_AND_BACK', 'PATCH', 'OTHER'],
  stretch: ['NONE', 'LOW', 'MEDIUM', 'HIGH'],
  sheerness: ['OPAQUE', 'SEMI_SHEER', 'SHEER'],
  season: ['SPRING_SUMMER', 'FALL_WINTER', 'ALL_SEASON'],
} as const;
export const OCCASIONS = [
  'CASUAL',
  'FORMAL',
  'OFFICE',
  'PARTY',
  'SPORT',
  'HOME',
  'CEREMONY',
] as const;

const materialSchema = z
  .array(
    z.object({
      name: z.string().trim().min(1).max(40),
      pct: z.number().int().min(1).max(100).nullable(),
    }),
  )
  .min(1)
  .max(6)
  .refine((parts) => parts.reduce((a, p) => a + (p.pct ?? 0), 0) <= 100, 'ATTRIBUTE_INVALID');

const enumAttr = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values);

/** Value schema of every attribute key. */
export const attributeValueSchemas = {
  fit: enumAttr(ATTRIBUTE_ENUMS.fit),
  length_class: enumAttr(ATTRIBUTE_ENUMS.length_class),
  leg_shape: enumAttr(ATTRIBUTE_ENUMS.leg_shape),
  neckline: enumAttr(ATTRIBUTE_ENUMS.neckline),
  sleeve_type: enumAttr(ATTRIBUTE_ENUMS.sleeve_type),
  pattern: enumAttr(ATTRIBUTE_ENUMS.pattern),
  closure: enumAttr(ATTRIBUTE_ENUMS.closure),
  pockets: enumAttr(ATTRIBUTE_ENUMS.pockets),
  material: materialSchema,
  stretch: enumAttr(ATTRIBUTE_ENUMS.stretch),
  sheerness: enumAttr(ATTRIBUTE_ENUMS.sheerness),
  season: enumAttr(ATTRIBUTE_ENUMS.season),
  occasion: z.array(z.enum(OCCASIONS)).min(1).max(OCCASIONS.length),
  style_tags: z.array(z.string().trim().min(1).max(30)).min(1).max(10),
} as const;
export type AttributeKey = keyof typeof attributeValueSchemas;
export const ATTRIBUTE_KEYS = Object.keys(attributeValueSchemas) as AttributeKey[];

/** Decision Q66: attributes counted as "main" in the health score, per garment kind. */
export function mainAttributeKeys(kind: GarmentKind): AttributeKey[] {
  switch (kind) {
    case 'TOP':
    case 'ONE_PIECE':
    case 'OUTERWEAR':
      return ['fit', 'length_class', 'pattern', 'material'];
    case 'BOTTOM':
      return ['fit', 'leg_shape', 'pattern', 'material'];
    case 'FULL_SET':
      return ['fit', 'pattern', 'material'];
    case 'ACCESSORY':
    case 'OTHER':
      return ['pattern', 'material'];
  }
}

/**
 * PUT attributes: each key present is the merchant's confirmed value (MERCHANT_DECLARED); null
 * removes it; keys left out are unchanged.
 */
export const putAttributesBody = z.object({
  attributes: z
    .object(
      Object.fromEntries(
        ATTRIBUTE_KEYS.map((k) => [k, attributeValueSchemas[k].nullable().optional()]),
      ) as { [K in AttributeKey]: z.ZodOptional<z.ZodNullable<(typeof attributeValueSchemas)[K]>> },
    )
    .strict(),
});

export const attributeSchema = z.object({
  key: z.string(),
  value: z.unknown(),
  source: dataSourceSchema,
  confidence: z.number(),
  verifiedAt: z.string().nullable(),
});
export type AttributeView = z.infer<typeof attributeSchema>;

// ---------- data health (docs/02 §4, Decision Q66) ----------
export const HEALTH_ITEMS = [
  'title',
  'description',
  'exactCategory',
  'twoImages',
  'imageColors',
  'mainAttributes',
  'measurements',
] as const;
export type HealthItem = (typeof HEALTH_ITEMS)[number];
export type HealthWeights = Record<HealthItem, number>;
export const DEFAULT_HEALTH_WEIGHTS: HealthWeights = {
  title: 10,
  description: 10,
  exactCategory: 10,
  twoImages: 15,
  imageColors: 5,
  mainAttributes: 15,
  measurements: 35,
};

export interface HealthInput {
  title: string;
  description: string | null;
  categoryIsLeaf: boolean;
  garmentKind: GarmentKind;
  measurementKeys: readonly string[];
  /** Approved ORIGINAL images of the product. */
  images: readonly { colorName: string | null }[];
  attributes: readonly { key: string; source: DataSource }[];
  /** Sizes of the available variants. */
  activeSizes: readonly string[];
  measurements: readonly { size: string; key: string }[];
}

export const healthSchema = z.object({
  score: z.number().int(),
  items: z.array(z.object({ item: z.enum(HEALTH_ITEMS), weight: z.number(), done: z.boolean() })),
});
export type HealthView = z.infer<typeof healthSchema>;

export function computeHealth(
  p: HealthInput,
  weights: HealthWeights = DEFAULT_HEALTH_WEIGHTS,
): HealthView {
  const verified = new Set(
    p.attributes.filter((a) => isMerchantSource(a.source)).map((a) => a.key),
  );
  const have = new Set(p.measurements.map((m) => `${m.size}\u0000${m.key}`));
  const sizes = [...new Set(p.activeSizes)];
  const done: Record<HealthItem, boolean> = {
    title: p.title.trim().length >= 3,
    description: (p.description ?? '').trim().length >= 20,
    exactCategory: p.categoryIsLeaf,
    twoImages: p.images.length >= 2,
    imageColors: p.images.length > 0 && p.images.every((i) => !!i.colorName),
    mainAttributes: mainAttributeKeys(p.garmentKind).every((k) => verified.has(k)),
    measurements:
      p.measurementKeys.length === 0
        ? sizes.length > 0
        : sizes.length > 0 &&
          sizes.every((s) => p.measurementKeys.every((k) => have.has(`${s}\u0000${k}`))),
  };
  const items = HEALTH_ITEMS.map((item) => ({ item, weight: weights[item], done: done[item] }));
  const score = items.reduce((a, i) => a + (i.done ? i.weight : 0), 0);
  return { score: Math.round(score), items };
}

/**
 * docs/02 §4 "verified size" badge: every available size has every measurement key from a
 * merchant source.
 */
export function isSizeVerified(
  measurementKeys: readonly string[],
  activeSizes: readonly string[],
  measurements: readonly { size: string; key: string; source: DataSource }[],
): boolean {
  if (measurementKeys.length === 0 || activeSizes.length === 0) return false;
  const merchant = new Set(
    measurements.filter((m) => isMerchantSource(m.source)).map((m) => `${m.size}\u0000${m.key}`),
  );
  return activeSizes.every((s) => measurementKeys.every((k) => merchant.has(`${s}\u0000${k}`)));
}
