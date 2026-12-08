// M2.9 (ADR 0028): the referral fee of an order click from public search.
import { describe, expect, it } from 'vitest';
import {
  REFERRAL_PRICING_DEFAULT,
  orderIntentBody,
  referralFee,
  referralPricingSchema,
} from '../src';

const base = { ...REFERRAL_PRICING_DEFAULT };

describe('referralFee', () => {
  it('charges nothing by default (model OFF)', () => {
    expect(REFERRAL_PRICING_DEFAULT.model).toBe('OFF');
    expect(referralFee(base, 12_000_000n)).toBeNull();
  });

  it('CPC: a fixed amount per click, whatever the price', () => {
    const p = { ...base, model: 'CPC' as const, cpcRial: '50000' };
    expect(referralFee(p, 12_000_000n)).toBe(50_000n);
    expect(referralFee(p, null)).toBe(50_000n);
    expect(referralFee({ ...p, cpcRial: '0' }, 1n)).toBeNull();
  });

  it('COMMISSION: basis points of the item price, rounded down; nothing without a price', () => {
    const p = { ...base, model: 'COMMISSION' as const, commissionBps: 250 };
    expect(referralFee(p, 12_000_000n)).toBe(300_000n);
    expect(referralFee(p, 12_345n)).toBe(308n);
    expect(referralFee(p, null)).toBeNull();
  });

  it('pricing is validated: commission at most 30%, money as digits', () => {
    expect(referralPricingSchema.safeParse({ ...base, commissionBps: 3001 }).success).toBe(false);
    expect(referralPricingSchema.safeParse({ ...base, cpcRial: '1.5' }).success).toBe(false);
    expect(referralPricingSchema.safeParse({ ...base, windowHours: 0 }).success).toBe(false);
    expect(referralPricingSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });

  it('the order click carries only a numeric search log id', () => {
    const ok = { shopSlug: 'shop', productId: 'p1', channel: 'WHATSAPP' };
    expect(orderIntentBody.parse({ ...ok, searchLogId: '123' }).searchLogId).toBe('123');
    expect(orderIntentBody.safeParse({ ...ok, searchLogId: '12a' }).success).toBe(false);
  });
});
