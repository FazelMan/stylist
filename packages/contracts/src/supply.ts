import { z } from 'zod';
import { sortSizes } from './catalog';
import { defineEndpoint, noBody } from './endpoint';
import { adviceArmSchema } from './returns';

// M4.5 (ADR 0040): intelligence for production and supply. Every number here is an estimate from
// the shop's own data and is shown as one (a range and a confidence level, never a single
// certain figure); the only «reduction» claim is the one measured by the M3.3 A/B test.

export const FORECAST_HISTORY_WEEKS = 12;
export const FORECAST_HORIZON_WEEKS = 4;
/** Fewer weeks of history, or fewer sold units, than this: LOW confidence. */
export const FORECAST_MIN_WEEKS = 8;
export const FORECAST_MIN_UNITS = 10;
/** Interest weights of the demand signal: a try-on or an order click says more than a view. */
export const SIGNAL_WEIGHTS = { view: 1, search: 4, tryon: 3, click: 5 } as const;

export type Confidence = 'LOW' | 'MEDIUM' | 'HIGH';

export interface WeeklySeries {
  /** Oldest first, one value per week. */
  units: number[];
  views: number[];
  tryons: number[];
  clicks: number[];
  /** Clicks on the product in platform search results (optional: older callers have none). */
  searches?: number[];
  /** Units returned (any reason) in each week. */
  returns: number[];
}

/** Damped Holt (level + damped trend) forecast of a weekly series, `h` weeks ahead (sum). */
export function holtForecast(
  xs: readonly number[],
  h: number,
  alpha = 0.4,
  beta = 0.2,
  phi = 0.8,
): number {
  if (xs.length === 0) return 0;
  let level = xs[0] ?? 0;
  let trend = xs.length > 1 ? (xs[1] ?? 0) - level : 0;
  for (let i = 1; i < xs.length; i++) {
    const x = xs[i] ?? 0;
    const prev = level;
    level = alpha * x + (1 - alpha) * (level + phi * trend);
    trend = beta * (level - prev) + (1 - beta) * phi * trend;
  }
  let sum = 0;
  let damp = 0;
  for (let k = 1; k <= h; k++) {
    damp += phi ** k;
    sum += Math.max(0, level + damp * trend);
  }
  return sum;
}

const signal = (s: WeeklySeries, i: number) =>
  (s.views[i] ?? 0) * SIGNAL_WEIGHTS.view +
  (s.tryons[i] ?? 0) * SIGNAL_WEIGHTS.tryon +
  (s.clicks[i] ?? 0) * SIGNAL_WEIGHTS.click +
  (s.searches?.[i] ?? 0) * SIGNAL_WEIGHTS.search;

/**
 * Units of the next `h` weeks: the forecast interest signal times the product's conversion
 * (units per signal, shrunk toward `prior` with `priorWeight` signal), net of its return rate.
 * Without any signal it falls back to the units' own trend.
 */
export function forecastUnits(
  s: WeeklySeries,
  h: number,
  prior: { conversion: number; weight: number } = { conversion: 0, weight: 0 },
): number {
  const n = s.units.length;
  const signals = Array.from({ length: n }, (_, i) => signal(s, i));
  const sigSum = signals.reduce((a, b) => a + b, 0);
  const unitSum = s.units.reduce((a, b) => a + b, 0);
  const returned = s.returns.reduce((a, b) => a + b, 0);
  const keep = unitSum > 0 ? Math.max(0, 1 - returned / unitSum) : 1;
  if (sigSum === 0) return holtForecast(s.units, h) * keep;
  const conversion = (unitSum + prior.conversion * prior.weight) / (sigSum + prior.weight);
  return holtForecast(signals, h) * conversion * keep;
}

/** Weighted interest a product's own conversion is shrunk towards the shop's with (ADR 0040). */
export const PRIOR_SIGNAL_WEIGHT = 200;

/**
 * The shop-wide conversion (units per weighted signal) as the prior of every product: a product
 * with little interest of its own leans on its shop instead of a noisy ratio of a few events.
 */
export function shopPrior(all: readonly WeeklySeries[]): { conversion: number; weight: number } {
  let units = 0;
  let sig = 0;
  for (const s of all) {
    units += s.units.reduce((a, b) => a + b, 0);
    for (let i = 0; i < s.units.length; i++) sig += signal(s, i);
  }
  return sig === 0
    ? { conversion: 0, weight: 0 }
    : { conversion: units / sig, weight: PRIOR_SIGNAL_WEIGHT };
}

/** The naive benchmark: the mean of the last `h` weeks, repeated. */
export function naiveUnits(units: readonly number[], h: number): number {
  const last = units.slice(-h);
  return last.length === 0 ? 0 : (last.reduce((a, b) => a + b, 0) / last.length) * h;
}

/** Weighted absolute percentage error over products: Σ|forecast − actual| / Σ actual. */
export function wape(pairs: readonly { forecast: number; actual: number }[]): number | null {
  const actual = pairs.reduce((a, p) => a + p.actual, 0);
  if (actual === 0) return null;
  return pairs.reduce((a, p) => a + Math.abs(p.forecast - p.actual), 0) / actual;
}

/**
 * Range of a forecast: a Poisson spread around the mean, widened by the backtest error when it
 * is known (90 %: ±1.645σ). Never below zero.
 */
export function forecastRange(mean: number, backtestWape: number | null): [number, number] {
  const poisson = 1.645 * Math.sqrt(Math.max(mean, 1));
  const model = backtestWape === null ? 0.5 * mean : backtestWape * mean;
  const half = Math.sqrt(poisson ** 2 + model ** 2);
  return [Math.max(0, Math.floor(mean - half)), Math.ceil(mean + half)];
}

export function confidenceOf(weeks: number, units: number, wapeValue: number | null): Confidence {
  if (weeks < FORECAST_MIN_WEEKS || units < FORECAST_MIN_UNITS || wapeValue === null) return 'LOW';
  return wapeValue <= 0.35 ? 'HIGH' : wapeValue <= 0.6 ? 'MEDIUM' : 'LOW';
}

// ---------- size curve ----------

export interface SizeTally {
  size: string;
  sold: number;
  /** Returns because the size was too small (the buyer needed the next size up) … */
  small: number;
  /** … or too large (the next size down). */
  large: number;
}

/**
 * Production share per size from what sold, corrected by fit returns: a «too small» return at a
 * size is demand for the next size up, a «too large» one for the next size down (the end sizes
 * keep their own). Laplace smoothing keeps a rare size from vanishing. Shares sum to 1.
 */
export function sizeCurve(
  tallies: readonly SizeTally[],
): { size: string; soldShare: number; share: number }[] {
  const order = sortSizes(tallies.map((t) => t.size));
  const by = new Map(tallies.map((t) => [t.size, t]));
  const demand = new Map(order.map((s) => [s, 0]));
  const soldTotal = tallies.reduce((a, t) => a + t.sold, 0);
  order.forEach((s, i) => {
    const t = by.get(s);
    if (!t) return;
    const up = order[Math.min(i + 1, order.length - 1)] ?? s;
    const down = order[Math.max(i - 1, 0)] ?? s;
    const kept = Math.max(0, t.sold - t.small - t.large);
    demand.set(s, (demand.get(s) ?? 0) + kept);
    demand.set(up, (demand.get(up) ?? 0) + t.small);
    demand.set(down, (demand.get(down) ?? 0) + t.large);
  });
  const total = [...demand.values()].reduce((a, b) => a + b, 0) + order.length;
  return order.map((s) => ({
    size: s,
    soldShare: soldTotal > 0 ? (by.get(s)?.sold ?? 0) / soldTotal : 0,
    share: ((demand.get(s) ?? 0) + 1) / total,
  }));
}

/** A production run of `n` units split by shares (largest remainder; sums to exactly n). */
export function allocateRun(
  shares: readonly { size: string; share: number }[],
  n: number,
): { size: string; units: number }[] {
  const raw = shares.map((s) => ({ size: s.size, x: s.share * n }));
  const out = raw.map((r) => ({
    size: r.size,
    units: Math.floor(r.x),
    rest: r.x - Math.floor(r.x),
  }));
  let left = n - out.reduce((a, o) => a + o.units, 0);
  for (const o of [...out].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break;
    o.units += 1;
    left -= 1;
  }
  return out.map(({ size, units }) => ({ size, units }));
}

// ---------- API ----------

const range = z.tuple([z.number().int(), z.number().int()]);

export const forecastReportSchema = z.object({
  generatedAt: z.string(),
  historyWeeks: z.number().int(),
  horizonWeeks: z.number().int(),
  /** How the method did on the shop's own last weeks (held out), against «same as last weeks». */
  backtest: z.object({
    wape: z.number().nullable(),
    naiveWape: z.number().nullable(),
    /** The method used for the forecast: the model only when it beat the naive benchmark. */
    method: z.enum(['MODEL', 'NAIVE']),
  }),
  products: z.array(
    z.object({
      productId: z.string(),
      title: z.string(),
      categoryId: z.string(),
      /** Weekly units sold, oldest first. */
      history: z.array(z.number().int()),
      units: z.number(),
      range,
      confidence: z.enum(['LOW', 'MEDIUM', 'HIGH']),
    }),
  ),
});
export type ForecastReport = z.infer<typeof forecastReportSchema>;

export const sizeCurveReportSchema = z.object({
  categories: z.array(
    z.object({
      categoryId: z.string(),
      soldUnits: z.number().int(),
      fitReturns: z.number().int(),
      confidence: z.enum(['LOW', 'MEDIUM', 'HIGH']),
      sizes: z.array(
        z.object({
          size: z.string(),
          soldShare: z.number(),
          share: z.number(),
          units: z.number().int(),
        }),
      ),
    }),
  ),
  /** The run size `units` is computed for. */
  run: z.number().int(),
});
export type SizeCurveReport = z.infer<typeof sizeCurveReportSchema>;

export const sizeCurveQuery = z.object({
  run: z.coerce.number().int().min(10).max(100_000).default(100),
});

export const sustainabilityReportSchema = z.object({
  /** The M3.3 A/B test of size advice: the only source of a «fewer returns» claim. */
  verdict: z.enum(['NO_TEST', 'NOT_ENOUGH_DATA', 'NO_DIFFERENCE', 'FEWER', 'MORE']),
  arms: z.array(
    z.object({
      arm: adviceArmSchema,
      orders: z.number().int(),
      sizeReturns: z.number().int(),
      rate: z.number().nullable(),
    }),
  ),
  /** Only with FEWER: measured percentage points and the return shipments avoided so far. */
  measured: z
    .object({
      points: z.number(),
      /** 95 % interval of the points. */
      interval: z.tuple([z.number(), z.number()]),
      avoidedReturns: z.number().int(),
      /** Each avoided return saves a trip back and a replacement trip. */
      avoidedShipments: z.number().int(),
      /** Only when the operator set an emission factor per shipment [تصمیم مالک]. */
      co2Kg: z.number().nullable(),
    })
    .nullable(),
});
export type SustainabilityReport = z.infer<typeof sustainabilityReportSchema>;

const base = '/v1/shops/:shopId/supply';
export const supplyEndpoints = {
  forecast: defineEndpoint({
    method: 'GET',
    path: `${base}/forecast`,
    request: noBody,
    response: forecastReportSchema,
    auth: true,
  }),
  sizeCurves: defineEndpoint({
    method: 'GET',
    path: `${base}/size-curves`,
    request: noBody,
    response: sizeCurveReportSchema,
    auth: true,
  }),
  sustainability: defineEndpoint({
    method: 'GET',
    path: `${base}/sustainability`,
    request: noBody,
    response: sustainabilityReportSchema,
    auth: true,
  }),
};
