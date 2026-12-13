import { describe, expect, it } from 'vitest';
import {
  allocateRun,
  confidenceOf,
  forecastRange,
  forecastUnits,
  holtForecast,
  naiveUnits,
  shopPrior,
  sizeCurve,
  wape,
} from '../src/supply';

const zeros = (n: number) => Array.from({ length: n }, () => 0);

describe('demand forecast (M4.5)', () => {
  it('counts search clicks as interest and leans a thin product on its shop', () => {
    const base = {
      units: [1, 1, 1, 1],
      views: [100, 100, 100, 100],
      tryons: zeros(4),
      clicks: zeros(4),
      returns: zeros(4),
    };
    const searched = { ...base, searches: [0, 0, 25, 25] };
    expect(forecastUnits(searched, 4)).toBeGreaterThan(forecastUnits(base, 4));
    // The shop converts 1 unit per 100 weighted signals; a product with 5 views and 3 units
    // (a noisy 0.6) is pulled towards it.
    const shop = shopPrior([{ ...base, units: [10, 10, 10, 10], views: [1000, 1000, 1000, 1000] }]);
    expect(shop.conversion).toBeCloseTo(0.01);
    const thin = { ...base, units: [0, 3, 0, 0], views: [0, 5, 0, 0] };
    expect(forecastUnits(thin, 4, shop)).toBeLessThan(forecastUnits(thin, 4));
    expect(shopPrior([{ ...base, views: zeros(4) }]).weight).toBe(0);
  });

  it('follows a steady series and a damped trend, never below zero', () => {
    expect(holtForecast([10, 10, 10, 10, 10, 10, 10, 10], 4)).toBeCloseTo(40, 0);
    const rising = holtForecast([2, 4, 6, 8, 10, 12, 14, 16], 4);
    expect(rising).toBeGreaterThan(4 * 16);
    expect(rising).toBeLessThan(4 * 24);
    expect(holtForecast([20, 15, 10, 5, 1, 0, 0, 0], 4)).toBeGreaterThanOrEqual(0);
    expect(holtForecast([], 4)).toBe(0);
  });

  it('turns interest into units with the product conversion, net of returns', () => {
    const s = {
      // 1 unit per 100 weighted signal; 10 % of units come back.
      units: [10, 10, 10, 10, 10, 10, 10, 10],
      views: [1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000],
      tryons: zeros(8),
      clicks: zeros(8),
      returns: [1, 1, 1, 1, 1, 1, 1, 1],
    };
    expect(forecastUnits(s, 4)).toBeCloseTo(36, 0);
    // Interest doubled and sales followed it (same conversion): about double the demand.
    const hot = {
      ...s,
      units: [10, 10, 10, 10, 20, 20, 20, 20],
      views: [1000, 1000, 1000, 1000, 2000, 2000, 2000, 2000],
      returns: [1, 1, 1, 1, 2, 2, 2, 2],
    };
    expect(forecastUnits(hot, 4)).toBeGreaterThan(65);
    // No interest data at all: the units' own trend.
    expect(forecastUnits({ ...s, views: zeros(8), returns: zeros(8) }, 4)).toBeCloseTo(40, 0);
  });

  it('measures and bounds the error honestly', () => {
    expect(naiveUnits([0, 0, 4, 8, 12, 16], 4)).toBe(40);
    expect(
      wape([
        { forecast: 12, actual: 10 },
        { forecast: 8, actual: 10 },
      ]),
    ).toBeCloseTo(0.2);
    expect(wape([{ forecast: 3, actual: 0 }])).toBeNull();
    const [low, high] = forecastRange(40, 0.2);
    expect(low).toBeLessThan(40);
    expect(high).toBeGreaterThan(40);
    expect(forecastRange(0, null)[0]).toBe(0);
    expect(confidenceOf(12, 50, 0.2)).toBe('HIGH');
    expect(confidenceOf(12, 50, 0.5)).toBe('MEDIUM');
    expect(confidenceOf(4, 50, 0.1)).toBe('LOW');
    expect(confidenceOf(12, 5, 0.1)).toBe('LOW');
    expect(confidenceOf(12, 50, null)).toBe('LOW');
  });
});

describe('size curve (M4.5)', () => {
  it('moves «too small» returns one size up and «too large» one size down', () => {
    const curve = sizeCurve([
      { size: 'L', sold: 30, small: 0, large: 0 },
      { size: 'S', sold: 20, small: 0, large: 0 },
      { size: 'M', sold: 50, small: 20, large: 0 },
    ]);
    expect(curve.map((c) => c.size)).toEqual(['S', 'M', 'L']);
    const share = Object.fromEntries(curve.map((c) => [c.size, c.share]));
    // M sold half but a fifth of it was too small: L gains, M loses.
    expect(share.L).toBeGreaterThan(share.M ?? 0);
    expect(curve.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1);
    expect(curve.find((c) => c.size === 'M')?.soldShare).toBeCloseTo(0.5);
  });

  it('splits a run into whole units that sum exactly', () => {
    const run = allocateRun(
      [
        { size: 'S', share: 0.2 },
        { size: 'M', share: 0.333 },
        { size: 'L', share: 0.467 },
      ],
      100,
    );
    expect(run.reduce((a, r) => a + r.units, 0)).toBe(100);
    expect(run).toEqual([
      { size: 'S', units: 20 },
      { size: 'M', units: 33 },
      { size: 'L', units: 47 },
    ]);
  });
});
