import { STYLIST_SLOTS, type StylistSlot } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { LegalLinks } from '../../components/LegalLinks';
import { SiteHeader } from '../../components/discovery/SiteHeader';
import { Stylist } from '../../components/discovery/Stylist';

export const metadata: Metadata = {
  title: t('stylist.title'),
  // A tool page, not content.
  robots: { index: false, follow: true },
};

/** Multi-shop stylist (M3.1, ADR 0029). */
export default async function StylistPage({
  searchParams,
}: {
  searchParams: Promise<{ owned?: string }>;
}) {
  // M4.2: «?owned=TOP,BOTTOM» from the closet; unknown values are dropped.
  const owned = ((await searchParams).owned ?? '')
    .split(',')
    .filter((s): s is StylistSlot => (STYLIST_SLOTS as readonly string[]).includes(s));
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 pb-10">
      <SiteHeader />
      <main className="flex flex-col gap-4">
        <h1 className="px-4 text-lg font-bold">{t('stylist.title')}</h1>
        <p className="px-4 text-sm text-gray-600">{t('stylist.intro')}</p>
        <Stylist owned={[...new Set(owned)]} />
      </main>
      <footer className="px-4 pt-6">
        <LegalLinks only={['terms', 'privacy']} className="flex justify-center gap-4 text-xs" />
      </footer>
    </div>
  );
}
