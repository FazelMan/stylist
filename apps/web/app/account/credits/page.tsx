'use client';
import { authEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Skeleton } from '@stylist/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { NotificationBell } from '../../../components/NotificationBell';
import { BuySection } from '../../../components/credits/BuySection';
import { PaymentResult } from '../../../components/credits/PaymentResult';
import { WalletView } from '../../../components/credits/WalletView';
import { authedCall } from '../../../lib/api';
import { useWallet } from '../../../lib/credits';

/** The signed-in user's own wallet (try-on credits, docs/07 §1). */
export default function AccountCreditsPage() {
  const router = useRouter();
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    authedCall(authEndpoints.me)
      .then(() => {
        if (!cancelled) setSignedIn(true);
      })
      .catch(() => {
        if (!cancelled) router.replace(`/login?next=${encodeURIComponent('/account/credits')}`);
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const { wallet } = useWallet(signedIn ? 'me' : null);

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{t('credits.myTitle')}</h1>
        {signedIn ? <NotificationBell /> : null}
      </header>
      <Link className="inline-flex min-h-11 items-center text-sm text-brand-700" href="/stylist">
        {t('fitting.back')} ←
      </Link>
      <Suspense fallback={null}>
        <PaymentResult />
      </Suspense>
      {wallet ? (
        <>
          <WalletView owner="me" wallet={wallet} />
          <BuySection owner="me" wallet={wallet} canBuy />
        </>
      ) : (
        <Skeleton className="h-40 w-full" />
      )}
    </main>
  );
}
