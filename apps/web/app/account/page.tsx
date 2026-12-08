'use client';
import { t } from '@stylist/i18n';
import { Skeleton } from '@stylist/ui';
import Link from 'next/link';
import { NotificationBell } from '../../components/NotificationBell';
import { SizeProfileSection } from '../../components/account/SizeProfileSection';
import { TryonHistorySection } from '../../components/account/TryonHistorySection';
import { useRequireLogin } from '../../lib/require-login';

const LINKS = [
  { href: '/account/orders', label: 'orders.myOrders' },
  { href: '/account/wishlist', label: 'buyer.wishlist' },
  { href: '/account/closet', label: 'closet.title' },
  { href: '/account/agent', label: 'agent.myPlans' },
  { href: '/account/credits', label: 'credits.myTitle' },
  { href: '/shops', label: 'directory.title' },
] as const;

/** The buyer account (M2.6, ADR 0025). */
export default function AccountPage() {
  const ok = useRequireLogin('/account');
  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{t('buyer.account')}</h1>
        {ok ? <NotificationBell /> : null}
      </header>
      <p className="text-sm text-gray-700">{t('buyer.intro')}</p>
      {ok ? (
        <>
          <nav className="grid grid-cols-2 gap-2" aria-label={t('buyer.account')}>
            {LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="flex min-h-12 items-center justify-center rounded-xl border border-gray-200 bg-white p-3 text-sm font-medium hover:bg-gray-50"
              >
                {t(l.label)}
              </Link>
            ))}
          </nav>
          <TryonHistorySection />
          <SizeProfileSection />
        </>
      ) : (
        <Skeleton className="h-40 w-full" />
      )}
    </main>
  );
}
