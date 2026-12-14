'use client';
import type * as EChartsCore from 'echarts/core';
import type { EChartsCoreOption, EChartsType } from 'echarts/core';
import { useEffect, useRef } from 'react';

type Core = typeof EChartsCore;
let loading: Promise<Core> | null = null;

/**
 * ADR 0056: Apache ECharts, tree-shaken (bar and line charts, grid, tooltip, aria) with the
 * SVG renderer, so a chart is sharp in print and PDF. Loaded on first use only; bundled with the
 * app, never from a CDN (rule 9).
 */
function loadECharts(): Promise<Core> {
  loading ??= (async () => {
    const [core, charts, components, renderers] = await Promise.all([
      import('echarts/core'),
      import('echarts/charts'),
      import('echarts/components'),
      import('echarts/renderers'),
    ]);
    core.use([
      charts.BarChart,
      charts.LineChart,
      components.GridComponent,
      components.TooltipComponent,
      components.AriaComponent,
      renderers.SVGRenderer,
    ]);
    return core;
  })();
  return loading;
}

/** One chart. `option` is an ECharts option; the page font and reduced motion are applied here. */
export function EChart({
  option,
  className,
  label,
  testId,
}: {
  option: EChartsCoreOption;
  className?: string;
  /** Read by screen readers (the chart itself is drawn, not text). */
  label: string;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const chart = useRef<EChartsType | null>(null);
  const latest = useRef(option);

  // A new option replaces the old one (not merged); before the chart exists it is kept for init.
  useEffect(() => {
    latest.current = option;
    const el = ref.current;
    if (chart.current && el) chart.current.setOption(withBase(option, el), true);
  }, [option]);

  // Created once per element; disposed with it.
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let gone = false;
    let observer: ResizeObserver | null = null;
    // No animation on a resize: a print or PDF snapshot is taken right after it (bars from zero
    // would print empty).
    const resize = () => chart.current?.resize({ animation: { duration: 0 } });
    void loadECharts().then((echarts) => {
      if (gone) return;
      const c = echarts.init(el, null, { renderer: 'svg' });
      chart.current = c;
      c.setOption(withBase(latest.current, el));
      observer = new ResizeObserver(resize);
      observer.observe(el);
    });
    // The print layout is narrower than the screen: draw again for it.
    window.addEventListener('beforeprint', resize);
    return () => {
      gone = true;
      window.removeEventListener('beforeprint', resize);
      observer?.disconnect();
      chart.current?.dispose();
      chart.current = null;
    };
  }, []);

  return (
    <div
      ref={ref}
      className={`echart ${className ?? ''}`}
      role="img"
      aria-label={label}
      data-testid={testId}
    />
  );
}

/** The page's own font (self-hosted Vazirmatn) and no animation when the user asks for less. */
function withBase(option: EChartsCoreOption, el: HTMLElement): EChartsCoreOption {
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    textStyle: { fontFamily: getComputedStyle(el).fontFamily },
    animation: !still,
    animationDuration: 400,
    aria: { enabled: false },
    ...option,
  };
}
