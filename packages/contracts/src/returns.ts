import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

/*
 * M3.3 (ADR 0031): returns analysis and the size feedback loop.
 * - Order and return events with a structured reason, only with the seller's consent.
 * - A Bayesian (Dirichlet) size model per product and size, pooled per shop (brand) and category.
 * - A seller report of products whose sizing goes wrong.
 * - A causal claim («پیشنهاد سایز مرجوعی را کم کرد») only from an A/B test inside the shop.
 */

export const RETURN_REASONS = [
  'SMALL',
  'LARGE',
  'SHORT',
  'LONG',
  'COLOR_DIFFERENT',
  'QUALITY',
  'OTHER',
] as const;
export const returnReasonSchema = z.enum(RETURN_REASONS);
export type ReturnReason = z.infer<typeof returnReasonSchema>;

/** Fit outcomes of the size model: «سایز مناسب بود؟» answers and the size reasons of returns. */
export const FIT_OUTCOMES = ['SMALL', 'OK', 'LARGE', 'SHORT', 'LONG'] as const;
export type FitOutcome = (typeof FIT_OUTCOMES)[number];
export type FitCounts = Record<FitOutcome, number>;
export const ZERO_COUNTS: FitCounts = { SMALL: 0, OK: 0, LARGE: 0, SHORT: 0, LONG: 0 };
export const isFitReason = (r: string): r is Exclude<FitOutcome, 'OK'> =>
  r === 'SMALL' || r === 'LARGE' || r === 'SHORT' || r === 'LONG';

// ---------- size model (pure) ----------

/** [پیکربندی] Global Dirichlet prior (OK a little more likely) and the pooling strengths. */
export const SIZE_MODEL = {
  version: 'sm-2026-12-08.1',
  prior: { SMALL: 1, OK: 3, LARGE: 1, SHORT: 1, LONG: 1 },
  /** Pseudo-counts the shop×category mean lends to one product (or product×size). */
  poolStrength: 6,
  /** A share above this is «a problem» (e.g. 30% of outcomes say small). */
  problemShare: 0.3,
  /** Posterior probability needed before saying anything. */
  certainty: 0.9,
  /** Fewest own outcomes of a product (or size) before saying anything. */
  minOwn: 5,
} as const;

const add = (a: FitCounts, b: FitCounts): FitCounts => ({
  SMALL: a.SMALL + b.SMALL,
  OK: a.OK + b.OK,
  LARGE: a.LARGE + b.LARGE,
  SHORT: a.SHORT + b.SHORT,
  LONG: a.LONG + b.LONG,
});
const total = (c: FitCounts) => FIT_OUTCOMES.reduce((s, k) => s + c[k], 0);
export const sumCounts = (list: readonly FitCounts[]): FitCounts =>
  list.reduce(add, { ...ZERO_COUNTS });

/** Prior of one product (or size): the shop×category posterior mean, scaled to poolStrength. */
export function pooledPrior(group: FitCounts): FitCounts {
  const a = add(SIZE_MODEL.prior, group);
  const n = total(a);
  const out = { ...ZERO_COUNTS };
  for (const k of FIT_OUTCOMES) out[k] = (a[k] / n) * SIZE_MODEL.poolStrength;
  return out;
}

// ln Γ (Lanczos, g = 7).
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];
function lnGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  const y = x - 1;
  let a = LANCZOS[0] ?? 0;
  const t = y + 7.5;
  for (let i = 1; i < 9; i++) a += (LANCZOS[i] ?? 0) / (y + i);
  return 0.5 * Math.log(2 * Math.PI) + (y + 0.5) * Math.log(t) - t + Math.log(a);
}

function betaCf(a: number, b: number, x: number): number {
  const TINY = 1e-30;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < TINY) d = TINY;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 200; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-12) break;
  }
  return h;
}

/** Regularized incomplete beta I_x(a, b): P(θ ≤ x) for θ ~ Beta(a, b). */
export function betaCdf(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(
    lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  return x < (a + 1) / (a + b + 2)
    ? (front * betaCf(a, b, x)) / a
    : 1 - (front * betaCf(b, a, 1 - x)) / b;
}

export interface FitPosterior {
  /** Own outcomes (feedback answers + size returns) of this product or size. */
  n: number;
  /** Posterior mean share of each outcome. */
  mean: Record<FitOutcome, number>;
  /** P(share > problemShare) for each non-OK outcome. */
  problem: Record<Exclude<FitOutcome, 'OK'>, number>;
  /** The outcome it «runs», only with enough own data and certainty; else null. */
  runs: Exclude<FitOutcome, 'OK'> | null;
}

/** Dirichlet posterior: prior (pooled) + own counts; each outcome's share is a Beta marginal. */
export function fitPosterior(own: FitCounts, prior: FitCounts): FitPosterior {
  const a = add(prior, own);
  const n = total(a);
  const mean = { ...ZERO_COUNTS };
  for (const k of FIT_OUTCOMES) mean[k] = a[k] / n;
  const problem = { SMALL: 0, LARGE: 0, SHORT: 0, LONG: 0 };
  for (const k of ['SMALL', 'LARGE', 'SHORT', 'LONG'] as const) {
    problem[k] = 1 - betaCdf(SIZE_MODEL.problemShare, a[k], n - a[k]);
  }
  const ownN = total(own);
  let runs: FitPosterior['runs'] = null;
  if (ownN >= SIZE_MODEL.minOwn) {
    const best = (['SMALL', 'LARGE', 'SHORT', 'LONG'] as const)
      .filter((k) => problem[k] >= SIZE_MODEL.certainty)
      .sort((x, y) => problem[y] - problem[x])[0];
    runs = best ?? null;
  }
  return { n: ownN, mean, problem, runs };
}

/** What the size advisor and the product page get: sizes that run small, large, short or long. */
export const fitEvidenceSchema = z.object({
  size: z.string(),
  runs: z.enum(['SMALL', 'LARGE', 'SHORT', 'LONG']),
  probability: z.number().min(0).max(1),
  n: z.number().int(),
});
export type FitEvidence = z.infer<typeof fitEvidenceSchema>;

// ---------- A/B: the only way to a causal claim ----------

export const ADVICE_ARMS = ['SHOWN', 'HIDDEN'] as const;
export const adviceArmSchema = z.enum(ADVICE_ARMS);
export type AdviceArm = z.infer<typeof adviceArmSchema>;
/** [پیکربندی] Orders per group before a verdict; 95% two-sided z. */
export const RETURNS_AB_MIN_ORDERS = 100;

/** The group of a shopper in a shop's size-advice test: stable per tab session and shop. */
export function adviceArmOf(sessionId: string, shopId: string): AdviceArm {
  let h = 2166136261;
  for (const ch of `advice:${sessionId}:${shopId}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2 === 0 ? 'SHOWN' : 'HIDDEN';
}

export type ReturnsAbVerdict = 'NO_TEST' | 'NOT_ENOUGH_DATA' | 'NO_DIFFERENCE' | 'FEWER' | 'MORE';

/** Two-proportion z-test of size returns per order: SHOWN against HIDDEN (control). */
export function returnsAbVerdict(
  shown: { orders: number; sizeReturns: number },
  hidden: { orders: number; sizeReturns: number },
): Exclude<ReturnsAbVerdict, 'NO_TEST'> {
  if (shown.orders < RETURNS_AB_MIN_ORDERS || hidden.orders < RETURNS_AB_MIN_ORDERS) {
    return 'NOT_ENOUGH_DATA';
  }
  const ps = shown.sizeReturns / shown.orders;
  const ph = hidden.sizeReturns / hidden.orders;
  const p = (shown.sizeReturns + hidden.sizeReturns) / (shown.orders + hidden.orders);
  const se = Math.sqrt(p * (1 - p) * (1 / shown.orders + 1 / hidden.orders));
  if (se === 0) return 'NO_DIFFERENCE';
  const zScore = (ps - ph) / se;
  if (Math.abs(zScore) < 1.96) return 'NO_DIFFERENCE';
  return zScore < 0 ? 'FEWER' : 'MORE';
}

// ---------- API ----------

const quantity = z.number().int().min(1).max(50).default(1);
/** A return recorded in the panel: a line of a platform order, or a product and size. */
export const recordReturnBody = z.union([
  z
    .object({ orderItemId: z.string().min(1).max(64), reason: returnReasonSchema, quantity })
    .strict(),
  z
    .object({
      productId: z.string().min(1).max(64),
      size: z.string().trim().min(1).max(12),
      reason: returnReasonSchema,
      quantity,
    })
    .strict(),
]);
export type RecordReturnBody = z.infer<typeof recordReturnBody>;

/** Signed events from the WooCommerce plugin: a completed order line, or a refunded one. */
export const wooSalesEventsBody = z
  .object({
    events: z
      .array(
        z
          .object({
            kind: z.enum(['SALE', 'RETURN']),
            /** WooCommerce order item id (unique per site; makes a resend idempotent). */
            lineId: z.string().regex(/^\d{1,20}$/),
            wooProductId: z.string().regex(/^\d{1,20}$/),
            size: z.string().trim().min(1).max(12).nullable(),
            quantity: z.number().int().min(1).max(50),
            reason: returnReasonSchema.nullable().default(null),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export type WooSalesEventsBody = z.infer<typeof wooSalesEventsBody>;
export const wooSalesEventsResponse = z.object({
  accepted: z.number().int(),
  /** Unknown product, or the seller has not consented. */
  skipped: z.number().int(),
});

export const returnsReportSchema = z.object({
  modelVersion: z.string(),
  consent: z.boolean(),
  totals: z.object({
    soldUnits: z.number().int(),
    returnedUnits: z.number().int(),
    /** Returned ÷ sold; null with nothing sold. */
    rate: z.number().nullable(),
    byReason: z.array(z.object({ reason: returnReasonSchema, count: z.number().int() })),
  }),
  /** Products whose sizing goes wrong (posterior certain enough), worst first. */
  problems: z.array(
    z.object({
      productId: z.string(),
      title: z.string(),
      runs: z.enum(['SMALL', 'LARGE', 'SHORT', 'LONG']),
      /** Share of this product's returns with that reason (for «در ۶۰٪ مرجوعی‌ها کوچک»). */
      returnShare: z.number().nullable(),
      returns: z.number().int(),
      feedback: z.number().int(),
      probability: z.number(),
      sizes: z.array(
        z.object({ size: z.string(), runs: z.string().nullable(), n: z.number().int() }),
      ),
    }),
  ),
  /**
   * The size-advice A/B test. `claim` is set only when the test shows a significant difference;
   * without a control group there is never a «کاهش مرجوعی» claim.
   */
  adviceAb: z.object({
    enabled: z.boolean(),
    arms: z.array(
      z.object({
        arm: adviceArmSchema,
        orders: z.number().int(),
        sizeReturns: z.number().int(),
        rate: z.number().nullable(),
      }),
    ),
    verdict: z.enum(['NO_TEST', 'NOT_ENOUGH_DATA', 'NO_DIFFERENCE', 'FEWER', 'MORE']),
    /** Percentage points of size returns per order, SHOWN − HIDDEN; only with FEWER or MORE. */
    claim: z.object({ points: z.number() }).nullable(),
  }),
});
export type ReturnsReport = z.infer<typeof returnsReportSchema>;

const base = '/v1/shops/:shopId/returns';
export const returnsEndpoints = {
  record: defineEndpoint({
    method: 'POST',
    path: base,
    request: recordReturnBody,
    response: z.object({ id: z.string() }),
    auth: true,
  }),
  report: defineEndpoint({
    method: 'GET',
    path: `${base}/report`,
    request: noBody,
    response: returnsReportSchema,
    auth: true,
  }),
  wooEvents: defineEndpoint({
    method: 'POST',
    path: '/v1/integrations/woocommerce/plugin/sales-events',
    request: wooSalesEventsBody,
    response: wooSalesEventsResponse,
    auth: false,
  }),
} as const;
