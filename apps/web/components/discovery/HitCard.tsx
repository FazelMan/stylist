'use client';
import type { SearchHit } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { formatToman, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { rememberSearch } from '../../lib/search-ref';

/** Where a result leads: the cluster page when several shops sell it, else the shop's product. */
export function hitHref(hit: SearchHit): string {
  return hit.clusterId && hit.offerCount > 1
    ? `/p/${encodeURIComponent(hit.clusterId)}`
    : `/s/${encodeURIComponent(hit.shopSlug)}/p/${encodeURIComponent(hit.productId)}`;
}

/** Anonymous click report of a logged search (M2.1 task 9): log id, product and position only. */
function reportClick(logId: string, productId: string, position: number): void {
  try {
    void fetch('/v1/public/search/click', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ logId, productId, position }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // never block the navigation
  }
}

/** ADR 0050/0057: when a radar price was read, in whole hours (never shown as current). */
function priceAge(priceAt: string | null): string | null {
  if (!priceAt) return null;
  const hours = Math.floor((Date.now() - Date.parse(priceAt)) / 3_600_000);
  return hours < 1
    ? t('discovery.externalPriceRecent')
    : t('discovery.externalPriceAt', { hours: toFaDigits(hours) });
}

/** ADR 0057: the page of a radar item on our site; a logged search goes along for the count. */
export function externalHref(hit: SearchHit, logId: string | null, position: number): string {
  const path = `/r/${encodeURIComponent(hit.productId)}`;
  return logId && position <= 100
    ? `${path}?l=${encodeURIComponent(logId)}&p=${String(position)}`
    : path;
}

/** The color asked for exists, though the photo shows another one. */
function AlsoInColor({ hit }: { hit: SearchHit }) {
  if (hit.alsoInColor === null) return null;
  return (
    <span className="text-xs text-gray-700" data-testid="search-hit-color">
      {t('discovery.alsoInColor', { color: hit.alsoInColor })}
    </span>
  );
}

/**
 * ADR 0057: an item of a brand that is not on the platform (market radar). The same card as a
 * shop's product; it opens the item's page here, which sends the shopper to the brand's site to
 * buy. Instead of the verified badge it says so, and when the price was read.
 */
function ExternalCard({
  hit,
  eager,
  position,
  logId,
}: {
  hit: SearchHit;
  eager: boolean;
  position: number;
  logId: string | null;
}) {
  const price = formatToman(BigInt(hit.minPriceRial));
  const img = hit.image;
  return (
    <li>
      <Link
        href={externalHref(hit, logId, position)}
        className="flex flex-col gap-2 rounded-xl bg-white p-2 shadow-sm"
        data-testid="search-hit-external"
      >
        {/* The photo is our own 400 px copy (ADR 0051), never loaded from the shop's site (rule 9). */}
        <span className="relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg bg-gray-100 text-center">
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element -- our public-media WebP
            <img
              src={img.w400}
              alt={hit.title}
              width={img.width}
              height={img.height}
              loading={eager ? 'eager' : 'lazy'}
              decoding="async"
              className="size-full object-cover"
            />
          ) : (
            <span className="p-3 text-sm font-medium text-gray-500" dir="auto">
              {hit.shopName}
            </span>
          )}
        </span>
        <span className="line-clamp-2 text-sm font-medium" dir="auto">
          {hit.title}
        </span>
        <AlsoInColor hit={hit} />
        <span className="flex min-w-0 items-center gap-1 text-xs text-gray-500">
          <span className="truncate" dir="auto">
            {hit.shopName}
          </span>
          <span
            className="inline-flex shrink-0 items-center rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600"
            title={t('discovery.externalBadgeHint')}
            data-testid="search-hit-external-badge"
          >
            {t('discovery.externalBadge')}
          </span>
        </span>
        <span className="text-sm font-bold text-gray-900" data-testid="search-hit-price">
          {price}
        </span>
        <span className="text-[11px] leading-4 text-gray-500" suppressHydrationWarning>
          {priceAge(hit.priceAt)}
        </span>
      </Link>
    </li>
  );
}

export function HitCard({
  hit,
  position,
  logId,
  eager = false,
}: {
  hit: SearchHit;
  position: number;
  logId: string | null;
  eager?: boolean;
}) {
  if (hit.kind === 'EXTERNAL') {
    return <ExternalCard hit={hit} eager={eager} position={position} logId={logId} />;
  }
  const price = formatToman(BigInt(hit.minPriceRial));
  const img = hit.image;
  return (
    <li>
      <Link
        href={hitHref(hit)}
        onClick={() => {
          if (logId) {
            reportClick(logId, hit.productId, position);
            rememberSearch(logId);
          }
        }}
        className="flex flex-col gap-2 rounded-xl bg-white p-2 shadow-sm"
        data-testid="search-hit"
      >
        <span className="relative block aspect-[3/4] overflow-hidden rounded-lg bg-gray-100">
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element -- WebP srcset from public-media
            <img
              src={img.w400}
              srcSet={`${img.w400} 400w, ${img.w1200} 1200w`}
              sizes="(min-width: 768px) 25vw, 50vw"
              alt={hit.title}
              width={img.width}
              height={img.height}
              loading={eager ? 'eager' : 'lazy'}
              decoding="async"
              className="size-full object-cover"
            />
          ) : null}
          {hit.offerCount > 1 ? (
            <span
              className="absolute end-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-xs font-medium text-gray-800"
              data-testid="search-hit-offers"
            >
              {t('discovery.offers', { count: toFaDigits(hit.offerCount) })}
            </span>
          ) : null}
        </span>
        <span className="line-clamp-2 text-sm font-medium" dir="auto">
          {hit.title}
        </span>
        <AlsoInColor hit={hit} />
        <span className="flex min-w-0 items-center gap-1 text-xs text-gray-500">
          <span className="truncate" dir="auto">
            {hit.shopName}
          </span>
          {hit.verified ? (
            <span
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700"
              title={t('discovery.verifiedHint')}
              data-testid="search-hit-verified"
            >
              <span aria-hidden="true">✓</span>
              {t('discovery.verified')}
            </span>
          ) : null}
        </span>
        <span className="text-sm font-bold text-gray-900" data-testid="search-hit-price">
          {hit.priceVaries || hit.offerCount > 1 ? t('discovery.from', { price }) : price}
        </span>
      </Link>
      {/* Discovery pages only (ADR 0021 decision 7): never on a seller's storefront. */}
      <Link
        href={`/similar/${encodeURIComponent(hit.productId)}`}
        className="mt-1 block px-2 text-xs text-brand-700 hover:underline"
        data-testid="search-hit-similar"
      >
        {t('discovery.similarLink')}
      </Link>
    </li>
  );
}
