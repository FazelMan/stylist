import { z } from 'zod';
import { defineEndpoint, noBody } from './endpoint';

/**
 * M3.6 (ADR 0034): the Iran fashion trend index from public searches, try-ons and order clicks.
 * Only aggregated, anonymous counts: a cell (signal × dimension × key) is shown only when it has
 * enough events AND, for try-on and click, events from enough distinct shops, so no single shop's
 * activity and no single person can be read from it. Nothing personal is ever an input.
 */

export const TREND_SIGNALS = ['SEARCH', 'TRYON', 'CLICK'] as const;
export type TrendSignal = (typeof TREND_SIGNALS)[number];
export const TREND_DIMENSIONS = ['CATEGORY', 'COLOR'] as const;
export type TrendDimension = (typeof TREND_DIMENSIONS)[number];

/**
 * [پیکربندی] Minimum events per cell and minimum distinct shops (try-on and click) before a cell
 * may be shown; signal weights of the combined index (searches show intent; clicks show demand).
 */
export const trendsConfigSchema = z.object({
  minEvents: z.number().int().min(5).max(10_000),
  minShops: z.number().int().min(2).max(100),
  /** Largest share of a cell one shop may hold (try-ons, clicks): no cell is mostly one shop. */
  maxShopShare: z.number().min(0.2).max(0.9),
  weights: z.object({
    SEARCH: z.number().min(0).max(1),
    TRYON: z.number().min(0).max(1),
    CLICK: z.number().min(0).max(1),
  }),
  /** Shops on these plans see the dashboard (the paid product). */
  dashboardPlans: z.array(z.string().min(1).max(40)).max(10),
  /** Shops or brands with a separate contract (set by SUPER_ADMIN from the CLI, audited). */
  dashboardShopIds: z.array(z.string().min(1).max(64)).max(1000),
});
export type TrendsConfig = z.infer<typeof trendsConfigSchema>;
export const TRENDS_CONFIG_DEFAULT: TrendsConfig = {
  minEvents: 30,
  minShops: 3,
  maxShopShare: 0.5,
  weights: { SEARCH: 0.4, TRYON: 0.3, CLICK: 0.3 },
  dashboardPlans: ['PRO'],
  dashboardShopIds: [],
};

/**
 * Canonical color names of the trend index (the same words the search parser understands). A
 * seller's free-text color is counted only when it names one of them, so no free text ever
 * reaches a report.
 */
export const TREND_COLORS = [
  'مشکی',
  'سفید',
  'طوسی',
  'کرم',
  'سرمه‌ای',
  'قرمز',
  'زرشکی',
  'آبی',
  'سبز',
  'زرد',
  'صورتی',
  'بنفش',
  'قهوه‌ای',
  'نارنجی',
  'یشمی',
  'نخودی',
] as const;
const COLOR_WORDS: Record<string, (typeof TREND_COLORS)[number]> = {
  مشکی: 'مشکی',
  سیاه: 'مشکی',
  سفید: 'سفید',
  طوسی: 'طوسی',
  خاکستری: 'طوسی',
  کرم: 'کرم',
  بژ: 'کرم',
  سرمهای: 'سرمه‌ای',
  سورمهای: 'سرمه‌ای',
  قرمز: 'قرمز',
  زرشکی: 'زرشکی',
  آبی: 'آبی',
  سبز: 'سبز',
  زرد: 'زرد',
  صورتی: 'صورتی',
  بنفش: 'بنفش',
  قهوهای: 'قهوه‌ای',
  نارنجی: 'نارنجی',
  یشمی: 'یشمی',
  نخودی: 'نخودی',
};

/** The canonical trend color of a free-text color name, or null (then it is not counted). */
export function trendColorOf(name: string | null | undefined): string | null {
  if (!name) return null;
  const words = name
    .replace(/[‌\s\-_]+/g, ' ')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .trim()
    .split(' ');
  // «سرمه ای» and «سرمه‌ای» are one word; try pairs first, then single words.
  for (let i = 0; i < words.length; i += 1) {
    const pair = `${words[i] ?? ''}${words[i + 1] ?? ''}`;
    if (COLOR_WORDS[pair]) return COLOR_WORDS[pair];
    const one = COLOR_WORDS[words[i] ?? ''];
    if (one) return one;
  }
  return null;
}

// ---------- Jalali seasons ----------

const persian = new Intl.DateTimeFormat('en-US-u-ca-persian', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

/** Jalali year, month (1-12) and day of a moment, in Tehran time. */
export function jalaliOf(date: Date): { year: number; month: number; day: number } {
  const parts = persian.formatToParts(date);
  const n = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
  return { year: n('year'), month: n('month'), day: n('day') };
}

/** «1405-3»: Jalali year and season (1 spring … 4 winter). */
export const seasonKeySchema = z.string().regex(/^1[34]\d\d-[1-4]$/);
export type SeasonKey = z.infer<typeof seasonKeySchema>;

export function seasonOf(date: Date): SeasonKey {
  const j = jalaliOf(date);
  return `${String(j.year)}-${String(Math.ceil(j.month / 3))}`;
}

const DAY_MS = 86_400_000;
/** Tehran calendar day (YYYY-MM-DD, Gregorian) of a moment. */
export const tehranDay = (d: Date): string =>
  d.toLocaleDateString('en-CA', { timeZone: 'Asia/Tehran' });

/** The Gregorian Tehran days [first, last] of a Jalali season (inclusive). */
export function seasonDays(season: SeasonKey): { first: string; last: string } {
  const [y, s] = season.split('-').map(Number) as [number, number];
  // A Jalali year starts around 20 March of Gregorian year y + 621.
  let t = Date.UTC(y + 621, 2, 10, 12) + (s - 1) * 89 * DAY_MS;
  while (seasonOf(new Date(t)) !== season) t += DAY_MS;
  const first = tehranDay(new Date(t));
  while (seasonOf(new Date(t + DAY_MS)) === season) t += DAY_MS;
  return { first, last: tehranDay(new Date(t)) };
}

/** The season before (spring 1405 → winter 1404). */
export function previousSeason(season: SeasonKey): SeasonKey {
  const [y, s] = season.split('-').map(Number) as [number, number];
  return s === 1 ? `${String(y - 1)}-4` : `${String(y)}-${String(s - 1)}`;
}

// ---------- the index (pure, shared by the API and its tests) ----------

/** One aggregated cell of one period: never a shop, a person, a product or a query. */
export interface TrendCell {
  signal: TrendSignal;
  dimension: TrendDimension;
  key: string;
  count: number;
  /** Distinct shops (try-on and click); search counts are not tied to a shop (null). */
  shops: number | null;
  /**
   * Events of the largest single shop (try-on and click; null for searches). Over several days
   * it is the sum of the daily largest: an upper bound, so it can only hide more.
   */
  top: number | null;
}

/** Whether a cell may be shown (minimum events, and minimum shops where shops apply). */
export function cellVisible(
  c: TrendCell,
  config: Pick<TrendsConfig, 'minEvents' | 'minShops' | 'maxShopShare'>,
) {
  if (c.count < config.minEvents) return false;
  if (c.shops === null) return true;
  return (
    c.shops >= config.minShops && c.top !== null && c.top <= config.maxShopShare * c.count
  );
}

export const trendRowSchema = z.object({
  dimension: z.enum(TREND_DIMENSIONS),
  key: z.string(),
  /** Persian name of a category (the key itself for a color). */
  label: z.string(),
  /** 0–100: weighted share of the visible signals (searches, try-ons, clicks) in this period. */
  index: z.number(),
  /** Change of the index against the previous period, in percent; null without a basis. */
  changePct: z.number().nullable(),
  /** Which signals passed the anonymity thresholds and fed the index. */
  signals: z.array(z.enum(TREND_SIGNALS)),
});
export type TrendRow = z.infer<typeof trendRowSchema>;

/**
 * The index of every visible key: for each signal, the key's share of that signal's visible
 * total, weighted (weights renormalised over the signals present for the key), × 100. Change is
 * against the same computation over the previous period; a key with no basis has null change.
 */
export function trendIndex(
  current: readonly TrendCell[],
  previous: readonly TrendCell[],
  config: TrendsConfig,
): TrendRow[] {
  const score = (cells: readonly TrendCell[]) => {
    const visible = cells.filter((c) => cellVisible(c, config));
    const totals = new Map<string, number>();
    for (const c of visible) {
      const t = `${c.signal}|${c.dimension}`;
      totals.set(t, (totals.get(t) ?? 0) + c.count);
    }
    const byKey = new Map<string, { sum: number; weight: number; signals: Set<TrendSignal> }>();
    for (const c of visible) {
      const total = totals.get(`${c.signal}|${c.dimension}`) ?? 0;
      if (total === 0) continue;
      const k = `${c.dimension}|${c.key}`;
      const row = byKey.get(k) ?? { sum: 0, weight: 0, signals: new Set<TrendSignal>() };
      const w = config.weights[c.signal];
      row.sum += w * (c.count / total);
      row.weight += w;
      row.signals.add(c.signal);
      byKey.set(k, row);
    }
    const out = new Map<string, { index: number; signals: TrendSignal[] }>();
    for (const [k, r] of byKey) {
      if (r.weight > 0) {
        out.set(k, {
          index: (r.sum / r.weight) * 100,
          signals: TREND_SIGNALS.filter((s) => r.signals.has(s)),
        });
      }
    }
    return out;
  };
  const now = score(current);
  const before = score(previous);
  const rows: TrendRow[] = [];
  for (const [k, v] of now) {
    const [dimension, ...rest] = k.split('|') as [TrendDimension, ...string[]];
    const prev = before.get(k);
    rows.push({
      dimension,
      key: rest.join('|'),
      label: rest.join('|'),
      index: Math.round(v.index * 100) / 100,
      changePct:
        prev && prev.index > 0
          ? Math.round(((v.index - prev.index) / prev.index) * 1000) / 10
          : null,
      signals: v.signals,
    });
  }
  return rows.sort(
    (a, b) =>
      a.dimension.localeCompare(b.dimension) || b.index - a.index || a.key.localeCompare(b.key),
  );
}

// ---------- reports and dashboard ----------

export const TREND_REPORT_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export const trendReportSchema = z.object({
  season: seasonKeySchema,
  status: z.enum(TREND_REPORT_STATUSES),
  /** Tehran days the report covers (inclusive). */
  from: z.string(),
  to: z.string(),
  rows: z.array(trendRowSchema),
  /** Top rising keys (changePct, at least one visible signal in both seasons). */
  rising: z.array(trendRowSchema),
  thresholds: z.object({ minEvents: z.number(), minShops: z.number() }),
  generatedAt: z.iso.datetime(),
  publishedAt: z.iso.datetime().nullable(),
});
export type TrendReport = z.infer<typeof trendReportSchema>;
export const trendReportListSchema = z.object({
  items: z.array(z.object({ season: seasonKeySchema, publishedAt: z.iso.datetime() })),
});

export const trendDashboardQuery = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
});
export const trendDashboardSchema = z.object({
  from: z.string(),
  to: z.string(),
  /** Weekly points of each visible key (week starting day, Tehran). */
  weeks: z.array(z.string()),
  series: z.array(
    z.object({
      dimension: z.enum(TREND_DIMENSIONS),
      key: z.string(),
      points: z.array(z.number().nullable()),
    }),
  ),
  rows: z.array(trendRowSchema),
  thresholds: z.object({ minEvents: z.number(), minShops: z.number() }),
});
export type TrendDashboard = z.infer<typeof trendDashboardSchema>;
export const TREND_DASHBOARD_DAYS_MAX = 366;

export const trendsEndpoints = {
  publicReports: defineEndpoint({
    method: 'GET',
    path: '/v1/public/trends/reports',
    request: noBody,
    response: trendReportListSchema,
    auth: false,
  }),
  publicReport: defineEndpoint({
    method: 'GET',
    path: '/v1/public/trends/reports/:season',
    request: noBody,
    response: trendReportSchema,
    auth: false,
  }),
  dashboard: defineEndpoint({
    method: 'GET',
    path: '/v1/shops/:shopId/trends', // ?from&to
    request: noBody,
    response: trendDashboardSchema,
    auth: true,
  }),
} as const;
