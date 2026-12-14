import type { EChartsCoreOption } from 'echarts/core';
import { toFaDigits } from '@stylist/ui';

/** Brand violet steps (packages/config/tailwind.css): a light and a dark series. */
export const CHART_LIGHT = '#c4b5fd';
export const CHART_DARK = '#4c1d95';
const GRID_LINE = '#f3f4f6';
const AXIS_TEXT = '#6b7280';

const fa = (n: number) => toFaDigits(n.toLocaleString('en-US').replace(/,/g, '٬'));
/** Day of the Jalali month of a `YYYY-MM-DD` day, in Persian digits (Tehran). */
const jalaliDay = new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-arabext', {
  day: 'numeric',
  timeZone: 'Asia/Tehran',
});

export interface DailySeries {
  name: string;
  values: readonly number[];
  color: string;
}

/**
 * ADR 0056: bars per day for one or two counts. Right to left (the oldest day on the right, the
 * scale on the right), Persian digits, and a Jalali date in the tooltip (`dayLabel`).
 */
export function dailyBars(
  days: readonly string[],
  series: readonly DailySeries[],
  dayLabel: (day: string) => string,
): EChartsCoreOption {
  return {
    // The legend is HTML above the chart (DailyBars).
    grid: { top: 12, right: 44, bottom: 24, left: 8 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      extraCssText: 'direction: rtl; text-align: right;',
      formatter: (
        items: { dataIndex: number; seriesName: string; value: number; marker: string }[],
      ) => {
        const first = items[0];
        if (!first) return '';
        const head = dayLabel(days[first.dataIndex] ?? '');
        const lines = items.map((i) => `${i.marker} ${i.seriesName}: ${fa(i.value)}`);
        return [head, ...lines].join('<br/>');
      },
    },
    xAxis: {
      type: 'category',
      inverse: true,
      data: [...days],
      axisTick: { show: false },
      axisLine: { lineStyle: { color: '#e5e7eb' } },
      axisLabel: {
        color: AXIS_TEXT,
        fontSize: 11,
        hideOverlap: true,
        formatter: (d: string) => jalaliDay.format(new Date(`${d}T12:00:00Z`)),
      },
    },
    yAxis: {
      type: 'value',
      position: 'right',
      minInterval: 1,
      splitLine: { lineStyle: { color: GRID_LINE } },
      axisLabel: { color: AXIS_TEXT, fontSize: 11, formatter: (v: number) => fa(v) },
    },
    series: series.map((s) => ({
      name: s.name,
      type: 'bar',
      data: [...s.values],
      itemStyle: { color: s.color, borderRadius: [3, 3, 0, 0] },
      barMaxWidth: 14,
      barGap: '15%',
      emphasis: { focus: 'series' },
    })),
  };
}

/** ADR 0056: a small trend line without axes (a sparkline); gaps stay gaps. */
export function sparkline(
  points: readonly (number | null)[],
  color = CHART_DARK,
): EChartsCoreOption {
  return {
    grid: { top: 2, right: 2, bottom: 2, left: 2 },
    xAxis: { type: 'category', show: false, inverse: true, data: points.map((_, i) => i) },
    yAxis: { type: 'value', show: false, min: 0 },
    tooltip: { show: false },
    series: [
      {
        type: 'line',
        data: [...points],
        smooth: true,
        symbol: 'none',
        connectNulls: false,
        lineStyle: { color, width: 2 },
        areaStyle: { color, opacity: 0.12 },
      },
    ],
  };
}
