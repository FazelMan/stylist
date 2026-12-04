'use client';
import { type Me, authEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Skeleton, formatJalali, formatPhoneFa } from '@stylist/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, setAccessToken } from '../../lib/api';

export default function DashboardPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let cancelled = false;
    // A fresh page load has no access token in memory: get one from the refresh cookie.
    api
      .call(authEndpoints.refresh)
      .then(({ accessToken }) => {
        setAccessToken(accessToken);
        return api.call(authEndpoints.me);
      })
      .then((user) => {
        if (!cancelled) setMe(user);
      })
      .catch(() => {
        if (!cancelled) router.replace('/login');
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function logout() {
    await api.call(authEndpoints.logout).catch(() => undefined);
    setAccessToken(null);
    router.replace('/login');
  }

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t('dashboard.title')}</h1>
        {me ? (
          <Button variant="secondary" onClick={() => void logout()}>
            {t('auth.logout')}
          </Button>
        ) : null}
      </header>
      {me ? (
        <section className="rounded-xl bg-white p-4 shadow-sm" data-testid="me">
          <p className="font-medium">{t('dashboard.welcome')}</p>
          <p className="text-gray-600">
            {t('dashboard.yourPhone', { phone: formatPhoneFa(me.phone) })}
          </p>
          <p className="text-sm text-gray-500">{formatJalali(new Date())}</p>
        </section>
      ) : (
        <Skeleton className="h-24 w-full" />
      )}
    </main>
  );
}
