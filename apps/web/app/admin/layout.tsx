'use client';
import Link from 'next/link';
import {
  type AdminAuthStatus,
  type AdminMe,
  ApiError,
  adminAuthEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Skeleton } from '@stylist/ui';
import {
  Wallet,
  Store,
  Users,
  Flag,
  ListChecks,
  ChartPie,
  ScanEye,
  Gauge,
  Search,
  Radar,
  Settings,
  ToggleLeft,
} from 'lucide-react';
import { WorkspaceNav } from '../../components/WorkspaceNav';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { NotificationBell } from '../../components/NotificationBell';
import { NotFoundPage } from '../../components/storefront/NotFoundPage';
import { authedCall, endImpersonation, ensureSession, impersonation } from '../../lib/api';
import { AdminProvider } from '../../lib/admin';
import { AdminStatusContext } from '../../lib/admin-status';

const LOGIN = '/admin/login';
const NAV = [
  {
    href: '/admin/credits',
    label: 'admin.navCredits',
    icon: Wallet,
    group: 'editorial.operations',
  },
  { href: '/admin/shops', label: 'admin.navShops', icon: Store, group: 'editorial.operations' },
  { href: '/admin/users', label: 'admin.navUsers', icon: Users, group: 'editorial.operations' },
  { href: '/admin/reports', label: 'admin.navReports', icon: Flag, group: 'editorial.operations' },
  { href: '/admin/jobs', label: 'admin.navJobs', icon: ListChecks, group: 'editorial.monitor' },
  { href: '/admin/costs', label: 'admin.navCosts', icon: ChartPie, group: 'editorial.monitor' },
  { href: '/admin/review', label: 'admin.navReview', icon: ScanEye, group: 'editorial.monitor' },
  { href: '/admin/quality', label: 'admin.navQuality', icon: Gauge, group: 'editorial.monitor' },
  { href: '/admin/search', label: 'admin.navSearch', icon: Search, group: 'editorial.market' },
  { href: '/admin/radar', label: 'admin.navRadar', icon: Radar, group: 'editorial.market' },
  {
    href: '/admin/features',
    label: 'admin.navFeatures',
    icon: ToggleLeft,
    group: 'editorial.market',
  },
  {
    href: '/admin/settings',
    label: 'admin.navSettings',
    icon: Settings,
    group: 'editorial.market',
  },
] as const;

type State =
  | { kind: 'loading' }
  | { kind: 'notFound' }
  | { kind: 'preSession'; status: AdminAuthStatus }
  | { kind: 'ready'; me: AdminMe };

/**
 * Central console shell (docs/07 §5–6, M1.11). A signed-in user without a platform role sees the
 * ordinary 404 page, so the console is not revealed. Without a console session every page goes
 * to /admin/login (TOTP). The console session cookie is HttpOnly and scoped to /v1/admin.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const onLogin = pathname === LOGIN;

  /** The shell state for this page, or null when it went to a login page. */
  const resolve = useCallback(async (): Promise<State | null> => {
    try {
      // ADR 0081: coming back to the console in a tab signed in as a user ends that session.
      if (impersonation()) await endImpersonation();
      await ensureSession();
    } catch {
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
      return null;
    }
    let status: AdminAuthStatus;
    try {
      status = await authedCall(adminAuthEndpoints.status);
    } catch {
      return { kind: 'notFound' };
    }
    if (onLogin) return { kind: 'preSession', status };
    if (pathname === '/admin/private-beta' && status.betaDevice && status.role === 'SUPER_ADMIN') {
      const { userId, name, until } = status.betaDevice;
      return {
        kind: 'ready',
        me: { userId, name, role: status.role, stepUpUntil: null, betaUntil: until },
      };
    }
    try {
      return { kind: 'ready', me: await authedCall(adminAuthEndpoints.me) };
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ADMIN_SESSION_REQUIRED') {
        router.replace(`${LOGIN}?next=${encodeURIComponent(pathname)}`);
        return null;
      }
      return { kind: 'notFound' };
    }
  }, [onLogin, pathname, router]);

  const load = useCallback(
    () =>
      resolve().then((next) => {
        if (next) setState(next);
      }),
    [resolve],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function logout() {
    await authedCall(adminAuthEndpoints.logout).catch(() => undefined);
    router.replace(LOGIN);
  }

  if (state.kind === 'notFound') return <NotFoundPage />;
  // Right after a client navigation between /admin/login and a console page the state still
  // belongs to the previous page until `load` runs again.
  if (state.kind === 'loading' || (state.kind === 'preSession') !== onLogin) {
    return (
      <div className="mx-auto max-w-5xl p-4">
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (state.kind === 'preSession') {
    return (
      <AdminStatusContext.Provider value={{ status: state.status, reload: load }}>
        <div className="console-login mx-auto flex min-h-dvh max-w-md flex-col gap-4 p-4 sm:p-6">
          {children}
        </div>
      </AdminStatusContext.Provider>
    );
  }
  const { me } = state;
  return (
    <AdminProvider me={me}>
      <div
        data-area={pathname.split('/')[2]}
        className="workspace console-shell mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 p-4 sm:p-6 print:max-w-none print:p-0"
        data-testid="admin-shell"
      >
        {/* ADR 0055: a printed page (the brand report) carries no console chrome. */}
        <header className="flex items-center justify-between gap-2 print:hidden">
          <div className="min-w-0">
            <p className="truncate text-lg font-bold">{t('admin.title')}</p>
            <p className="text-sm text-gray-500" data-testid="admin-role">
              {t(`admin.role${me.role}` as MessageKey)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {me.role === 'SUPER_ADMIN' && (
              <>
                <Link className="py-3 text-sm font-bold text-brand-700" href="/admin/ai-accounts">
                  {t('admin.navAiAccounts')}
                </Link>
                <Link className="py-3 text-sm font-bold text-brand-700" href="/admin/connectivity">
                  {t('admin.navConnectivity')}
                </Link>
              </>
            )}
            <NotificationBell />
            <Button variant="secondary" onClick={() => void logout()}>
              {t('admin.logout')}
            </Button>
          </div>
        </header>
        <WorkspaceNav items={NAV} admin />
        {me.role === 'SUPER_ADMIN' && (
          <Link
            className="self-start rounded-full border px-4 py-2 text-sm text-brand-700 print:hidden"
            href="/admin/glossary"
          >
            واژه‌نامهٔ مدیریت
          </Link>
        )}
        {me.role !== 'SUPER_ADMIN' ? (
          <p
            className="rounded-lg bg-gray-100 p-2 text-sm text-gray-700 print:hidden"
            role="status"
          >
            {t('admin.readOnly')}
          </p>
        ) : null}
        <main className="flex flex-col gap-4">
          {pathname !== '/admin/ai-accounts' &&
            pathname !== '/admin/connectivity' &&
            pathname !== '/admin/glossary' &&
            !pathname.startsWith('/admin/radar/') && (
              <h1 className="console-title print:hidden">
                {t(
                  NAV.find((item) => pathname === item.href || pathname.startsWith(item.href + '/'))
                    ?.label ?? 'admin.title',
                )}
              </h1>
            )}
          {children}
        </main>
      </div>
    </AdminProvider>
  );
}
