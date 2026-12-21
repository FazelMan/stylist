import { z } from 'zod';
import { ATTRIBUTE_ENUMS, MEASUREMENT_KEYS, type MeasurementKey, normalizeSize } from './catalog';
import { normalizeFa, toAsciiDigits } from './common';

/**
 * Size charts as the seller writes them (owner request 2026-12-20, ADR 0076). A chart keeps the
 * seller's own table for display (circumferences, ranges such as an elastic waist «70-76», columns
 * the platform has no key for) and is the source of the flat measurements the fit engine uses.
 * Import: an Excel workbook in the brand's block layout («کد کار: D274» above each table) or a
 * long CSV (code, size, one column per measurement). Matching is by item code.
 */

export const SIZE_CHART_MAX_BYTES = 1_000_000;
export const SIZE_CHART_MAX_TABLES = 4;
export const SIZE_CHART_MAX_ROWS = 20;
export const SIZE_CHART_MAX_COLUMNS = 10;
const LABEL_MAX = 40;
const NOTE_MAX = 200;

export const SIZE_CHART_PARTS = ['TOP', 'BOTTOM'] as const;
export type SizeChartPart = (typeof SIZE_CHART_PARTS)[number];
export type SizeChartFit = (typeof ATTRIBUTE_ENUMS.fit)[number];

const cm = z.number().min(0).max(300);
export const sizeChartValueSchema = z.union([
  cm,
  z.object({ min: cm, max: cm }).refine((r) => r.min <= r.max, 'RANGE_INVALID'),
  z.null(),
]);
export type SizeChartValue = z.infer<typeof sizeChartValueSchema>;

export const sizeChartColumnSchema = z.object({
  label: z.string().trim().min(1).max(LABEL_MAX),
  /** Platform measurement this column feeds; null = shown only (no platform key, or not comparable). */
  key: z.enum(MEASUREMENT_KEYS).nullable(),
  /** The seller wrote a full circumference («دور»); the platform key is the flat half. */
  circumference: z.boolean(),
});
export type SizeChartColumn = z.infer<typeof sizeChartColumnSchema>;

export const sizeChartTableSchema = z.object({
  /** Garment as the seller named it («سوییشرت زنانه»); null when not given. */
  title: z.string().trim().max(LABEL_MAX).nullable(),
  part: z.enum(SIZE_CHART_PARTS).nullable(),
  fit: z.enum(ATTRIBUTE_ENUMS.fit).nullable(),
  note: z.string().trim().max(NOTE_MAX).nullable(),
  columns: z.array(sizeChartColumnSchema).min(1).max(SIZE_CHART_MAX_COLUMNS),
  rows: z
    .array(z.object({ size: z.string().min(1).max(12), values: z.array(sizeChartValueSchema) }))
    .min(1)
    .max(SIZE_CHART_MAX_ROWS),
});
export type SizeChartTable = z.infer<typeof sizeChartTableSchema>;

/** Stored on the product (`products.sizeChart`). */
export const productSizeChartSchema = z.object({
  tables: z.array(sizeChartTableSchema).min(1).max(SIZE_CHART_MAX_TABLES),
  /** Item code the chart was imported under. */
  code: z.string().max(20).nullable(),
  updatedAt: z.iso.datetime(),
});
export type ProductSizeChart = z.infer<typeof productSizeChartSchema>;

/** The stored JSON read back; anything that no longer fits the schema reads as no chart. */
export function readSizeChart(json: unknown): ProductSizeChart | null {
  if (json === null || json === undefined) return null;
  const r = productSizeChartSchema.safeParse(json);
  return r.success ? r.data : null;
}

// ---------- parsing ----------

export type SizeChartCell = string | number | null;
export type SizeChartGrid = SizeChartCell[][];

export const SIZE_CHART_ISSUES = [
  'NO_TABLES',
  'TABLE_WITHOUT_CODE',
  'TABLE_WITHOUT_ROWS',
  'VALUE_UNREADABLE',
  'COLUMN_UNKNOWN',
  'DUPLICATE_CODE_PART',
] as const;
export type SizeChartIssue = (typeof SIZE_CHART_ISSUES)[number];

export interface ParsedSizeChart {
  code: string;
  table: SizeChartTable;
}
export interface SizeChartParseResult {
  charts: ParsedSizeChart[];
  issues: { issue: SizeChartIssue; sheet: string; row: number; detail: string | null }[];
}

/** Item code as brands write it: one letter and 3 to 5 digits (D274), case-insensitive. */
export const ITEM_CODE = /^[A-Z]{1,2}\d{3,5}$/;
const CODE_IN_TEXT = /([A-Za-z]{1,2}\d{3,5})/;

interface LabelRule {
  match: RegExp;
  key: MeasurementKey | null;
  circumference: boolean;
}
/** Column labels (normalized Persian) → platform key. First match wins; order matters. */
const LABEL_RULES: LabelRule[] = [
  { match: /دور سینه|دور بالاتنه/, key: 'chest_flat', circumference: true },
  { match: /عرض سینه|نیم سینه/, key: 'chest_flat', circumference: false },
  { match: /دور کمر/, key: 'waist_flat', circumference: true },
  { match: /عرض کمر|نیم کمر/, key: 'waist_flat', circumference: false },
  { match: /دور باسن/, key: 'hip_flat', circumference: true },
  { match: /عرض باسن|نیم باسن/, key: 'hip_flat', circumference: false },
  { match: /دور (مچ|دمپا|پاچه)/, key: 'leg_opening_flat', circumference: true },
  { match: /عرض (مچ|دمپا|پاچه)|دمپا/, key: 'leg_opening_flat', circumference: false },
  { match: /دور (دامن|لبه|پایین)/, key: 'hem_flat', circumference: true },
  { match: /عرض (دامن|لبه|پایین)/, key: 'hem_flat', circumference: false },
  // «طول سر شانه» is one shoulder seam (about 18 cm on a vest), not the width across.
  { match: /طول سر ?شانه/, key: null, circumference: false },
  { match: /(عرض )?سر ?شان(ه)?/, key: 'shoulder', circumference: false },
  { match: /قد آستین|طول آستین/, key: 'sleeve_length', circumference: false },
  { match: /قد داخل پا|داخل پا|فاق تا پایین/, key: 'inseam', circumference: false },
  { match: /فاق/, key: 'rise', circumference: false },
  {
    match: /قد کار|قد لباس|قد شلوار|قد دامن|طول کار|^قد$|^طول$/,
    key: 'length',
    circumference: false,
  },
];

const norm = (s: string) => normalizeFa(s).replace(/[:：]/g, '').trim();
const text = (c: SizeChartCell | undefined): string =>
  c === null || c === undefined ? '' : typeof c === 'number' ? String(c) : c.trim();

export function columnFor(label: string): SizeChartColumn {
  const n = norm(label);
  const rule = LABEL_RULES.find((r) => r.match.test(n));
  return {
    label: label.trim().slice(0, LABEL_MAX),
    key: rule ? rule.key : null,
    circumference: rule ? rule.circumference : false,
  };
}

/** «108», «۱۰۸», «70-76», «۷۰ تا ۷۶»; «-» or empty = no value. undefined = unreadable. */
export function parseSizeChartValue(cell: SizeChartCell): SizeChartValue | undefined {
  if (typeof cell === 'number')
    return Number.isFinite(cell) && cell >= 0 && cell <= 300 ? cell : undefined;
  const s = toAsciiDigits(text(cell)).replace(/٫/g, '.').replace(/\s+/g, ' ').trim();
  if (s === '' || /^[-–—_]+$/.test(s)) return null;
  const range = /^(\d{1,3}(?:\.\d)?)\s*(?:-|–|تا|الی|\/)\s*(\d{1,3}(?:\.\d)?)$/.exec(s);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    return a <= b ? { min: a, max: b } : { min: b, max: a };
  }
  if (/^\d{1,3}(?:\.\d+)?$/.test(s)) return Number(s);
  return undefined;
}

export function fitFromText(s: string): SizeChartFit | null {
  const u = toAsciiDigits(s).toUpperCase();
  if (/OVER ?SIZE/.test(u) || /اورسایز/.test(s)) return 'OVERSIZED';
  if (/LOOSE|RELAX/.test(u) || /گشاد|آزاد/.test(s)) return 'RELAXED';
  if (/SLIM|FIT\b/.test(u) || /جذب/.test(s)) return 'SLIM';
  if (/REGULAR/.test(u) || /معمولی/.test(s)) return 'REGULAR';
  return null;
}

function partFromText(s: string): SizeChartPart | null {
  const n = norm(s);
  if (/پایین ?تنه/.test(n)) return 'BOTTOM';
  if (/بالا ?تنه/.test(n)) return 'TOP';
  return null;
}

/** «نوع کار بالا تنه: سوییشرت زنانه (REGULAR)» → title «سوییشرت زنانه». */
function titleFromText(s: string): string | null {
  const after = s.includes(':')
    ? s.slice(s.indexOf(':') + 1)
    : s.includes('：')
      ? s.slice(s.indexOf('：') + 1)
      : '';
  const t = after.replace(/\([^)]*\)/g, '').trim();
  return t ? t.slice(0, LABEL_MAX) : null;
}

const isCodeCell = (s: string) => /^کد( کار| محصول| کالا)?$/.test(norm(s.split(/[:：]/)[0] ?? ''));
const isSizeHeader = (s: string) => /^(سایز|size)$/i.test(norm(s));

/**
 * Sheets in the brand block layout: a cell «کد کار: D274» starts a block whose next cells on the
 * row hold «نوع کار بالا تنه: … (REGULAR)»; two header rows follow (letters or a note, then the
 * labels), then one row per size. Blocks may sit side by side (top table and bottom table).
 */
function parseBlocks(sheet: string, grid: SizeChartGrid, out: SizeChartParseResult): void {
  const width = Math.max(0, ...grid.map((r) => r.length));
  for (let r = 0; r < grid.length; r++) {
    const row = grid[r] ?? [];
    for (let c = 0; c < width; c++) {
      const cell = text(row[c]);
      if (!cell || !isCodeCell(cell)) continue;
      const code = CODE_IN_TEXT.exec(cell)?.[1]?.toUpperCase() ?? null;
      // Header of this block: «سایز» in column c of a following row.
      let h = r + 1;
      while (h < Math.min(grid.length, r + 4) && !isSizeHeader(text(grid[h]?.[c]))) h++;
      if (!isSizeHeader(text(grid[h]?.[c]))) continue;
      // The block spans the columns until an empty header column.
      const labelsRow = grid[h + 1] ?? [];
      const firstRow = grid[h] ?? [];
      let end = c + 1;
      while (
        end < width &&
        end - c <= SIZE_CHART_MAX_COLUMNS &&
        (text(labelsRow[end]) || text(firstRow[end]))
      )
        end++;
      const typeCell =
        row
          .slice(c + 1, end)
          .map(text)
          .find((t) => t.includes('نوع') || fitFromText(t)) ?? '';
      // A note may replace the letters of the first header row («آستین رگلان می باشد»).
      const notes = firstRow
        .slice(c + 1, end)
        .map(text)
        .filter((t) => t && !/^[A-Z]$/.test(t));
      const columns: SizeChartColumn[] = [];
      const colIndex: number[] = [];
      for (let k = c + 1; k < end; k++) {
        const label = text(labelsRow[k]);
        if (!label) continue;
        columns.push(columnFor(label));
        colIndex.push(k);
      }
      if (columns.length === 0) continue;
      if (!code) {
        if ((grid[h + 2] ?? []).slice(c + 1, end).some((v) => text(v) !== '')) {
          out.issues.push({ issue: 'TABLE_WITHOUT_CODE', sheet, row: r + 1, detail: null });
        }
        continue;
      }
      const rows: SizeChartTable['rows'] = [];
      for (let s = h + 2; s < grid.length; s++) {
        const sizeCell = text(grid[s]?.[c]);
        if (!sizeCell || isCodeCell(sizeCell) || isSizeHeader(sizeCell)) break;
        const values = colIndex.map((k) => parseSizeChartValue(grid[s]?.[k] ?? null));
        if (values.every((v) => v === null)) continue; // size listed but not made
        const bad = values.findIndex((v) => v === undefined);
        if (bad >= 0) {
          out.issues.push({
            issue: 'VALUE_UNREADABLE',
            sheet,
            row: s + 1,
            detail: text(grid[s]?.[colIndex[bad] ?? 0]).slice(0, 20),
          });
          continue;
        }
        rows.push({ size: normalizeSize(sizeCell), values: values as SizeChartValue[] });
        if (rows.length >= SIZE_CHART_MAX_ROWS) break;
      }
      if (rows.length === 0) {
        out.issues.push({ issue: 'TABLE_WITHOUT_ROWS', sheet, row: r + 1, detail: code });
        continue;
      }
      const note = notes.join('؛ ').slice(0, NOTE_MAX) || null;
      out.charts.push({
        code,
        table: {
          title: titleFromText(typeCell),
          part: partFromText(typeCell),
          fit: fitFromText(typeCell),
          note,
          columns: withRaglan(columns, note),
          rows,
        },
      });
    }
  }
}

/** A raglan sleeve is measured from the neck: not comparable with the platform's sleeve_length. */
function withRaglan(columns: SizeChartColumn[], note: string | null): SizeChartColumn[] {
  if (!note || !/رگلان/.test(normalizeFa(note))) return columns;
  return columns.map((col) => (col.key === 'sleeve_length' ? { ...col, key: null } : col));
}

/**
 * Long layout: a header row with a code column («کد», «code», «کد کار»), a size column and one
 * column per measurement, then one row per code and size.
 */
function parseLong(sheet: string, grid: SizeChartGrid, out: SizeChartParseResult): boolean {
  const headerAt = grid.findIndex((row) => {
    const cells = row.map((c) => norm(text(c)));
    return (
      cells.some((c) => /^(کد|کد کار|کد محصول|code|sku)$/.test(c)) &&
      cells.some((c) => /^(سایز|size)$/.test(c))
    );
  });
  if (headerAt < 0) return false;
  const header = (grid[headerAt] ?? []).map(text);
  const codeCol = header.findIndex((c) => /^(کد|کد کار|کد محصول|code|sku)$/.test(norm(c)));
  const sizeCol = header.findIndex((c) => /^(سایز|size)$/.test(norm(c)));
  const fitCol = header.findIndex((c) => /^(فرم|فیت|fit)$/.test(norm(c)));
  const noteCol = header.findIndex((c) => /^(توضیح|توضیحات|note)$/.test(norm(c)));
  const measureCols = header
    .map((label, i) => ({ label, i }))
    .filter(({ label, i }) => label && ![codeCol, sizeCol, fitCol, noteCol].includes(i))
    .slice(0, SIZE_CHART_MAX_COLUMNS);
  const byCode = new Map<string, { table: SizeChartTable; row: number }>();
  for (let r = headerAt + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const code = text(row[codeCol]).toUpperCase().replace(/\s+/g, '');
    const size = text(row[sizeCol]);
    if (!code && !size) continue;
    if (!ITEM_CODE.test(code) || !size) {
      out.issues.push({
        issue: 'TABLE_WITHOUT_CODE',
        sheet,
        row: r + 1,
        detail: code.slice(0, 20) || null,
      });
      continue;
    }
    const values = measureCols.map(({ i }) => parseSizeChartValue(row[i] ?? null));
    const bad = values.findIndex((v) => v === undefined);
    if (bad >= 0) {
      out.issues.push({
        issue: 'VALUE_UNREADABLE',
        sheet,
        row: r + 1,
        detail: text(row[measureCols[bad]?.i ?? 0]).slice(0, 20),
      });
      continue;
    }
    let entry = byCode.get(code);
    if (!entry) {
      const note = noteCol >= 0 ? text(row[noteCol]).slice(0, NOTE_MAX) || null : null;
      entry = {
        row: r + 1,
        table: {
          title: null,
          part: null,
          fit: fitCol >= 0 ? fitFromText(text(row[fitCol])) : null,
          note,
          columns: withRaglan(
            measureCols.map(({ label }) => columnFor(label)),
            note,
          ),
          rows: [],
        },
      };
      byCode.set(code, entry);
    }
    if (entry.table.rows.length < SIZE_CHART_MAX_ROWS) {
      entry.table.rows.push({ size: normalizeSize(size), values: values as SizeChartValue[] });
    }
  }
  for (const [code, { table }] of byCode) out.charts.push({ code, table });
  return true;
}

/** Every sheet of a workbook (or the one grid of a CSV). */
export function parseSizeCharts(
  sheets: { name: string; grid: SizeChartGrid }[],
): SizeChartParseResult {
  const out: SizeChartParseResult = { charts: [], issues: [] };
  for (const { name, grid } of sheets) {
    if (!parseLong(name, grid, out)) parseBlocks(name, grid, out);
  }
  // One table per code and part: a later sheet with the same block is a duplicate.
  const seen = new Set<string>();
  out.charts = out.charts.filter((c) => {
    const id = `${c.code}|${c.table.part ?? ''}|${c.table.title ?? ''}`;
    if (seen.has(id)) {
      out.issues.push({ issue: 'DUPLICATE_CODE_PART', sheet: '', row: 0, detail: c.code });
      return false;
    }
    seen.add(id);
    return true;
  });
  for (const c of out.charts) {
    c.table.columns.forEach((col) => {
      if (
        col.key === null &&
        !/طول سر ?شانه/.test(norm(col.label)) &&
        !/رگلان/.test(c.table.note ?? '')
      ) {
        out.issues.push({
          issue: 'COLUMN_UNKNOWN',
          sheet: '',
          row: 0,
          detail: `${c.code}: ${col.label}`,
        });
      }
    });
  }
  if (out.charts.length === 0)
    out.issues.push({ issue: 'NO_TABLES', sheet: '', row: 0, detail: null });
  return out;
}

/**
 * Flat platform measurements of one table: circumferences halved, a range by its relaxed end
 * (an elastic waist «70-76» → 35). Columns without a key stay in the table only.
 */
export function flatMeasurements(
  table: SizeChartTable,
): { size: string; key: MeasurementKey; valueCm: number }[] {
  const out: { size: string; key: MeasurementKey; valueCm: number }[] = [];
  for (const row of table.rows) {
    table.columns.forEach((col, i) => {
      const v = row.values[i];
      if (col.key === null || v === null || v === undefined) return;
      const raw = typeof v === 'number' ? v : v.min;
      const cm = col.circumference ? raw / 2 : raw;
      out.push({ size: row.size, key: col.key, valueCm: Math.round(cm * 10) / 10 });
    });
  }
  return out;
}

// ---------- matching ----------

/**
 * Item codes in a product title (Holiday titles end with one: «سویشرت زنانه A548»), upper-case.
 * A product without one is matched by its variants' SKUs (`skuMatchesCode`).
 */
export function itemCodesOf(title: string): string[] {
  const words = toAsciiDigits(title)
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => ITEM_CODE.test(w));
  return [...new Set(words)];
}

/** Whether a SKU belongs to an item code: it starts with the code and the next char is not a letter. */
export function skuMatchesCode(sku: string, code: string): boolean {
  const s = toAsciiDigits(sku).toUpperCase().trim();
  return s.startsWith(code) && !/^[A-Z]/.test(s.slice(code.length));
}

/** Which table parts a category's garment kind takes: a set or one-piece shows every table. */
export function partsForGarmentKind(kind: string): readonly SizeChartPart[] | 'ALL' | null {
  if (kind === 'TOP' || kind === 'OUTERWEAR') return ['TOP'];
  if (kind === 'BOTTOM') return ['BOTTOM'];
  if (kind === 'FULL_SET' || kind === 'ONE_PIECE') return 'ALL';
  return null;
}

// ---------- import API ----------

export const SIZE_CHART_MATCH_STATES = [
  'READY',
  'NO_PRODUCT',
  'NO_SIZES',
  'PART_MISMATCH',
] as const;

export const sizeChartImportItemSchema = z.object({
  code: z.string(),
  table: sizeChartTableSchema,
  products: z.array(
    z.object({
      productId: z.string(),
      title: z.string(),
      categoryId: z.string(),
      state: z.enum(SIZE_CHART_MATCH_STATES),
      /** Sizes of the table the product sells / does not sell. */
      sizesMatched: z.array(z.string()),
      sizesMissing: z.array(z.string()),
      /** Flat measurements that would be written (keys of the product's category only). */
      measurements: z.number().int(),
      hadChart: z.boolean(),
    }),
  ),
});
export type SizeChartImportItem = z.infer<typeof sizeChartImportItemSchema>;

export const sizeChartImportResultSchema = z.object({
  applied: z.boolean(),
  items: z.array(sizeChartImportItemSchema),
  issues: z.array(
    z.object({
      issue: z.enum(SIZE_CHART_ISSUES),
      sheet: z.string(),
      row: z.number().int(),
      detail: z.string().nullable(),
    }),
  ),
  /** Products updated (apply only). */
  updated: z.number().int(),
});
export type SizeChartImportResult = z.infer<typeof sizeChartImportResultSchema>;

/**
 * The WooCommerce plugin's import page (ADR 0076): the platform parses the file (one parser for
 * the panel and the plugin) and answers the tables with their flat values; the plugin matches
 * them to its own products and writes the meta, which the regular sync brings back.
 */
export const pluginSizeChartsSchema = z.object({
  charts: z.array(
    z.object({
      code: z.string(),
      table: sizeChartTableSchema,
      flat: z.array(
        z.object({ size: z.string(), key: z.enum(MEASUREMENT_KEYS), valueCm: z.number() }),
      ),
    }),
  ),
  issues: sizeChartImportResultSchema.shape.issues,
});
export type PluginSizeCharts = z.infer<typeof pluginSizeChartsSchema>;
