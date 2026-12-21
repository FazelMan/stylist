import { inflateRawSync } from 'node:zlib';
import { XMLParser } from 'fast-xml-parser';

/**
 * A minimal, read-only XLSX reader for seller spreadsheets (ADR 0076): cell values of every sheet,
 * nothing else (no styles, no formulas: the cached value of a formula cell is read). Built on node's
 * zlib and the XML parser the API already has, so no spreadsheet dependency is added.
 *
 * Hostile files: the archive is read from the central directory with hard caps on entries,
 * per-entry and total inflated size (a zip bomb stops at the cap), and on rows and columns read.
 */

export class XlsxError extends Error {}

export type XlsxCell = string | number | null;
export interface XlsxSheet {
  name: string;
  grid: XlsxCell[][];
}

export const XLSX_LIMITS = {
  entries: 500,
  entryBytes: 8_000_000,
  totalBytes: 24_000_000,
  sheets: 20,
  rows: 2_000,
  columns: 60,
} as const;

interface Entry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

function centralDirectory(buf: Buffer): Entry[] {
  // End of central directory: signature 0x06054b50, within the last 64 KiB + 22 bytes.
  const min = Math.max(0, buf.length - 65_557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new XlsxError('not a zip archive');
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > XLSX_LIMITS.entries) throw new XlsxError('too many entries');
  const entries: Entry[] = [];
  let p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) {
      throw new XlsxError('broken central directory');
    }
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    entries.push({
      method: buf.readUInt16LE(p + 10),
      compressedSize: buf.readUInt32LE(p + 20),
      size: buf.readUInt32LE(p + 24),
      localOffset: buf.readUInt32LE(p + 42),
      name: buf.toString('utf8', p + 46, p + 46 + nameLen),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

class Archive {
  private readonly entries: Map<string, Entry>;
  private inflated = 0;

  constructor(private readonly buf: Buffer) {
    this.entries = new Map(centralDirectory(buf).map((e) => [e.name, e]));
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  text(name: string): string {
    const e = this.entries.get(name);
    if (!e) throw new XlsxError(`missing ${name}`);
    const p = e.localOffset;
    if (p + 30 > this.buf.length || this.buf.readUInt32LE(p) !== 0x04034b50) {
      throw new XlsxError('broken local header');
    }
    const start = p + 30 + this.buf.readUInt16LE(p + 26) + this.buf.readUInt16LE(p + 28);
    const end = start + e.compressedSize;
    if (end > this.buf.length) throw new XlsxError('truncated entry');
    const raw = this.buf.subarray(start, end);
    let out: Buffer;
    if (e.method === 0) out = Buffer.from(raw);
    else if (e.method === 8) {
      try {
        out = inflateRawSync(raw, { maxOutputLength: XLSX_LIMITS.entryBytes });
      } catch {
        throw new XlsxError('entry too large or corrupt');
      }
    } else throw new XlsxError('unsupported compression');
    this.inflated += out.length;
    if (this.inflated > XLSX_LIMITS.totalBytes) throw new XlsxError('archive too large');
    return out.toString('utf8');
  }
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: false,
  processEntities: true,
  isArray: (name) => ['sheet', 'Relationship', 'si', 'r', 'row', 'c'].includes(name),
});

type Node = Record<string, unknown>;
const asNode = (v: unknown): Node => (v && typeof v === 'object' ? (v as Node) : {});
const asArray = (v: unknown): Node[] => (Array.isArray(v) ? (v as Node[]) : []);

/** Text of a <t> node, a rich-text run list (<r><t>) or an <is> inline string. */
function textOf(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  const n = asNode(v);
  if ('#text' in n) return String(n['#text']);
  let s = '';
  if ('t' in n) s += textOf(n.t);
  for (const r of asArray(n.r)) s += textOf(r.t);
  return s;
}

/** "BC12" → 54 (zero-based column index). */
function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

function resolveTarget(target: string): string {
  const t = target.replace(/^\/+/, '');
  return t.startsWith('xl/') ? t : `xl/${t}`;
}

export function readXlsx(buf: Buffer): XlsxSheet[] {
  const zip = new Archive(buf);
  const workbook = asNode(asNode(parser.parse(zip.text('xl/workbook.xml'))).workbook);
  const rels = asArray(
    asNode(asNode(parser.parse(zip.text('xl/_rels/workbook.xml.rels'))).Relationships)
      .Relationship,
  );
  const targetOf = new Map(rels.map((r) => [String(r['@Id']), String(r['@Target'])]));
  const shared: string[] = zip.has('xl/sharedStrings.xml')
    ? asArray(asNode(asNode(parser.parse(zip.text('xl/sharedStrings.xml'))).sst).si).map(textOf)
    : [];

  const sheets = asArray(asNode(workbook.sheets).sheet).slice(0, XLSX_LIMITS.sheets);
  const out: XlsxSheet[] = [];
  for (const s of sheets) {
    const target = targetOf.get(String(s['@id']));
    if (!target) continue;
    const path = resolveTarget(target);
    if (!zip.has(path)) continue;
    const data = asNode(asNode(asNode(parser.parse(zip.text(path))).worksheet).sheetData);
    const grid: XlsxCell[][] = [];
    asArray(data.row).forEach((row, i) => {
      const r = Number(row['@r'] ?? i + 1) - 1;
      if (!Number.isInteger(r) || r < 0 || r >= XLSX_LIMITS.rows) return;
      const cells: XlsxCell[] = grid[r] ?? [];
      asArray(row.c).forEach((c, j) => {
        const col = typeof c['@r'] === 'string' ? columnIndex(c['@r']) : j;
        if (col < 0 || col >= XLSX_LIMITS.columns) return;
        const type = c['@t'];
        const v = c.v === undefined ? undefined : textOf(c.v);
        let value: XlsxCell = null;
        if (type === 's') value = v === undefined ? null : (shared[Number(v)] ?? null);
        else if (type === 'inlineStr') value = textOf(c.is);
        else if (type === 'str' || type === 'e') value = v ?? null;
        else if (type === 'b') value = v === undefined ? null : v === '1' ? 'TRUE' : 'FALSE';
        else if (v !== undefined && v.trim() !== '') {
          const n = Number(v);
          value = Number.isFinite(n) ? n : v;
        }
        if (typeof value === 'string' && value.trim() === '') value = null;
        cells[col] = value;
      });
      grid[r] = cells;
    });
    // Dense rows: holes become null, so parsers can index freely.
    // `map` skips the holes of a sparse array, so the width is counted by index.
    let width = 0;
    for (let i = 0; i < grid.length; i++) width = Math.max(width, grid[i]?.length ?? 0);
    const dense = Array.from({ length: grid.length }, (_, i) =>
      Array.from({ length: width }, (_, j) => grid[i]?.[j] ?? null),
    );
    const name = typeof s['@name'] === 'string' ? s['@name'] : `Sheet${String(out.length + 1)}`;
    out.push({ name, grid: dense });
  }
  return out;
}
