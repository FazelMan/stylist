'use client';
import { t } from '@stylist/i18n';
import { Skeleton } from '@stylist/ui';
import { Suspense, useMemo } from 'react';
import { BuySection } from '../../../components/credits/BuySection';
import { PaymentResult } from '../../../components/credits/PaymentResult';
import { WalletView } from '../../../components/credits/WalletView';
import { useDashboard } from '../../../lib/dashboard-context';

/** Shop wallet (docs/07 §4): balance, lots, usage, ledger, buy a package or a plan. */
export default function ShopCreditsPage() {
  const { shop, wallet } = useDashboard();
  const shopId = shop?.id ?? null;
  const owner = useMemo(() => (shopId ? { shopId } : null), [shopId]);
  if (!shop || !owner) return null;
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold">{t('credits.title')}</h1>
      <Suspense fallback={null}>
        <PaymentResult />
      </Suspense>
      {wallet ? (
        <>
          <WalletView owner={owner} wallet={wallet} />
          {/* Only the OWNER pays (Q122). */}
          <BuySection owner={owner} wallet={wallet} canBuy={shop.role === 'OWNER'} />
        </>
      ) : (
        <Skeleton className="h-40 w-full" />
      )}
    </div>
  );
}
