import { seasonKeySchema } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { formatJalali, toFaDigits } from '@stylist/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { TrendTable } from '../../../components/trends/TrendTable';
import { getTrendReport, seasonLabel } from '../../../lib/trends';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ season: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { season } = await params;
  const ok = seasonKeySchema.safeParse(season);
  return {
    title: ok.success
      ? t('trends.reportTitle', { season: seasonLabel(ok.data) })
      : t('trends.title'),
  };
}

/** M3.6 (ADR 0034): one published seasonal report — aggregated and anonymous only. */
export default async function TrendSeasonPage({ params }: Props) {
  const { season } = await params;
  const key = seasonKeySchema.safeParse(season);
  if (!key.success) notFound();
  const report = await getTrendReport(key.data);
  if (!report) notFound();
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-4" data-testid="trend-report">
      <header className="flex flex-col gap-1">
        <Link href="/trends" className="text-sm text-brand-700">
          {t('trends.allReports')}
        </Link>
        <h1 className="text-xl font-bold">
          {t('trends.reportTitle', { season: seasonLabel(report.season) })}
        </h1>
        <p className="text-sm text-gray-600">{t('trends.method')}</p>
        <p className="text-xs text-gray-500" data-testid="trend-thresholds">
          {t('trends.thresholds', {
            events: toFaDigits(String(report.thresholds.minEvents)),
            shops: toFaDigits(String(report.thresholds.minShops)),
          })}
          {report.publishedAt
            ? ` · ${t('trends.publishedAt', { date: formatJalali(new Date(report.publishedAt)) })}`
            : ''}
        </p>
      </header>
      <section className="flex flex-col gap-2">
        <h2 className="font-bold">{t('trends.rising')}</h2>
        {report.rising.length === 0 ? (
          <p className="text-sm text-gray-500">{t('trends.noRising')}</p>
        ) : (
          <ul className="flex flex-wrap gap-2" data-testid="trend-rising">
            {report.rising.map((r) => (
              <li
                key={`${r.dimension}:${r.key}`}
                className="rounded-full bg-green-50 px-3 py-1 text-sm text-green-800"
              >
                {r.label}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-bold">{t('trends.categories')}</h2>
        <TrendTable rows={report.rows} dimension="CATEGORY" testId="trend-categories" />
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="font-bold">{t('trends.colors')}</h2>
        <TrendTable rows={report.rows} dimension="COLOR" testId="trend-colors" />
      </section>
    </main>
  );
}
