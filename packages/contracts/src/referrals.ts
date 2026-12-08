import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

/**
 * M2.9 (ADR 0028): revenue from order clicks that came from public search. The price model is a
 * platform setting edited by SUPER_ADMIN [مدل قیمت پیکربندی]; OFF by default. Neutrality rule
 * (phase-2 M2.9, terms of use): no payment and no charge ever changes organic ranking or
 * «با چی ست کنم؟»; a critical test checks that no referral field reaches either.
 */
export const REFERRAL_MODELS = ['OFF', 'CPC', 'COMMISSION'] as const;
export type ReferralModel = (typeof REFERRAL_MODELS)[number];

const rialString = z.string().regex(/^\d{1,15}$/);

export const referralPricingSchema = z
  .object({
    model: z.enum(REFERRAL_MODELS),
    /** CPC: rial per order click from search. */
    cpcRial: rialString,
    /** COMMISSION: basis points of the clicked item's price (100 = 1%), at most 30%. */
    commissionBps: z.number().int().min(0).max(3000),
    /** Most a shop is charged in one Tehran day; "0" = no cap. */
    dailyCapRial: rialString,
    /** How long after the search a click still counts as from search. */
    windowHours: z.number().int().min(1).max(168),
  })
  .strict();
export type ReferralPricing = z.infer<typeof referralPricingSchema>;

export const REFERRAL_PRICING_DEFAULT: ReferralPricing = {
  model: 'OFF',
  cpcRial: '0',
  commissionBps: 0,
  dailyCapRial: '0',
  windowHours: 24,
};

/**
 * Fee of one order click from search under `pricing`, in rial; null when nothing is charged
 * (model OFF, a zero price, or a commission without a known item price).
 */
export function referralFee(pricing: ReferralPricing, priceRial: bigint | null): bigint | null {
  let fee: bigint | null = null;
  if (pricing.model === 'CPC') fee = BigInt(pricing.cpcRial);
  else if (pricing.model === 'COMMISSION' && priceRial !== null) {
    fee = (priceRial * BigInt(pricing.commissionBps)) / 10_000n;
  }
  return fee !== null && fee > 0n ? fee : null;
}

/** A search log id as the browser carries it (`?sl=` of a search result link). */
export const searchLogIdSchema = z.string().regex(/^\d{1,18}$/);

export const referralEndpoints = {
  pricing: defineEndpoint({
    method: 'GET',
    path: '/v1/admin/referral-pricing',
    request: noBody,
    response: referralPricingSchema,
    auth: true,
  }),
  setPricing: defineEndpoint({
    method: 'PUT',
    path: '/v1/admin/referral-pricing',
    request: referralPricingSchema,
    response: referralPricingSchema,
    auth: true,
  }),
};
