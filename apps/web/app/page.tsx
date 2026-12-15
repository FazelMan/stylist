import { t } from '@stylist/i18n';
import { Brand } from '../components/Brand';
import { ArrowLeft } from 'lucide-react';
import { Button, toFaDigits } from '@stylist/ui';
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

/** The seller panel remains available when an operator explicitly pauses discovery. */
export default async function Home() {
  const home = await getHome();
  if (!home.ok && home.reason !== 'down') redirect('/dashboard');
  return (
    <div className="edition-home mx-auto flex min-h-dvh max-w-5xl flex-col gap-6 pb-10">
      <header className="flex items-center justify-between px-4 pt-3">
        <Brand />
        <Link
          href="/dashboard"
          className="inline-flex min-h-11 items-center gap-2 text-sm text-gray-600 hover:text-gray-900"
        >
          {t('discovery.sellerLink')}
        </Link>
      </header>
      <main className="flex flex-col gap-6">
        <section className="flex flex-col gap-3 px-4">
          <h1 className="sr-only">{t('discovery.tagline')}</h1>
          <SearchBox />
          <div className="lookbook">
            <div className="lookbook-copy">
              <span>{t('editorial.feature')}</span>
              <h2>{t('editorial.hero')}</h2>
              <p>{t('editorial.heroBody')}</p>
              <Button asChild size="lg">
                <Link href="/stylist" data-testid="stylist-link">
                  {t('editorial.start')}
                  <ArrowLeft size={17} aria-hidden />
                </Link>
              </Button>
            </div>
            <div className="duet" aria-hidden="true">
              <div />
              <div />
            </div>
          </div>
        </section>
        {!home.ok ? (
          <p role="alert" className="px-4 text-sm text-gray-600">
            {t('discovery.unavailable')}
          </p>
        ) : (
          <>
            {!home.data.newest.length && !home.data.categories.length && (
              <p role="status" className="px-4 leading-8 text-gray-600">
                {t('editorial.emptyCatalog')}
              </p>
            )}
            {home.data.categories.length > 0 ? (
              <section className="flex flex-col gap-2 px-4" aria-labelledby="home-categories">
                <h2 id="home-categories" className="font-bold">
                  {t('discovery.categories')}
                </h2>
                <ul className="category-strip" data-testid="home-categories">
                  {home.data.categories.map((c) => (
                    <li key={c.id}>
                      <Link
                        href={`/c/${encodeURIComponent(c.id)}`}
                        className="flex items-center gap-2"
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
