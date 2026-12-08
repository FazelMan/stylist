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
        <span className="truncate text-xs text-gray-500" dir="auto">
          {hit.shopName}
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
