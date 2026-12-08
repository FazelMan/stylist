'use client';
import type { PublicProductCard } from '@stylist/contracts';
import { moneyText } from '../../lib/market';
import { useMarket, useTl } from './MarketContext';
import Link from 'next/link';

/** One product in the grid: image (WebP srcset), title, lowest price (Decision Q76). */
export function ProductCard({
  slug,
  product,
  eager = false,
}: {
  slug: string;
  product: PublicProductCard;
  eager?: boolean;
}) {
  const { locale, currency } = useMarket();
  const tl = useTl();
  const price = moneyText(BigInt(product.minPriceRial), currency, locale);
  const img = product.image;
  return (
    <li>
      <Link
        href={`/s/${slug}/p/${product.id}`}
        className="flex flex-col gap-2 rounded-xl bg-white p-2 shadow-sm"
        data-testid="storefront-product"
      >
        <span className="relative block aspect-[3/4] overflow-hidden rounded-lg bg-gray-100">
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element -- WebP srcset from public-media
            <img
              src={img.w400}
              srcSet={`${img.w400} 400w, ${img.w1200} 1200w`}
              sizes="(min-width: 768px) 25vw, 50vw"
              alt={product.title}
              width={img.width}
              height={img.height}
              loading={eager ? 'eager' : 'lazy'}
              fetchPriority={eager ? 'high' : 'auto'}
              decoding="async"
              className="size-full object-cover"
            />
          ) : null}
        </span>
        <span className="line-clamp-2 text-sm font-medium">{product.title}</span>
        <span className="text-sm font-bold text-gray-900" data-testid="storefront-price">
          {product.priceVaries ? tl('storefront.priceFrom', { price }) : price}
        </span>
      </Link>
    </li>
  );
}
