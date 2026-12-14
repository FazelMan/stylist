'use client';
import {
  type AdminAuthStatus,
  type AdminMe,
  ApiError,
  adminAuthEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Skeleton } from '@stylist/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { NotificationBell } from '../../components/NotificationBell';
import { NotFoundPage } from '../../components/storefront/NotFoundPage';
import { authedCall, ensureSession } from '../../lib/api';
import { AdminProvider } from '../../lib/admin';
import { AdminStatusContext } from '../../lib/admin-status';

const LOGIN = '/admin/login';
const NAV = [
  { href: '/admin/credits', label: 'admin.navCredits' },
  { href: '/admin/shops', label: 'admin.navShops' },
  { href: '/admin/users', label: 'admin.navUsers' },
  { href: '/admin/jobs', label: 'admin.navJobs' },
  { href: '/admin/costs', label: 'admin.navCosts' },
  { href: '/admin/review', label: 'admin.navReview' },
  { href: '/admin/quality', label: 'admin.navQuality' },
  { href: '/admin/reports', label: 'admin.navReports' },
  { href: '/admin/search', label: 'admin.navSearch' },
  { href: '/admin/radar', label: 'admin.navRadar' },
  { href: '/admin/settings', label: 'admin.navSettings' },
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
        <div className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 p-4 sm:p-6">{children}</div>
      </AdminStatusContext.Provider>
    );
  }
  const { me } = state;
  return (
    <AdminProvider me={me}>
      <div
        className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 p-4 sm:p-6 print:max-w-none print:p-0"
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
            <NotificationBell />
            <Button variant="secondary" onClick={() => void logout()}>
              {t('admin.logout')}
            </Button>
          </div>
        </header>
        <nav
          className="-mx-1 flex gap-1 overflow-x-auto pb-1 print:hidden"
          aria-label={t('admin.title')}
        >
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={
                pathname === item.href || pathname.startsWith(`${item.href}/`) ? 'page' : undefined
              }
              className="shrink-0 rounded-lg px-3 py-2 text-sm text-gray-700 hover:bg-gray-100 aria-[current=page]:bg-brand-50 aria-[current=page]:font-medium aria-[current=page]:text-brand-700"
            >
              {t(item.label)}
            </Link>
          ))}
        </nav>
        {me.role !== 'SUPER_ADMIN' ? (
          <p
            className="rounded-lg bg-gray-100 p-2 text-sm text-gray-700 print:hidden"
            role="status"
          >
            {t('admin.readOnly')}
          </p>
        ) : null}
        <main className="flex flex-col gap-4">{children}</main>
      </div>
    </AdminProvider>
  );
}
