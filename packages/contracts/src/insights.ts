import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';
import { messengerTypeSchema } from './messenger';

/*
 * M2.8 seller insights (ADR 0027): one dashboard of the shop's own numbers over a period.
 * Counts only; no shopper is ever identified.
 */

export const INSIGHT_PERIODS = [7, 30, 90] as const;
export type InsightPeriod = (typeof INSIGHT_PERIODS)[number];

/** Photo order of a product page in the A/B test (M2.8). */
export const IMAGE_ARMS = ['ORIGINAL_FIRST', 'AI_FIRST'] as const;
export const imageArmSchema = z.enum(IMAGE_ARMS);
export type ImageArm = z.infer<typeof imageArmSchema>;

/** [پیکربندی] A/B: minimum views per group before a verdict, and the 95% two-sided z. */
export const AB_MIN_VIEWS = 100;
export const AB_Z_95 = 1.96;
/** [پیکربندی] A zero-result query is shown only when at least this many searches made it. */
export const ZERO_RESULT_MIN_COUNT = 2;

export const insightsQuery = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((d): d is InsightPeriod => (INSIGHT_PERIODS as readonly number[]).includes(d))
    .default(30),
});

export const insightsSchema = z.object({
  days: z.number().int(),
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  views: z.object({ shop: z.number().int(), product: z.number().int() }),
  tryons: z.object({ started: z.number().int(), delivered: z.number().int() }),
  orderClicks: z.object({
    total: z.number().int(),
    /** M2.9: clicks that came from public search. */
    fromSearch: z.number().int(),
    byChannel: z.array(z.object({ channel: messengerTypeSchema, count: z.number().int() })),
  }),
  /** Order clicks after a try-on ÷ delivered try-ons; null with no try-on. */
  tryonToOrder: z.object({
    tryons: z.number().int(),
    orders: z.number().int(),
    rate: z.number().nullable(),
  }),
  /** One row per Tehran day, oldest first. */
  daily: z.array(
    z.object({
      day: z.string(), // YYYY-MM-DD (Tehran)
      views: z.number().int(),
      orderClicks: z.number().int(),
      tryons: z.number().int(),
    }),
  ),
  missingMeasurements: z.object({
    count: z.number().int(),
    items: z.array(z.object({ id: z.string(), title: z.string() })),
  }),
  zeroResultSearches: z.array(z.object({ query: z.string(), count: z.number().int() })),
  /** M2.9 (ADR 0028): referral fees of order clicks from public search in the period. */
  searchReferrals: z.object({
    model: z.enum(['OFF', 'CPC', 'COMMISSION']),
    charges: z.number().int(),
    /** Sum in rial (string: BigInt). */
    totalRial: z.string().regex(/^\d+$/),
  }),
  imageAb: z.object({
    enabled: z.boolean(),
    /** Products with both an AI and an original published photo (eligible for the test). */
    eligibleProducts: z.number().int(),
    arms: z.array(
      z.object({
        arm: imageArmSchema,
        views: z.number().int(),
        orderClicks: z.number().int(),
        rate: z.number().nullable(),
      }),
    ),
    /** NOT_ENOUGH_DATA under AB_MIN_VIEWS a group; NO_DIFFERENCE or the better arm at 95%. */
    verdict: z.enum(['NOT_ENOUGH_DATA', 'NO_DIFFERENCE', 'ORIGINAL_FIRST', 'AI_FIRST']),
  }),
});
export type Insights = z.infer<typeof insightsSchema>;

export const insightsEndpoints = {
  get: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/:shopId/insights', // ?days=7|30|90
    request: noBody,
    response: insightsSchema,
    auth: true,
  }),
} as const;

/**
 * The group of one product page view, from the tab's random analytics session id: stable for a
 * shopper and a product, about half and half overall, and no cookie (Q164).
 */
export function imageArmOf(sessionId: string, productId: string): ImageArm {
  let h = 2166136261;
  for (const ch of `${sessionId}:${productId}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 2 === 0 ? 'ORIGINAL_FIRST' : 'AI_FIRST';
}

/** Two-proportion z-test of order clicks per view between the arms. */
export function abVerdict(
  a: { views: number; clicks: number },
  b: { views: number; clicks: number },
): 'NOT_ENOUGH_DATA' | 'NO_DIFFERENCE' | 'A' | 'B' {
  if (a.views < AB_MIN_VIEWS || b.views < AB_MIN_VIEWS) return 'NOT_ENOUGH_DATA';
  const pa = a.clicks / a.views;
  const pb = b.clicks / b.views;
  const p = (a.clicks + b.clicks) / (a.views + b.views);
  const se = Math.sqrt(p * (1 - p) * (1 / a.views + 1 / b.views));
  if (se === 0) return 'NO_DIFFERENCE';
  const z = (pa - pb) / se;
  if (Math.abs(z) < AB_Z_95) return 'NO_DIFFERENCE';
  return z > 0 ? 'A' : 'B';
}
