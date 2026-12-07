import { catalogEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { LegalLinks } from '../../../components/LegalLinks';
import { Results } from '../../../components/discovery/Results';
import { SiteHeader } from '../../../components/discovery/SiteHeader';
import { type SearchParams, getSearch, readSearch, siteUrlOf } from '../../../lib/discovery';

export const dynamic = 'force-dynamic';

const apiUrl = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';

interface Props {
  params: Promise<{ category: string }>;
  searchParams: Promise<SearchParams>;
}

/** Persian name of a taxonomy id, or null when there is no such category. */
async function categoryName(id: string): Promise<string | null> {
  try {
    const res = await fetch(`${apiUrl}/v1/categories`, { next: { revalidate: 300 } });
    if (!res.ok) return null;
    const { categories } = catalogEndpoints.categories.response.parse(await res.json());
    return categories.find((c) => c.id === id)?.nameFa ?? null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { category } = await params;
  const name = await categoryName(decodeURIComponent(category));
  if (!name) return { title: t('discovery.notFoundTitle'), robots: { index: false } };
  return {
    title: name,
    alternates: { canonical: siteUrlOf(`/c/${category}`) },
  };
}

/** A category across shops (M2.1 task 7): the search page with the category fixed. */
export default async function CategoryPage({ params, searchParams }: Props) {
  const id = decodeURIComponent((await params).category);
  const name = await categoryName(id);
  if (!name) notFound();
  const query = Object.fromEntries(
    Object.entries(readSearch(await searchParams)).filter(([k]) => k !== 'category'),
  );
  const res = await getSearch({ ...query, category: id });
  if (!res.ok && res.reason !== 'down') notFound();
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 pb-10">
      <SiteHeader q={query.q ?? ''} />
      <main className="flex flex-col gap-4">
        <h1 className="px-4 text-lg font-bold">{name}</h1>
        {res.ok ? (
          <Results
            res={res.data}
            base={`/c/${encodeURIComponent(id)}`}
            query={query}
            fixedCategory={id}
          />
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
