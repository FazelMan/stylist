import { normalizeIranMobile } from '@stylist/contracts';

/** One CSV row of a batch grant: a user (phone) or a shop (slug) and an amount. */
export interface CsvRow {
  line: number;
  raw: string;
  target: { phone: string } | { slug: string };
  amount: number;
}

export interface CsvInvalid {
  line: number;
  raw: string;
  reason: 'FORMAT' | 'AMOUNT' | 'NOT_FOUND' | 'DUPLICATE';
}

const MAX_AMOUNT = 1_000_000;
const SLUG = /^[a-z0-9-]{3,40}$/;

const latinDigits = (s: string) =>
  s
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

/**
 * Parses `phone|shopSlug,amount` lines (docs/07 §5.1 item 5). Persian and Arabic digits are
 * accepted, a header line and blank lines are skipped, `;` or a tab also separate columns.
 * `defaultAmount` fills rows without an amount. A target listed twice is a DUPLICATE.
 */
export function parseBatchCsv(
  text: string,
  defaultAmount?: number,
): { rows: CsvRow[]; invalid: CsvInvalid[] } {
  const rows: CsvRow[] = [];
  const invalid: CsvInvalid[] = [];
  const seen = new Set<string>();
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  lines.forEach((rawLine, i) => {
    const line = i + 1;
    const raw = rawLine.trim();
    if (raw.length === 0) return;
    const cells = raw.split(/[,;\t،]/).map((c) => c.trim());
    const first = cells[0] ?? '';
    if (
      line === 1 &&
      /^(phone|slug|shop|target|mobile|phone_or_slug|موبایل|شماره|فروشگاه)$/i.test(first)
    ) {
      return;
    }
    const digits = latinDigits(first);
    let target: CsvRow['target'] | null = null;
    if (/^[+\d\s-]+$/.test(digits)) {
      const phone = normalizeIranMobile(digits.replace(/[\s-]/g, ''));
      if (phone) target = { phone };
    } else if (SLUG.test(first.toLowerCase())) {
      target = { slug: first.toLowerCase() };
    }
    if (!target || cells.length > 2) {
      invalid.push({ line, raw, reason: 'FORMAT' });
      return;
    }
    const amountCell = latinDigits(cells[1] ?? '').replace(/[\s,٬]/g, '');
    const amount = amountCell === '' ? defaultAmount : Number(amountCell);
    if (amount === undefined || !Number.isInteger(amount) || amount <= 0 || amount > MAX_AMOUNT) {
      invalid.push({ line, raw, reason: 'AMOUNT' });
      return;
    }
    const key = 'phone' in target ? `p:${target.phone}` : `s:${target.slug}`;
    if (seen.has(key)) {
      invalid.push({ line, raw, reason: 'DUPLICATE' });
      return;
    }
    seen.add(key);
    rows.push({ line, raw, target, amount });
  });
  return { rows, invalid };
}
