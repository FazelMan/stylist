'use client';
import { useMemo } from 'react';
import { EChart } from './EChart';
import { type DailySeries, dailyBars } from './options';

/**
 * ADR 0056: bars per day with an HTML legend above them. The legend is page text, not part of the
 * drawing: Persian labels in an SVG legend overlap their colour keys.
 */
export function DailyBars({
  days,
  series,
  dayLabel,
  label,
  testId,
}: {
  days: readonly string[];
  series: readonly DailySeries[];
  /** The full date of a `YYYY-MM-DD` day, for the tooltip. */
  dayLabel: (day: string) => string;
  label: string;
  testId?: string;
}) {
  const option = useMemo(() => dailyBars(days, series, dayLabel), [days, series, dayLabel]);
  return (
    <div>
      <ul className="flex flex-wrap gap-4 text-xs text-gray-500">
        {series.map((s) => (
          <li key={s.name} className="flex items-center gap-1.5">
            <span className="inline-block size-3 rounded-sm" style={{ backgroundColor: s.color }} />
            {s.name}
          </li>
        ))}
      </ul>
      <EChart option={option} label={label} className="h-52 w-full" testId={testId} />
    </div>
  );
}
