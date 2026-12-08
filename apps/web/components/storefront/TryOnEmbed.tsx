'use client';
import type { PublicProduct } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button } from '@stylist/ui';
import { TryOn } from './TryOn';

/** The widget page: title, close (tells the seller's page to remove the iframe) and the sheet. */
export function TryOnEmbed({
  slug,
  product,
  siteOrigin,
}: {
  slug: string;
  product: PublicProduct;
  /** The framing site; widget v2 may run on several registered origins of one shop. */
  siteOrigin: string | readonly string[];
}) {
  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold">
          {t('tryon.title')} — {product.title}
        </h1>
        <Button
          variant="ghost"
          onClick={() => {
            // Only the registered origins receive it; any other parent gets nothing.
            for (const o of typeof siteOrigin === 'string' ? [siteOrigin] : siteOrigin) {
              window.parent.postMessage('faic-tryon-close', o);
            }
          }}
        >
          {t('tryon.close')}
        </Button>
      </div>
      <TryOn
        slug={slug}
        product={product}
        color={product.colors[0] ?? null}
        orderButtons={null}
        embedded
      />
    </>
  );
}
