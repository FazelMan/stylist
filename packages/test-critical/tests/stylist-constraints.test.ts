// Critical test — phase-3 M3.1 acceptance (ADR 0029): for 10,000 random requests no outfit of the
// stylist breaks the budget (items + one shipping per shop), stock or the shopper's size, every
// required slot is filled exactly once, SINGLE_SHOP has one shop, and the deterministic re-check
// passes. The checks here recompute everything independently of the solver.
import {
  type FreshVariant,
  type PlanOptions,
  SLOT_SIZE_GROUP,
  type SlotCandidates,
  type StylistCandidate,
  planOutfits,
  validateOutfit,
} from '@stylist/api/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

const SLOTS = ['TOP', 'BOTTOM', 'DRESS', 'OUTER', 'SHOES', 'BAG', 'SCARF'] as const;
const SIZES = ['S', 'M', 'L', 'XL', '38', '40'] as const;
const COLORS = ['مشکی', 'سفید', 'سرمه‌ای', 'قرمز', 'سبز', 'کرم', 'آبی', 'زرشکی', 'رنگ خاص'];

let seq = 0;
const candidate = fc
  .record({
    shop: fc.integer({ min: 1, max: 4 }),
    toman: fc.integer({ min: 1, max: 6_000_000 }),
    available: fc.boolean(),
    size: fc.constantFrom(...SIZES),
    color: fc.constantFrom(...COLORS),
    quality: fc.double({ min: 0, max: 1, noNaN: true }),
  })
  .map(
    (r): StylistCandidate => ({
      productId: `p${String(++seq)}`,
      variantId: `v${String(seq)}`,
      shopId: `shop-${String(r.shop)}`,
      priceRial: BigInt(r.toman) * 10n,
      available: r.available,
      size: r.size,
      color: r.color,
      colorHex: null,
      quality: r.quality,
    }),
  );

const request = fc.record({
  slots: fc.uniqueArray(
    fc.record({
      slot: fc.constantFrom(...SLOTS),
      required: fc.boolean(),
      candidates: fc.array(candidate, { maxLength: 10 }),
    }),
    { minLength: 1, maxLength: 4, selector: (s) => s.slot },
  ),
  budgetToman: fc.integer({ min: 0, max: 15_000_000 }),
  shippingToman: fc.integer({ min: 0, max: 150_000 }),
  sizes: fc.record(
    {
      TOP: fc.constantFrom(...SIZES),
      BOTTOM: fc.constantFrom(...SIZES),
      SHOES: fc.constantFrom(...SIZES),
    },
    { requiredKeys: [] },
  ),
});

describe('stylist constraints (M3.1 acceptance)', () => {
  it('10,000 random requests: no outfit breaks budget, stock or size', () => {
    let outfits = 0;
    fc.assert(
      fc.property(request, (r) => {
        const slots = r.slots as SlotCandidates[];
        const opts: PlanOptions = {
          budgetRial: BigInt(r.budgetToman) * 10n,
          shippingRial: BigInt(r.shippingToman) * 10n,
          sizes: r.sizes,
          lambda: 0.15,
          // The service's own setting (DEFAULT_PLAN.perSlot).
          perSlot: 8,
        };
        const fresh = new Map<string, FreshVariant>();
        for (const sl of slots)
          for (const x of sl.candidates)
            fresh.set(x.variantId, {
              priceRial: x.priceRial,
              available: x.available,
              size: x.size,
              shopId: x.shopId,
              productId: x.productId,
            });
        for (const o of planOutfits(slots, opts)) {
          outfits += 1;
          const shops = new Set(o.items.map((i) => i.candidate.shopId));
          const items = o.items.reduce((a, i) => a + i.candidate.priceRial, 0n);
          const sum = items + opts.shippingRial * BigInt(shops.size);
          expect(sum).toBe(o.totalRial);
          expect(sum <= opts.budgetRial).toBe(true);
          for (const it of o.items) {
            expect(it.candidate.available).toBe(true);
            const group = SLOT_SIZE_GROUP[it.slot];
            const wanted = group ? opts.sizes[group] : undefined;
            if (wanted !== undefined) expect(it.candidate.size).toBe(wanted);
            const own = slots.find((sl) => sl.slot === it.slot);
            expect(own?.candidates.some((x) => x.variantId === it.candidate.variantId)).toBe(true);
          }
          for (const sl of slots) {
            const count = o.items.filter((i) => i.slot === sl.slot).length;
            expect(count).toBeLessThanOrEqual(1);
            if (sl.required) expect(count).toBe(1);
          }
          if (o.kind === 'SINGLE_SHOP') expect(shops.size).toBe(1);
          expect(validateOutfit(o, slots, opts, fresh)).toEqual([]);
        }
      }),
      { numRuns: 10_000, seed: 20261208 },
    );
    // The generator is not degenerate: many requests do get outfits.
    expect(outfits).toBeGreaterThan(1_000);
  }, 180_000);
});
