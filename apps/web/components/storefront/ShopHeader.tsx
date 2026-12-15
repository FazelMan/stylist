import type { PublicShop } from '@stylist/contracts';
import Link from 'next/link';
import { CartLink } from './CartLink';
import { ShopperWallet } from './ShopperWallet';
import { tlFor } from '../../lib/market';

/** Logo, name, bio and the shop's order channels (task 1). */
export function ShopHeader({ shop, compact = false }: { shop: PublicShop; compact?: boolean }) {
  const initial = shop.name.trim().charAt(0);
  const tl = tlFor(shop.locale);
  return (
    <header className="shop-masthead flex flex-col gap-3 border-b border-gray-200 px-4 py-4">
      <div className="flex items-center justify-between gap-3">
        <Link href={`/s/${shop.slug}`} className="flex min-w-0 items-center gap-3">
          {shop.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- our own public-media host, no optimizer
            <img
              src={shop.logoUrl}
              alt=""
              width={48}
              height={48}
              className="size-12 shrink-0 rounded-full border border-gray-200 object-cover"
            />
          ) : (
            <span
              aria-hidden
              className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-600 text-lg font-bold text-white"
            >
              {initial}
            </span>
          )}
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-lg font-bold" data-testid="shop-name">
              {shop.name}
            </span>
            {shop.city ? <span className="text-sm text-gray-600">{shop.city}</span> : null}
          </span>
        </Link>
        <div className="flex shrink-0 items-center gap-2">
          {shop.checkout.enabled ? <CartLink slug={shop.slug} /> : null}
          {/* M3.7: the buyer wallet (try-on credits) is Iranian only for now. */}
          {shop.market === 'IR' ? <ShopperWallet /> : null}
        </div>
      </div>
      {!compact && shop.bio ? <p className="text-sm text-gray-700">{shop.bio}</p> : null}
      {!compact ? (
        <Link href={`/s/${shop.slug}/about`} className="self-start text-sm text-gray-700 underline">
          {tl('directory.profile')}
        </Link>
      ) : null}
      {!compact && shop.channels.length > 0 ? (
        <nav aria-label={tl('storefront.contact')} className="flex flex-wrap gap-2">
          {shop.channels.map((c) => (
            <a
              key={`${c.type}:${c.value}`}
              href={c.link}
              rel="noopener"
              className="inline-flex min-h-11 items-center rounded-full border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50"
            >
              {tl(`channels.types.${c.type}`)}
            </a>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
