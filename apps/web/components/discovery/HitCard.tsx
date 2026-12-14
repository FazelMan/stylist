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

/** ADR 0050: when a radar price was read, in whole hours (shown as «about», never as certain). */
function priceAge(priceAt: string | null): string | null {
  if (!priceAt) return null;
  const hours = Math.floor((Date.now() - Date.parse(priceAt)) / 3_600_000);
  return hours < 1
    ? t('discovery.externalPriceRecent')
    : t('discovery.externalPriceAt', { hours: toFaDigits(hours) });
}

/**
 * ADR 0050: an item another shop sells on its own site (market radar). Same card, no buying here:
 * the whole card opens the shop's page through our counting link, in a new tab.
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
  // ADR 0052: the counting link also names the logged search and the position (no text in it).
  const href =
    hit.externalUrl && logId && position <= 100
      ? `${hit.externalUrl}?l=${encodeURIComponent(logId)}&p=${String(position)}`
      : (hit.externalUrl ?? '#');
  return (
    <li>
      <a
        href={href}
        target="_blank"
        rel="noopener nofollow"
        className="flex h-full flex-col gap-2 rounded-xl bg-white p-2 shadow-sm"
        data-testid="search-hit-external"
      >
        {/* The photo is our own 400 px copy (ADR 0051), never loaded from the shop's site (rule 9). */}
        <span className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg bg-gray-100 p-0 text-center">
          {hit.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- our public-media WebP
            <img
              src={hit.image.w400}
              alt={hit.title}
              width={hit.image.width}
              height={hit.image.height}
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
        <span className="truncate text-xs text-gray-500" dir="auto">
          {hit.shopName}
        </span>
        <span className="text-sm font-bold text-gray-900" data-testid="search-hit-price">
          {t('discovery.externalAbout', { price })}
        </span>
        <span className="text-[11px] leading-4 text-gray-500" suppressHydrationWarning>
          {priceAge(hit.priceAt)}
        </span>
        <span className="mt-auto rounded-lg border border-brand-200 px-2 py-1.5 text-center text-xs font-medium text-brand-700">
          {t('discovery.externalCta')} ↗
          <span className="sr-only">{t('discovery.externalNewTab')}</span>
        </span>
      </a>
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
