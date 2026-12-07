import type { SimilarMode } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { formatToman } from '@stylist/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LegalLinks } from '../../../components/LegalLinks';
import { HitCard } from '../../../components/discovery/HitCard';
import { SiteHeader } from '../../../components/discovery/SiteHeader';
import { VisualFeedback } from '../../../components/discovery/VisualFeedback';
import { type SearchParams, getSimilar } from '../../../lib/discovery';

export const revalidate = 60;

interface Props {
  params: Promise<{ productId: string }>;
  searchParams: Promise<SearchParams>;
}

const modeOf = (sp: SearchParams): SimilarMode => (sp.mode === 'cheaper' ? 'cheaper' : 'similar');

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { productId } = await params;
  const mode = modeOf(await searchParams);
  const res = await getSimilar(productId, mode);
  if (!res.ok) return { title: t('discovery.notFoundTitle'), robots: { index: false } };
  const title = res.data.product.title;
  return {
    title:
      mode === 'cheaper'
        ? t('discovery.cheaperTitle', { title })
        : t('discovery.similarTitle', { title }),
    robots: { index: false, follow: true },
  };
}

/**
 * «شبیه این» and «همین را ارزان‌تر» (M2.2): a discovery page only, never inside a seller's
 * storefront (ADR 0021 decision 7).
 */
export default async function SimilarPage({ params, searchParams }: Props) {
  const { productId } = await params;
  const mode = modeOf(await searchParams);
  const res = await getSimilar(productId, mode);
  if (!res.ok && res.reason !== 'down') notFound();
  const tab = (m: SimilarMode, label: string) => (
    <Link
      href={`/similar/${encodeURIComponent(productId)}${m === 'cheaper' ? '?mode=cheaper' : ''}`}
      aria-current={mode === m ? 'page' : undefined}
      className={`rounded-full border px-3 py-1 text-sm ${
        mode === m ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-gray-200 bg-white'
      }`}
    >
      {label}
    </Link>
  );
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 pb-10">
      <SiteHeader />
      <main className="flex flex-col gap-4">
        {res.ok ? (
          <>
            <h1 className="px-4 text-lg font-bold" dir="auto">
              {mode === 'cheaper'
                ? t('discovery.cheaperTitle', { title: res.data.product.title })
                : t('discovery.similarTitle', { title: res.data.product.title })}
            </h1>
            <p className="px-4 text-sm text-gray-600">
              {t('discovery.similarOf', {
                price: formatToman(BigInt(res.data.product.minPriceRial)),
                shop: res.data.product.shopName,
              })}
            </p>
            <nav className="flex gap-2 px-4">
              {tab('similar', t('discovery.similarLink'))}
              {tab('cheaper', t('discovery.cheaperLink'))}
            </nav>
            {mode === 'cheaper' ? (
              <p className="px-4 text-xs text-gray-500">{t('discovery.cheaperNote')}</p>
            ) : null}
            {res.data.items.length === 0 ? (
              <p className="px-4 text-sm text-gray-600" data-testid="similar-empty">
                {mode === 'cheaper' ? t('discovery.cheaperEmpty') : t('discovery.similarEmpty')}
              </p>
            ) : (
              <ul
                className="grid grid-cols-2 gap-3 px-4 md:grid-cols-4"
                data-testid="similar-results"
              >
                {res.data.items.map((hit, i) => (
                  <HitCard key={hit.productId} hit={hit} position={i + 1} logId={null} />
                ))}
              </ul>
            )}
            <VisualFeedback mode={mode} productId={productId} />
          </>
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
