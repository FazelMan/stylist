import type { TrendDimension, TrendRow } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';

const num = (n: number) => toFaDigits((Math.round(n * 10) / 10).toString());

/** Change in percent with its sign; «—» without a basis in the previous period. */
export function changeText(pct: number | null): string {
  if (pct === null) return '—';
  return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${num(Math.abs(pct))}٪`;
}

/** M3.6: index rows of one dimension with plain bars (no outside library, rule 9). */
export function TrendTable({
  rows,
  dimension,
  testId,
}: {
  rows: readonly TrendRow[];
  dimension: TrendDimension;
  testId: string;
}) {
  const list = rows.filter((r) => r.dimension === dimension);
  const max = Math.max(1, ...list.map((r) => r.index));
  if (list.length === 0) {
    return <p className="text-sm text-gray-500">{t('trends.empty')}</p>;
  }
  return (
    <table className="w-full text-sm" data-testid={testId}>
      <thead>
        <tr className="text-gray-500">
          <th className="text-start font-normal">
            {dimension === 'CATEGORY' ? t('trends.category') : t('trends.color')}
          </th>
          <th className="text-start font-normal">{t('trends.index')}</th>
          <th className="text-start font-normal">{t('trends.change')}</th>
        </tr>
      </thead>
      <tbody>
        {list.map((r) => (
          <tr key={r.key} data-testid="trend-row">
            <td className="py-1">{r.label}</td>
            <td className="w-1/2 py-1">
              <div className="flex items-center gap-2">
                <div
                  className="h-2 rounded bg-brand-600"
                  style={{ width: `${String(Math.max(2, (r.index / max) * 100))}%` }}
                  aria-hidden
                />
                <span>{num(r.index)}</span>
              </div>
            </td>
            <td
              className={
                r.changePct === null
                  ? 'py-1 text-gray-500'
                  : r.changePct >= 0
                    ? 'py-1 text-green-700'
                    : 'py-1 text-red-700'
              }
              dir="ltr"
            >
              {changeText(r.changePct)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
