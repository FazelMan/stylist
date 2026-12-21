import { describe, expect, it } from 'vitest';
import {
  buildCostReport,
  callMicros,
  fromMicros,
  modelOf,
  priceKey,
  tehranDay,
  toMicros,
  valueAt,
} from '../../src/modules/admin/cost-report';
import type { TraceCost } from '../../src/modules/jobs';

// ADR 0080: platform cost in rial at the dollar rate of each moment.
const at = (iso: string) => new Date(iso);
const call = (over: Partial<TraceCost>): TraceCost => ({
  jobId: 'j1',
  shopId: 's1',
  type: 'STUDIO_DRESS',
  adapter: 'apinex',
  providerModel: 'gemini-3-pro-image',
  unit: 'images',
  cost: '1',
  delivered: true,
  createdAt: at('2026-12-20T10:00:00Z'),
  ...over,
});
const prices = new Map([
  [priceKey('apinex', 'gemini-3-pro-image'), [{ at: at('2026-01-01'), value: 30_000n }]],
  [priceKey('apinex', '*'), [{ at: at('2026-01-01'), value: 20_000n }]],
]);

describe('price history', () => {
  const points = [
    { at: at('2026-12-01T00:00:00Z'), value: 1_000_000n },
    { at: at('2026-12-10T00:00:00Z'), value: 1_200_000n },
  ];
  it('takes the value in force at the moment, else the first one', () => {
    expect(valueAt(points, at('2026-12-05'))).toBe(1_000_000n);
    expect(valueAt(points, at('2026-12-10T00:00:00Z'))).toBe(1_200_000n);
    expect(valueAt(points, at('2026-12-31'))).toBe(1_200_000n);
    expect(valueAt(points, at('2026-11-01'))).toBe(1_000_000n);
    expect(valueAt([], at('2026-12-05'))).toBeNull();
  });

  it('dollars in micro-dollars, without float', () => {
    expect(toMicros('0.03')).toBe(30_000n);
    expect(toMicros('2')).toBe(2_000_000n);
    expect(fromMicros(1_234_567n)).toBe('1.2345');
  });

  it('a model price ignores the provenance tag APINEX adds', () => {
    expect(modelOf('gemini-3-pro-image [c2pa:openai]')).toBe('gemini-3-pro-image');
  });
});

describe('cost of a call', () => {
  it('reported dollars, or images times the model price, or the adapter default', () => {
    expect(callMicros(call({ unit: 'usd', cost: '0.0250' }), prices).micros).toBe(25_000n);
    expect(callMicros(call({ cost: '2' }), prices).micros).toBe(60_000n);
    expect(callMicros(call({ providerModel: 'seedream-5' }), prices).micros).toBe(20_000n);
    expect(callMicros(call({ adapter: 'other' }), prices)).toEqual({ micros: 0n, unpriced: true });
    expect(callMicros(call({ unit: 'USD', cost: '0.5' }), prices).micros).toBe(500_000n);
    expect(callMicros(call({ cost: '0.5' }), prices).micros).toBe(15_000n);
    expect(callMicros(call({ unit: 'local' }), prices)).toEqual({ micros: 0n, unpriced: false });
    expect(callMicros(call({ unit: 'tokens', cost: '900' }), prices).unpriced).toBe(true);
    expect(callMicros(call({ unit: null, cost: null }), prices)).toEqual({
      micros: 0n,
      unpriced: false,
    });
  });
});

describe('cost report', () => {
  const usdRates = [
    { at: at('2026-12-01T00:00:00Z'), value: 1_000_000n }, // 100,000 toman
    { at: at('2026-12-20T12:00:00Z'), value: 1_300_000n }, // 130,000 toman
  ];
  const creditPrices = [{ at: at('2026-01-01'), value: 25_000n }]; // 2,500 toman
  const traces = [
    call({ jobId: 'j1', createdAt: at('2026-12-20T10:00:00Z'), delivered: false }),
    call({ jobId: 'j1', createdAt: at('2026-12-20T10:01:00Z') }),
    call({
      jobId: 'j2',
      shopId: 's2',
      type: 'CONSUMER_TRYON',
      createdAt: at('2026-12-20T13:00:00Z'),
    }),
  ];
  const charges = [
    { jobId: 'j1', credits: 3, at: at('2026-12-20T10:02:00Z') },
    { jobId: 'j2', credits: 2, at: at('2026-12-20T13:01:00Z') },
    { jobId: 'j2', credits: -1, at: at('2026-12-20T14:00:00Z') }, // half given back
  ];

  it('prices each call at the rate of its moment and each credit at its value', () => {
    const r = buildCostReport({
      traces,
      charges,
      usdRates,
      creditPrices,
      modelPrices: prices,
      groupBy: 'SHOP',
    });
    // j1: two calls x $0.03 at 1,000,000 rial = 60,000; j2: $0.03 at 1,300,000 = 39,000.
    expect(r.total).toMatchObject({
      attempts: 3,
      images: 2,
      usd: '0.0900',
      costRial: '99000',
      credits: 4,
      revenueRial: '100000',
      marginRial: '1000',
      costPerImageRial: '49500',
      unpriced: 0,
    });
    expect(r.rows.map((x) => [x.key, x.costRial, x.revenueRial])).toEqual([
      ['s1', '60000', '75000'],
      ['s2', '39000', '25000'],
    ]);
  });

  it('groups by section, model and Tehran day', () => {
    const base = { traces, charges, usdRates, creditPrices, modelPrices: prices };
    expect(buildCostReport({ ...base, groupBy: 'SECTION' }).rows.map((x) => x.key)).toEqual([
      'STUDIO_DRESS',
      'CONSUMER_TRYON',
    ]);
    expect(buildCostReport({ ...base, groupBy: 'MODEL' }).rows[0]?.key).toBe(
      'apinex · gemini-3-pro-image',
    );
    expect(tehranDay(at('2026-12-20T21:00:00Z'))).toBe('2026-12-21');
    expect(buildCostReport({ ...base, groupBy: 'DAY' }).rows.map((x) => x.key)).toEqual([
      '2026-12-20',
    ]);
  });

  it('a call of an unpriced model is counted and flagged, never guessed', () => {
    const r = buildCostReport({
      traces: [call({ adapter: 'other' })],
      charges: [],
      usdRates,
      creditPrices,
      modelPrices: prices,
      groupBy: 'MODEL',
    });
    expect(r.total).toMatchObject({ unpriced: 1, costRial: '0', costPerImageRial: '0' });
  });
});
