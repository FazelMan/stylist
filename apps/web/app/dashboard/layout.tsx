'use client';
import { type Me, type ShopView, authEndpoints, shopEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Skeleton, formatPhoneFa } from '@stylist/ui';
import {
  PanelsTopLeft,
  Package,
  ShoppingBag,
  RotateCcw,
  Camera,
  Images,
  ChartNoAxesCombined,
  TrendingUp,
  Boxes,
  Wallet,
  Plug,
  ShoppingCart,
  Store,
  MessagesSquare,
  Users,
  CircleHelp,
} from 'lucide-react';
import { WorkspaceNav } from '../../components/WorkspaceNav';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { NotificationBell } from '../../components/NotificationBell';
import { CreditBadge } from '../../components/credits/CreditBadge';
import {
  api,
  authedCall,
  endImpersonation,
  impersonation,
  setAccessToken,
} from '../../lib/api';
import { useWallet } from '../../lib/credits';
import { DashboardContext, type DashboardContextValue } from '../../lib/dashboard-context';

const ONBOARDING = '/dashboard/onboarding';

/** ADR 0081: signed in as a shop's owner from that shop's console page, show that shop first. */
function withImpersonatedShopFirst(shops: ShopView[], shopId: string | null | undefined) {
  if (!shopId) return shops;
  const hit = shops.find((s) => s.id === shopId);
  return hit ? [hit, ...shops.filter((s) => s.id !== shopId)] : shops;
}

const NAV = [
  { href: '/dashboard', label: 'dashboard.title', icon: PanelsTopLeft, group: 'editorial.sales' },
  {
    href: '/dashboard/products',
    label: 'dashboard.products',
    icon: Package,
    group: 'editorial.sales',
  },
  {
    href: '/dashboard/orders',
    label: 'orders.seller.title',
    icon: ShoppingBag,
    group: 'editorial.sales',
  },
  {
    href: '/dashboard/returns',
    label: 'dashboard.returns',
    icon: RotateCcw,
    group: 'editorial.sales',
  },
  {
    href: '/dashboard/studio',
    label: 'dashboard.studio',
    icon: Camera,
    group: 'editorial.photography',
  },
  {
    href: '/dashboard/photoshoot',
    label: 'dashboard.photoshoot',
    icon: Images,
    group: 'editorial.photography',
  },
  {
    href: '/dashboard/insights',
    label: 'dashboard.insights',
    icon: ChartNoAxesCombined,
    group: 'editorial.growth',
  },
  {
    href: '/dashboard/trends',
    label: 'dashboard.trends',
    icon: TrendingUp,
    group: 'editorial.growth',
  },
  { href: '/dashboard/supply', label: 'dashboard.supply', icon: Boxes, group: 'editorial.growth' },
  {
    href: '/dashboard/credits',
    label: 'dashboard.credits',
    icon: Wallet,
    group: 'editorial.business',
  },
  {
    href: '/dashboard/integrations',
    label: 'dashboard.integrationsV2',
    icon: Plug,
    group: 'editorial.business',
  },
  {
    href: '/dashboard/integrations/woocommerce',
    label: 'dashboard.integrations',
    icon: ShoppingCart,
    group: 'editorial.business',
  },
  {
    href: '/dashboard/settings/shop',
    label: 'dashboard.settingsShop',
    icon: Store,
    group: 'editorial.business',
  },
  {
    href: '/dashboard/settings/channels',
    label: 'dashboard.settingsChannels',
    icon: MessagesSquare,
    group: 'editorial.business',
  },
  {
    href: '/dashboard/settings/members',
    label: 'dashboard.settingsMembers',
    icon: Users,
    group: 'editorial.business',
  },
  {
    href: '/dashboard/help',
    label: 'dashboard.help',
    icon: CircleHelp,
    group: 'editorial.business',
  },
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
    setShops(withImpersonatedShopFirst(mine.shops, user.impersonation?.shopId));
  }, [fetchAll]);

  useEffect(() => {
    let cancelled = false;
    fetchAll()
      .then(([user, mine]) => {
        if (cancelled) return;
        setMe(user);
        setShops(withImpersonatedShopFirst(mine.shops, user.impersonation?.shopId));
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
    // Signed in as someone else: leave their account, never end the admin's own session.
    if (impersonation()) {
      window.location.assign(await endImpersonation());
      return;
    }
    await api.call(authEndpoints.logout).catch(() => undefined);
    setAccessToken(null);
    router.replace('/login');
  }

  const showNav = value?.shop && pathname !== ONBOARDING;

  return (
    <div
      data-area={pathname.split('/')[2] ?? 'today'}
      className="workspace seller-shell mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 sm:p-6"
    >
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
      {showNav && <WorkspaceNav items={NAV} />}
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
