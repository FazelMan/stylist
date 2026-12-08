// M3.3 (ADR 0031): the Bayesian size model, the A/B rule for causal claims and the advisor using
// the model's evidence.
import { describe, expect, it } from 'vitest';
import {
  type FitCounts,
  type SizingProduct,
  ZERO_COUNTS,
  adviceArmOf,
  adviseSize,
  betaCdf,
  fitPosterior,
  pooledPrior,
  returnsAbVerdict,
  sumCounts,
} from '../src';

const c = (over: Partial<FitCounts>): FitCounts => ({ ...ZERO_COUNTS, ...over });

describe('betaCdf', () => {
  it('matches known values', () => {
    expect(betaCdf(0.5, 1, 1)).toBeCloseTo(0.5, 10);
    expect(betaCdf(0.3, 2, 2)).toBeCloseTo(0.216, 6); // 3x² − 2x³
    expect(betaCdf(0.9, 5, 1)).toBeCloseTo(0.59049, 6); // x⁵
    expect(betaCdf(0.2, 3, 7)).toBeCloseTo(0.2618, 4); // P(Bin(9, 0.2) ≥ 3)
  });
});

describe('fitPosterior', () => {
  it('says nothing under minOwn outcomes, however one-sided', () => {
    const p = fitPosterior(c({ SMALL: 4 }), pooledPrior(ZERO_COUNTS));
    expect(p.runs).toBeNull();
    expect(p.n).toBe(4);
  });

  it('a product most shoppers call small runs SMALL', () => {
    const p = fitPosterior(c({ SMALL: 9, OK: 4, LARGE: 1 }), pooledPrior(ZERO_COUNTS));
    expect(p.runs).toBe('SMALL');
    expect(p.problem.SMALL).toBeGreaterThan(0.9);
    expect(p.mean.SMALL).toBeGreaterThan(p.mean.LARGE);
  });

  it('a mostly fine product runs nothing', () => {
    expect(
      fitPosterior(c({ OK: 18, SMALL: 2, LONG: 1 }), pooledPrior(ZERO_COUNTS)).runs,
    ).toBeNull();
  });

  it('pooling: the same few outcomes say more inside a brand category that runs small', () => {
    const own = c({ SMALL: 4, OK: 2 });
    const neutral = fitPosterior(own, pooledPrior(ZERO_COUNTS));
    const smallBrand = fitPosterior(own, pooledPrior(sumCounts([c({ SMALL: 40, OK: 20 })])));
    expect(smallBrand.problem.SMALL).toBeGreaterThan(neutral.problem.SMALL);
  });
});

describe('returnsAbVerdict (no causal claim without a control group)', () => {
  it('needs enough orders in both groups', () => {
    expect(
      returnsAbVerdict({ orders: 99, sizeReturns: 0 }, { orders: 500, sizeReturns: 100 }),
    ).toBe('NOT_ENOUGH_DATA');
  });
  it('FEWER only when the difference is significant', () => {
    expect(
      returnsAbVerdict({ orders: 400, sizeReturns: 20 }, { orders: 400, sizeReturns: 60 }),
    ).toBe('FEWER');
    expect(
      returnsAbVerdict({ orders: 400, sizeReturns: 38 }, { orders: 400, sizeReturns: 42 }),
    ).toBe('NO_DIFFERENCE');
  });
  it('arms are stable per session and shop and split about half and half', () => {
    expect(adviceArmOf('s1', 'shop')).toBe(adviceArmOf('s1', 'shop'));
    const shown = Array.from({ length: 2000 }, (_, i) =>
      adviceArmOf(`s${String(i)}`, 'shop'),
    ).filter((a) => a === 'SHOWN').length;
    expect(shown).toBeGreaterThan(900);
    expect(shown).toBeLessThan(1100);
  });
});

describe('adviseSize with the size model', () => {
  const tee = (over: Partial<SizingProduct> = {}): SizingProduct => {
    const flats = { S: 50, M: 53, L: 56, XL: 59 } as const;
    return {
      categoryId: 'top.tshirt',
      gender: 'MALE',
      sizes: ['S', 'M', 'L', 'XL'],
      measurements: Object.entries(flats).map(([size, chest]) => ({
        size,
        key: 'chest_flat',
        valueCm: chest,
        source: 'MERCHANT_MEASURED' as const,
      })),
      attributes: [{ key: 'fit', value: 'REGULAR' }],
      ...over,
    };
  };

  it('a size that runs small moves the advice up and says so', () => {
    const plain = adviseSize(tee(), { chestCm: 95 });
    const runs = adviseSize(
      tee({ fitEvidence: [{ size: 'M', runs: 'SMALL', probability: 0.97, n: 12 }] }),
      { chestCm: 95 },
    );
    if (!plain.ok || !runs.ok) throw new Error('no advice');
    expect(plain.size).toBe('M');
    expect(runs.size).toBe('L');
    expect(runs.reasons).toContain('FEEDBACK_ADJUSTED');
    expect(runs.confidence).not.toBe('HIGH');
  });

  it('evidence that agrees with the measurements changes nothing', () => {
    const a = adviseSize(
      tee({ fitEvidence: [{ size: 'S', runs: 'SMALL', probability: 0.95, n: 8 }] }),
      { chestCm: 95 },
    );
    if (!a.ok) throw new Error('no advice');
    expect(a.size).toBe('M');
    expect(a.reasons).not.toContain('FEEDBACK_ADJUSTED');
  });
});
