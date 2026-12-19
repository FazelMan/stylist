'use client';
import { ShoppingBag, Heart, DoorOpen, Shirt, Wallet, Store } from 'lucide-react';
import { t } from '@stylist/i18n';
import { Skeleton } from '@stylist/ui';
import Link from 'next/link';
import { NotificationBell } from '../../components/NotificationBell';
import { SizeProfileSection } from '../../components/account/SizeProfileSection';
import { TryonHistorySection } from '../../components/account/TryonHistorySection';
import { useRequireLogin } from '../../lib/require-login';

const LINKS = [
  { icon: ShoppingBag, href: '/account/orders', label: 'orders.myOrders' },
  { icon: Heart, href: '/account/wishlist', label: 'buyer.wishlist' },
  { icon: DoorOpen, href: '/account/closet', label: 'closet.title' },
  { icon: Shirt, href: '/account/agent', label: 'agent.myPlans' },
  { icon: Wallet, href: '/account/credits', label: 'credits.myTitle' },
  { icon: Store, href: '/shops', label: 'directory.title' },
] as const;

/** The buyer account (M2.6, ADR 0025). */
export default function AccountPage() {
  const ok = useRequireLogin('/account');
  return (
    <main className="buyer-account mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <header className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{t('buyer.account')}</h1>
        {ok ? <NotificationBell /> : null}
      </header>
      <p className="text-sm text-gray-700">{t('buyer.intro')}</p>
      {ok ? (
        <>
          <nav className="grid grid-cols-2 gap-2" aria-label={t('buyer.account')}>
            {LINKS.map(({ href, label, icon: Icon }) => {
              return (
                <Link
                  key={href}
                  href={href}
                  className="flex min-h-24 flex-col items-start justify-between gap-3 rounded-xl border border-gray-200 bg-white p-3 text-sm font-medium hover:bg-gray-50"
                >
                  <Icon size={21} strokeWidth={1.6} aria-hidden className="text-brand-600" />
                  {t(label)}
                </Link>
              );
            })}
          </nav>
          <Link className="block rounded-2xl bg-[#f7f1eb] p-5 text-[#542536]" href="/stylist#taste">
            <strong>دفتر سلیقهٔ من</strong>
            <span className="mt-1 block text-sm">
              سبک شخصی، نمونه استایل‌ها و یادگیری از بازخوردها
            </span>
          </Link>
          <TryonHistorySection />
          <SizeProfileSection />
        </>
      ) : (
        <Skeleton className="h-40 w-full" />
      )}
    </main>
  );
}
