import { t } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LegalLinks } from '../components/LegalLinks';
import { HitCard } from '../components/discovery/HitCard';
import { SearchBox } from '../components/discovery/SearchBox';
import { getHome, siteUrlOf } from '../lib/discovery';

export const revalidate = 60;

export const metadata: Metadata = {
  title: t('discovery.siteName'),
  description: t('discovery.tagline'),
  alternates: { canonical: siteUrlOf('/') },
};

/**
 * Home (M2.1 task 7): search and the main categories. While public search is off (the phase 1
 * gate, ADR 0019) the root still leads to the seller panel.
 */
export default async function Home() {
  const home = await getHome();
  if (!home.ok && home.reason !== 'down') redirect('/dashboard');
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-6 pb-10">
      <header className="flex items-center justify-between px-4 pt-4">
        <span className="text-lg font-bold text-brand-700">{t('discovery.siteName')}</span>
        <Link href="/dashboard" className="text-sm text-gray-600 hover:text-gray-900">
          {t('discovery.sellerLink')}
        </Link>
      </header>
      <main className="flex flex-col gap-6">
        <section className="flex flex-col gap-3 px-4">
          <h1 className="text-xl font-bold">{t('discovery.tagline')}</h1>
          <SearchBox />
          <Link
            href="/stylist"
            className="flex items-center justify-between rounded-xl bg-brand-50 p-3 text-sm text-brand-800"
            data-testid="stylist-link"
          >
            <span>{t('stylist.homeCta')}</span>
            <span aria-hidden>←</span>
          </Link>
        </section>
        {!home.ok ? (
          <p role="alert" className="px-4 text-sm text-gray-600">
            {t('discovery.unavailable')}
          </p>
        ) : (
          <>
            {home.data.categories.length > 0 ? (
              <section className="flex flex-col gap-2 px-4" aria-labelledby="home-categories">
                <h2 id="home-categories" className="font-bold">
                  {t('discovery.categories')}
                </h2>
                <ul className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="home-categories">
                  {home.data.categories.map((c) => (
                    <li key={c.id}>
                      <Link
                        href={`/c/${encodeURIComponent(c.id)}`}
                        className="flex flex-col rounded-xl bg-white p-3 shadow-sm"
                      >
                        <span className="font-medium">{c.nameFa}</span>
                        <span className="text-xs text-gray-500">
                          {t('discovery.categoryCount', { count: toFaDigits(c.count) })}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            {home.data.newest.length > 0 ? (
              <section className="flex flex-col gap-2" aria-labelledby="home-newest">
                <h2 id="home-newest" className="px-4 font-bold">
                  {t('discovery.newest')}
                </h2>
                <ul
                  className="grid grid-cols-2 gap-3 px-4 md:grid-cols-4"
                  data-testid="home-newest"
                >
                  {home.data.newest.map((hit, i) => (
                    <HitCard
                      key={hit.productId}
                      hit={hit}
                      position={i + 1}
                      logId={null}
                      eager={i < 2}
                    />
                  ))}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </main>
      <footer className="px-4 pt-6">
        <LegalLinks only={['terms', 'privacy']} className="flex justify-center gap-4 text-xs" />
      </footer>
    </div>
  );
}
