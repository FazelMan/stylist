import { describe, expect, it } from 'vitest';
import { DEFAULT_MEASUREMENT_RANGES } from '../src/catalog';
import { CSV_COLUMNS, csvTemplate, parseCsv, planCsvImport, toCsv } from '../src/csv';

const CATEGORIES = [
  {
    id: 'bottom.jeans',
    nameFa: 'شلوار جین',
    measurementKeys: ['waist_flat', 'hip_flat', 'inseam', 'leg_opening_flat', 'rise'],
  },
  {
    id: 'top.tshirt',
    nameFa: 'تیشرت',
    measurementKeys: ['length', 'chest_flat', 'shoulder', 'sleeve_length'],
  },
];

const HEADER =
  'product_ref,title,category,gender,color,size,price_toman,stock,m_waist_flat,m_length';

const plan = (text: string) => planCsvImport(text, CATEGORIES, DEFAULT_MEASUREMENT_RANGES);

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, line breaks in fields, CRLF, BOM and blank lines', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","he said ""hi"""\r\n\r\n"multi\nline",2\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"'],
      ['multi\nline', '2'],
    ]);
  });

  it('detects a semicolon delimiter and refuses an unclosed quote', () => {
    expect(parseCsv('a;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseCsv('a,b\n"1,2')).toBeNull();
  });

  it('round-trips with toCsv', () => {
    const rows = [
      ['a', 'b,c'],
      ['"q"', 'line\nbreak'],
    ];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
});

describe('template', () => {
  it('has every column and imports cleanly', () => {
    const t = csvTemplate();
    expect(t.startsWith('\uFEFF')).toBe(true);
    expect(parseCsv(t)?.[0]).toEqual([...CSV_COLUMNS]);
    const p = plan(t);
    expect(p.errors).toEqual([]);
    expect(p.products).toHaveLength(1);
    expect(p.products[0]?.variants).toHaveLength(2);
    expect(p.products[0]?.measurements).toHaveLength(10);
  });
});

describe('planCsvImport (Decision Q69)', () => {
  it('groups rows into products by product_ref, else by title; price in toman becomes rial', () => {
    const p = plan(
      [
        HEADER,
        'J1,جین آبی,bottom.jeans,FEMALE,آبی,38,۱٬۲۰۰٬۰۰۰,5,36,',
        'J1,جین آبی,bottom.jeans,FEMALE,آبی,40,1200000,,38,',
        ',تیشرت ساده,تیشرت,زنانه,سفید,M,450000,,,70',
        ',تیشرت ساده,تیشرت,زنانه,مشکی,M,450000,,,70',
      ].join('\n'),
    );
    expect(p.errors).toEqual([]);
    expect(p.rowCount).toBe(4);
    expect(p.products).toHaveLength(2);
    const [jeans, tee] = p.products;
    expect(jeans).toMatchObject({
      rows: [2, 3],
      categoryId: 'bottom.jeans',
      gender: 'FEMALE',
      variants: [
        { colorName: 'آبی', size: '38', priceRial: 12_000_000n, stock: 5 },
        { colorName: 'آبی', size: '40', priceRial: 12_000_000n, stock: null },
      ],
      measurements: [
        { size: '38', key: 'waist_flat', valueCm: 36 },
        { size: '40', key: 'waist_flat', valueCm: 38 },
      ],
    });
    expect(tee).toMatchObject({ categoryId: 'top.tshirt', variants: [{}, {}] });
    expect(tee?.measurements).toEqual([{ size: 'M', key: 'length', valueCm: 70 }]);
  });

  it('a bad row rejects its whole product, other products still import', () => {
    const p = plan(
      [
        HEADER,
        'A,محصول الف,bottom.jeans,FEMALE,آبی,38,abc,,36,',
        'A,محصول الف,bottom.jeans,FEMALE,آبی,40,1200000,,38,',
        'B,محصول ب,bottom.jeans,FEMALE,آبی,38,1200000,,300,',
        'C,محصول ج,unknown.cat,FEMALE,آبی,38,1200000,,,',
        'D,محصول د,bottom.jeans,FEMALE,آبی,38,1200000,,,80',
        'E,محصول ه,bottom.jeans,FEMALE,آبی,38,1200000,,,',
      ].join('\n'),
    );
    expect(p.products.map((x) => x.title)).toEqual(['محصول ه']);
    expect(p.rejectedProducts).toBe(4);
    expect(p.errors).toEqual([
      { row: 2, column: 'price_toman', code: 'CSV_PRICE_INVALID' },
      { row: 3, column: null, code: 'CSV_PRODUCT_REJECTED' },
      { row: 4, column: 'm_waist_flat', code: 'CSV_MEASUREMENT_OUT_OF_RANGE' },
      { row: 5, column: 'category', code: 'CSV_CATEGORY_UNKNOWN' },
      { row: 6, column: 'm_length', code: 'CSV_MEASUREMENT_NOT_IN_CATEGORY' },
    ]);
  });

  it('reports duplicates, group conflicts and conflicting measurements', () => {
    const p = plan(
      [
        HEADER,
        'A,الف,bottom.jeans,FEMALE,آبی,38,1200000,,36,',
        'A,الف,bottom.jeans,FEMALE,آبی,38,1200000,,36,',
        'B,محصول ب,bottom.jeans,FEMALE,آبی,38,1200000,,36,',
        'B,محصول ب,bottom.jeans,MALE,مشکی,38,1200000,,37,',
      ].join('\n'),
    );
    expect(p.products).toEqual([]);
    expect(p.errors).toEqual(
      [
        { row: 3, column: 'size', code: 'CSV_DUPLICATE_VARIANT' },
        { row: 2, column: null, code: 'CSV_PRODUCT_REJECTED' },
        { row: 5, column: 'gender', code: 'CSV_GROUP_CONFLICT' },
        { row: 5, column: 'm_waist_flat', code: 'CSV_MEASUREMENT_CONFLICT' },
        { row: 4, column: null, code: 'CSV_PRODUCT_REJECTED' },
      ].sort((a, b) => a.row - b.row),
    );
  });

  it('file-level problems stop the import', () => {
    expect(plan('').errors).toEqual([{ row: 1, column: null, code: 'CSV_EMPTY' }]);
    expect(plan('title,category\nx,y').errors[0]).toMatchObject({ code: 'CSV_HEADER_MISSING' });
    expect(plan(`${HEADER},colour\n`).errors[0]).toMatchObject({ code: 'CSV_EMPTY' });
    expect(plan(`${HEADER},colour\na,b,c,d,e,f,g,h,i,j,k`).errors[0]).toEqual({
      row: 1,
      column: 'colour',
      code: 'CSV_UNKNOWN_COLUMN',
    });
  });

  it('accepts Persian headers', () => {
    const p = plan('عنوان,دسته,جنسیت,رنگ,سایز,قیمت (تومان)\nتیشرت,top.tshirt,UNISEX,سفید,L,300000');
    expect(p.errors).toEqual([]);
    expect(p.products[0]?.gender).toBe('UNISEX');
  });

  it('plans 1000 rows quickly', () => {
    const rows = [HEADER];
    for (let i = 0; i < 1000; i++) {
      rows.push(
        `P${String(Math.floor(i / 4))},محصول ${String(Math.floor(i / 4))},bottom.jeans,FEMALE,آبی,${String(36 + (i % 4) * 2)},1200000,,${String(34 + (i % 4))},`,
      );
    }
    const started = performance.now();
    const p = plan(rows.join('\n'));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(p.products).toHaveLength(250);
    expect(p.errors).toEqual([]);
  });
});
