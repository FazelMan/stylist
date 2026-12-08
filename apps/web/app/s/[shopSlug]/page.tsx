import {
  LOCALE_INFO,
  STOREFRONT_SORTS,
  type StorefrontSort,
  storefrontProductsQuery,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Filters } from '../../../components/storefront/Filters';
import { type FilterState, filterQuery } from '../../../components/storefront/filter-query';
import { ProductGrid } from '../../../components/storefront/ProductGrid';
import { ShopHeader } from '../../../components/storefront/ShopHeader';
import { Suspended } from '../../../components/storefront/Suspended';
import { TrackView } from '../../../components/storefront/Track';
import { getProducts, getShop, siteUrl } from '../../../lib/storefront';
import { LegalLinks } from '../../../components/LegalLinks';
import { CurrencySwitch, MarketProvider } from '../../../components/storefront/MarketContext';
import { marketOf, tlFor } from '../../../lib/market';

export const revalidate = 60; // Decision Q81

type Search = Record<string, string | string[] | undefined>;
interface Props {
  params: Promise<{ shopSlug: string }>;
  searchParams: Promise<Search>;
}

/** The URL query, validated like the API does; anything invalid is dropped, not an error page. */
function readFilters(search: Search): FilterState {
  const one = (k: string) => {
    const v = search[k];
    return typeof v === 'string' && v.length > 0 ? v : undefined;
  };
  const parsed = storefrontProductsQuery.safeParse({
    category: one('category'),
    color: one('color'),
    size: one('size'),
    min: one('min'),
    max: one('max'),
    sort: STOREFRONT_SORTS.includes(one('sort') as StorefrontSort) ? one('sort') : undefined,
  });
  if (!parsed.success) return { sort: 'newest' };
  const { category, color, size, min, max, sort } = parsed.data;
  return { category, color, size, min, max, sort };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { shopSlug } = await params;
  const shop = await getShop(shopSlug);
  if (!shop) return { title: t('storefront.notFoundTitle'), robots: { index: false } };
  const url = siteUrl(`/s/${shop.slug}`);
  const description = shop.bio ?? shop.name;
  return {
    title: shop.name,
    description,
    alternates: { canonical: url },
    robots: shop.status === 'ACTIVE' ? undefined : { index: false },
    openGraph: {
      type: 'website',
      url,
      title: shop.name,
      description,
      siteName: shop.name,
      locale: LOCALE_INFO[shop.locale].tag.replace('-', '_'),
      ...(shop.logoUrl ? { images: [{ url: shop.logoUrl }] } : {}),
    },
  };
}

export default async function ShopPage({ params, searchParams }: Props) {
  const { shopSlug } = await params;
  const shop = await getShop(shopSlug);
  if (!shop) notFound();
  if (shop.status === 'SUSPENDED') return <Suspended shop={shop} />;

  const state = readFilters(await searchParams);
  const page = await getProducts(shop.slug, { ...state });
  if (!page) notFound();
  const filtered = Boolean(state.category ?? state.color ?? state.size ?? state.min ?? state.max);
  const query = Object.fromEntries(new URLSearchParams(filterQuery(state)));
  const tl = tlFor(shop.locale);
  const loc = LOCALE_INFO[shop.locale];

  return (
    <MarketProvider value={marketOf(shop)}>
      <div
        lang={loc.tag}
        dir={loc.dir}
        className="relative mx-auto flex overflow-x-clip min-h-dvh max-w-5xl flex-col gap-4 pb-10"
        data-testid="storefront-root"
      >
        <ShopHeader shop={shop} />
        <TrackView name="storefront.shop_view" shopSlug={shop.slug} />
        <main className="flex flex-col gap-4">
          <h1 className="sr-only">{shop.name}</h1>
          <CurrencySwitch />
          <Filters shop={shop} state={state} />
          {page.items.length === 0 ? (
            <p className="px-4 py-10 text-center text-gray-600" data-testid="storefront-empty">
              {filtered ? tl('storefront.emptyFiltered') : tl('storefront.emptyShop')}
            </p>
          ) : (
            <ProductGrid
              key={filterQuery(state)}
              slug={shop.slug}
              query={query}
              initial={page.items}
              initialCursor={page.nextCursor}
            />
          )}
        </main>
        <footer className="px-4 pt-6">
          {shop.whiteLabel ? (
            // M3.5 (ADR 0033): a White Label storefront links the brand's own pages.
            <nav className="flex justify-center gap-4 text-xs" data-testid="white-label-legal">
              <a href={shop.whiteLabel.termsUrl} rel="noopener" className="underline">
                {tl('legal.links.terms')}
              </a>
              <a href={shop.whiteLabel.privacyUrl} rel="noopener" className="underline">
                {tl('legal.links.privacy')}
              </a>
            </nav>
          ) : (
            <LegalLinks only={['terms', 'privacy']} className="flex justify-center gap-4 text-xs" />
          )}
        </footer>
      </div>
    </MarketProvider>
  );
}
