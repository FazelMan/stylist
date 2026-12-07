import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { LegalLinks } from '../../components/LegalLinks';
import { SiteHeader } from '../../components/discovery/SiteHeader';
import { VisualSearch } from '../../components/discovery/VisualSearch';

export const metadata: Metadata = {
  title: t('discovery.visualTitle'),
  // A tool page, not content: kept out of search engines.
  robots: { index: false, follow: true },
};

/** Search with a photo or screenshot (M2.2, ADR 0021). */
export default function VisualPage() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 pb-10">
      <SiteHeader />
      <main className="flex flex-col gap-4">
        <h1 className="px-4 text-lg font-bold">{t('discovery.visualTitle')}</h1>
        <VisualSearch />
      </main>
      <footer className="px-4 pt-6">
        <LegalLinks only={['terms', 'privacy']} className="flex justify-center gap-4 text-xs" />
      </footer>
    </div>
  );
}
