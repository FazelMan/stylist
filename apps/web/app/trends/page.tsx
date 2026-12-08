import { t } from '@stylist/i18n';
import { formatJalali } from '@stylist/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTrendReports, seasonLabel } from '../../lib/trends';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: t('trends.title') };

/** M3.6 (ADR 0034): the public seasonal reports of the Iran fashion trend index. */
export default async function TrendsPage() {
  const list = (await getTrendReports()) ?? { items: [] };
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4" data-testid="trend-reports">
      <h1 className="text-xl font-bold">{t('trends.title')}</h1>
      <p className="text-sm text-gray-600">{t('trends.intro')}</p>
      {list.items.length === 0 ? (
        <p className="text-sm text-gray-500">{t('trends.noReports')}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-gray-100">
          {list.items.map((r) => (
            <li key={r.season}>
              <Link
                href={`/trends/${r.season}`}
                className="flex justify-between gap-2 py-3 hover:bg-gray-50"
              >
                <span className="font-medium">
                  {t('trends.reportTitle', { season: seasonLabel(r.season) })}
                </span>
                <span className="text-sm text-gray-500">
                  {formatJalali(new Date(r.publishedAt))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
