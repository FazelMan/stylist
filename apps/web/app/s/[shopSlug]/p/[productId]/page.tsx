import { jsonLdScript, productJsonLd, rialToToman } from '@stylist/contracts';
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
  const price = rialToToman(product.minPriceRial).toLocaleString('fa-IR');
  const description =
    product.description?.slice(0, 160) ??
    t('storefront.metaDescription', { title: product.title, price, shop: shop.name });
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
      locale: 'fa_IR',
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
  const ld = productJsonLd({ product, shopName: shop.name, url });

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 pb-10">
      <ShopHeader shop={shop} compact />
      {product.imageExperiment ? null : (
        // With the photo-order test on, ProductBuy records the view with the shopper's group.
        <TrackView
          name="storefront.product_view"
          shopSlug={shop.slug}
          props={{ productId: product.id }}
        />
      )}
      <main className="flex flex-col gap-6 px-4 md:grid md:grid-cols-2 md:items-start md:gap-8">
        <div className="flex flex-col gap-2">
          <Link href={`/s/${shop.slug}`} className="text-sm text-gray-700 underline">
            {t('storefront.backToShop')}
          </Link>
          <ProductBuy
            slug={shop.slug}
            product={product}
            channels={shop.channels}
            url={url}
            checkout={shop.checkout}
            privacyUrl={shop.whiteLabel?.privacyUrl ?? null}
          />
        </div>
        <div className="flex flex-col gap-6">
          <TrackInView
            name="storefront.size_table_opened"
            shopSlug={shop.slug}
            props={{ productId: product.id }}
          >
            <SizeTable product={product} />
          </TrackInView>
          <ProductFacts product={product} />
          <ReportLink shopSlug={shop.slug} productId={product.id} />
        </div>
      </main>
      <script
        type="application/ld+json"
        // JSON-LD (task 3); jsonLdScript escapes "<" so the text cannot close the tag.
        dangerouslySetInnerHTML={{ __html: jsonLdScript(ld) }}
      />
    </div>
  );
}
