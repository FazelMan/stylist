import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CartCheckout } from '../../../../components/orders/CartCheckout';
import { ShopHeader } from '../../../../components/storefront/ShopHeader';
import { Suspended } from '../../../../components/storefront/Suspended';
import { getShop } from '../../../../lib/storefront';

export const metadata: Metadata = { title: t('orders.cart'), robots: { index: false } };

interface Props {
  params: Promise<{ shopSlug: string }>;
}

/** Cart, address and payment (M2.6, ADR 0025). */
export default async function CartPage({ params }: Props) {
  const { shopSlug } = await params;
  const shop = await getShop(shopSlug);
  if (!shop) notFound();
  if (shop.status === 'SUSPENDED') return <Suspended shop={shop} />;
  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 pb-10">
      <ShopHeader shop={shop} compact />
      <main className="flex flex-col gap-4 px-4">
        <h1 className="text-xl font-bold">{t('orders.cart')}</h1>
        {shop.checkout.enabled ? (
          <CartCheckout slug={shop.slug} onlinePayment={shop.checkout.onlinePayment} />
        ) : (
          <p className="text-sm text-gray-700">{t('errors.ORDER_CHECKOUT_DISABLED')}</p>
        )}
      </main>
    </div>
  );
}
