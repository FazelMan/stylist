import { z } from 'zod';
import type { FitEvidence } from './returns';
import { type DataSource, type Gender, normalizeSize, sortSizes } from './catalog';

/**
 * Size advice (phase-2 M2.3, ADR 0022). A pure function that runs in the shopper's browser: body
 * measurements never leave the device. It compares the garment (flat measurements x 2 =
 * circumference) with the body: ease = garment - body, judged against the standard ease of the
 * category group and fit, widened by stretch. Every result carries an uncertainty range and a
 * coded confidence; never a percentage or a guarantee (M2.3 item 4).
 */

// ---------- profile (stored only in the shopper's browser) ----------

const cm = (min: number, max: number) => z.number().min(min).max(max);

export const SIZE_PROFILE_GENDERS = ['FEMALE', 'MALE'] as const;

export const sizeReferenceSchema = z.discriminatedUnion('kind', [
  /** «سایزی که به تنم خوب است»: a usual size label (ALPHA or EU); brand kept for later. */
  z.object({
    kind: z.literal('SIZE'),
    size: z.string().trim().min(1).max(12),
    brand: z.string().trim().max(40).optional(),
  }),
  /** Flat measurements of a garment of the shopper's own that fits well. */
  z.object({
    kind: z.literal('GARMENT'),
    measurements: z.record(z.string(), cm(5, 180)),
  }),
]);
export type SizeReference = z.infer<typeof sizeReferenceSchema>;

export const sizeProfileSchema = z.object({
  gender: z.enum(SIZE_PROFILE_GENDERS).optional(),
  heightCm: cm(120, 220).optional(),
  weightKg: cm(30, 200).optional(),
  chestCm: cm(60, 170).optional(),
  waistCm: cm(45, 170).optional(),
  hipCm: cm(60, 180).optional(),
  reference: sizeReferenceSchema.optional(),
});
export type SizeProfile = z.infer<typeof sizeProfileSchema>;

/** localStorage key of the profile (ADR 0022: on the device only). */
export const SIZE_PROFILE_STORAGE_KEY = 'stylist.sizeProfile.v1';

// ---------- product side ----------

/** What the engine needs from a product; `PublicProduct` fits it as is. */
export interface SizingProduct {
  categoryId: string;
  gender: Gender;
  sizes: readonly string[];
  measurements: readonly { size: string; key: string; valueCm: number; source: DataSource }[];
  attributes: readonly { key: string; value: unknown }[];
  /**
   * M3.3 (ADR 0031): sizes the size model says run small or large (feedback and returns); the
   * advice weighs them with the measurements. Absent = measurements only.
   */
  fitEvidence?: readonly FitEvidence[];
}

export const FITS = ['SLIM', 'REGULAR', 'RELAXED', 'OVERSIZED'] as const;
export type Fit = (typeof FITS)[number];
const STRETCHES = ['NONE', 'LOW', 'MEDIUM', 'HIGH'] as const;
type Stretch = (typeof STRETCHES)[number];

type Group = 'TOP' | 'OUTER' | 'BOTTOM' | 'DRESS' | 'JUMPSUIT';
/** Body circumferences the engine compares; each maps to a flat garment key. */
export const BODY_KEYS = ['chest', 'waist', 'hip'] as const;
export type BodyKey = (typeof BODY_KEYS)[number];
const FLAT_KEY: Record<BodyKey, string> = {
  chest: 'chest_flat',
  waist: 'waist_flat',
  hip: 'hip_flat',
};

/** Category group, or null when there is no advice (sets, accessories, restricted, unknown). */
export function sizingGroup(categoryId: string): Group | null {
  const [root, leaf] = categoryId.split('.');
  if (root === 'top') return 'TOP';
  if (root === 'outer') return 'OUTER';
  if (root === 'bottom') return 'BOTTOM';
  if (root === 'one') return leaf === 'jumpsuit' ? 'JUMPSUIT' : 'DRESS';
  return null;
}

const KEYS_OF: Record<Group, readonly BodyKey[]> = {
  TOP: ['chest'],
  OUTER: ['chest'],
  BOTTOM: ['waist', 'hip'],
  DRESS: ['chest', 'waist', 'hip'],
  JUMPSUIT: ['chest', 'waist'],
};

type Range = readonly [number, number];
type FitRanges = Record<Fit, Range>;
/**
 * [پیکربندی] Ease (garment circumference - body circumference, cm) that fits, per key and fit.
 * Woven tops (shirts, blouses) need more ease than knits; outerwear is worn over clothes.
 */
const KNIT_CHEST: FitRanges = {
  SLIM: [0, 6],
  REGULAR: [6, 14],
  RELAXED: [12, 22],
  OVERSIZED: [20, 44],
};
const WOVEN_CHEST: FitRanges = {
  SLIM: [6, 12],
  REGULAR: [12, 22],
  RELAXED: [18, 30],
  OVERSIZED: [28, 50],
};
const OUTER_CHEST: FitRanges = {
  SLIM: [10, 16],
  REGULAR: [16, 26],
  RELAXED: [22, 34],
  OVERSIZED: [32, 56],
};
const WOVEN_TOPS = new Set(['top.shirt', 'top.blouse']);
const BOTTOM_WAIST: FitRanges = {
  SLIM: [-1, 3],
  REGULAR: [0, 5],
  RELAXED: [2, 8],
  OVERSIZED: [4, 14],
};
const BOTTOM_HIP: FitRanges = {
  SLIM: [0, 6],
  REGULAR: [3, 10],
  RELAXED: [6, 16],
  OVERSIZED: [12, 30],
};
const DRESS_WAIST: FitRanges = {
  SLIM: [1, 6],
  REGULAR: [3, 12],
  RELAXED: [8, 20],
  OVERSIZED: [16, 40],
};
const DRESS_HIP: FitRanges = {
  SLIM: [2, 8],
  REGULAR: [4, 14],
  RELAXED: [10, 22],
  OVERSIZED: [18, 40],
};
function easeRange(categoryId: string, group: Group, key: BodyKey, fit: Fit): Range | undefined {
  const leaf = categoryId.split('.').slice(0, 2).join('.');
  const chest = group === 'OUTER' ? OUTER_CHEST : WOVEN_TOPS.has(leaf) ? WOVEN_CHEST : KNIT_CHEST;
  const table: Partial<Record<BodyKey, FitRanges>> =
    group === 'BOTTOM'
      ? { waist: BOTTOM_WAIST, hip: BOTTOM_HIP }
      : { chest, waist: DRESS_WAIST, hip: DRESS_HIP };
  return table[key]?.[fit];
}
/** [پیکربندی] Stretch lowers the floor of the range (a stretchy garment may be smaller). */
const STRETCH_FLOOR: Record<Stretch, number> = { NONE: 0, LOW: 1, MEDIUM: 3, HIGH: 6 };

/** [پیکربندی] Uncertainty (cm, flat) of a garment measurement by its source. */
const SOURCE_UNCERTAINTY: Record<DataSource, number> = {
  MERCHANT_MEASURED: 1,
  MERCHANT_DECLARED: 1.5,
  DIGITAL_TWIN: 1.5,
  SIZE_CHART: 2,
  USER_FEEDBACK: 3,
  AI_EXTRACTED: 4,
  UNKNOWN: 5,
};
/** [پیکربندی] Uncertainty (cm) of a body circumference by where it came from. */
const BODY_UNCERTAINTY = { ENTERED: 2, FROM_SIZE: 5, ESTIMATED: 6 } as const;
type BodyOrigin = keyof typeof BODY_UNCERTAINTY;
/** A too-tight garment is worse than a too-loose one by this factor when scoring a size. */
const TIGHT_WEIGHT = 1.5;
/** [پیکربندی] Garment reference: a difference within this many cm (flat) is «similar». */
const REFERENCE_SIMILAR_FLAT = 1.5;
const LENGTH_KEYS = new Set(['length', 'sleeve_length', 'inseam', 'rise']);

// ---------- body ----------

/**
 * [پیکربندی] Standard body circumferences of a usual size (cm), for «سایز معمول من». EU sizes map
 * onto these rows (women 32..48, men 42..58 in steps of 2).
 */
const BODY_BY_SIZE: Record<'FEMALE' | 'MALE', Record<string, Record<BodyKey, number>>> = {
  FEMALE: {
    XXS: { chest: 76, waist: 59, hip: 84 },
    XS: { chest: 80, waist: 63, hip: 88 },
    S: { chest: 85, waist: 68, hip: 93 },
    M: { chest: 90, waist: 73, hip: 98 },
    L: { chest: 96, waist: 79, hip: 104 },
    XL: { chest: 102, waist: 85, hip: 110 },
    '2XL': { chest: 108, waist: 92, hip: 116 },
    '3XL': { chest: 115, waist: 100, hip: 123 },
  },
  MALE: {
    XS: { chest: 84, waist: 70, hip: 86 },
    S: { chest: 90, waist: 76, hip: 92 },
    M: { chest: 98, waist: 84, hip: 100 },
    L: { chest: 106, waist: 92, hip: 108 },
    XL: { chest: 114, waist: 100, hip: 116 },
    '2XL': { chest: 122, waist: 108, hip: 124 },
    '3XL': { chest: 130, waist: 116, hip: 132 },
  },
};
const EU_TO_ALPHA: Record<'FEMALE' | 'MALE', Record<string, string>> = {
  FEMALE: {
    '32': 'XXS',
    '34': 'XS',
    '36': 'S',
    '38': 'M',
    '40': 'L',
    '42': 'XL',
    '44': '2XL',
    '46': '3XL',
  },
  MALE: {
    '44': 'XS',
    '46': 'S',
    '48': 'M',
    '50': 'L',
    '52': 'XL',
    '54': '2XL',
    '56': '3XL',
  },
};

/**
 * Standard body circumferences of a usual size (ALPHA or EU), or undefined for an unknown size.
 * ADR 0079: the studio dresses a model of this body size.
 */
export function bodyForSize(
  gender: 'FEMALE' | 'MALE',
  size: string,
): Record<BodyKey, number> | undefined {
  const s = normalizeSize(size);
  const row = BODY_BY_SIZE[gender][EU_TO_ALPHA[gender][s] ?? s];
  return row ? { ...row } : undefined;
}

/**
 * [پیکربندی] Rough circumferences from height and weight (adult anthropometric averages);
 * marked ESTIMATED, so the advice is never more than low confidence.
 */
function estimate(
  heightCm: number,
  weightKg: number,
  gender: 'FEMALE' | 'MALE',
): Record<BodyKey, number> {
  const female = gender === 'FEMALE';
  return {
    chest: 30 + 0.6 * weightKg + 0.12 * heightCm + (female ? 2 : 0),
    waist: 0.9 * weightKg + 0.15 * heightCm - 10 - (female ? 4 : 0),
    hip: 0.6 * weightKg + 0.3 * heightCm + (female ? 8 : 0),
  };
}

interface BodyValue {
  cm: number;
  origin: BodyOrigin;
}

function profileGender(profile: SizeProfile, product: SizingProduct): 'FEMALE' | 'MALE' {
  if (profile.gender) return profile.gender;
  return product.gender === 'MALE' ? 'MALE' : 'FEMALE';
}

/** Body circumferences: entered first, then the usual size, then height and weight. */
export function bodyOf(
  profile: SizeProfile,
  product: SizingProduct,
): Partial<Record<BodyKey, BodyValue>> {
  const gender = profileGender(profile, product);
  const entered: Partial<Record<BodyKey, number>> = {
    chest: profile.chestCm,
    waist: profile.waistCm,
    hip: profile.hipCm,
  };
  let fromSize: Record<BodyKey, number> | undefined;
  if (profile.reference?.kind === 'SIZE') {
    const s = normalizeSize(profile.reference.size);
    fromSize = BODY_BY_SIZE[gender][EU_TO_ALPHA[gender][s] ?? s];
  }
  const est =
    profile.heightCm !== undefined && profile.weightKg !== undefined
      ? estimate(profile.heightCm, profile.weightKg, gender)
      : undefined;
  const out: Partial<Record<BodyKey, BodyValue>> = {};
  for (const k of BODY_KEYS) {
    const e = entered[k];
    if (e !== undefined) out[k] = { cm: e, origin: 'ENTERED' };
    else if (fromSize) out[k] = { cm: fromSize[k], origin: 'FROM_SIZE' };
    else if (est) out[k] = { cm: est[k], origin: 'ESTIMATED' };
  }
  return out;
}

// ---------- result ----------

export const FIT_LABELS = ['TIGHT', 'FIT', 'LOOSE', 'SHORTER', 'SIMILAR', 'LONGER'] as const;
export type FitLabel = (typeof FIT_LABELS)[number];
export const SIZE_CONFIDENCES = ['HIGH', 'MEDIUM', 'LOW'] as const;
export type SizeConfidence = (typeof SIZE_CONFIDENCES)[number];
/** Why the confidence is not high; shown to the shopper as a sentence each. */
export const CONFIDENCE_REASONS = [
  'BODY_ESTIMATED',
  'BODY_FROM_SIZE',
  'GARMENT_REFERENCE',
  'MEASUREMENTS_DECLARED',
  'MEASUREMENTS_ESTIMATED',
  'FIT_UNKNOWN',
  /** M3.3: feedback and returns moved the suggestion off what the measurements alone say. */
  'FEEDBACK_ADJUSTED',
] as const;
export type ConfidenceReason = (typeof CONFIDENCE_REASONS)[number];
/** Why there is no advice. */
export const NO_ADVICE_REASONS = ['CATEGORY', 'NO_MEASUREMENTS', 'NEED_BODY'] as const;
export type NoAdviceReason = (typeof NO_ADVICE_REASONS)[number];

export interface SizeCheck {
  /** Body key (chest, waist, hip) or, for a garment reference, the flat garment key. */
  key: string;
  label: FitLabel;
  /** Ease (body) or difference to the reference garment (flat), rounded to whole cm. */
  diffCm: number;
  /** Uncertainty range of diffCm. */
  lowCm: number;
  highCm: number;
}

export interface SizeVerdict {
  size: string;
  checks: SizeCheck[];
  score: number;
}

export type SizeAdvice =
  | {
      ok: true;
      size: string;
      /** The better neighbor of `size`, if there is one. */
      second: string | null;
      confidence: SizeConfidence;
      reasons: ConfidenceReason[];
      fit: Fit;
      fitAssumed: boolean;
      mode: 'BODY' | 'GARMENT';
      /** The check that decided (for the sentence «دور سینه در M حدود ۴ سانت...»). */
      because: SizeCheck;
      sizes: SizeVerdict[];
    }
  | { ok: false; reason: NoAdviceReason };

function attr<T extends string>(p: SizingProduct, key: string, allowed: readonly T[]): T | null {
  const v = p.attributes.find((a) => a.key === key)?.value;
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : null;
}

const round = (x: number) => Math.round(x);

function measurement(p: SizingProduct, size: string, key: string) {
  return p.measurements.find((m) => m.size === size && m.key === key);
}

function sourceReason(sources: DataSource[]): ConfidenceReason | null {
  if (sources.some((s) => s === 'AI_EXTRACTED' || s === 'UNKNOWN' || s === 'USER_FEEDBACK'))
    return 'MEASUREMENTS_ESTIMATED';
  if (sources.some((s) => s !== 'MERCHANT_MEASURED')) return 'MEASUREMENTS_DECLARED';
  return null;
}

/** [پیکربندی] Score of a size the model is sure runs small or large (≈ 2 cm too tight). */
const EVIDENCE_PENALTY = 8;

/**
 * M3.3: sizes the size model is sure run small (or large) score as that much tighter (looser).
 * Returns the best size by the measurements alone, to tell when the evidence moved the advice.
 */
function withEvidence(verdicts: SizeVerdict[], evidence: readonly FitEvidence[] | undefined) {
  const measuredBest = pick(verdicts).best.size;
  // Verdicts are in size order: a size that runs small makes it and every smaller size tighter
  // than measured; one that runs large, it and every larger size looser.
  verdicts.forEach((v, i) => {
    const e = evidence?.find((f) => f.size === v.size);
    if (e?.runs !== 'SMALL' && e?.runs !== 'LARGE') return;
    const hit = e.runs === 'SMALL' ? verdicts.slice(0, i + 1) : verdicts.slice(i);
    for (const h of hit) h.score += EVIDENCE_PENALTY * e.probability;
  });
  return measuredBest;
}

function confidenceOf(reasons: ConfidenceReason[]): SizeConfidence {
  if (reasons.length === 0) return 'HIGH';
  const low: ConfidenceReason[] = ['BODY_ESTIMATED', 'BODY_FROM_SIZE', 'MEASUREMENTS_ESTIMATED'];
  return reasons.some((r) => low.includes(r)) ? 'LOW' : 'MEDIUM';
}

function pick(verdicts: SizeVerdict[]): { best: SizeVerdict; second: string | null } {
  let bestIndex = 0;
  verdicts.forEach((v, i) => {
    if (v.score < (verdicts[bestIndex]?.score ?? Infinity)) bestIndex = i;
  });
  const best = verdicts[bestIndex] as SizeVerdict;
  const neighbors = [verdicts[bestIndex - 1], verdicts[bestIndex + 1]].filter(
    (v): v is SizeVerdict => v !== undefined,
  );
  neighbors.sort((a, b) => a.score - b.score);
  return { best, second: neighbors[0]?.size ?? null };
}

/** The check that explains the choice: the worst misfit, else the first key of the group. */
function decisive(v: SizeVerdict): SizeCheck {
  const off = v.checks.filter((c) => c.label !== 'FIT' && c.label !== 'SIMILAR');
  const list = off.length > 0 ? off : v.checks;
  return list.reduce((a, b) => (Math.abs(b.diffCm) > Math.abs(a.diffCm) ? b : a));
}

function adviseByGarment(
  p: SizingProduct,
  sizes: string[],
  ref: Record<string, number>,
  fit: Fit,
  fitAssumed: boolean,
): SizeAdvice {
  const keys = Object.keys(ref).filter((k) => p.measurements.some((m) => m.key === k));
  const verdicts: SizeVerdict[] = [];
  const sources: DataSource[] = [];
  for (const size of sizes) {
    const checks: SizeCheck[] = [];
    let score = 0;
    for (const key of keys) {
      const m = measurement(p, size, key);
      const mine = ref[key];
      if (!m || mine === undefined) continue;
      sources.push(m.source);
      const diff = m.valueCm - mine;
      const u = Math.hypot(SOURCE_UNCERTAINTY[m.source], 1);
      const isLength = LENGTH_KEYS.has(key);
      const label: FitLabel =
        Math.abs(diff) <= REFERENCE_SIMILAR_FLAT
          ? 'SIMILAR'
          : diff < 0
            ? isLength
              ? 'SHORTER'
              : 'TIGHT'
            : isLength
              ? 'LONGER'
              : 'LOOSE';
      // Width counts more than length; a narrower garment counts more than a wider one.
      const off = Math.max(0, Math.abs(diff) - REFERENCE_SIMILAR_FLAT);
      score += off * (isLength ? 0.5 : diff < 0 ? TIGHT_WEIGHT : 1);
      checks.push({
        key,
        label,
        diffCm: round(diff),
        lowCm: round(diff - u),
        highCm: round(diff + u),
      });
    }
    if (checks.length === keys.length && checks.length > 0) verdicts.push({ size, checks, score });
  }
  if (verdicts.length === 0) return { ok: false, reason: 'NO_MEASUREMENTS' };
  const measuredBest = withEvidence(verdicts, p.fitEvidence);
  const { best, second } = pick(verdicts);
  const reasons: ConfidenceReason[] = ['GARMENT_REFERENCE'];
  if (best.size !== measuredBest) reasons.push('FEEDBACK_ADJUSTED');
  const fromSource = sourceReason(sources);
  if (fromSource) reasons.push(fromSource);
  return {
    ok: true,
    size: best.size,
    second,
    confidence: confidenceOf(reasons),
    reasons,
    fit,
    fitAssumed,
    mode: 'GARMENT',
    because: decisive(best),
    sizes: verdicts,
  };
}

/**
 * Advice for one product and one profile. Sizes are judged in size order; only sizes with every
 * needed measurement take part.
 */
export function adviseSize(product: SizingProduct, profile: SizeProfile): SizeAdvice {
  const group = sizingGroup(product.categoryId);
  if (!group) return { ok: false, reason: 'CATEGORY' };
  if (product.measurements.length === 0) return { ok: false, reason: 'NO_MEASUREMENTS' };
  const knownFit = attr(product, 'fit', FITS);
  const fit = knownFit ?? 'REGULAR';
  const stretch = attr(product, 'stretch', STRETCHES) ?? 'NONE';
  const sizes = sortSizes([...new Set(product.sizes)]);

  if (profile.reference?.kind === 'GARMENT') {
    return adviseByGarment(product, sizes, profile.reference.measurements, fit, knownFit === null);
  }

  const body = bodyOf(profile, product);
  const keys = KEYS_OF[group].filter(
    (k) => body[k] !== undefined && product.measurements.some((m) => m.key === FLAT_KEY[k]),
  );
  if (keys.length === 0) {
    const anyMeasured = KEYS_OF[group].some((k) =>
      product.measurements.some((m) => m.key === FLAT_KEY[k]),
    );
    return { ok: false, reason: anyMeasured ? 'NEED_BODY' : 'NO_MEASUREMENTS' };
  }

  const verdicts: SizeVerdict[] = [];
  const sources: DataSource[] = [];
  for (const size of sizes) {
    const checks: SizeCheck[] = [];
    let score = 0;
    for (const k of keys) {
      const m = measurement(product, size, FLAT_KEY[k]);
      const b = body[k];
      const range = easeRange(product.categoryId, group, k, fit);
      if (!m || !b || !range) continue;
      sources.push(m.source);
      const ease = m.valueCm * 2 - b.cm;
      const lo = range[0] - STRETCH_FLOOR[stretch];
      const hi = range[1];
      const u = Math.hypot(SOURCE_UNCERTAINTY[m.source] * 2, BODY_UNCERTAINTY[b.origin]);
      const label: FitLabel = ease < lo ? 'TIGHT' : ease > hi ? 'LOOSE' : 'FIT';
      const mid = (lo + hi) / 2;
      score +=
        (ease < lo ? (lo - ease) * TIGHT_WEIGHT : ease > hi ? ease - hi : 0) +
        Math.abs(ease - mid) * 0.01;
      checks.push({
        key: k,
        label,
        diffCm: round(ease),
        lowCm: round(ease - u),
        highCm: round(ease + u),
      });
    }
    if (checks.length === keys.length) verdicts.push({ size, checks, score });
  }
  if (verdicts.length === 0) return { ok: false, reason: 'NO_MEASUREMENTS' };
  const measuredBest = withEvidence(verdicts, product.fitEvidence);
  const { best, second } = pick(verdicts);

  const reasons: ConfidenceReason[] = [];
  const origins = keys.map((k) => body[k]?.origin);
  if (origins.includes('ESTIMATED')) reasons.push('BODY_ESTIMATED');
  if (origins.includes('FROM_SIZE')) reasons.push('BODY_FROM_SIZE');
  const fromSource = sourceReason(sources);
  if (fromSource) reasons.push(fromSource);
  if (knownFit === null) reasons.push('FIT_UNKNOWN');
  if (best.size !== measuredBest) reasons.push('FEEDBACK_ADJUSTED');
  return {
    ok: true,
    size: best.size,
    second,
    confidence: confidenceOf(reasons),
    reasons,
    fit,
    fitAssumed: knownFit === null,
    mode: 'BODY',
    because: decisive(best),
    sizes: verdicts,
  };
}

/** Steps between two sizes of the same product's size list (golden-set metric); null if unknown. */
export function sizeDistance(sizes: readonly string[], a: string, b: string): number | null {
  const order = sortSizes([...new Set(sizes)]);
  const i = order.indexOf(a);
  const j = order.indexOf(b);
  return i < 0 || j < 0 ? null : Math.abs(i - j);
}
