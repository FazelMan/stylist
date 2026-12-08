'use client';
import {
  type ProductView,
  SOCIAL_PLATFORMS,
  type ShopView,
  type SocialKit as Kit,
  type SocialPlatform,
  socialKitEndpoint,
  socialText,
  sortSizes,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Skeleton, cn, toFaDigits, useToast } from '@stylist/ui';
import { shopMoney } from '../../lib/market';
import { useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';
import { SocialTemplateEditor } from './SocialTemplateEditor';

/**
 * Social kit (M1.4 task 5): the worker's 1:1 and 9:16 crops of each image (Decision Q74) and
 * ready-to-post text per messenger (Decision Q75).
 */
export function SocialKit({
  product,
  shopId,
  shopSlug,
  shop,
}: {
  product: ProductView;
  shopId: string;
  shopSlug: string;
  /** M2.5: name and brand colour on the social templates. */
  shop: Pick<ShopView, 'name' | 'brandColor' | 'market'>;
}) {
  const toast = useToast();
  const [kit, setKit] = useState<Kit | null>(null);
  const [platform, setPlatform] = useState<SocialPlatform>('INSTAGRAM');

  useEffect(() => {
    let cancelled = false;
    authedCall(socialKitEndpoint, undefined, { params: { shopId, productId: product.id } })
      .then((k) => {
        if (!cancelled) setKit(k);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [shopId, product.id, toast]);

  const available = product.variants.filter((v) => v.isAvailable);
  const prices = available.map((v) => BigInt(v.priceRial));
  const min = prices.reduce<bigint | null>((a, b) => (a === null || b < a ? b : a), null);
  const url = `${window.location.origin}/s/${shopSlug}/p/${product.id}`;
  const text =
    min === null
      ? ''
      : socialText(platform, {
          title: product.title,
          priceText: shopMoney(min, shop.market),
          priceVaries: prices.some((p) => p !== min),
          sizes: sortSizes([...new Set(available.map((v) => v.size))]).map((s) => toFaDigits(s)),
          url,
        });

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      toast.show(t('social.copied'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  return (
    <section
      className="flex flex-col gap-4 rounded-xl bg-white p-4 shadow-sm"
      data-testid="social-kit"
    >
      <p className="text-sm text-gray-600">{t('social.intro')}</p>
      {product.status !== 'ACTIVE' ? (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t('social.draftNote')}</p>
      ) : null}
      {kit === null ? (
        <Skeleton className="h-40" />
      ) : kit.images.length === 0 ? (
        <p className="text-sm text-gray-600">{t('social.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {kit.images.map((img, i) => (
            <li key={img.mediaId} className="flex gap-3" data-testid="social-image">
              {(['square', 'story'] as const).map((kind) => (
                <figure key={kind} className="flex flex-col items-center gap-1">
                  {/* eslint-disable-next-line @next/next/no-img-element -- signed shop-private URL */}
                  <img
                    src={img[kind]}
                    alt={`${t(`social.${kind}`)} ${toFaDigits(i + 1)}`}
                    className={cn(
                      'rounded-lg border border-gray-200 object-cover',
                      kind === 'square' ? 'size-28' : 'h-28 w-16',
                    )}
                  />
                  <figcaption className="flex flex-col items-center text-xs">
                    <span>{t(`social.${kind}`)}</span>
                    <a
                      href={img[kind]}
                      download={`${product.id}-${String(i + 1)}-${kind}.jpg`}
                      className="text-brand-700 underline"
                    >
                      {t('social.download')}
                    </a>
                  </figcaption>
                </figure>
              ))}
            </li>
          ))}
        </ul>
      )}
      <SocialTemplateEditor product={product} shop={shop} />
      <div className="flex flex-col gap-2">
        <div role="tablist" aria-label={t('social.text')} className="flex flex-wrap gap-2">
          {SOCIAL_PLATFORMS.map((p) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={p === platform}
              onClick={() => {
                setPlatform(p);
              }}
              className={cn(
                'rounded-full border px-3 py-1.5 text-sm',
                p === platform ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300',
              )}
            >
              {t(`social.platforms.${p}`)}
            </button>
          ))}
        </div>
        <label className="flex flex-col gap-1 text-sm font-medium">
          {t('social.text')}
          <textarea
            readOnly
            value={text}
            rows={5}
            className="rounded-lg border border-gray-300 p-3 text-sm font-normal"
            data-testid="social-text"
          />
        </label>
        <Button variant="secondary" disabled={!text} onClick={() => void copyText()}>
          {t('social.copy')}
        </Button>
      </div>
    </section>
  );
}
