import { t } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Rating } from '../../components/directory/Rating';
import { getDirectory, siteUrl } from '../../lib/storefront';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: t('directory.title'),
  description: t('directory.intro'),
  alternates: { canonical: siteUrl('/shops') },
};

type Search = Record<string, string | string[] | undefined>;

/** «فروشگاه‌ها» (M2.6, ADR 0025): ACTIVE shops, newest first; nothing paid changes the order. */
export default async function ShopsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const search = await searchParams;
  const one = (k: string) => (typeof search[k] === 'string' ? search[k].trim().slice(0, 40) : '');
  const city = one('city');
  const cursor = one('cursor');
  const page = await getDirectory({ city: city || undefined, cursor: cursor || undefined });
  const items = page?.items ?? [];

  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 p-4 sm:p-6">
      <h1 className="text-2xl font-bold">{t('directory.title')}</h1>
      <p className="text-sm text-gray-700">{t('directory.intro')}</p>
      <form className="flex items-end gap-2" action="/shops">
        <label className="flex flex-1 flex-col gap-1 text-sm font-medium">
          {t('directory.city')}
          <input
            name="city"
            defaultValue={city}
            maxLength={40}
            placeholder={t('directory.allCities')}
            className="h-11 rounded-lg border border-gray-300 px-3 text-base font-normal"
          />
        </label>
        <button type="submit" className="h-11 rounded-lg bg-gray-900 px-4 text-sm text-white">
          {t('directory.filter')}
        </button>
      </form>
      {items.length === 0 ? (
        <p className="text-sm text-gray-700">{t('directory.empty')}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="directory">
          {items.map((s) => (
            <li key={s.slug}>
              <Link
                href={`/s/${s.slug}`}
                className="flex h-full items-start gap-3 rounded-xl border border-gray-200 bg-white p-3 hover:bg-gray-50"
                data-testid="directory-shop"
              >
                {s.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- our own public-media host
                  <img
                    src={s.logoUrl}
                    alt=""
                    width={48}
                    height={48}
                    className="size-12 shrink-0 rounded-full border border-gray-200 object-cover"
                  />
                ) : (
                  <span
                    aria-hidden
                    className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-600 text-lg font-bold text-white"
                  >
                    {s.name.trim().charAt(0)}
                  </span>
                )}
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="truncate font-bold">{s.name}</span>
                  <span className="text-xs text-gray-600">
                    {s.city ? `${s.city} · ` : ''}
                    {t('directory.products', { n: toFaDigits(s.productCount) })}
                  </span>
                  <Rating rating={s.rating} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {page?.nextCursor ? (
        <Link
          href={`/shops?${new URLSearchParams({ ...(city ? { city } : {}), cursor: page.nextCursor }).toString()}`}
          className="self-center rounded-lg border border-gray-300 px-4 py-2 text-sm"
        >
          {t('directory.more')}
        </Link>
      ) : null}
    </main>
  );
}
