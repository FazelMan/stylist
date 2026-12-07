'use client';
import {
  ApiError,
  DEV_PLATFORM_ROLES,
  DEV_SHOP_ROLES,
  type DevState,
  authEndpoints,
  devEndpoints,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, cn, formatPhoneFa, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, authedCall, messageOf, setAccessToken } from '../../lib/api';

/**
 * Dev panel (ADR 0023): quick login for a DEV_PANEL_PHONES number (code read from the fake SMS
 * outbox), then switch your own platform role and shop role, and read the console TOTP code.
 */
export function DevPanel() {
  const [phones, setPhones] = useState<string[] | null>(null);
  const [state, setState] = useState<DevState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [totp, setTotp] = useState<{ code: string; secondsLeft: number } | null>(null);

  useEffect(() => {
    let live = true;
    api
      .call(devEndpoints.config)
      .then((c) => {
        if (live) setPhones(c.phones);
      })
      .catch(() => {
        if (live) setPhones([]);
      });
    authedCall(devEndpoints.state)
      .then((s) => {
        if (live) setState(s);
      })
      .catch((err: unknown) => {
        // Not signed in (401) is the normal start; signed in with another phone gets a hint.
        if (!live || (err instanceof ApiError && err.status === 401)) return;
        setError(
          err instanceof ApiError && err.code === 'DEV_PANEL_FORBIDDEN'
            ? t('devPanel.otherAccount')
            : messageOf(err),
        );
      });
    return () => {
      live = false;
    };
  }, []);

  async function run(action: () => Promise<DevState>) {
    setBusy(true);
    setError(null);
    try {
      setState(await action());
      setTotp(null);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function quickLogin(phone: string) {
    setBusy(true);
    setError(null);
    try {
      await api.call(authEndpoints.otpRequest, { phone });
      const res = await fetch(`/v1/dev/sms-outbox?phone=${encodeURIComponent(phone)}`, {
        cache: 'no-store',
      });
      const { messages } = (await res.json()) as { messages: { code: string }[] };
      const code = messages[0]?.code;
      if (!code) throw new Error('no code');
      const { accessToken } = await api.call(authEndpoints.otpVerify, { phone, code });
      setAccessToken(accessToken);
      setState(await authedCall(devEndpoints.state));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api.call(authEndpoints.logout).catch(() => undefined);
    setAccessToken(null);
    setState(null);
  }

  async function showTotp() {
    setError(null);
    try {
      setTotp(await authedCall(devEndpoints.totp));
    } catch (err) {
      setError(messageOf(err));
    }
  }

  const choice = (active: boolean) =>
    cn(
      'min-h-11 rounded-lg border px-3 text-sm',
      active ? 'border-gray-900 bg-gray-900 text-white' : 'border-gray-300 bg-white',
    );

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 p-4" data-testid="dev-panel">
      <header className="flex flex-col gap-2">
        <h1 className="text-xl font-bold">{t('devPanel.title')}</h1>
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t('devPanel.warning')}</p>
      </header>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}

      {!state ? (
        <section className="flex flex-col gap-3">
          <h2 className="font-bold">{t('devPanel.loginTitle')}</h2>
          <p className="text-sm text-gray-600">{t('devPanel.loginHint')}</p>
          {phones?.length === 0 ? <p className="text-sm">{t('devPanel.notAllowed')}</p> : null}
          {phones?.map((p) => (
            <Button
              key={p}
              className="h-12"
              disabled={busy}
              onClick={() => void quickLogin(p)}
              data-testid="dev-login"
            >
              {t('devPanel.loginAs', { phone: formatPhoneFa(p) })}
            </Button>
          ))}
        </section>
      ) : (
        <>
          <section className="flex items-center justify-between gap-2">
            <p className="text-sm" data-testid="dev-phone">
              {t('devPanel.you', { phone: formatPhoneFa(state.phone) })}
            </p>
            <Button variant="ghost" onClick={() => void logout()}>
              {t('devPanel.logout')}
            </Button>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="font-bold">{t('devPanel.platformTitle')}</h2>
            <p className="text-xs text-gray-600">{t('devPanel.platformHint')}</p>
            <div className="flex flex-wrap gap-2">
              {DEV_PLATFORM_ROLES.map((r) => (
                <button
                  key={r}
                  type="button"
                  disabled={busy}
                  aria-pressed={state.platformRole === r}
                  className={choice(state.platformRole === r)}
                  onClick={() => void run(() => authedCall(devEndpoints.platformRole, { role: r }))}
                  data-testid={`dev-platform-${r}`}
                >
                  {t(`devPanel.platformRoles.${r}`)}
                </button>
              ))}
            </div>
          </section>

          <section className="flex flex-col gap-2">
            <h2 className="font-bold">{t('devPanel.shopTitle')}</h2>
            <p className="text-xs text-gray-600">
              {t('devPanel.shopHint', { name: state.shop.name, slug: state.shop.slug })}
            </p>
            <p className="text-xs text-gray-600">
              {t('devPanel.shopStatus', { status: state.shop.status })}
            </p>
            <div className="flex flex-wrap gap-2">
              {DEV_SHOP_ROLES.map((r) => (
                <button
                  key={r}
                  type="button"
                  disabled={busy}
                  aria-pressed={state.shop.myRole === r}
                  className={choice(state.shop.myRole === r)}
                  onClick={() => void run(() => authedCall(devEndpoints.shopRole, { role: r }))}
                  data-testid={`dev-shop-${r}`}
                >
                  {t(`devPanel.shopRoles.${r}`)}
                </button>
              ))}
            </div>
            {state.otherShops.length > 0 ? (
              <div className="text-xs text-gray-600">
                {t('devPanel.otherShops')}:{' '}
                {state.otherShops.map((s) => `${s.name} (${s.role})`).join('، ')}
              </div>
            ) : null}
          </section>

          {state.platformRole !== 'USER' ? (
            <section className="flex flex-col gap-2">
              <h2 className="font-bold">{t('devPanel.totpTitle')}</h2>
              <p className="text-xs text-gray-600">{t('devPanel.totpHint')}</p>
              <div className="flex items-center gap-3">
                <Button variant="secondary" onClick={() => void showTotp()} data-testid="dev-totp">
                  {t('devPanel.totpShow')}
                </Button>
                {totp ? (
                  <span className="font-mono text-lg" dir="ltr" data-testid="dev-totp-code">
                    {t('devPanel.totpCode', {
                      code: totp.code,
                      seconds: toFaDigits(totp.secondsLeft),
                    })}
                  </span>
                ) : null}
              </div>
            </section>
          ) : null}

          <section className="flex flex-col gap-2">
            <h2 className="font-bold">{t('devPanel.linksTitle')}</h2>
            <ul className="grid grid-cols-2 gap-2 text-sm">
              {(
                [
                  ['dashboard', '/dashboard'],
                  ['admin', '/admin'],
                  ['storefront', `/s/${state.shop.slug}`],
                  ['search', '/search'],
                  ['visual', '/visual'],
                  ['account', '/account'],
                ] as const
              ).map(([k, href]) => (
                <li key={k}>
                  <Link
                    href={href}
                    className="flex min-h-11 items-center rounded-lg border border-gray-300 px-3 underline"
                  >
                    {t(`devPanel.links.${k}`)}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="text-xs text-gray-600">{t('devPanel.shopperHint')}</p>
          </section>
        </>
      )}
    </main>
  );
}
