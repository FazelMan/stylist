import { t } from '@stylist/i18n';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FitAnswer } from '../../../../../components/storefront/FitAnswer';
import { ShopHeader } from '../../../../../components/storefront/ShopHeader';
import { getShop } from '../../../../../lib/storefront';

export const metadata: Metadata = { title: t('tryon.fitTitle'), robots: { index: false } };

interface Props {
  params: Promise<{ shopSlug: string; token: string }>;
}

/** «سایز مناسب بود؟» (M1.9 task 8): the link in the order text, answered once. */
export default async function FitPage({ params }: Props) {
  const { shopSlug, token } = await params;
  const shop = await getShop(shopSlug);
  if (!shop || shop.status !== 'ACTIVE') notFound();
  return (
    <div className="mx-auto flex min-h-dvh max-w-lg flex-col gap-4">
      <ShopHeader shop={shop} compact />
      <main className="flex flex-col gap-4 px-4">
        <h1 className="text-xl font-bold">{t('tryon.fitTitle')}</h1>
        <p className="text-sm text-gray-700">{t('tryon.fitBody')}</p>
        <FitAnswer token={token} />
      </main>
    </div>
  );
}
