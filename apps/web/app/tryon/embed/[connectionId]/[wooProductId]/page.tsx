import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { TryOnEmbed } from '../../../../../components/storefront/TryOnEmbed';
import { getProduct, getWidgetTarget } from '../../../../../lib/storefront';

export const metadata: Metadata = { title: t('tryon.title'), robots: { index: false } };

interface Props {
  params: Promise<{ connectionId: string; wooProductId: string }>;
}

/**
 * The try-on sheet inside the WooCommerce widget's iframe (M1.9, Q206). Only the seller's own
 * site may frame it (`frame-ancestors`, set in proxy.ts). Ordering stays in the WooCommerce cart.
 */
export default async function TryOnEmbedPage({ params }: Props) {
  const { connectionId, wooProductId } = await params;
  const target = await getWidgetTarget(connectionId, wooProductId).catch(() => null);
  const product = target ? await getProduct(target.shopSlug, target.productId) : null;
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-3 bg-white p-4">
      {target && product ? (
        <TryOnEmbed slug={target.shopSlug} product={product} siteOrigin={target.siteOrigin} />
      ) : (
        <p role="status" className="text-sm" data-testid="tryon-embed-missing">
          {t('errors.TRYON_UNAVAILABLE')}
        </p>
      )}
    </main>
  );
}
