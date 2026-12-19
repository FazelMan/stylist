// M3.1 (ADR 0029): the multi-shop stylist's pure core — templates, exact optimisation under the
// budget with one shipping per shop, the three outfit kinds and the deterministic re-check.
import { describe, expect, it } from 'vitest';
import {
  EMPTY_NEED,
  type FreshVariant,
  type PlanOptions,
  type SlotCandidates,
  type StylistCandidate,
  keptCandidates,
  planOutfits,
  solveOutfit,
  templatesForNeed,
  validateOutfit,
  OCCASION_FALLBACK,
  STYLIST_OCCASIONS,
} from '../src';

let n = 0;
const c = (
  shopId: string,
  toman: number,
  color: string,
  over: Partial<StylistCandidate> = {},
): StylistCandidate => {
  n += 1;
  return {
    productId: `p${String(n)}`,
    variantId: `v${String(n)}`,
    shopId,
    priceRial: BigInt(toman) * 10n,
    available: true,
    size: 'M',
    color,
    colorHex: null,
    quality: 0.8,
    ...over,
  };
};

const opts = (budgetToman: number, over: Partial<PlanOptions> = {}): PlanOptions => ({
  budgetRial: BigInt(budgetToman) * 10n,
  shippingRial: 600_000n,
  sizes: {},
  lambda: 0.15,
  perSlot: 8,
  ...over,
});

// A small office wardrobe across three shops (prices in toman).
const manteau = [
  c('shop-a', 2_450_000, 'سرمه‌ای', { quality: 0.95 }),
  c('shop-b', 1_380_000, 'مشکی', { quality: 0.7 }),
  c('shop-c', 3_200_000, 'قرمز', { quality: 0.9 }),
];
const trousers = [
  c('shop-a', 1_150_000, 'مشکی', { quality: 0.9 }),
  c('shop-b', 690_000, 'طوسی', { quality: 0.6 }),
  c('shop-c', 980_000, 'سبز', { quality: 0.85 }),
];
const shoes = [c('shop-b', 1_900_000, 'مشکی', { quality: 0.8 })];
const slots: SlotCandidates[] = [
  { slot: 'OUTER', required: true, candidates: manteau },
  { slot: 'BOTTOM', required: true, candidates: trousers },
  { slot: 'SHOES', required: false, candidates: shoes },
];

const total = (o: { items: { candidate: StylistCandidate }[] }, ship = 600_000n) =>
  o.items.reduce((a, i) => a + i.candidate.priceRial, 0n) +
  ship * BigInt(new Set(o.items.map((i) => i.candidate.shopId)).size);

describe('templatesForNeed', () => {
  it('keeps the requested shirt when the shopper also names their own jeans and shoes', () => {
    const templates = templatesForNeed({
      ...EMPTY_NEED,
      gender: 'MALE',
      occasion: 'CASUAL',
      owned: ['BOTTOM', 'SHOES'],
      items: ['bottom.jeans', 'top.tshirt', 'acc.shoes'],
    });
    expect(templates.length).toBeGreaterThan(0);
    for (const template of templates) {
      expect(template).toEqual([{ slot: 'TOP', categories: ['top.tshirt'], required: true }]);
    }
  });

  it('a named item fills its slot alone and is required; a template without the slot gets it', () => {
    const scarf = templatesForNeed({
      ...EMPTY_NEED,
      occasion: 'CASUAL',
      gender: 'FEMALE',
      items: ['acc.scarf'],
    });
    expect(scarf.length).toBeGreaterThan(0);
    for (const t of scarf) {
      expect(t).toContainEqual({ slot: 'SCARF', categories: ['acc.scarf'], required: true });
    }
    const trousers = templatesForNeed({
      ...EMPTY_NEED,
      occasion: 'CASUAL',
      gender: 'MALE',
      items: ['bottom.trousers'],
    });
    expect(trousers[0]?.find((x) => x.slot === 'BOTTOM')?.categories).toEqual(['bottom.trousers']);
    // MODEST removes shorts, so a template that must hold them is dropped.
    expect(
      templatesForNeed({
        ...EMPTY_NEED,
        occasion: 'CASUAL',
        gender: 'MALE',
        coverage: 'MODEST',
        items: ['bottom.shorts'],
      }),
    ).toEqual([]);
  });

  it('needs occasion and gender; drops owned slots and, for MODEST, shorts and crop tops', () => {
    expect(templatesForNeed(EMPTY_NEED)).toEqual([]);
    const office = templatesForNeed({
      ...EMPTY_NEED,
      occasion: 'OFFICE',
      gender: 'FEMALE',
      owned: ['SHOES'],
    });
    expect(office[0]?.map((x) => x.slot)).toEqual(['OUTER', 'BOTTOM', 'BAG']);
    const sport = templatesForNeed({
      ...EMPTY_NEED,
      occasion: 'SPORT',
      gender: 'MALE',
      coverage: 'MODEST',
    });
    expect(sport[0]?.find((x) => x.slot === 'BOTTOM')?.categories).toEqual(['bottom.trousers']);
  });
});

describe('solveOutfit', () => {
  it('BALANCED stays within the budget counting one shipping per shop', () => {
    const o = solveOutfit(slots, opts(6_000_000), 'BALANCED');
    if (!o) throw new Error('no outfit');
    expect(o.totalRial).toBe(total(o));
    expect(o.totalRial <= 60_000_000n).toBe(true);
    expect(o.items.map((i) => i.slot)).toContain('OUTER');
    expect(o.items.map((i) => i.slot)).toContain('BOTTOM');
  });

  it('ECONOMY is the cheapest outfit whose colors go together', () => {
    const o = solveOutfit(slots, opts(6_000_000), 'ECONOMY');
    // Black manteau and grey trousers of shop-b, no shoes: 1,380,000 + 690,000 + 60,000.
    expect(o?.items.map((i) => i.candidate.priceRial)).toEqual([13_800_000n, 6_900_000n]);
    expect(o?.totalRial).toBe(21_300_000n);
  });

  it('SINGLE_SHOP takes every piece from one shop', () => {
    const o = solveOutfit(slots, opts(6_000_000), 'SINGLE_SHOP');
    expect(new Set(o?.items.map((i) => i.candidate.shopId)).size).toBe(1);
  });

  it('a budget too small for the required slots gives nothing', () => {
    expect(solveOutfit(slots, opts(1_500_000), 'BALANCED')).toBeNull();
  });

  it('never takes a piece out of stock or in another size', () => {
    const sized: SlotCandidates[] = [
      {
        slot: 'TOP',
        required: true,
        candidates: [
          c('s1', 500_000, 'سفید', { size: 'L', quality: 1 }),
          c('s1', 400_000, 'سفید', { available: false, quality: 1 }),
          c('s2', 900_000, 'مشکی', { size: 'M', quality: 0.2 }),
        ],
      },
    ];
    const o = solveOutfit(sized, opts(5_000_000, { sizes: { TOP: 'M' } }), 'BALANCED');
    expect(o?.items[0]?.candidate.size).toBe('M');
    expect(o?.items[0]?.candidate.available).toBe(true);
  });
});

describe('planOutfits and validateOutfit', () => {
  it('gives up to three different outfits, each passing the re-check', () => {
    const outfits = planOutfits(slots, opts(6_000_000));
    expect(outfits.length).toBeGreaterThan(0);
    const keys = outfits.map((o) =>
      o.items
        .map((i) => i.candidate.variantId)
        .sort()
        .join(),
    );
    expect(new Set(keys).size).toBe(keys.length);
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
    for (const o of outfits) expect(validateOutfit(o, slots, opts(6_000_000), fresh)).toEqual([]);
  });

  it('a price that went up or stock that ran out since retrieval is caught', () => {
    const o = solveOutfit(slots, opts(6_000_000), 'BALANCED');
    if (!o) throw new Error('no outfit');
    const fresh = new Map<string, FreshVariant>();
    for (const it of o.items) {
      fresh.set(it.candidate.variantId, {
        priceRial: it.candidate.priceRial * 3n,
        available: false,
        size: it.candidate.size,
        shopId: it.candidate.shopId,
        productId: it.candidate.productId,
      });
    }
    expect(validateOutfit(o, slots, opts(6_000_000), fresh)).toEqual([
      'OVER_BUDGET',
      'OUT_OF_STOCK',
      'PRICE_CHANGED',
    ]);
    expect(validateOutfit(o, slots, opts(6_000_000), new Map())).toContain('UNKNOWN_ITEM');
  });
});

describe('owner, 1405/09/24: all shops, other looks, colors that go together', () => {
  it('the kept list holds the best piece of every shop, not ten colors of the top product', () => {
    const big = Array.from({ length: 10 }, (_, i) =>
      c('holiday', 1_000_000, `رنگ${String(i)}`, { productId: 'hoodie-1', quality: 0.95 }),
    );
    const others = [
      c('brand-b', 1_200_000, 'مشکی', { quality: 0.5 }),
      c('radar:brand-c', 900_000, 'طوسی', { quality: 0.4 }),
    ];
    const kept = keptCandidates([...big, ...others], 8);
    expect(new Set(kept.map((k) => k.shopId))).toEqual(
      new Set(['holiday', 'brand-b', 'radar:brand-c']),
    );
    expect(kept.filter((k) => k.productId === 'hoodie-1').length).toBeLessThanOrEqual(2);
  });

  it('the three outfits show other pieces where the catalog has them', () => {
    const tops = [
      c('shop-a', 2_000_000, 'زرشکی', { quality: 0.95 }),
      c('shop-b', 1_500_000, 'مشکی', { quality: 0.8 }),
      c('shop-c', 1_800_000, 'طوسی', { quality: 0.75 }),
    ];
    const bottoms = [
      c('shop-a', 1_500_000, 'مشکی', { quality: 0.95 }),
      c('shop-b', 900_000, 'طوسی', { quality: 0.8 }),
      c('shop-c', 1_100_000, 'مشکی', { quality: 0.75 }),
    ];
    const out = planOutfits(
      [
        { slot: 'TOP', required: true, candidates: tops },
        { slot: 'BOTTOM', required: true, candidates: bottoms },
      ],
      opts(100_000_000),
    );
    expect(out).toHaveLength(3);
    const pieces = out.flatMap((o) => o.items.map((i) => i.candidate.productId));
    expect(new Set(pieces).size).toBe(pieces.length);
  });

  it('two colored pieces that clash are not paired while a neutral one fits', () => {
    const tops = [c('shop-a', 1_000_000, 'آبی روشن', { quality: 0.95 })];
    const bottoms = [
      c('shop-a', 900_000, 'آبی', { quality: 0.95 }),
      c('shop-b', 1_000_000, 'زرد', { quality: 0.9 }),
      c('shop-b', 1_100_000, 'مشکی', { quality: 0.5 }),
    ];
    const o = solveOutfit(
      [
        { slot: 'TOP', required: true, candidates: tops },
        { slot: 'BOTTOM', required: true, candidates: bottoms },
      ],
      opts(100_000_000),
      'BALANCED',
    );
    expect(o?.items.find((i) => i.slot === 'BOTTOM')?.candidate.color).toBe('مشکی');
  });
});

describe('an added piece is not dearer than what was asked for (owner, 1405/09/24)', () => {
  it('a 26.8-million shoe is left out next to a 5.6-million hoodie and 6.7-million trousers', () => {
    const o = solveOutfit(
      [
        { slot: 'TOP', required: true, candidates: [c('a', 5_650_000, 'مشکی')] },
        { slot: 'BOTTOM', required: true, candidates: [c('a', 6_700_000, 'طوسی')] },
        {
          slot: 'SHOES',
          required: false,
          candidates: [c('b', 26_800_000, 'مشکی', { quality: 0.95 })],
        },
      ],
      opts(1_000_000_000),
      'BALANCED',
    );
    expect(o?.items.map((i) => i.slot)).toEqual(['TOP', 'BOTTOM']);
  });

  it('a shoe in proportion stays', () => {
    const o = solveOutfit(
      [
        { slot: 'TOP', required: true, candidates: [c('a', 5_650_000, 'مشکی')] },
        { slot: 'BOTTOM', required: true, candidates: [c('a', 6_700_000, 'طوسی')] },
        { slot: 'SHOES', required: false, candidates: [c('b', 4_000_000, 'مشکی')] },
      ],
      opts(1_000_000_000),
      'BALANCED',
    );
    expect(o?.items.map((i) => i.slot)).toEqual(['TOP', 'BOTTOM', 'SHOES']);
  });
});

describe('OCCASION_FALLBACK', () => {
  it('every occasion widens towards CASUAL, never to itself', () => {
    for (const occ of STYLIST_OCCASIONS) {
      const chain = OCCASION_FALLBACK[occ];
      expect(chain).not.toContain(occ);
      if (occ !== 'CASUAL') expect(chain.at(-1)).toBe('CASUAL');
    }
  });
});
