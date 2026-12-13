'use client';
import { type Me, type ShopView, authEndpoints, shopEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Skeleton, formatPhoneFa } from '@stylist/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { NotificationBell } from '../../components/NotificationBell';
import { CreditBadge } from '../../components/credits/CreditBadge';
import { api, authedCall, setAccessToken } from '../../lib/api';
import { useWallet } from '../../lib/credits';
import { DashboardContext, type DashboardContextValue } from '../../lib/dashboard-context';

const ONBOARDING = '/dashboard/onboarding';

const NAV = [
  { href: '/dashboard', label: 'dashboard.title' },
  { href: '/dashboard/products', label: 'dashboard.products' },
  { href: '/dashboard/orders', label: 'orders.seller.title' },
  { href: '/dashboard/insights', label: 'dashboard.insights' },
  { href: '/dashboard/trends', label: 'dashboard.trends' },
  { href: '/dashboard/returns', label: 'dashboard.returns' },
  { href: '/dashboard/supply', label: 'dashboard.supply' },
  { href: '/dashboard/studio', label: 'dashboard.studio' },
  { href: '/dashboard/photoshoot', label: 'dashboard.photoshoot' },
  { href: '/dashboard/credits', label: 'dashboard.credits' },
  { href: '/dashboard/integrations', label: 'dashboard.integrationsV2' },
  { href: '/dashboard/integrations/woocommerce', label: 'dashboard.integrations' },
  { href: '/dashboard/settings/shop', label: 'dashboard.settingsShop' },
  { href: '/dashboard/settings/channels', label: 'dashboard.settingsChannels' },
  { href: '/dashboard/settings/members', label: 'dashboard.settingsMembers' },
  { href: '/dashboard/help', label: 'dashboard.help' },
] as const;

export default function DashboardLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [shops, setShops] = useState<ShopView[] | null>(null);

  const fetchAll = useCallback(
    () => Promise.all([authedCall(authEndpoints.me), authedCall(shopEndpoints.mine)]),
    [],
  );
  const load = useCallback(async () => {
    const [user, mine] = await fetchAll();
    setMe(user);
    setShops(mine.shops);
  }, [fetchAll]);

  useEffect(() => {
    let cancelled = false;
    fetchAll()
      .then(([user, mine]) => {
        if (cancelled) return;
        setMe(user);
        setShops(mine.shops);
      })
      .catch(() => {
        if (!cancelled) router.replace('/login');
      });
    return () => {
      cancelled = true;
    };
  }, [fetchAll, router]);

  // A seller without a shop always starts with onboarding.
  const shopId = shops?.[0]?.id ?? null;
  const walletOwner = useMemo(() => (shopId ? { shopId } : null), [shopId]);
  const { wallet, reload: reloadWallet } = useWallet(walletOwner);

  const needsOnboarding = shops !== null && shops.length === 0 && pathname !== ONBOARDING;
  useEffect(() => {
    if (needsOnboarding) router.replace(ONBOARDING);
  }, [needsOnboarding, router]);

  const value = useMemo<DashboardContextValue | null>(
    () =>
      me && shops
        ? {
            me,
            shops,
            shop: shops[0] ?? null,
            reload: load,
            setShop: (shop) => {
              setShops((prev) => (prev ?? []).map((s) => (s.id === shop.id ? shop : s)));
            },
            wallet,
            reloadWallet,
          }
        : null,
    [me, shops, load, wallet, reloadWallet],
  );

  async function logout() {
    await api.call(authEndpoints.logout).catch(() => undefined);
    setAccessToken(null);
    router.replace('/login');
  }

  const showNav = value?.shop && pathname !== ONBOARDING;

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <header className="flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-bold">{value?.shop?.name ?? t('common.appName')}</p>
          {value ? (
            <p className="truncate text-sm text-gray-500" data-testid="me" dir="rtl">
              {t('dashboard.yourPhone', { phone: formatPhoneFa(value.me.phone) })}
            </p>
          ) : null}
        </div>
        {value ? (
          <div className="flex shrink-0 items-center gap-2">
            {value.shop && pathname !== ONBOARDING ? (
              <CreditBadge wallet={wallet} href="/dashboard/credits" />
            ) : null}
            <NotificationBell />
            <Button variant="secondary" onClick={() => void logout()}>
              {t('auth.logout')}
            </Button>
          </div>
        ) : null}
      </header>
      {showNav ? (
        <nav className="-mx-1 flex gap-1 overflow-x-auto pb-1" aria-label={t('dashboard.settings')}>
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={
                pathname === item.href ||
                (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`))
                  ? 'page'
                  : undefined
              }
              className="shrink-0 rounded-lg px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 aria-[current=page]:bg-brand-50 aria-[current=page]:font-medium aria-[current=page]:text-brand-700"
            >
              {t(item.label)}
            </Link>
          ))}
        </nav>
      ) : null}
      <main className="flex flex-col gap-4">
        {value && !needsOnboarding ? (
          <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>
        ) : (
          <Skeleton className="h-40 w-full" />
        )}
      </main>
    </div>
  );
}
