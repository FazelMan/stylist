import { describe, expect, it } from 'vitest';
import {
  SELLER_TRANSITIONS,
  canSellerMove,
  createOrderBody,
  orderTotals,
  saveSizeProfileBody,
} from '../src';

describe('orderTotals (M2.6, rule 4)', () => {
  it('sums lines in rial BigInt and takes the fee only from an online payment', () => {
    const lines = [
      { unitPriceRial: 1_250_000n, quantity: 2 },
      { unitPriceRial: 990_000n, quantity: 1 },
    ];
    expect(orderTotals(lines, true, 150)).toEqual({
      itemsRial: 3_490_000n,
      totalRial: 3_490_000n,
      feeRial: 52_350n,
      sellerNetRial: 3_437_650n,
    });
    expect(orderTotals(lines, false, 150).feeRial).toBe(0n);
    expect(orderTotals(lines, true, 0).sellerNetRial).toBe(3_490_000n);
  });

  it('rounds the fee down and never above the total', () => {
    expect(orderTotals([{ unitPriceRial: 333n, quantity: 1 }], true, 1).feeRial).toBe(0n);
    expect(orderTotals([{ unitPriceRial: 10n, quantity: 1 }], true, 10_000).sellerNetRial).toBe(0n);
  });
});

describe('order status transitions (ADR 0025)', () => {
  it('lets the seller move forward only', () => {
    expect(canSellerMove('PLACED', 'CONFIRMED')).toBe(true);
    expect(canSellerMove('CONFIRMED', 'SHIPPED')).toBe(true);
    expect(canSellerMove('SHIPPED', 'DELIVERED')).toBe(true);
    expect(canSellerMove('PLACED', 'DELIVERED')).toBe(false);
    expect(canSellerMove('SHIPPED', 'CANCELED')).toBe(false);
    expect(canSellerMove('DELIVERED', 'CANCELED')).toBe(false);
  });

  it('never lets the seller mark an unpaid order as placed or paid', () => {
    expect(SELLER_TRANSITIONS.PENDING_PAYMENT).toEqual([]);
  });
});

describe('createOrderBody', () => {
  const base = {
    recipientName: 'سارا رضایی',
    phone: '۰۹۱۲۱۲۳۴۵۶۷',
    province: 'تهران',
    city: 'تهران',
    address: 'خیابان آزادی، کوچه یکم، پلاک ۱۲',
    postalCode: '۱۲۳۴۵-۶۷۸۹۰',
    items: [{ productId: 'p1', variantId: 'v1', quantity: 1 }],
    payment: 'ARRANGE',
  };

  it('normalizes Persian digits in phone and postal code', () => {
    const out = createOrderBody.parse(base);
    expect(out.phone).toBe('+989121234567');
    expect(out.postalCode).toBe('1234567890');
    expect(out.note).toBeNull();
  });

  it('rejects an empty cart, a large quantity and a short postal code', () => {
    expect(createOrderBody.safeParse({ ...base, items: [] }).success).toBe(false);
    expect(
      createOrderBody.safeParse({
        ...base,
        items: [{ productId: 'p1', variantId: 'v1', quantity: 6 }],
      }).success,
    ).toBe(false);
    expect(createOrderBody.safeParse({ ...base, postalCode: '12345' }).success).toBe(false);
  });
});

describe('saveSizeProfileBody (explicit consent)', () => {
  it('needs consent: true', () => {
    expect(saveSizeProfileBody.safeParse({ profile: { heightCm: 170 } }).success).toBe(false);
    expect(
      saveSizeProfileBody.safeParse({ consent: false, profile: { heightCm: 170 } }).success,
    ).toBe(false);
    expect(
      saveSizeProfileBody.safeParse({ consent: true, profile: { heightCm: 170 } }).success,
    ).toBe(true);
  });
});
