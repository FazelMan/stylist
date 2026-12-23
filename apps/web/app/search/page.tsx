import { voiceLanguage } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LegalLinks } from '../../components/LegalLinks';
import { Results } from '../../components/discovery/Results';
import { VoiceHeard } from '../../components/discovery/VoiceHeard';
import { SiteHeader } from '../../components/discovery/SiteHeader';
import { type SearchParams, getSearch, readSearch } from '../../lib/discovery';

export const dynamic = 'force-dynamic';

interface Props {
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { q } = readSearch(await searchParams);
  return {
    title: q ? t('discovery.resultsFor', { q }) : t('discovery.resultsAll'),
    // Result pages are endless combinations: not for search engines.
    robots: { index: false, follow: true },
  };
}

/** Search across shops (M2.1 task 7). */
export default async function SearchPage({ searchParams }: Props) {
  const params = await searchParams;
  const query = readSearch(params);
  // Set by the microphone (ADR 0086); filters and pages leave it out.
  const voice = voiceLanguage.safeParse(params.voice);
  const res = await getSearch(query);
  if (!res.ok && res.reason !== 'down') notFound();
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 pb-10">
      <SiteHeader q={query.q ?? ''} />
      <main className="flex flex-col gap-4">
        <h1 className="px-4 text-lg font-bold" dir="auto">
          {query.q ? t('discovery.resultsFor', { q: query.q }) : t('discovery.resultsAll')}
        </h1>
        {voice.success && query.q && <VoiceHeard key={query.q} q={query.q} language={voice.data} />}
        {res.ok ? (
          <Results res={res.data} base="/search" query={query} />
        ) : (
          <p role="alert" className="px-4 text-sm text-gray-600">
            {t('discovery.unavailable')}
          </p>
        )}
      </main>
      <footer className="px-4 pt-6">
        <LegalLinks only={['terms', 'privacy']} className="flex justify-center gap-4 text-xs" />
      </footer>
    </div>
  );
}
