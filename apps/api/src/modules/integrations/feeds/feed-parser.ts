import { parseCsv } from '@stylist/contracts';
import { XMLParser } from 'fast-xml-parser';

/**
 * Inbound product feed (M2.7, ADR 0026): Google Merchant fields from XML (RSS 2.0 or Atom with
 * the `g:` namespace), JSON (an array, or `{items}` / `{products}`) or CSV (Merchant headers).
 * Field names are taken with or without the `g:` prefix, in any letter case.
 */

export type FeedFormat = 'XML' | 'JSON' | 'CSV';

export interface FeedDetail {
  section: string | null;
  name: string;
  value: string;
}

export interface FeedItem {
  id: string;
  itemGroupId: string | null;
  title: string | null;
  description: string | null;
  link: string | null;
  imageLink: string | null;
  additionalImageLinks: string[];
  price: string | null;
  salePrice: string | null;
  availability: string | null;
  color: string | null;
  size: string | null;
  gender: string | null;
  ageGroup: string | null;
  gtin: string | null;
  brand: string | null;
  material: string | null;
  pattern: string | null;
  productType: string | null;
  googleProductCategory: string | null;
  details: FeedDetail[];
}

export interface ParsedFeed {
  items: FeedItem[];
  /** Entries without an id (skipped). */
  invalid: number;
}

export class FeedParseError extends Error {
  constructor(readonly code: 'FEED_FORMAT_UNKNOWN' | 'FEED_PARSE_FAILED') {
    super(code);
  }
}

/** The format from the declared one, the content type, then the first bytes. */
export function detectFormat(
  body: Buffer,
  declared: 'AUTO' | FeedFormat,
  contentType?: string,
): FeedFormat {
  if (declared !== 'AUTO') return declared;
  const ct = (contentType ?? '').toLowerCase();
  if (ct.includes('json')) return 'JSON';
  if (ct.includes('xml')) return 'XML';
  if (ct.includes('csv')) return 'CSV';
  const head = body
    .subarray(0, 512)
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart();
  if (head.startsWith('<')) return 'XML';
  if (head.startsWith('[') || head.startsWith('{')) return 'JSON';
  if (/^[\w:"]+[,\t]/.test(head)) return 'CSV';
  throw new FeedParseError('FEED_FORMAT_UNKNOWN');
}

export function parseFeed(body: Buffer, format: FeedFormat): ParsedFeed {
  const text = body.toString('utf8').replace(/^\uFEFF/, '');
  let records: Record<string, unknown>[];
  try {
    records =
      format === 'XML'
        ? xmlRecords(text)
        : format === 'JSON'
          ? jsonRecords(text)
          : csvRecords(text);
  } catch (err) {
    if (err instanceof FeedParseError) throw err;
    throw new FeedParseError('FEED_PARSE_FAILED');
  }
  const items: FeedItem[] = [];
  let invalid = 0;
  for (const r of records) {
    const item = toItem(normalizeKeys(r));
    if (item) items.push(item);
    else invalid++;
  }
  return { items, invalid };
}

// ---------- formats ----------

const LIST_TAGS = new Set(['item', 'entry', 'g:additional_image_link', 'g:product_detail']);

function xmlRecords(text: string): Record<string, unknown>[] {
  // No DTD at all: no entity expansion (billion laughs) and no external entities (XXE).
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new FeedParseError('FEED_PARSE_FAILED');
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@',
    parseTagValue: false,
    trimValues: true,
    processEntities: true,
    isArray: (name) => LIST_TAGS.has(name) || LIST_TAGS.has(`g:${name}`),
  });
  const doc = parser.parse(text) as Record<string, unknown>;
  const rss = doc.rss as { channel?: { item?: unknown } } | undefined;
  const atom = doc.feed as { entry?: unknown } | undefined;
  const list = rss?.channel?.item ?? atom?.entry;
  if (!Array.isArray(list)) {
    if (rss || atom) return [];
    throw new FeedParseError('FEED_PARSE_FAILED');
  }
  return list.filter(isObject);
}

function jsonRecords(text: string): Record<string, unknown>[] {
  const doc = JSON.parse(text) as unknown;
  const list = Array.isArray(doc)
    ? doc
    : isObject(doc)
      ? (doc.items ?? doc.products ?? doc.entries)
      : null;
  if (!Array.isArray(list)) throw new FeedParseError('FEED_PARSE_FAILED');
  return list.filter(isObject);
}

function csvRecords(text: string): Record<string, unknown>[] {
  const firstLine = text.slice(0, text.indexOf('\n') + 1 || undefined);
  const tsv = firstLine.includes('\t') && !firstLine.includes(',');
  const rows = tsv
    ? text
        .split(/\r?\n/)
        .filter((l) => l.trim() !== '')
        .map((l) => l.split('\t'))
    : parseCsv(text);
  if (!rows || rows.length === 0) throw new FeedParseError('FEED_PARSE_FAILED');
  const [header = [], ...data] = rows;
  const keys = header.map((h) => h.trim());
  return data
    .filter((row) => row.some((c) => c.trim() !== ''))
    .map((row) => {
      const rec: Record<string, unknown> = {};
      keys.forEach((k, i) => {
        if (k) rec[k] = row[i] ?? '';
      });
      // Merchant CSV: several values of a list field in one cell, comma separated.
      const extra = rec.additional_image_link ?? rec['g:additional_image_link'];
      if (typeof extra === 'string') {
        rec.additional_image_link = extra
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      }
      // product_detail as section:attribute:value, comma separated.
      const detail = rec.product_detail ?? rec['g:product_detail'];
      if (typeof detail === 'string') {
        rec.product_detail = detail
          .split(',')
          .map((s) => s.split(':').map((p) => p.trim()))
          .filter((p) => p.length === 3)
          .map(([section, name, value]) => ({
            section_name: section,
            attribute_name: name,
            attribute_value: value,
          }));
      }
      return rec;
    });
}

// ---------- fields ----------

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** `g:Price`, `G:price` and `price` are the same field. */
function normalizeKeys(rec: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(rec)) {
    const key = k.toLowerCase().replace(/^g:/, '').trim();
    if (!(key in out)) out[key] = isObject(v) && !('#text' in v) ? normalizeKeys(v) : v;
  }
  return out;
}

/** Text of a value: a string, a number, `{#text}` (XML with attributes) or Atom's `{@href}`. */
function text(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === 'string') return v.trim() === '' ? null : v.trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (isObject(v)) return text(v['#text'] ?? v['@href']);
  return null;
}

function list(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  const arr = Array.isArray(v) ? v : [v];
  return arr.map(text).filter((s): s is string => s !== null);
}

function details(v: unknown): FeedDetail[] {
  if (v === undefined || v === null) return [];
  const arr = Array.isArray(v) ? v : [v];
  const out: FeedDetail[] = [];
  for (const raw of arr) {
    if (!isObject(raw)) continue;
    const d = normalizeKeys(raw);
    const name = text(d.attribute_name);
    const value = text(d.attribute_value);
    if (name && value) out.push({ section: text(d.section_name), name, value });
  }
  return out;
}

function toItem(r: Record<string, unknown>): FeedItem | null {
  const id = text(r.id);
  if (!id || id.length > 100) return null;
  return {
    id,
    itemGroupId: text(r.item_group_id),
    title: text(r.title),
    description: text(r.description),
    link: text(r.link),
    imageLink: text(r.image_link),
    additionalImageLinks: list(r.additional_image_link),
    price: text(r.price),
    salePrice: text(r.sale_price),
    availability: text(r.availability),
    color: text(r.color),
    size: text(r.size),
    gender: text(r.gender),
    ageGroup: text(r.age_group),
    gtin: text(r.gtin),
    brand: text(r.brand),
    material: text(r.material),
    pattern: text(r.pattern),
    productType: text(r.product_type),
    googleProductCategory: text(r.google_product_category),
    details: details(r.product_detail),
  };
}
