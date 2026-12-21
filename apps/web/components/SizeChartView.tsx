import type { ProductSizeChart, SizeChartValue } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';

type Tl = (key: MessageKey, params?: Record<string, string | number>) => string;

function cell(v: SizeChartValue | undefined, digits: (s: string | number) => string): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return digits(v);
  return `${digits(v.min)}–${digits(v.max)}`;
}

function fitLabel(fit: string): string {
  try {
    return t(`attributes.values.fit.${fit}` as MessageKey);
  } catch {
    return fit;
  }
}

/**
 * The seller's own size table(s) as imported (ADR 0076): their column labels, circumferences and
 * ranges exactly as written. Shared by the seller panel and the storefront.
 */
export function SizeChartView({
  chart,
  tl = t,
  digits,
  testId = 'brand-size-chart',
}: {
  chart: ProductSizeChart;
  tl?: Tl;
  digits: (s: string | number) => string;
  testId?: string;
}) {
  return (
    <div className="flex flex-col gap-3" data-testid={testId}>
      {chart.tables.map((table, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {table.title ??
              (table.part ? tl(`storefront.chartPart.${table.part}` as MessageKey) : '')}
            {table.fit ? (
              <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-normal text-gray-700">
                {fitLabel(table.fit)}
              </span>
            ) : null}
          </p>
          {table.note ? <p className="text-xs text-gray-600">{table.note}</p> : null}
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="w-full min-w-max text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th scope="col" className="p-2 text-start font-medium">
                    {tl('storefront.size')}
                  </th>
                  {table.columns.map((c, j) => (
                    <th key={j} scope="col" className="p-2 text-start font-medium">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row) => (
                  <tr key={row.size} className="border-t border-gray-100">
                    <th scope="row" className="p-2 text-start font-medium">
                      {digits(row.size)}
                    </th>
                    {table.columns.map((_, j) => (
                      <td key={j} className="p-2">
                        {cell(row.values[j], digits)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
