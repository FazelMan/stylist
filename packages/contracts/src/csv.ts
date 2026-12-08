import { z } from 'zod';
import {
  type Gender,
  type MeasurementRanges,
  MEASUREMENT_KEYS,
  MIN_PRICE_RIAL,
  isInRange,
  normalizeSize,
  parseToman,
  tomanToRial,
} from './catalog';
import { toAsciiDigits } from './common';
import { type Currency, parseDisplayAmount } from './markets';

// Decision Q69: one row per variant; rows with the same product_ref (or, without it, the same
// title) form one product. A bad row rejects its whole product; other products are imported.

export const CSV_MAX_ROWS = 5000;
export const CSV_MAX_BYTES = 5 * 1024 * 1024;

export const CSV_BASE_COLUMNS = [
  'product_ref',
  'title',
  'category',
  'gender',
  'color',
  'size',
  'price_toman',
  'stock',
  'description',
] as const;
const REQUIRED = ['title', 'category', 'gender', 'color', 'size', 'price_toman'] as const;
export const measurementColumn = (key: string): string => `m_${key}`;
export const CSV_COLUMNS: readonly string[] = [
  ...CSV_BASE_COLUMNS,
  ...MEASUREMENT_KEYS.map(measurementColumn),
];

/** Persian headers accepted as aliases (a seller may retype the header in Excel). */
const HEADER_ALIASES: Record<string, string> = {
  'کد محصول': 'product_ref',
  عنوان: 'title',
  دسته: 'category',
  دسته‌بندی: 'category',
  جنسیت: 'gender',
  رنگ: 'color',
  سایز: 'size',
  'قیمت (تومان)': 'price_toman',
  قیمت: 'price_toman',
  موجودی: 'stock',
  توضیحات: 'description',
};

const GENDER_ALIASES: Record<string, Gender> = {
  FEMALE: 'FEMALE',
  F: 'FEMALE',
  زنانه: 'FEMALE',
  زن: 'FEMALE',
  MALE: 'MALE',
  M: 'MALE',
  مردانه: 'MALE',
  مرد: 'MALE',
  UNISEX: 'UNISEX',
  U: 'UNISEX',
  یونیسکس: 'UNISEX',
  'زنانه و مردانه': 'UNISEX',
};

export const CSV_ERROR_CODES = [
  'CSV_EMPTY',
  'CSV_TOO_MANY_ROWS',
  'CSV_HEADER_MISSING',
  'CSV_UNKNOWN_COLUMN',
  'CSV_MALFORMED',
  'CSV_REQUIRED',
  'CSV_TITLE_INVALID',
  'CSV_CATEGORY_UNKNOWN',
  'CSV_GENDER_INVALID',
  'CSV_COLOR_INVALID',
  'CSV_SIZE_INVALID',
  'CSV_PRICE_INVALID',
  'CSV_STOCK_INVALID',
  'CSV_MEASUREMENT_INVALID',
  'CSV_MEASUREMENT_OUT_OF_RANGE',
  'CSV_MEASUREMENT_NOT_IN_CATEGORY',
  'CSV_MEASUREMENT_CONFLICT',
  'CSV_DUPLICATE_VARIANT',
  'CSV_GROUP_CONFLICT',
  'CSV_TOO_MANY_VARIANTS',
  'CSV_PRODUCT_REJECTED',
] as const;
export type CsvErrorCode = (typeof CSV_ERROR_CODES)[number];

export const csvRowErrorSchema = z.object({
  /** 1-based record number in the file; the header is row 1. */
  row: z.number().int(),
  column: z.string().nullable(),
  code: z.enum(CSV_ERROR_CODES),
  /** Persian message for the UI. */
  message: z.string(),
});
export type CsvRowError = z.infer<typeof csvRowErrorSchema>;

export const csvImportResultSchema = z.object({
  rowCount: z.number().int(),
  productsCreated: z.number().int(),
  productsRejected: z.number().int(),
  rowsImported: z.number().int(),
  productIds: z.array(z.string()),
  errors: z.array(csvRowErrorSchema),
});
export type CsvImportResult = z.infer<typeof csvImportResultSchema>;

/**
 * RFC 4180 parser: commas (or semicolons, detected from the header), double-quoted fields with
 * "" escapes and line breaks, CRLF or LF, an optional UTF-8 BOM. Returns null when a quote is
 * never closed.
 */
export function parseCsv(input: string): string[][] | null {
  const text = input.replace(/^\uFEFF/, '');
  const firstLine = text.slice(0, text.search(/\r?\n|$/));
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const ch = text.charAt(i);
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        field += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (ch === '\r' && text[i + 1] === '\n') i++;
    } else {
      field += ch;
    }
    i++;
  }
  if (quoted) return null;
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

const escapeCell = (v: string): string => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function toCsv(rows: readonly (readonly string[])[]): string {
  return `\uFEFF${rows.map((r) => r.map(escapeCell).join(',')).join('\r\n')}\r\n`;
}

/** Downloadable template (task 7): header plus example rows (UTF-8 with BOM for Excel). */
export function csvTemplate(): string {
  const example = (
    ref: string,
    title: string,
    category: string,
    color: string,
    size: string,
    price: string,
    m: Partial<Record<(typeof MEASUREMENT_KEYS)[number], string>>,
  ) =>
    CSV_COLUMNS.map((c) => {
      const base: Record<string, string> = {
        product_ref: ref,
        title,
        category,
        gender: 'FEMALE',
        color,
        size,
        price_toman: price,
        stock: '',
        description: '',
      };
      if (c in base) return base[c] ?? '';
      const key = c.slice(2) as (typeof MEASUREMENT_KEYS)[number];
      return m[key] ?? '';
    });
  return toCsv([
    [...CSV_COLUMNS],
    example('P1', 'شلوار جین راسته', 'bottom.jeans', 'آبی', '38', '1250000', {
      waist_flat: '36',
      hip_flat: '48',
      inseam: '76',
      leg_opening_flat: '19',
      rise: '27',
    }),
    example('P1', 'شلوار جین راسته', 'bottom.jeans', 'آبی', '40', '1250000', {
      waist_flat: '38',
      hip_flat: '50',
      inseam: '77',
      leg_opening_flat: '20',
      rise: '28',
    }),
  ]);
}

export interface CsvCategory {
  id: string;
  nameFa: string;
  measurementKeys: readonly string[];
}

export interface CsvProductPlan {
  /** Rows of this product, 1-based like the error report. */
  rows: number[];
  title: string;
  description: string | null;
  categoryId: string;
  gender: Gender;
  variants: { colorName: string; size: string; priceRial: bigint; stock: number | null }[];
  measurements: { size: string; key: string; valueCm: number }[];
}

export interface CsvPlan {
  rowCount: number;
  products: CsvProductPlan[];
  rejectedProducts: number;
  /** Errors without the Persian message (the API adds it). */
  errors: Omit<CsvRowError, 'message'>[];
}

const MAX_VARIANTS_PER_PRODUCT = 200;

/**
 * Validates a CSV and groups it into products. Pure: the API runs it, then creates each product in
 * its own transaction; the UI may use it to preview.
 */
export function planCsvImport(
  text: string,
  categories: readonly CsvCategory[],
  ranges: MeasurementRanges,
  /** M3.7: the shop's currency; `price_toman` is read in its displayed unit (toman for Iran). */
  currency: Currency = 'IRR',
): CsvPlan {
  const fail = (code: CsvErrorCode, column: string | null = null): CsvPlan => ({
    rowCount: 0,
    products: [],
    rejectedProducts: 0,
    errors: [{ row: 1, column, code }],
  });
  const records = parseCsv(text);
  if (records === null) return fail('CSV_MALFORMED');
  const [rawHeader, ...data] = records;
  if (!rawHeader || data.length === 0) return fail('CSV_EMPTY');
  if (data.length > CSV_MAX_ROWS) return fail('CSV_TOO_MANY_ROWS');

  const header = rawHeader.map((h) => {
    const name = h.trim();
    return HEADER_ALIASES[name] ?? name.toLowerCase();
  });
  const unknown = header.find((h) => h !== '' && !CSV_COLUMNS.includes(h));
  if (unknown !== undefined) return fail('CSV_UNKNOWN_COLUMN', unknown);
  const missing = REQUIRED.find((c) => !header.includes(c));
  if (missing) return fail('CSV_HEADER_MISSING', missing);

  const byId = new Map(categories.map((c) => [c.id, c]));
  const byName = new Map(categories.map((c) => [c.nameFa.trim(), c]));
  const errors: Omit<CsvRowError, 'message'>[] = [];

  interface Row {
    row: number;
    group: string;
    title: string;
    description: string | null;
    category?: CsvCategory;
    gender?: Gender;
    colorName: string;
    size: string;
    priceRial?: bigint;
    stock: number | null;
    measurements: { key: string; valueCm: number }[];
    bad: boolean;
  }

  const rows: Row[] = data.map((record, index) => {
    const rowNo = index + 2;
    const cell = (name: string): string => {
      const i = header.indexOf(name);
      return i >= 0 ? (record[i] ?? '').trim() : '';
    };
    let bad = false;
    const err = (code: CsvErrorCode, column: string | null) => {
      errors.push({ row: rowNo, column, code });
      bad = true;
    };
    for (const c of REQUIRED) if (cell(c) === '') err('CSV_REQUIRED', c);

    const title = cell('title');
    if (title !== '' && (title.length < 2 || title.length > 120)) err('CSV_TITLE_INVALID', 'title');
    const catText = cell('category');
    const category = byId.get(catText) ?? byName.get(catText);
    if (catText !== '' && !category) err('CSV_CATEGORY_UNKNOWN', 'category');
    const genderText = cell('gender');
    const gender = GENDER_ALIASES[genderText.toUpperCase()] ?? GENDER_ALIASES[genderText];
    if (genderText !== '' && !gender) err('CSV_GENDER_INVALID', 'gender');
    const colorName = cell('color');
    if (colorName.length > 30) err('CSV_COLOR_INVALID', 'color');
    const size = normalizeSize(cell('size'));
    if (cell('size') !== '' && !/^[A-Z0-9][A-Z0-9./-]{0,11}$/.test(size)) {
      err('CSV_SIZE_INVALID', 'size');
    }
    let priceRial: bigint | undefined;
    if (cell('price_toman') !== '') {
      if (currency === 'IRR') {
        const toman = parseToman(cell('price_toman'));
        priceRial = toman === null ? undefined : tomanToRial(toman);
      } else {
        priceRial = parseDisplayAmount(cell('price_toman'), currency) ?? undefined;
      }
      if (priceRial === undefined || priceRial < MIN_PRICE_RIAL) {
        err('CSV_PRICE_INVALID', 'price_toman');
      }
    }
    let stock: number | null = null;
    const stockText = toAsciiDigits(cell('stock'));
    if (stockText !== '') {
      if (/^\d{1,7}$/.test(stockText)) stock = Number(stockText);
      else err('CSV_STOCK_INVALID', 'stock');
    }
    const measurements: { key: string; valueCm: number }[] = [];
    for (const key of MEASUREMENT_KEYS) {
      const column = measurementColumn(key);
      const raw = toAsciiDigits(cell(column)).replace('٫', '.').replace('/', '.');
      if (raw === '') continue;
      if (!/^\d{1,3}(\.\d)?$/.test(raw)) {
        err('CSV_MEASUREMENT_INVALID', column);
        continue;
      }
      const valueCm = Number(raw);
      if (category && !category.measurementKeys.includes(key)) {
        err('CSV_MEASUREMENT_NOT_IN_CATEGORY', column);
      } else if (!isInRange(ranges, key, valueCm)) {
        err('CSV_MEASUREMENT_OUT_OF_RANGE', column);
      } else {
        measurements.push({ key, valueCm });
      }
    }
    const ref = cell('product_ref');
    return {
      row: rowNo,
      group: ref !== '' ? `ref:${ref}` : `title:${title}`,
      title,
      description: cell('description') || null,
      category,
      gender,
      colorName,
      size,
      priceRial,
      stock,
      measurements,
      bad,
    };
  });

  const groups = new Map<string, Row[]>();
  for (const r of rows) groups.set(r.group, [...(groups.get(r.group) ?? []), r]);

  const products: CsvProductPlan[] = [];
  let rejectedProducts = 0;
  for (const group of groups.values()) {
    const [first] = group;
    if (!first) continue;
    let groupBad = group.some((r) => r.bad);
    const groupErr = (row: number, column: string | null, code: CsvErrorCode) => {
      errors.push({ row, column, code });
      groupBad = true;
    };
    const variantKeys = new Set<string>();
    const measured = new Map<string, number>();
    for (const r of group) {
      if (r.title !== first.title) groupErr(r.row, 'title', 'CSV_GROUP_CONFLICT');
      if (r.category && first.category && r.category.id !== first.category.id) {
        groupErr(r.row, 'category', 'CSV_GROUP_CONFLICT');
      }
      if (r.gender && first.gender && r.gender !== first.gender) {
        groupErr(r.row, 'gender', 'CSV_GROUP_CONFLICT');
      }
      const vk = `${r.colorName.toLowerCase()}\u0000${r.size}`;
      if (variantKeys.has(vk)) groupErr(r.row, 'size', 'CSV_DUPLICATE_VARIANT');
      variantKeys.add(vk);
      for (const m of r.measurements) {
        const mk = `${r.size}\u0000${m.key}`;
        const prev = measured.get(mk);
        if (prev !== undefined && prev !== m.valueCm) {
          groupErr(r.row, measurementColumn(m.key), 'CSV_MEASUREMENT_CONFLICT');
        }
        measured.set(mk, m.valueCm);
      }
    }
    if (group.length > MAX_VARIANTS_PER_PRODUCT) {
      groupErr(first.row, null, 'CSV_TOO_MANY_VARIANTS');
    }
    if (groupBad || !first.category || !first.gender) {
      rejectedProducts++;
      const badRows = new Set(errors.map((e) => e.row));
      for (const r of group) {
        if (!badRows.has(r.row))
          errors.push({ row: r.row, column: null, code: 'CSV_PRODUCT_REJECTED' });
      }
      continue;
    }
    products.push({
      rows: group.map((r) => r.row),
      title: first.title,
      description: group.find((r) => r.description)?.description ?? null,
      categoryId: first.category.id,
      gender: first.gender,
      variants: group.map((r) => ({
        colorName: r.colorName,
        size: r.size,
        priceRial: r.priceRial ?? 0n,
        stock: r.stock,
      })),
      measurements: [...measured].map(([mk, valueCm]) => {
        const [size = '', key = ''] = mk.split('\u0000');
        return { size, key, valueCm };
      }),
    });
  }
  errors.sort((a, b) => a.row - b.row);
  return { rowCount: data.length, products, rejectedProducts, errors };
}
