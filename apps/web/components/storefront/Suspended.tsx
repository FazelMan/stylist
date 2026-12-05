import type { PublicShop } from '@stylist/contracts';
import { t } from '@stylist/i18n';

/** Task 6: a SUSPENDED shop shows only this notice. */
export function Suspended({ shop }: { shop: PublicShop }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-sm text-gray-600">{shop.name}</p>
      <h1 className="text-xl font-bold">{t('storefront.suspendedTitle')}</h1>
      <p className="text-gray-700">{t('storefront.suspendedBody')}</p>
    </main>
  );
}
