'use client';
import {
  closetEndpoints,
  templatesFor,
  slotForCategory,
  type ImageArm,
  type PublicChannel,
  type PublicProduct,
  type SizeConfidence,
  buildOrderText,
  channelLink,
  adviceArmOf,
  imageArmOf,
  storefrontEndpoints,
  supportsPrefilledText,
} from '@stylist/contracts';
import Link from 'next/link';
import { productImageAlt, t } from '@stylist/i18n';
import { Button, Modal, cn, useToast } from '@stylist/ui';
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useSignedIn } from '../../lib/buyer';
import { authedCall } from '../../lib/api';
import { toFaDigits } from '@stylist/ui';
import { deviceId, sessionId, track } from '../../lib/analytics';
import { searchRef } from '../../lib/search-ref';
import { addToCart } from '../../lib/cart';
import { digitsFor, moneyText } from '../../lib/market';
import { Price, useMarket, useTl } from './MarketContext';
import { Outfits } from './Outfits';
import { SizeAdvisor } from './SizeAdvisor';
import { TryOn } from './TryOn';
import { WishButton } from './WishButton';

/** The A/B group never changes while the page is open: nothing to subscribe to. */
const noSubscribe = () => () => undefined;

/** Records the click (task 2). keepalive: the request survives the page opening the messenger. */
function recordIntent(body: {
  shopSlug: string;
  productId: string;
  variantId: string | null;
  channel: PublicChannel['type'];
  afterTryOn: boolean;
  imageArm: ImageArm | null;
  fitToken: string | null;
  sizeAdvice: { size: string; confidence: SizeConfidence } | null;
}): void {
  // M2.9: the public search this tab came from, if any (checked on the server).
  const payload = storefrontEndpoints.orderIntent.request.parse({
    ...body,
    searchLogId: searchRef(),
  });
  void fetch(storefrontEndpoints.orderIntent.path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => undefined);
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Gallery (changes with the chosen color), color and size choice, price and the order buttons for
 * every active channel (tasks 1 and 2). WhatsApp opens with the order text; the other messengers
 * get the text copied and a sheet that opens the chat (T3).
 */
export function ProductBuy({
  slug,
  product,
  channels,
  url,
  checkout = { enabled: false, onlinePayment: false },
  sizeGuide,
  privacyUrl = null,
}: {
  slug: string;
  sizeGuide?: React.ReactNode;
  product: PublicProduct;
  channels: PublicChannel[];
  url: string;
  /** M2.6: the shop takes orders on the site (cart). */
  checkout?: { enabled: boolean; onlinePayment: boolean };
  /** M3.5 (ADR 0033): a White Label shop's own privacy page, shown with the try-on consent. */
  privacyUrl?: string | null;
}) {
  const toast = useToast();
  const tl = useTl();
  const { locale, currency, market } = useMarket();
  const digits = digitsFor(locale);
  // M3.7: buyer accounts, size advice and outfits are Iranian only until translated and reviewed.
  const iran = market === 'IR';
  const firstColor =
    product.variants.find((v) => v.available)?.colorName ?? product.colors[0] ?? null;
  const [color, setColor] = useState<string | null>(firstColor);
  const [size, setSize] = useState<string | null>(
    product.sizes.length === 1 ? (product.sizes[0] ?? null) : null,
  );
  const [shown, setShown] = useState(0);
  // M2.3: the advisor's last suggestion (size and confidence only), recorded with the order.
  const [advice, setAdvice] = useState<{ size: string; confidence: SizeConfidence } | null>(null);
  const [sheet, setSheet] = useState<{
    channel: PublicChannel;
    copied: boolean;
    text: string;
  } | null>(null);

  // M2.8 (ADR 0027): the photo-order group of this shopper, only in the browser (no cookie).
  const arm = useSyncExternalStore(
    noSubscribe,
    () => (product.imageExperiment ? imageArmOf(sessionId(), product.id) : null),
    () => null,
  );
  // M3.3 (ADR 0031): the size-advice test group; the HIDDEN group sees no size advisor.
  const adviceHidden = useSyncExternalStore(
    noSubscribe,
    () => product.adviceExperiment && adviceArmOf(deviceId(), slug) === 'HIDDEN',
    () => false,
  );
  useEffect(() => {
    // With the test on, the product view is recorded here, with its group.
    if (arm) track('storefront.product_view', slug, { productId: product.id, arm });
  }, [arm, slug, product.id]);
  const images = useMemo(() => {
    const own = product.images.filter((i) => i.colorName === color);
    const shared = product.images.filter((i) => i.colorName === null);
    const list = [...own, ...shared];
    const chosen = list.length > 0 ? list : product.images;
    if (!arm) return chosen;
    const aiFirst = arm === 'AI_FIRST';
    return [...chosen].sort(
      (a, b) => Number(b.aiGenerated === aiFirst) - Number(a.aiGenerated === aiFirst),
    );
  }, [product.images, color, arm]);
  const main = images[Math.min(shown, images.length - 1)];

  const variant = product.variants.find((v) => v.colorName === color && v.size === size) ?? null;
  const sizeAvailable = (s: string) =>
    product.variants.some((v) => v.colorName === color && v.size === s && v.available);
  const price = variant ? (
    <Price amount={BigInt(variant.priceRial)} />
  ) : product.minPriceRial === product.maxPriceRial ? (
    <Price amount={BigInt(product.minPriceRial)} />
  ) : (
    tl('storefront.priceFrom', {
      price: moneyText(BigInt(product.minPriceRial), currency, locale),
    })
  );
  const labels = {
    greeting: tl('storefront.orderGreeting'),
    color: tl('storefront.orderColor'),
    size: tl('storefront.orderSize'),
  };
  const orderText = buildOrderText({ title: product.title, color, size, productUrl: url, labels });
  const label = (c: PublicChannel) =>
    c.type === 'PHONE'
      ? tl('storefront.orderPhone')
      : tl('storefront.order', { messenger: tl(`channels.types.${c.type}`) });
  /**
   * M1.9 task 8: every order gets a random link token, made at the click, so the seller can ask
   * «سایز مناسب بود؟» after delivery. Returns the order text with that link.
   */
  const intent = (c: PublicChannel, afterTryOn: boolean): string => {
    const fitToken = crypto.randomUUID();
    recordIntent({
      shopSlug: slug,
      productId: product.id,
      variantId: variant?.id ?? null,
      channel: c.type,
      afterTryOn,
      imageArm: arm,
      fitToken,
      sizeAdvice: advice,
    });
    // The «سایز مناسب بود؟» page is Persian: Iranian shops only for now.
    const fitUrl = iran ? `${new URL(url).origin}/s/${slug}/fit/${fitToken}` : null;
    return buildOrderText({ title: product.title, color, size, productUrl: url, fitUrl, labels });
  };

  async function order(c: PublicChannel, afterTryOn: boolean) {
    const text = intent(c, afterTryOn);
    setSheet({ channel: c, copied: await copy(text), text });
  }

  const orderButtons = (afterTryOn: boolean): ReactNode =>
    channels.map((c) =>
      supportsPrefilledText(c.type) || c.type === 'PHONE' ? (
        <a
          key={`${c.type}:${c.value}`}
          href={channelLink(c.type, c.value, orderText)}
          rel="noopener"
          target={c.type === 'PHONE' ? undefined : '_blank'}
          onClick={(e) => {
            // The link opens with the order text that carries this order's fit link.
            e.preventDefault();
            const link = channelLink(c.type, c.value, intent(c, afterTryOn));
            if (c.type === 'PHONE') window.location.href = link;
            else window.open(link, '_blank', 'noopener');
          }}
          className="inline-flex h-12 items-center justify-center rounded-lg bg-gray-900 px-4 text-sm font-medium text-white hover:bg-gray-800"
          data-testid={afterTryOn ? `tryon-order-${c.type}` : `order-${c.type}`}
        >
          {label(c)}
        </a>
      ) : (
        <Button
          key={`${c.type}:${c.value}`}
          variant="secondary"
          className="h-12"
          onClick={() => void order(c, afterTryOn)}
          data-testid={afterTryOn ? `tryon-order-${c.type}` : `order-${c.type}`}
        >
          {label(c)}
        </Button>
      ),
    );

  /** M2.6: the chosen variant into this shop's cart (the server re-reads price and stock). */
  function toCart() {
    if (!variant?.available) {
      toast.show(tl('orders.chooseSizeFirst'), 'error');
      return;
    }
    const image = images.find((i) => i.colorName === variant.colorName) ?? images[0];
    const ok = addToCart(slug, {
      productId: product.id,
      variantId: variant.id,
      quantity: 1,
      title: product.title,
      colorName: variant.colorName,
      size: variant.size,
      priceRial: variant.priceRial,
      image: image?.w400 ?? null,
    });
    toast.show(ok ? tl('orders.added') : tl('orders.unavailableLines'), ok ? 'success' : 'error');
  }

  async function share() {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: product.title, url });
        return;
      } catch {
        // cancelled or unavailable: fall back to copying
      }
    }
    if (await copy(url)) toast.show(tl('storefront.linkCopied'), 'success');
  }

  return (
    <div className="product-spread flex flex-col gap-5">
      <section aria-label={tl('storefront.gallery')} className="flex flex-col gap-2">
        <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-gray-100">
          {main ? (
            // eslint-disable-next-line @next/next/no-img-element -- WebP srcset from public-media
            <img
              key={main.id}
              src={main.w1200}
              srcSet={`${main.w400} 400w, ${main.w1200} 1200w`}
              sizes="(min-width: 768px) 50vw, 100vw"
              alt={productImageAlt({
                title: product.title,
                categoryName: product.categoryName,
                colorName: main.colorName,
                attributes: product.attributes,
                n: shown + 1,
              })}
              width={main.width}
              height={main.height}
              fetchPriority="high"
              className="size-full object-cover"
              data-testid="gallery-main"
            />
          ) : null}
          {main && product.showAiBadge && main.aiGenerated ? (
            <span
              className="absolute bottom-2 start-2 rounded-full bg-black/70 px-2.5 py-1 text-xs text-white"
              data-testid="ai-badge"
            >
              {tl('storefront.aiBadge')}
            </span>
          ) : null}
        </div>
        {images.length > 1 ? (
          <ul className="flex gap-2 overflow-x-auto" data-testid="gallery-thumbs">
            {images.map((img, i) => (
              <li key={img.id}>
                <button
                  type="button"
                  onClick={() => {
                    setShown(i);
                  }}
                  aria-label={tl('storefront.imageAlt', {
                    title: product.title,
                    n: digits(i + 1),
                  })}
                  aria-current={i === shown ? 'true' : undefined}
                  className={cn(
                    'block size-16 overflow-hidden rounded-lg border-2',
                    i === shown ? 'border-gray-900' : 'border-transparent',
                  )}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- thumbnail from public-media */}
                  <img
                    src={img.w400}
                    alt=""
                    width={64}
                    height={64}
                    loading="lazy"
                    className="size-full object-cover"
                  />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1
            className="text-2xl font-extrabold leading-relaxed wrap-anywhere"
            data-testid="product-title"
          >
            {product.title}
          </h1>
          <p className="text-lg font-bold" data-testid="product-price">
            {price}
          </p>
        </div>

        {product.colors.length > 0 ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{tl('storefront.chooseColor')}</legend>
            <div className="flex flex-wrap gap-2">
              {product.colors.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-pressed={c === color}
                  onClick={() => {
                    setColor(c);
                    setShown(0);
                  }}
                  className={cn(
                    'min-h-11 rounded-lg border px-3 text-sm',
                    c === color
                      ? 'border-gray-900 bg-gray-900 text-white'
                      : 'border-gray-300 bg-white',
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
            {color && main?.colorName && main.colorName !== color && (
              <p
                role="status"
                className="rounded-xl bg-stone-100 px-3 py-2 text-sm leading-6 text-stone-700"
              >
                {tl('storefront.colorPhotoNotice', { selected: color, shown: main.colorName })}
              </p>
            )}
          </fieldset>
        ) : null}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium">{tl('storefront.chooseSize')}</legend>
          <div className="flex flex-wrap gap-2">
            {product.sizes.map((s) => {
              const ok = sizeAvailable(s);
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={s === size}
                  disabled={!ok}
                  onClick={() => {
                    setSize(s);
                  }}
                  aria-label={ok ? digits(s) : `${digits(s)} (${tl('storefront.unavailable')})`}
                  className={cn(
                    'min-h-11 min-w-11 rounded-lg border px-3 text-sm',
                    s === size
                      ? 'border-gray-900 bg-gray-900 text-white'
                      : 'border-gray-300 bg-white',
                    !ok && 'cursor-not-allowed text-gray-500 line-through',
                  )}
                >
                  {digits(s)}
                </button>
              );
            })}
          </div>
          {adviceHidden || !iran ? null : (
            <SizeAdvisor
              shopSlug={slug}
              product={product}
              isAvailable={sizeAvailable}
              onChoose={setSize}
              onAdvice={setAdvice}
            />
          )}
        </fieldset>

        {sizeGuide}
        <section aria-label={tl('storefront.orderTitle')} className="flex flex-col gap-2">
          {checkout.enabled ? (
            <Button className="h-12" onClick={toCart} data-testid="add-to-cart">
              {tl('orders.addToCart')}
            </Button>
          ) : null}
          {iran ? <WishButton shopSlug={slug} productId={product.id} /> : null}
          {channels.length === 0 ? (
            <p className="text-sm text-gray-600">{tl('storefront.noChannels')}</p>
          ) : (
            orderButtons(false)
          )}
          {iran &&
            slotForCategory(product.categoryId) &&
            !product.categoryId.startsWith('kids.') && (
              <>
                <ClosetCount product={product} />
                <Button variant="secondary" asChild>
                  <Link
                    href={
                      '/stylist?' +
                      new URLSearchParams({
                        shop: slug,
                        piece: product.id,
                        ...(color ? { color } : {}),
                      }).toString()
                    }
                  >
                    {t('fitting.complete')}
                  </Link>
                </Button>
              </>
            )}
          <TryOn
            slug={slug}
            product={product}
            color={color}
            orderButtons={orderButtons(true)}
            adviceHidden={adviceHidden}
            privacyUrl={privacyUrl}
          />
          <Button variant="ghost" onClick={() => void share()} data-testid="share">
            {tl('storefront.share')}
          </Button>
        </section>
      </div>
      {iran ? <Outfits shopSlug={slug} productId={product.id} color={color} /> : null}

      <Modal
        open={sheet !== null}
        title={sheet?.copied ? tl('storefront.copiedTitle') : tl('storefront.orderTitle')}
        closeLabel={tl('storefront.close')}
        onClose={() => {
          setSheet(null);
        }}
      >
        {sheet ? (
          <div className="flex flex-col gap-3" data-testid="order-sheet">
            <p>
              {sheet.copied
                ? tl('storefront.copiedBody', {
                    messenger: tl(`channels.types.${sheet.channel.type}`),
                  })
                : tl('storefront.copyFailed')}
            </p>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{tl('storefront.orderText')}</span>
              <textarea
                readOnly
                value={sheet.text}
                rows={3}
                className="rounded-lg border border-gray-300 p-2 text-sm"
                data-testid="order-text"
              />
            </label>
            <a
              href={sheet.channel.link}
              target="_blank"
              rel="noopener"
              className="inline-flex h-12 items-center justify-center rounded-lg bg-gray-900 px-4 text-sm font-medium text-white"
            >
              {tl('storefront.openMessenger', {
                messenger: tl(`channels.types.${sheet.channel.type}`),
              })}
            </a>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

/** Count possible category combinations only. Never invent matching sizes or wardrobe items. */
function ClosetCount({ product }: { product: PublicProduct }) {
  const signed = useSignedIn();
  const [count, setCount] = useState(0);
  useEffect(() => {
    let live = true;
    if (signed)
      void authedCall(closetEndpoints.list)
        .then(({ items }) => {
          const rest = items.filter((i) => i.productId !== product.id);
          const n = templatesFor(product.categoryId).reduce(
            (sum, template) =>
              sum +
              template.reduce(
                (ways, slot) =>
                  ways *
                  rest.filter((item) =>
                    slot.some((c) => item.categoryId === c || item.categoryId.startsWith(c + '.')),
                  ).length,
                1,
              ),
            0,
          );
          if (live) setCount(n);
        })
        .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [signed, product.id, product.categoryId]);
  return signed && count > 0 ? (
    <p className="text-sm text-brand-700">{t('fitting.closetCount', { n: toFaDigits(count) })}</p>
  ) : null;
}
