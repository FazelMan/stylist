import { z } from 'zod';

/** Alert thresholds (docs/06 §9); stored in settings `alerts.thresholds`, these are defaults. */
export const alertThresholdsSchema = z.object({
  /** An adapter's QC acceptance falls more than this many percentage points below its 7-day mean. */
  acceptanceDropPoints: z.number().positive().default(10),
  /** At least this many attempts in the last day before the acceptance rule applies. */
  acceptanceMinAttempts: z.number().int().positive().default(20),
  /** A reject reason's daily count exceeds this multiple of its 7-day daily mean. */
  reasonSpikeFactor: z.number().positive().default(2),
  reasonSpikeMinCount: z.number().int().positive().default(5),
  /** Cost per approved image rises more than this fraction. */
  costRise: z.number().positive().default(0.2),
  /** Mean shopper try-on rating below this over the last day. */
  tryonRatingMin: z.number().positive().default(2.5),
  tryonRatingMinCount: z.number().int().positive().default(10),
  queueMax: z.number().int().positive().default(100),
  queueOldestMinutes: z.number().positive().default(10),
  /** WooCommerce sync runs and webhook deliveries of the last day that failed (docs/06 §9). */
  wooFailureRate: z.number().positive().default(0.1),
  wooMinCount: z.number().int().positive().default(10),
});
export type AlertThresholds = z.output<typeof alertThresholdsSchema>;

export interface AlertMetrics {
  adapters: {
    adapter: string;
    recentTotal: number;
    recentPass: number;
    baseTotal: number;
    basePass: number;
  }[];
  /** Fallback reasons and feedback reason codes together. */
  reasons: { reason: string; recent: number; base: number }[];
  costPerApproved: { recent: number | null; base: number | null };
  tryonRating: { mean: number | null; count: number };
  queue: { queued: number; oldestMinutes: number };
  /** Finished WooCommerce syncs and webhook deliveries of the last day (M1.10). */
  wooSync: { total: number; failed: number };
}

export interface Alert {
  /** Rule code (notification kind suffix and dedupe key). */
  rule:
    | 'ACCEPTANCE_DROP'
    | 'REASON_SPIKE'
    | 'COST_RISE'
    | 'TRYON_RATING_LOW'
    | 'QUEUE_BACKLOG'
    | 'WOO_SYNC_FAILURES';
  /** What the alert is about (adapter, reason code), for the dedupe key. */
  key: string;
  /** Values for the Persian message. */
  values: Record<string, string>;
}

/** Persian digits for the message (CLAUDE.md rule 10). */
const fa = (n: number, digits = 1) => n.toLocaleString('fa-IR', { maximumFractionDigits: digits });
const pct = (n: number) => `${fa(n)}٪`;

/**
 * The rules of docs/06 §9 over one hour's metrics (M1.13 task 10, Q160). Pure, so the rule set is
 * tested with synthetic numbers.
 */
export function evaluateAlerts(m: AlertMetrics, t: AlertThresholds): Alert[] {
  const out: Alert[] = [];
  for (const a of m.adapters) {
    if (a.recentTotal < t.acceptanceMinAttempts || a.baseTotal === 0) continue;
    const recent = (100 * a.recentPass) / a.recentTotal;
    const base = (100 * a.basePass) / a.baseTotal;
    if (base - recent > t.acceptanceDropPoints) {
      out.push({
        rule: 'ACCEPTANCE_DROP',
        key: a.adapter,
        values: { adapter: a.adapter, recent: pct(recent), base: pct(base) },
      });
    }
  }
  const merged = new Map<string, { recent: number; base: number }>();
  for (const r of m.reasons) {
    const cur = merged.get(r.reason) ?? { recent: 0, base: 0 };
    merged.set(r.reason, { recent: cur.recent + r.recent, base: cur.base + r.base });
  }
  for (const [reason, r] of merged) {
    const dailyMean = r.base / 7;
    if (r.recent >= t.reasonSpikeMinCount && r.recent > t.reasonSpikeFactor * dailyMean) {
      out.push({
        rule: 'REASON_SPIKE',
        key: reason,
        values: { reason, recent: fa(r.recent), mean: fa(dailyMean) },
      });
    }
  }
  const { recent: costNow, base: costBase } = m.costPerApproved;
  if (
    costNow !== null &&
    costBase !== null &&
    costBase > 0 &&
    costNow > costBase * (1 + t.costRise)
  ) {
    out.push({
      rule: 'COST_RISE',
      key: 'all',
      values: { rise: pct((100 * (costNow - costBase)) / costBase) },
    });
  }
  const rating = m.tryonRating;
  if (
    rating.mean !== null &&
    rating.count >= t.tryonRatingMinCount &&
    rating.mean < t.tryonRatingMin
  ) {
    out.push({
      rule: 'TRYON_RATING_LOW',
      key: 'all',
      values: { mean: fa(rating.mean, 2), count: fa(rating.count) },
    });
  }
  if (m.queue.queued > t.queueMax || m.queue.oldestMinutes > t.queueOldestMinutes) {
    out.push({
      rule: 'QUEUE_BACKLOG',
      key: 'all',
      values: {
        queued: fa(m.queue.queued),
        minutes: fa(Math.round(m.queue.oldestMinutes)),
      },
    });
  }
  const woo = m.wooSync;
  if (woo.total >= t.wooMinCount && woo.failed / woo.total > t.wooFailureRate) {
    out.push({
      rule: 'WOO_SYNC_FAILURES',
      key: 'all',
      values: { rate: pct((100 * woo.failed) / woo.total), total: fa(woo.total) },
    });
  }
  return out;
}
