import type { CostGroup, CostRow } from '@stylist/contracts';
import type { TraceCost } from '../jobs';

/**
 * ADR 0080: the SUPER_ADMIN cost report, a pure function of the calls, the charges and the price
 * history. Every call is priced at the dollar rate of its moment, every charge at the credit value
 * of its moment. Money is BigInt rial (rule 4); dollars are counted in micro-dollars.
 */

export interface PricePoint {
  at: Date;
  value: bigint;
}

const MICRO = 1_000_000n;
const TEHRAN_MS = 3.5 * 3_600_000; // Iran has no DST since 2022 (Q124)

/** The value in force at `at` (the last one on or before it, else the first one), or null. */
export function valueAt(points: readonly PricePoint[], at: Date): bigint | null {
  if (points.length === 0) return null;
  const t = at.getTime();
  let lo = 0;
  let hi = points.length - 1;
  let found = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if ((points[m]?.at.getTime() ?? 0) <= t) {
      found = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return (points[found] ?? points[0])?.value ?? null;
}

/** The model a price belongs to: without the provenance tag APINEX may add (« [c2pa:…]»). */
export function modelOf(providerModel: string): string {
  const cut = providerModel.indexOf(' [');
  return (cut < 0 ? providerModel : providerModel.slice(0, cut)).trim();
}

export const priceKey = (adapter: string, model: string) => `${adapter}|${model}`;

/** Micro-dollars of one decimal string ("0.0300" → 30000). */
export function toMicros(usd: string): bigint {
  const [whole = '0', frac = ''] = usd.trim().split('.');
  return BigInt(whole || '0') * MICRO + BigInt((frac + '000000').slice(0, 6));
}

export function fromMicros(m: bigint): string {
  const neg = m < 0n;
  const a = neg ? -m : m;
  const frac = (a % MICRO).toString().padStart(6, '0').slice(0, 4);
  return `${neg ? '-' : ''}${(a / MICRO).toString()}.${frac}`;
}

/** Dollars of one call: reported dollars, or images times the model's price. */
export function callMicros(
  t: Pick<TraceCost, 'adapter' | 'providerModel' | 'unit' | 'cost' | 'createdAt'>,
  modelPrices: ReadonlyMap<string, readonly PricePoint[]>,
): { micros: bigint; unpriced: boolean } {
  if (t.cost === null || t.unit === null) return { micros: 0n, unpriced: false };
  const unit = t.unit.toLowerCase();
  // Local CPU work and the test fake cost the platform nothing.
  if (unit === 'local' || unit === 'fake') return { micros: 0n, unpriced: false };
  if (unit === 'usd') return { micros: toMicros(t.cost), unpriced: false };
  if (unit === 'images') {
    const points =
      modelPrices.get(priceKey(t.adapter, modelOf(t.providerModel))) ??
      modelPrices.get(priceKey(t.adapter, '*'));
    const price = points ? valueAt(points, t.createdAt) : null;
    if (price === null) return { micros: 0n, unpriced: true };
    // An image count may be fractional ("0.5"): count it in millionths too, then scale back.
    return { micros: (toMicros(t.cost) * price) / MICRO, unpriced: false };
  }
  return { micros: 0n, unpriced: true };
}

export function tehranDay(d: Date): string {
  return new Date(d.getTime() + TEHRAN_MS).toISOString().slice(0, 10);
}

interface Acc {
  attempts: number;
  images: number;
  micros: bigint;
  costRial: bigint;
  credits: number;
  revenueRial: bigint;
  unpriced: number;
}
const empty = (): Acc => ({
  attempts: 0,
  images: 0,
  micros: 0n,
  costRial: 0n,
  credits: 0,
  revenueRial: 0n,
  unpriced: 0,
});

function row(key: string, label: string, a: Acc): CostRow {
  return {
    key,
    label,
    attempts: a.attempts,
    images: a.images,
    usd: fromMicros(a.micros),
    costRial: a.costRial.toString(),
    credits: a.credits,
    revenueRial: a.revenueRial.toString(),
    marginRial: (a.revenueRial - a.costRial).toString(),
    costPerImageRial: a.images > 0 ? (a.costRial / BigInt(a.images)).toString() : null,
    unpriced: a.unpriced,
  };
}

export interface CostReportInput {
  traces: readonly TraceCost[];
  charges: readonly { jobId: string; credits: number; at: Date }[];
  usdRates: readonly PricePoint[];
  creditPrices: readonly PricePoint[];
  modelPrices: ReadonlyMap<string, readonly PricePoint[]>;
  groupBy: CostGroup;
  label?: (key: string) => string;
}

/** Rows per group (sorted by cost, a day report by day) and the total. */
export function buildCostReport(input: CostReportInput): { rows: CostRow[]; total: CostRow } {
  const groups = new Map<string, Acc>();
  const total = empty();
  const acc = (key: string) => {
    let a = groups.get(key);
    if (!a) {
      a = empty();
      groups.set(key, a);
    }
    return a;
  };
  const keyOf = (t: TraceCost, at: Date): string => {
    switch (input.groupBy) {
      case 'DAY':
        return tehranDay(at);
      case 'SHOP':
        return t.shopId;
      case 'MODEL':
        return `${t.adapter} · ${modelOf(t.providerModel)}`;
      case 'SECTION':
        return t.type;
    }
  };
  // A job's credits go to the group of its last call (the one that delivered).
  const lastCall = new Map<string, TraceCost>();
  for (const t of input.traces) {
    const { micros, unpriced } = callMicros(t, input.modelPrices);
    const rate = valueAt(input.usdRates, t.createdAt) ?? 0n;
    const rial = (micros * rate) / MICRO;
    for (const a of [acc(keyOf(t, t.createdAt)), total]) {
      a.attempts += 1;
      a.images += t.delivered ? 1 : 0;
      a.micros += micros;
      a.costRial += rial;
      a.unpriced += unpriced ? 1 : 0;
    }
    lastCall.set(t.jobId, t);
  }
  for (const c of input.charges) {
    const t = lastCall.get(c.jobId);
    if (!t) continue;
    const value = (valueAt(input.creditPrices, c.at) ?? 0n) * BigInt(c.credits);
    for (const a of [acc(keyOf(t, c.at)), total]) {
      a.credits += c.credits;
      a.revenueRial += value;
    }
  }
  const label = input.label ?? ((k: string) => k);
  const rows = [...groups.entries()].map(([k, a]) => row(k, label(k), a));
  if (input.groupBy === 'DAY') rows.sort((a, b) => a.key.localeCompare(b.key));
  else rows.sort((a, b) => (BigInt(b.costRial) > BigInt(a.costRial) ? 1 : -1));
  return { rows, total: row('TOTAL', 'TOTAL', total) };
}
