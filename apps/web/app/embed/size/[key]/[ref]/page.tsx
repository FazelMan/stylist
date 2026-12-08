import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { SizeEmbed } from '../../../../../components/storefront/SizeEmbed';
import { getProduct, getWidgetV2Target } from '../../../../../lib/storefront';

export const metadata: Metadata = {
  title: t('integrations.embed.sizeTitle'),
  robots: { index: false },
};

interface Props {
  params: Promise<{ key: string; ref: string }>;
}

/** Widget v2 size chart (M2.7, ADR 0026); framed only by the shop's registered sites. */
export default async function SizeEmbedPage({ params }: Props) {
  const { key, ref } = await params;
  const target = await getWidgetV2Target(decodeURIComponent(key), decodeURIComponent(ref));
  const product = target ? await getProduct(target.shopSlug, target.productId) : null;
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-3 bg-white p-4">
      {target && product ? (
        <SizeEmbed slug={target.shopSlug} product={product} origins={target.origins} />
      ) : (
        <p role="status" className="text-sm" data-testid="embed-missing">
          {t('integrations.embed.notFound')}
        </p>
      )}
    </main>
  );
}
