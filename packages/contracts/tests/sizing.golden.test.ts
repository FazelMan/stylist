import { describe, expect, it } from 'vitest';
import { type SizeProfile, type SizingProduct, adviseSize, sizeDistance } from '../src';
import { GOLDEN, type GoldenProduct } from './fixtures/size-golden';

/**
 * M2.3 acceptance: on the golden set the advised size equals the judged size or is one size away
 * in at least 75% of cases [target; reported]. The judged size is the brand's own body chart.
 */
function toProduct(g: GoldenProduct): SizingProduct {
  return {
    categoryId: g.categoryId,
    gender: g.gender,
    sizes: g.sizes,
    measurements: g.sizes.flatMap((size, i) =>
      Object.entries(g.garment).map(([key, values]) => ({
        size,
        key,
        valueCm: values[i] as number,
        source: 'MERCHANT_MEASURED' as const,
      })),
    ),
    attributes: [
      { key: 'fit', value: g.fit },
      { key: 'stretch', value: g.stretch },
    ],
  };
}

function cases(g: GoldenProduct): { profile: SizeProfile; judged: string }[] {
  const out: { profile: SizeProfile; judged: string }[] = [];
  g.sizes.forEach((judged, i) => {
    for (const at of ['low', 'mid', 'high'] as const) {
      const value = (r: [number, number] | undefined) =>
        r === undefined
          ? undefined
          : at === 'low'
            ? r[0] + 1
            : at === 'high'
              ? r[1] - 1
              : (r[0] + r[1]) / 2;
      out.push({
        judged,
        profile: {
          gender: g.gender,
          chestCm: value(g.body.chest?.[i]),
          waistCm: value(g.body.waist?.[i]),
          hipCm: value(g.body.hip?.[i]),
        },
      });
    }
  });
  return out;
}

describe('size advice golden set (M2.3)', () => {
  it('advised size is the judged size or one away in >= 75% of cases', () => {
    let total = 0;
    let exact = 0;
    let withinOne = 0;
    const perProduct: string[] = [];
    for (const g of GOLDEN) {
      const product = toProduct(g);
      let pExact = 0;
      let pOne = 0;
      const list = cases(g);
      for (const c of list) {
        const advice = adviseSize(product, c.profile);
        expect(advice.ok).toBe(true);
        if (!advice.ok) continue;
        // Body entered + merchant-measured + known fit: the only high-confidence case.
        expect(advice.confidence).toBe('HIGH');
        const d = sizeDistance(g.sizes, advice.size, c.judged);
        if (d === 0) pExact++;
        if (d !== null && d <= 1) pOne++;
      }
      total += list.length;
      exact += pExact;
      withinOne += pOne;
      perProduct.push(`${g.name}: exact ${pExact}/${list.length}, <=1 ${pOne}/${list.length}`);
    }
    const report = {
      cases: total,
      exact: exact / total,
      withinOneSize: withinOne / total,
    };
    // Reported in docs/PROGRESS.md (M2.3 report).
    // eslint-disable-next-line no-console -- the report is the acceptance output
    console.info(JSON.stringify({ sizeGolden: report, perProduct }, null, 2));
    expect(total).toBeGreaterThanOrEqual(150);
    expect(report.withinOneSize).toBeGreaterThanOrEqual(0.75);
  });
});
