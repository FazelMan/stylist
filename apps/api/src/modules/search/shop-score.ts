const DAY_MS = 86_400_000;

export interface ShopScoreInput {
  /** Newest product update among the shop's public products. */
  lastUpdate: Date | null;
  /** Average data health (0..100) of the shop's public products. */
  avgHealth: number | null;
  /** Reports against the shop in the last 90 days that were not dismissed. */
  reports90d: number;
  createdAt: Date;
  now: Date;
}

/**
 * Shop score 0..100 (M2.1 task 8): data freshness 30%, data health 35%, shopper reports 20%,
 * time active 15%. Never anything paid.
 */
export function shopScore(s: ShopScoreInput): number {
  const daysSince = s.lastUpdate ? (s.now.getTime() - s.lastUpdate.getTime()) / DAY_MS : Infinity;
  const freshness = daysSince <= 7 ? 1 : Math.max(0, 1 - (daysSince - 7) / 173);
  const health = Math.min(100, Math.max(0, s.avgHealth ?? 0)) / 100;
  const reports = 1 / (1 + Math.max(0, s.reports90d));
  const tenure = Math.min(1, Math.max(0, (s.now.getTime() - s.createdAt.getTime()) / DAY_MS / 180));
  const score = 100 * (0.3 * freshness + 0.35 * health + 0.2 * reports + 0.15 * tenure);
  return Math.round(score * 10) / 10;
}
