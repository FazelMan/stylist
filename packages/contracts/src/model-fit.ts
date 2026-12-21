import { type GarmentKind, normalizeSize, sortSizes } from './catalog';
import { type BodyKey, type SizingProduct, adviseSize, bodyForSize, sizeDistance } from './sizing';
import { type HemLandmark, type SleeveEnd, hemPlan, sleevePlan } from './tryon-geometry';

/**
 * «پوشاندن بر اساس سایز تن مدل» (owner request 2026-12-21, ADR 0079): the studio shows a garment
 * of one size on a model of a known body size, so a size larger sits loose and a size smaller
 * sits snug, the hem falls where that size's length reaches on the model's height.
 *
 * Pure and shared by the API (the job's structured input) and the panel (the preview sentence).
 * Every value is an estimate from standard body tables (marked so in the UI, never certain).
 */

/** Body sizes a model may have (the standard table of the size advice, ADR 0022). */
export const MODEL_BODY_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'] as const;
export type ModelBodySize = (typeof MODEL_BODY_SIZES)[number];

type BodyShape = 'SLIM' | 'AVERAGE' | 'ATHLETIC' | 'CURVY' | 'PLUS';
type ModelGender = 'FEMALE' | 'MALE';

/** [پیکربندی] Usual body size of a model's build, when the merchant did not set one. */
const SIZE_OF_SHAPE: Record<ModelGender, Record<BodyShape, ModelBodySize>> = {
  FEMALE: { SLIM: 'S', AVERAGE: 'M', ATHLETIC: 'M', CURVY: 'L', PLUS: '2XL' },
  MALE: { SLIM: 'S', AVERAGE: 'M', ATHLETIC: 'L', CURVY: 'L', PLUS: '2XL' },
};

/** [پیکربندی] A build changes the silhouette of its size row a little (cm of circumference). */
const SHAPE_DELTA: Partial<Record<BodyShape, Partial<Record<BodyKey, number>>>> = {
  CURVY: { waist: -3, hip: 4 },
  ATHLETIC: { chest: 3, waist: -3 },
};

/** The model's usual body size: the merchant's choice, else from the build (AVERAGE = M). */
export function modelBodySize(
  gender: ModelGender,
  bodyShape: BodyShape | null,
  chosen: ModelBodySize | null = null,
): ModelBodySize {
  return chosen ?? SIZE_OF_SHAPE[gender][bodyShape ?? 'AVERAGE'];
}

/** Body circumferences (cm) of a model of this size and build. */
export function modelBody(
  gender: ModelGender,
  size: ModelBodySize,
  bodyShape: BodyShape | null,
): Record<BodyKey, number> {
  const row = bodyForSize(gender, size) ??
    bodyForSize(gender, 'M') ?? { chest: 0, waist: 0, hip: 0 };
  const delta = SHAPE_DELTA[bodyShape ?? 'AVERAGE'] ?? {};
  return {
    chest: row.chest + (delta.chest ?? 0),
    waist: row.waist + (delta.waist ?? 0),
    hip: row.hip + (delta.hip ?? 0),
  };
}

export const EASE_LABELS = ['TIGHT', 'FIT', 'LOOSE'] as const;
export type EaseLabel = (typeof EASE_LABELS)[number];

export interface ModelFit {
  /** The size the model wears (null: the product has no sizes). */
  wornSize: string | null;
  modelSize: ModelBodySize;
  /** The size that suits this model by the measurements (null: no measurements to judge). */
  bestSize: string | null;
  /** Size steps from bestSize: +1 = one size larger than suits the model, -1 = smaller. */
  step: number | null;
  /** How the worn size sits at each body key (ease = garment − body circumference, cm). */
  ease: { key: BodyKey; label: EaseLabel; diffCm: number }[];
  hem: HemLandmark | null;
  sleeve: SleeveEnd | null;
  /** The worn size's own lengths (cm), sent to the worker for the geometry plan. */
  lengths: {
    lengthCm: number | null;
    inseamCm: number | null;
    sleeveCm: number | null;
    legOpeningCm: number | null;
  };
}

export interface ModelFitInput {
  product: SizingProduct;
  garmentKind: GarmentKind | null;
  /** The size to show; null = the product's «مدل سایز … پوشیده», else the best size. */
  size: string | null;
  modelWearsSize: string | null;
  model: {
    gender: ModelGender;
    heightCm: number | null;
    bodyShape: BodyShape | null;
    bodySize: ModelBodySize | null;
  };
}

/** The worn size, its fit on the model's body and where its hem and sleeves end. */
export function modelFit(input: ModelFitInput): ModelFit {
  const { product, model } = input;
  const modelSize = modelBodySize(model.gender, model.bodyShape, model.bodySize);
  const body = modelBody(model.gender, modelSize, model.bodyShape);
  const advice = adviseSize(product, {
    gender: model.gender,
    chestCm: body.chest,
    waistCm: body.waist,
    hipCm: body.hip,
  });
  const sizes = sortSizes([...new Set(product.sizes)]);
  const wanted = input.size ?? input.modelWearsSize;
  const normalized = wanted === null ? null : normalizeSize(wanted);
  const wornSize =
    (normalized !== null && sizes.includes(normalized) ? normalized : null) ??
    (advice.ok ? advice.size : null) ??
    sizes[Math.floor((sizes.length - 1) / 2)] ??
    null;
  const bestSize = advice.ok ? advice.size : null;
  const step =
    wornSize !== null && bestSize !== null
      ? (() => {
          const d = sizeDistance(sizes, bestSize, wornSize);
          if (d === null) return null;
          return sizes.indexOf(wornSize) >= sizes.indexOf(bestSize) ? d : -d;
        })()
      : null;
  const verdict = advice.ok ? advice.sizes.find((v) => v.size === wornSize) : undefined;
  const ease = (verdict?.checks ?? []).flatMap((c) =>
    c.label === 'TIGHT' || c.label === 'FIT' || c.label === 'LOOSE'
      ? [{ key: c.key as BodyKey, label: c.label, diffCm: c.diffCm }]
      : [],
  );
  const of = (key: string) =>
    wornSize === null
      ? null
      : (product.measurements.find((m) => m.size === wornSize && m.key === key)?.valueCm ?? null);
  const lengths = {
    lengthCm: of('length'),
    inseamCm: of('inseam'),
    sleeveCm: of('sleeve_length'),
    legOpeningCm: of('leg_opening_flat'),
  };
  const hem = hemPlan(
    input.garmentKind,
    { length: lengths.lengthCm, inseam: lengths.inseamCm },
    model.heightCm,
  );
  const sleeve = sleevePlan(input.garmentKind, lengths.sleeveCm, model.heightCm);
  return {
    wornSize,
    modelSize,
    bestSize,
    step,
    ease,
    hem: hem?.landmark ?? null,
    sleeve: sleeve?.end ?? null,
    lengths,
  };
}
