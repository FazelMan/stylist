import { describe, expect, it } from 'vitest';
import { parseBatchCsv } from '../../src/modules/admin/batch-csv';

describe('parseBatchCsv (docs/07 §5.1 item 5)', () => {
  it('reads phones in any digits and form, shop slugs, and skips a header and blank lines', () => {
    const { rows, invalid } = parseBatchCsv(
      '﻿phone,amount\n۰۹۱۲۱۲۳۴۵۶۷,۲۰\n\n+989121112233;5\nmy-shop\t10\n0912 111 4455,7\r\n',
    );
    expect(invalid).toEqual([]);
    expect(rows.map((r) => [r.line, r.target, r.amount])).toEqual([
      [2, { phone: '+989121234567' }, 20],
      [4, { phone: '+989121112233' }, 5],
      [5, { slug: 'my-shop' }, 10],
      [6, { phone: '+989121114455' }, 7],
    ]);
  });

  it('marks bad targets, bad amounts and duplicates with their line', () => {
    const { rows, invalid } = parseBatchCsv(
      [
        'My Shop!,5',
        '09121234567,0',
        '09121234567,abc',
        'shop-a,1000001',
        'shop-a,3',
        'shop-a,4',
        'x,y,z',
      ].join('\n'),
    );
    expect(rows.map((r) => r.line)).toEqual([5]);
    expect(invalid.map((r) => [r.line, r.reason])).toEqual([
      [1, 'FORMAT'],
      [2, 'AMOUNT'],
      [3, 'AMOUNT'],
      [4, 'AMOUNT'],
      [6, 'DUPLICATE'],
      [7, 'FORMAT'],
    ]);
  });

  it('uses the default amount for rows without one', () => {
    expect(parseBatchCsv('shop-b\n', 9).rows[0]?.amount).toBe(9);
    expect(parseBatchCsv('shop-b\n').invalid[0]?.reason).toBe('AMOUNT');
  });
});
