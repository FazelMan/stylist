// Size chart import (ADR 0076). The block grid below copies Holiday's own workbook
// «D696 D580 D548 D274.xlsx» (sheet «Sheet1», owner 2026-12-20) cell by cell; no file is read.
import { describe, expect, it } from 'vitest';
import {
  type SizeChartGrid,
  columnFor,
  flatMeasurements,
  itemCodesOf,
  parseSizeChartValue,
  parseSizeCharts,
  partsForGarmentKind,
  readSizeChart,
  skuMatchesCode,
} from '../src/size-chart';

const _ = null;
const HOLIDAY: SizeChartGrid = [
  ['جدول سایز بزرگسال: ', _, _, _, _, _, _, _, _, _],
  [_],
  [
    'کد کار: D696',
    _,
    'نوع کار بالا تنه: وست (REGULAR)',
    _,
    _,
    _,
    'کد کار:',
    _,
    'نوع کار پایین تنه:',
    _,
  ],
  ['سایز', 'A', 'B', 'C', 'D', _, 'سایز', 'A', 'B', 'C'],
  [_, 'دور سینه', 'قد کار', 'طول سر شانه', 'قد آستین', _, _, 'دور کمر', 'دور باسن', 'قد کار'],
  ['M', 108, 52, 18, '-', _, 'M', _, _, _],
  ['L', 112, 54, 19, '-', _, 'L', _, _, _],
  ['XL', _, _, _, _, _, 'XL', _, _, _],
  ['2XL', _, _, _, _, _, '2XL', _, _, _],
  [_],
  [
    'کد کار: D580',
    _,
    'نوع کار بالا تنه: بلوز زنانه (REGULAR)',
    _,
    _,
    _,
    'کد کار: D580',
    _,
    'نوع کار پایین تنه: شلوار زنانه (REGULAR)',
    _,
  ],
  ['سایز', 'A', 'B', 'C', 'D', _, 'سایز', 'کمر کش دارد', _, _],
  [_, 'دور سینه', 'قد کار', 'عرض سر شانه', 'قد آستین', _, _, 'دور کمر', 'دور باسن', 'قد کار'],
  ['M', 88, 51, 36, 62, _, 'M', '70-76', 102, 106],
  ['L', 96, 54, 38, 63, _, 'L', '76-82', 108, 108],
  ['XL', 100, 56, 40, 65, _, 'XL', '82-88', 112, 111],
  ['2XL', _, _, _, _, _, '2XL', _, _, _],
  [_],
  [
    'کد کار: D274',
    _,
    'نوع کار بالا تنه: سوییشرت زنانه  (REGULAR)',
    _,
    _,
    _,
    'کد کار: D274',
    _,
    'نوع کار پایین تنه: شلوار زنانه (LOOSE)',
    _,
  ],
  ['سایز', 'آستین رگلان می باشد', _, _, _, _, 'سایز', 'A', 'B', 'C'],
  [_, 'دور سینه', 'قد کار', 'عرض سر شان', 'قد آستین', _, _, 'دور کمر', 'دور باسن', 'قد کار'],
  ['M', 108, 53, '-', 74, _, 'M', '70-76', 106, 109],
  ['L', 112, 56, '-', 77, _, 'L', '76-82', 110, 111],
  ['XL', 120, 59, '-', 79, _, 'XL', '82-88', 114, 113],
  ['2XL', _, _, _, _, _, '2XL', _, _, _],
];

describe('size chart values', () => {
  it('reads numbers, Persian digits, ranges and empty marks', () => {
    expect(parseSizeChartValue(108)).toBe(108);
    expect(parseSizeChartValue('۱۰۸')).toBe(108);
    expect(parseSizeChartValue('70-76')).toEqual({ min: 70, max: 76 });
    expect(parseSizeChartValue('۷۶ تا ۸۲')).toEqual({ min: 76, max: 82 });
    expect(parseSizeChartValue('-')).toBeNull();
    expect(parseSizeChartValue('')).toBeNull();
    expect(parseSizeChartValue('حدود ۵۰')).toBeUndefined();
  });

  it('maps Persian labels to platform keys', () => {
    expect(columnFor('دور سینه')).toMatchObject({ key: 'chest_flat', circumference: true });
    expect(columnFor('عرض سر شانه').key).toBe('shoulder');
    expect(columnFor('عرض سرشانه').key).toBe('shoulder');
    // One shoulder seam, not the width across.
    expect(columnFor('طول سر شانه').key).toBeNull();
    expect(columnFor('قد آستین').key).toBe('sleeve_length');
    expect(columnFor('دور کمر')).toMatchObject({ key: 'waist_flat', circumference: true });
    expect(columnFor('قد كار').key).toBe('length'); // Arabic kaf
  });
});

describe('Holiday workbook (block layout)', () => {
  const { charts, issues } = parseSizeCharts([{ name: 'Sheet1', grid: HOLIDAY }]);
  const find = (code: string, part: 'TOP' | 'BOTTOM') =>
    charts.find((c) => c.code === code && c.table.part === part);
  const table = (code: string, part: 'TOP' | 'BOTTOM') => {
    const t = find(code, part)?.table;
    if (!t) throw new Error(`no ${code} ${part}`);
    return t;
  };

  it('finds every filled table and skips the empty ones', () => {
    expect(charts.map((c) => `${c.code}:${c.table.part ?? ''}`)).toEqual([
      'D696:TOP',
      'D580:TOP',
      'D580:BOTTOM',
      'D274:TOP',
      'D274:BOTTOM',
    ]);
    expect(issues.filter((i) => i.issue !== 'COLUMN_UNKNOWN')).toEqual([]);
  });

  it('keeps title, fit, note and only the sizes that are made', () => {
    const top = find('D274', 'TOP')?.table;
    expect(top).toMatchObject({
      title: 'سوییشرت زنانه',
      fit: 'REGULAR',
      note: 'آستین رگلان می باشد',
    });
    expect(top?.rows.map((r) => r.size)).toEqual(['M', 'L', 'XL']);
    expect(find('D274', 'BOTTOM')?.table).toMatchObject({ title: 'شلوار زنانه', fit: 'RELAXED' });
    expect(find('D580', 'BOTTOM')?.table.note).toBe('کمر کش دارد');
    expect(find('D696', 'TOP')?.table.rows.map((r) => r.size)).toEqual(['M', 'L']);
  });

  it('turns circumferences into flat values and a stretch range into its relaxed end', () => {
    const top = flatMeasurements(table('D580', 'TOP'));
    expect(top).toContainEqual({ size: 'M', key: 'chest_flat', valueCm: 44 });
    expect(top).toContainEqual({ size: 'XL', key: 'shoulder', valueCm: 40 });
    expect(top).toContainEqual({ size: 'L', key: 'sleeve_length', valueCm: 63 });
    const bottom = flatMeasurements(table('D580', 'BOTTOM'));
    expect(bottom).toContainEqual({ size: 'M', key: 'waist_flat', valueCm: 35 });
    expect(bottom).toContainEqual({ size: 'L', key: 'hip_flat', valueCm: 54 });
    // The stored table keeps the seller's range for display.
    expect(find('D580', 'BOTTOM')?.table.rows[0]?.values[0]).toEqual({ min: 70, max: 76 });
  });

  it('never sends a raglan sleeve or a missing value to the fit engine', () => {
    const top = flatMeasurements(table('D274', 'TOP'));
    expect(top.some((m) => m.key === 'sleeve_length')).toBe(false);
    expect(top.some((m) => m.key === 'shoulder')).toBe(false); // «-» in every row
    expect(flatMeasurements(table('D696', 'TOP')).map((m) => m.key)).toEqual([
      'chest_flat',
      'length',
      'chest_flat',
      'length',
    ]);
  });
});

describe('long layout (one row per code and size)', () => {
  it('groups rows by code with fit and note columns', () => {
    const grid: SizeChartGrid = [
      ['کد', 'سایز', 'دور سینه', 'قد کار', 'فرم', 'توضیح'],
      ['d274', 'm', '۱۰۸', 53, 'REGULAR', 'آستین رگلان'],
      ['D274', 'L', 112, 56, '', ''],
      ['C370', 'XXL', 'abc', 60, '', ''],
    ];
    const { charts, issues } = parseSizeCharts([{ name: 'csv', grid }]);
    expect(charts).toHaveLength(1);
    expect(charts[0]).toMatchObject({ code: 'D274', table: { fit: 'REGULAR', part: null } });
    expect(charts[0]?.table.rows.map((r) => r.size)).toEqual(['M', 'L']);
    expect(issues).toContainEqual(expect.objectContaining({ issue: 'VALUE_UNREADABLE', row: 4 }));
  });

  it('reports a file with no table', () => {
    expect(parseSizeCharts([{ name: 's', grid: [['سلام']] }]).issues[0]?.issue).toBe('NO_TABLES');
  });
});

describe('matching a chart to products', () => {
  it('finds item codes in titles, in any case and digits', () => {
    expect(itemCodesOf('سویشرت زنانه A548')).toEqual(['A548']);
    expect(itemCodesOf('شلوار d274 مشکی')).toEqual(['D274']);
    expect(itemCodesOf('بلوز D۵۸۰')).toEqual(['D580']);
    expect(itemCodesOf('هودی 2024 سایز XL')).toEqual([]);
  });

  // Brands append colour and size digits to the code (Holiday: D0420408…), so a SKU cannot tell
  // D274+0 from D2740; the title wins when it names a code, and the preview shows every match.
  it('a SKU belongs to a code when it starts with it and no letter follows', () => {
    expect(skuMatchesCode('D274-M', 'D274')).toBe(true);
    expect(skuMatchesCode('d274M', 'D274')).toBe(false);
    expect(skuMatchesCode('D2740-M', 'D274')).toBe(true);
    expect(skuMatchesCode('A274-M', 'D274')).toBe(false);
  });

  it('maps garment kinds to table parts', () => {
    expect(partsForGarmentKind('OUTERWEAR')).toEqual(['TOP']);
    expect(partsForGarmentKind('BOTTOM')).toEqual(['BOTTOM']);
    expect(partsForGarmentKind('FULL_SET')).toBe('ALL');
    expect(partsForGarmentKind('ACCESSORY')).toBeNull();
  });

  it('reads a stored chart back, and anything malformed as no chart', () => {
    expect(readSizeChart(null)).toBeNull();
    expect(readSizeChart({ tables: [], code: 'D274', updatedAt: 'x' })).toBeNull();
    const ok = parseSizeCharts([{ name: 'S', grid: HOLIDAY }]).charts[0];
    expect(
      readSizeChart({ tables: [ok?.table], code: 'D696', updatedAt: '2026-12-20T00:00:00.000Z' })
        ?.code,
    ).toBe('D696');
  });
});
