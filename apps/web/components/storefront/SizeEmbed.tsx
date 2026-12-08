'use client';
import type { PublicProduct } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, toFaDigits } from '@stylist/ui';
import { useState } from 'react';
import { SizeTable } from './ProductDetails';
import { SizeAdvisor } from './SizeAdvisor';

/**
 * Widget v2 size chart: the product's real garment measurements and the on-device size advisor
 * (ADR 0022: body measurements never leave the shopper's device), and a close button.
 */
export function SizeEmbed({
  slug,
  product,
  origins,
}: {
  slug: string;
  product: PublicProduct;
  origins: readonly string[];
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  return (
    <>
      <div className="flex items-center justify-between">
        <h1 className="text-base font-bold">
          {t('integrations.embed.sizeTitle')} — {product.title}
        </h1>
        <Button
          variant="ghost"
          onClick={() => {
            for (const o of origins) window.parent.postMessage('stylist-close', o);
          }}
        >
          {t('integrations.embed.close')}
        </Button>
      </div>
      <SizeTable product={product} />
      <SizeAdvisor
        shopSlug={slug}
        product={product}
        isAvailable={(size) => product.variants.some((v) => v.size === size && v.available)}
        onChoose={setChosen}
        onAdvice={() => undefined}
      />
      {chosen ? (
        <p role="status" className="text-sm font-medium" data-testid="size-embed-chosen">
          {t('storefront.size')}: {toFaDigits(chosen)}
        </p>
      ) : null}
    </>
  );
}
