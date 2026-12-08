// M3.6 (ADR 0034): the trend index is computed only from cells above the anonymity thresholds.
import { describe, expect, it } from 'vitest';
import {
  TRENDS_CONFIG_DEFAULT,
  type TrendCell,
  cellVisible,
  previousSeason,
  seasonDays,
  seasonOf,
  trendColorOf,
  trendIndex,
} from '../src';

const cfg = { ...TRENDS_CONFIG_DEFAULT, minEvents: 10, minShops: 3 };
const cell = (
  signal: TrendCell['signal'],
  key: string,
  count: number,
  shops: number | null = signal === 'SEARCH' ? null : 5,
  dimension: TrendCell['dimension'] = 'CATEGORY',
): TrendCell => ({
  signal,
  dimension,
  key,
  count,
  shops,
  top: shops === null ? null : Math.ceil(count / shops),
});

describe('cell visibility', () => {
  it('hides a cell that one shop holds most of, however many shops and events it has', () => {
    const base = { signal: 'CLICK' as const, dimension: 'CATEGORY' as const, key: 'k', shops: 3 };
    expect(cellVisible({ ...base, count: 102, top: 100 }, cfg)).toBe(false);
    expect(cellVisible({ ...base, count: 102, top: 51 }, cfg)).toBe(true);
    expect(cellVisible({ ...base, count: 102, top: null }, cfg)).toBe(false);
    // Searches carry no shop: events alone decide.
    expect(cellVisible({ ...base, signal: 'SEARCH', shops: null, top: null, count: 10 }, cfg)).toBe(
      true,
    );
  });
});

describe('trend colors', () => {
  it('maps free-text names to the 16 canonical colors and drops anything else', () => {
    expect(trendColorOf('سرمه ای')).toBe('سرمه‌ای');
    expect(trendColorOf('سرمه‌ای تیره')).toBe('سرمه‌ای');
    expect(trendColorOf('خاکستری روشن')).toBe('طوسی');
    expect(trendColorOf('بژ')).toBe('کرم');
    expect(trendColorOf('قهوه‌ای')).toBe('قهوه‌ای');
    expect(trendColorOf('رنگ مخصوص خانم احمدی')).toBeNull();
    expect(trendColorOf(null)).toBeNull();
  });
});

describe('Jalali seasons', () => {
  it('knows the season of a Tehran day and its first and last days', () => {
    expect(seasonOf(new Date('2026-12-08T12:00:00Z'))).toBe('1405-3'); // ۱۷ آذر ۱۴۰۵
    expect(seasonOf(new Date('2026-03-21T12:00:00Z'))).toBe('1405-1'); // ۱ فروردین ۱۴۰۵
    expect(seasonDays('1405-1')).toEqual({ first: '2026-03-21', last: '2026-06-21' });
    expect(seasonDays('1405-3')).toEqual({ first: '2026-09-23', last: '2026-12-21' });
    expect(previousSeason('1405-1')).toBe('1404-4');
    expect(previousSeason('1405-3')).toBe('1405-2');
  });
});

describe('anonymity thresholds', () => {
  it('a cell needs enough events and, for try-on and click, enough distinct shops', () => {
    expect(cellVisible(cell('SEARCH', 'a', 10), cfg)).toBe(true);
    expect(cellVisible(cell('SEARCH', 'a', 9), cfg)).toBe(false);
    expect(cellVisible(cell('CLICK', 'a', 500, 2), cfg)).toBe(false);
    expect(cellVisible(cell('TRYON', 'a', 10, 3), cfg)).toBe(true);
  });

  it('a hidden cell never feeds the index, not even through the totals', () => {
    const rows = trendIndex(
      [cell('CLICK', 'outer.manteau', 40), cell('CLICK', 'one.shop', 1000, 1)],
      [],
      cfg,
    );
    expect(rows.map((r) => r.key)).toEqual(['outer.manteau']);
    // The single shop's 1000 clicks do not shrink the visible key's share.
    expect(rows[0]?.index).toBe(100);
  });
});

describe('trendIndex', () => {
  it('weights the shares of each signal and compares with the previous period', () => {
    const now = [
      cell('SEARCH', 'outer.manteau', 60),
      cell('SEARCH', 'top.shirt', 40),
      cell('CLICK', 'outer.manteau', 30),
      cell('CLICK', 'top.shirt', 30),
    ];
    const before = [
      cell('SEARCH', 'outer.manteau', 50),
      cell('SEARCH', 'top.shirt', 50),
      cell('CLICK', 'outer.manteau', 20),
      cell('CLICK', 'top.shirt', 20),
    ];
    const rows = trendIndex(now, before, cfg);
    const manteau = rows.find((r) => r.key === 'outer.manteau');
    // (0.4 × 0.6 + 0.3 × 0.5) / 0.7 × 100 = 55.71
    expect(manteau?.index).toBe(55.71);
    expect(manteau?.signals).toEqual(['SEARCH', 'CLICK']);
    expect(manteau?.changePct).toBe(11.4);
    expect(rows.find((r) => r.key === 'top.shirt')?.changePct).toBe(-11.4);
  });

  it('a key with no basis in the previous period has no change', () => {
    const rows = trendIndex([cell('SEARCH', 'سبز', 20, null, 'COLOR')], [], cfg);
    expect(rows[0]).toMatchObject({ dimension: 'COLOR', key: 'سبز', changePct: null });
  });
});
