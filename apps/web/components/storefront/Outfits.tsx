'use client';
import { OUTFIT_FEEDBACK_REASONS, type PublicOutfit, outfitEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, cn, formatToman, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { track } from '../../lib/analytics';

type Reason = (typeof OUTFIT_FEEDBACK_REASONS)[number];

function Feedback({
  shopSlug,
  productId,
  outfit,
}: {
  shopSlug: string;
  productId: string;
  outfit: PublicOutfit;
}) {
  const [state, setState] = useState<'ask' | 'why' | 'done'>('ask');
  const [reasons, setReasons] = useState<Reason[]>([]);
  const send = (helpful: boolean, chosen: Reason[] = []) => {
    setState('done');
    void api
      .call(outfitEndpoints.feedback, {
        shopSlug,
        productId,
        itemIds: outfit.items.map((i) => i.productId),
        helpful,
        reasons: chosen,
      })
      .catch(() => undefined);
  };
  if (state === 'done') {
    return (
      <p role="status" className="text-xs text-gray-600">
        {t('outfits.thanks')}
      </p>
    );
  }
  if (state === 'why') {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs">{t('outfits.why')}</p>
        <div className="flex flex-wrap gap-2">
          {OUTFIT_FEEDBACK_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={reasons.includes(r)}
              onClick={() => {
                setReasons((rs) => (rs.includes(r) ? rs.filter((x) => x !== r) : [...rs, r]));
              }}
              className={cn(
                'min-h-11 rounded-full border px-3 text-xs',
                reasons.includes(r) ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300',
              )}
            >
              {t(`outfits.reasons.${r}`)}
            </button>
          ))}
        </div>
        <Button
          variant="secondary"
          className="self-start"
          onClick={() => {
            send(false, reasons);
          }}
          data-testid="outfit-feedback-send"
        >
          {t('outfits.send')}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 text-xs">
      <span>{t('outfits.helpful')}</span>
      <Button
        variant="ghost"
        onClick={() => {
          send(true);
        }}
        data-testid="outfit-yes"
      >
        {t('outfits.yes')}
      </Button>
      <Button
        variant="ghost"
        onClick={() => {
          setState('why');
        }}
        data-testid="outfit-no"
      >
        {t('outfits.no')}
      </Button>
    </div>
  );
}

/**
 * «با چی ست کنم؟» (phase-2 M2.4): 2–3 outfits from this shop's available products around the
 * product in the chosen color. Chosen by rules, explained from coded facts (no LLM).
 */
export function Outfits({
  shopSlug,
  productId,
  color,
}: {
  shopSlug: string;
  productId: string;
  color: string | null;
}) {
  const [data, setData] = useState<{ key: string; outfits: PublicOutfit[] } | null>(null);
  const key = `${productId}|${color ?? ''}`;

  useEffect(() => {
    let live = true;
    api
      .call(outfitEndpoints.list, undefined, {
        params: { slug: shopSlug, productId },
        query: color ? { color } : {},
      })
      .then((r) => {
        if (!live) return;
        setData({ key, outfits: r.outfits });
        if (r.outfits.length > 0) {
          track('storefront.outfits_shown', shopSlug, {
            productId,
            count: String(r.outfits.length),
          });
        }
      })
      .catch(() => {
        if (live) setData({ key, outfits: [] });
      });
    return () => {
      live = false;
    };
  }, [shopSlug, productId, color, key]);

  const outfits = data?.key === key ? data.outfits : null;
  if (outfits?.length === 0) return null;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="outfits-title" data-testid="outfits">
      <div>
        <h2 id="outfits-title" className="font-bold">
          {t('outfits.title')}
        </h2>
        <p className="text-xs text-gray-600">{t('outfits.hint')}</p>
      </div>
      {outfits === null ? (
        <p className="text-sm text-gray-600">{t('outfits.loading')}</p>
      ) : (
        <ol className="flex flex-col gap-4">
          {outfits.map((o, n) => (
            <li
              key={o.items.map((i) => i.productId).join()}
              className="flex flex-col gap-2 rounded-xl border border-gray-200 p-3"
              data-testid="outfit"
            >
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium">
                  {t('outfits.outfitN', { n: toFaDigits(n + 1) })}
                </span>
                <span data-testid="outfit-total">
                  {t('outfits.total', { price: formatToman(BigInt(o.totalRial)) })}
                </span>
              </div>
              <ul className="grid grid-cols-3 gap-2">
                {o.items.map((i, k) => (
                  <li
                    key={i.productId}
                    className="flex flex-col gap-1 text-xs"
                    data-testid="outfit-item"
                  >
                    <div className="aspect-[3/4] overflow-hidden rounded-lg bg-gray-100">
                      {i.image ? (
                        // eslint-disable-next-line @next/next/no-img-element -- WebP from public-media
                        <img
                          src={i.image.w400}
                          alt={i.title}
                          width={i.image.width}
                          height={i.image.height}
                          loading="lazy"
                          className="size-full object-cover"
                        />
                      ) : null}
                    </div>
                    {k === 0 ? (
                      <span className="font-medium">{t('outfits.thisItem')}</span>
                    ) : (
                      <Link
                        href={`/s/${shopSlug}/p/${i.productId}`}
                        className="font-medium underline"
                        onClick={() => {
                          track('storefront.outfit_item_clicked', shopSlug, {
                            productId: i.productId,
                          });
                        }}
                      >
                        {i.title}
                      </Link>
                    )}
                    <span className="text-gray-600">
                      {i.categoryName} · {i.color}
                    </span>
                    <span>{t('outfits.from', { price: formatToman(BigInt(i.minPriceRial)) })}</span>
                    <span className="text-gray-600">
                      {t('outfits.sizes', { sizes: i.sizes.map((s) => toFaDigits(s)).join('، ') })}
                    </span>
                  </li>
                ))}
              </ul>
              {o.facts.length > 0 ? (
                <p className="text-sm" data-testid="outfit-why">
                  {o.facts.map((f) => t(`outfits.facts.${f}`)).join('؛ ')}.
                </p>
              ) : null}
              <Feedback shopSlug={shopSlug} productId={productId} outfit={o} />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
