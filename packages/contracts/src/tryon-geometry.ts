import type { GarmentKind } from './catalog';

/**
 * Geometry plan of a try-on (M3.2, ADR 0030): where the garment's hem falls on a person of a given
 * height, from the garment's real length (or inseam). Mirror of the worker's
 * `ai_worker/ai/geometry.py`; both are checked against one fixture
 * (`apps/ai-worker/tests/fixtures/hem_plan_parity.json`).
 */
export const GEOMETRY_VERSION = 'hem-2026-12-08.1';

/** Heights of body landmarks as a share of stature (standard adult proportions). */
const SHOULDER = 0.818;
const WAIST = 0.62;
const CROTCH = 0.47;
export const HEM_LANDMARKS = [
  [0.66, 'BELOW_BUST'],
  [0.6, 'WAIST'],
  [0.55, 'HIGH_HIP'],
  [0.5, 'HIP'],
  [0.44, 'UPPER_THIGH'],
  [0.38, 'MID_THIGH'],
  [0.31, 'ABOVE_KNEE'],
  [0.27, 'KNEE'],
  [0.21, 'BELOW_KNEE'],
  [0.15, 'MID_CALF'],
  [0.07, 'ABOVE_ANKLE'],
  [0, 'ANKLE'],
] as const;
export type HemLandmark = (typeof HEM_LANDMARKS)[number][1];
const TOP_KINDS: ReadonlySet<string> = new Set(['TOP', 'ONE_PIECE', 'OUTERWEAR', 'FULL_SET']);

export interface HemPlan {
  /** Height of the hem above the floor (cm, one decimal). */
  hemCm: number;
  /** hemCm over the height (4 decimals). */
  share: number;
  landmark: HemLandmark;
}

/** Round half to even, as Python's round() does (the parity fixture is made in Python). */
const round = (x: number, digits: number) => {
  const f = 10 ** digits;
  const v = x * f;
  const r = Math.round(v);
  const tie = Math.abs(v - Math.trunc(v)) === 0.5;
  return (tie && r % 2 !== 0 ? r - 1 : r) / f;
};

/** Tops hang from the shoulder; bottoms from the crotch (inseam) or the waist (length). */
export function hemPlan(
  kind: GarmentKind | null,
  m: { length?: number | null; inseam?: number | null },
  heightCm: number | null,
): HemPlan | null {
  if (!kind || !heightCm || heightCm <= 0) return null;
  let hem: number;
  if (TOP_KINDS.has(kind) && m.length) hem = SHOULDER * heightCm - m.length;
  else if (kind === 'BOTTOM' && m.inseam) hem = CROTCH * heightCm - m.inseam;
  else if (kind === 'BOTTOM' && m.length) hem = WAIST * heightCm - m.length;
  else return null;
  hem = Math.max(0, hem);
  const share = hem / heightCm;
  let best: (typeof HEM_LANDMARKS)[number] = HEM_LANDMARKS[0];
  for (const lm of HEM_LANDMARKS) {
    // Strictly smaller: on a tie the first (upper) landmark wins, as Python's min() does.
    if (Math.abs(lm[0] - share) < Math.abs(best[0] - share)) best = lm;
  }
  return { hemCm: round(hem, 1), share: round(share, 4), landmark: best[1] };
}

/** Shoulder-to-wrist length as a share of stature. */
const ARM = 0.32;
/** Upper bound of sleeve length over arm length, and where the sleeve ends. */
export const SLEEVE_ENDS = [
  [0.2, 'CAP'],
  [0.45, 'UPPER_ARM'],
  [0.6, 'ELBOW'],
  [0.85, 'THREE_QUARTER'],
  [1.08, 'WRIST'],
  [Number.POSITIVE_INFINITY, 'PAST_WRIST'],
] as const;
export type SleeveEnd = (typeof SLEEVE_ENDS)[number][1];

/** Where a sleeve ends on this person's arm (sleeve length is measured from the shoulder). */
export function sleevePlan(
  kind: GarmentKind | null,
  sleeveCm: number | null,
  heightCm: number | null,
): { ratio: number; end: SleeveEnd } | null {
  if (!kind || !TOP_KINDS.has(kind) || !sleeveCm || !heightCm || heightCm <= 0) return null;
  const ratio = sleeveCm / (ARM * heightCm);
  const end = SLEEVE_ENDS.find((e) => ratio < e[0])?.[1] ?? 'PAST_WRIST';
  return { ratio: round(ratio, 4), end };
}
