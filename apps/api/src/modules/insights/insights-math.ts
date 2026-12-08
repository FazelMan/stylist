/** Iran has no daylight saving since 2022: Tehran is UTC+03:30 all year. */
const TEHRAN_OFFSET_MS = 3.5 * 3_600_000;

/** YYYY-MM-DD of an instant in Tehran. */
export function tehranDay(at: Date): string {
  return new Date(at.getTime() + TEHRAN_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * The period of the last `days` Tehran days, today included: from the start of the first day to
 * `now`, and the day keys oldest first.
 */
export function periodOf(days: number, now: Date): { from: Date; to: Date; keys: string[] } {
  const today = tehranDay(now);
  const startOfToday = new Date(Date.parse(`${today}T00:00:00Z`) - TEHRAN_OFFSET_MS);
  const from = new Date(startOfToday.getTime() - (days - 1) * 86_400_000);
  const keys: string[] = [];
  for (let i = 0; i < days; i++) keys.push(tehranDay(new Date(from.getTime() + i * 86_400_000)));
  return { from, to: now, keys };
}

/**
 * count ÷ base, rounded to 4 decimals, at most 1; null with no base. A click in the period may
 * follow a try-on or view from before it, so the raw ratio can pass 100%; it is shown as 100%.
 */
export function rate(count: number, base: number): number | null {
  return base > 0 ? Math.min(1, Math.round((count / base) * 10_000) / 10_000) : null;
}
