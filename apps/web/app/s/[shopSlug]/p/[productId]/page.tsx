import { LOCALE_INFO, jsonLdScript, productJsonLd } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ProductBuy } from '../../../../../components/storefront/ProductBuy';
import { ProductFacts, SizeTable } from '../../../../../components/storefront/ProductDetails';
import { ReportLink } from '../../../../../components/storefront/ReportLink';
import { ShopHeader } from '../../../../../components/storefront/ShopHeader';
import { Suspended } from '../../../../../components/storefront/Suspended';
import { TrackInView, TrackView } from '../../../../../components/storefront/Track';
import { getProduct, getShop, productPath, siteUrl } from '../../../../../lib/storefront';
import { marketOf, moneyText, tlFor } from '../../../../../lib/market';
import { CurrencySwitch, MarketProvider } from '../../../../../components/storefront/MarketContext';

export const revalidate = 60; // Decision Q81

interface Props {
  params: Promise<{ shopSlug: string; productId: string }>;
}

async function load(params: Props['params']) {
  const { shopSlug, productId } = await params;
  const shop = await getShop(shopSlug);
  if (!shop) return null;
  if (shop.status === 'SUSPENDED') return { shop, product: null };
  const product = await getProduct(shop.slug, productId);
  return product ? { shop, product } : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const data = await load(params);
  if (!data?.product) return { title: t('storefront.notFoundTitle'), robots: { index: false } };
  const { shop, product } = data;
  const url = siteUrl(productPath(shop.slug, product.id));
  // Persian keeps «… — ۱۲۵٬۰۰۰ تومان — …» (the unit is in the sentence); the others carry it.
  const own = moneyText(BigInt(product.minPriceRial), shop.currency, shop.locale);
  const price = shop.locale === 'fa' ? own.replace(/\s*تومان$/, '') : own;
  const description =
    product.description?.slice(0, 160) ??
    tlFor(shop.locale)('storefront.metaDescription', {
      title: product.title,
      price,
      shop: shop.name,
    });
  const image = product.images[0];
  return {
    title: `${product.title} | ${shop.name}`,
    description,
    alternates: { canonical: url },
    openGraph: {
      type: 'website',
      url,
      title: product.title,
      description,
      siteName: shop.name,
      locale: LOCALE_INFO[shop.locale].tag.replace('-', '_'),
      ...(image
        ? {
            images: [
              {
                url: image.w1200,
                width: 1200,
                height: Math.round((image.height * 1200) / image.width),
              },
            ],
          }
        : {}),
    },
  };
}

export default async function ProductPage({ params }: Props) {
  const data = await load(params);
  if (!data) notFound();
  const { shop, product } = data;
  if (!product) return <Suspended shop={shop} />;
  const url = siteUrl(productPath(shop.slug, product.id));
  const ld = productJsonLd({ product, shopName: shop.name, url, currency: shop.currency });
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
        <ShopHeader shop={shop} compact />
        {product.imageExperiment ? null : (
          // With the photo-order test on, ProductBuy records the view with the shopper's group.
          <TrackView
            name="storefront.product_view"
            shopSlug={shop.slug}
            props={{ productId: product.id }}
          />
        )}
        <main className="flex flex-col gap-6 px-4 md:gap-8">
          <div className="flex flex-col gap-3">
            <Link href={`/s/${shop.slug}`} className="text-sm text-gray-700 underline">
              {tl('storefront.backToShop')}
            </Link>
            <CurrencySwitch />
            <ProductBuy
              sizeGuide={
                <TrackInView
                  name="storefront.size_table_opened"
                  shopSlug={shop.slug}
                  props={{ productId: product.id }}
                >
                  <SizeTable product={product} locale={shop.locale} />
                </TrackInView>
              }
              slug={shop.slug}
              product={product}
              channels={shop.channels}
              url={url}
              checkout={shop.checkout}
              privacyUrl={shop.whiteLabel?.privacyUrl ?? null}
            />
          </div>
          <div className="flex flex-col gap-6">
            <ProductFacts product={product} locale={shop.locale} />
            <ReportLink shopSlug={shop.slug} productId={product.id} />
          </div>
        </main>
        <script
          type="application/ld+json"
          // JSON-LD (task 3); jsonLdScript escapes "<" so the text cannot close the tag.
          dangerouslySetInnerHTML={{ __html: jsonLdScript(ld) }}
        />
      </div>
    </MarketProvider>
  );
}
