import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { TryOnEmbed } from '../../../../../components/storefront/TryOnEmbed';
import { getProduct, getWidgetV2Target } from '../../../../../lib/storefront';

export const metadata: Metadata = { title: t('tryon.title'), robots: { index: false } };

interface Props {
  params: Promise<{ key: string; ref: string }>;
}

/**
 * Widget v2 try-on sheet (M2.7, ADR 0026) for any seller site. Only the shop's registered sites
 * may frame it (`frame-ancestors`, set in proxy.ts); forbidden categories never get here with a
 * try-on (the target says tryOn=false and the try-on API refuses them anyway).
 */
export default async function TryOnEmbedV2Page({ params }: Props) {
  const { key, ref } = await params;
  const target = await getWidgetV2Target(decodeURIComponent(key), decodeURIComponent(ref));
  const product =
    target?.tryOn === true ? await getProduct(target.shopSlug, target.productId) : null;
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-3 bg-white p-4">
      {target && product ? (
        <TryOnEmbed slug={target.shopSlug} product={product} siteOrigin={target.origins} />
      ) : (
        <p role="status" className="text-sm" data-testid="embed-missing">
          {t('integrations.embed.notFound')}
        </p>
      )}
    </main>
  );
}
