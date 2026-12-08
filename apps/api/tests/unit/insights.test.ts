// M2.8 (ADR 0027): periods in Tehran days, rates, the photo-order group and the A/B verdict.
import { AB_MIN_VIEWS, abVerdict, imageArmOf } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import { periodOf, rate, tehranDay } from '../../src/modules/insights/insights-math';

describe('Tehran days', () => {
  it('a UTC evening is already the next day in Tehran', () => {
    expect(tehranDay(new Date('2026-12-08T19:59:00Z'))).toBe('2026-12-08');
    expect(tehranDay(new Date('2026-12-08T20:31:00Z'))).toBe('2026-12-09');
  });

  it('7 days: today and the six before, from the start of the first Tehran day', () => {
    const p = periodOf(7, new Date('2026-12-08T10:00:00Z'));
    expect(p.keys).toEqual([
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
    ]);
    expect(p.from.toISOString()).toBe('2026-12-01T20:30:00.000Z');
  });
});

describe('rate', () => {
  it('null with no base, four decimals otherwise', () => {
    expect(rate(3, 0)).toBeNull();
    expect(rate(1, 3)).toBe(0.3333);
    expect(rate(2, 2)).toBe(1);
    // A click after a try-on from before the period: never shown above 100%.
    expect(rate(5, 2)).toBe(1);
  });
});

describe('photo-order group', () => {
  it('stable for one session and product, about half and half overall', () => {
    expect(imageArmOf('sess-abcdefghijklmnop', 'p1')).toBe(
      imageArmOf('sess-abcdefghijklmnop', 'p1'),
    );
    let ai = 0;
    for (let i = 0; i < 2000; i++)
      if (imageArmOf(`session-${String(i)}-xyz`, 'p1') === 'AI_FIRST') ai++;
    expect(ai).toBeGreaterThan(900);
    expect(ai).toBeLessThan(1100);
  });
});

describe('A/B verdict (two-proportion z, 95%)', () => {
  it('not enough data under the minimum views of a group', () => {
    expect(abVerdict({ views: AB_MIN_VIEWS - 1, clicks: 50 }, { views: 500, clicks: 1 })).toBe(
      'NOT_ENOUGH_DATA',
    );
  });
  it('a clear difference names the better group; a small one is no difference', () => {
    expect(abVerdict({ views: 1000, clicks: 80 }, { views: 1000, clicks: 40 })).toBe('A');
    expect(abVerdict({ views: 1000, clicks: 40 }, { views: 1000, clicks: 80 })).toBe('B');
    expect(abVerdict({ views: 1000, clicks: 50 }, { views: 1000, clicks: 55 })).toBe(
      'NO_DIFFERENCE',
    );
    expect(abVerdict({ views: 200, clicks: 0 }, { views: 200, clicks: 0 })).toBe('NO_DIFFERENCE');
  });
});
