import { type SeasonKey, buildPath, trendsEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';

const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

/** «پاییز ۱۴۰۵» for 1405-3. */
export function seasonLabel(season: string): string {
  const [year, s] = season.split('-');
  const names = [
    t('trends.seasons.1'),
    t('trends.seasons.2'),
    t('trends.seasons.3'),
    t('trends.seasons.4'),
  ];
  return `${names[Number(s) - 1] ?? ''} ${toFaDigits(year ?? '')}`;
}

/** M3.6: published reports (server side); null when not published. */
async function get<T>(path: string, parse: (v: unknown) => T): Promise<T | null> {
  const res = await fetch(`${apiUrl}${path}`, {
    headers: { accept: 'application/json' },
    // A report appears as soon as the operator publishes it; the pages are small.
    cache: 'no-store',
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`trends API ${String(res.status)}`);
  return parse(await res.json());
}

export const getTrendReports = () =>
  get(trendsEndpoints.publicReports.path, (v) => trendsEndpoints.publicReports.response.parse(v));

export const getTrendReport = (season: SeasonKey) =>
  get(buildPath(trendsEndpoints.publicReport.path, { season }), (v) =>
    trendsEndpoints.publicReport.response.parse(v),
  );
