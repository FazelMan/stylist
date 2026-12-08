import type { PublicShop } from '@stylist/contracts';
import { LOCALE_INFO } from '@stylist/contracts';
import { tlFor } from '../../lib/market';

/** Task 6: a SUSPENDED shop shows only this notice. */
export function Suspended({ shop }: { shop: PublicShop }) {
  const tl = tlFor(shop.locale);
  return (
    <main
      lang={LOCALE_INFO[shop.locale].tag}
      dir={LOCALE_INFO[shop.locale].dir}
      className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center"
    >
      <p className="text-sm text-gray-600">{shop.name}</p>
      <h1 className="text-xl font-bold">{tl('storefront.suspendedTitle')}</h1>
      <p className="text-gray-700">{tl('storefront.suspendedBody')}</p>
    </main>
  );
}
