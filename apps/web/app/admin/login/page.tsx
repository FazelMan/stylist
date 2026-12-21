'use client';
import { type AdminEnroll, adminAuthEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input } from '@stylist/ui';
import { useRouter } from 'next/navigation';
import { type SubmitEvent, useEffect, useRef, useState } from 'react';
import { TotpQr } from '../../../components/admin/TotpQr';
import { authedCall, messageOf } from '../../../lib/api';
import { toLatinDigits } from '../../../lib/admin';
import { useAdminStatus } from '../../../lib/admin-status';

function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get('next');
  return next?.startsWith('/admin') && !next.startsWith('/admin/login') ? next : '/admin/credits';
}

/**
 * Console login (docs/07 §6). ADR 0083: only the owner gives a TOTP code (first login sets it up,
 * Q139); everyone else enters at once, without a form.
 */
export default function AdminLoginPage() {
  const router = useRouter();
  const { status } = useAdminStatus();
  const [enroll, setEnroll] = useState<AdminEnroll | null>(null);
  const [rememberBeta, setRememberBeta] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  async function startEnroll() {
    setBusy(true);
    setError(null);
    try {
      setEnroll(await authedCall(adminAuthEndpoints.enroll));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function enter(withCode: boolean) {
    setBusy(true);
    setError(null);
    try {
      await authedCall(adminAuthEndpoints.login, {
        ...(withCode ? { code: toLatinDigits(code.trim()) } : {}),
        ...(status.canRememberBeta && rememberBeta ? { rememberBeta: true } : {}),
      });
      router.replace(nextPath());
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void enter(true);
  }

  // ADR 0083: no code for anyone but the owner, so the login happens by itself, once.
  const autoTried = useRef(false);
  useEffect(() => {
    if (status.totpRequired || autoTried.current) return;
    autoTried.current = true;
    void enter(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per page, on the loaded status
  }, [status.totpRequired]);

  async function copy(text: string, what: string) {
    await navigator.clipboard.writeText(text).catch(() => undefined);
    setCopied(what);
  }

  const needsEnroll = !status.enrolled && enroll === null;
  if (!status.totpRequired) {
    return (
      <main className="flex flex-col gap-4 rounded-xl bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold">{t('admin.login.title')}</h1>
        {error ? (
          <>
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
            <Button onClick={() => void enter(false)} loading={busy}>
              {t('admin.login.submit')}
            </Button>
          </>
        ) : (
          <p className="text-sm text-gray-600" data-testid="admin-auto-login">
            {t('admin.login.entering')}
          </p>
        )}
      </main>
    );
  }
  return (
    <main className="flex flex-col gap-4 rounded-xl bg-white p-6 shadow-sm">
      <h1 className="text-xl font-bold">{t('admin.login.title')}</h1>
      {needsEnroll ? (
        <>
          <h2 className="font-bold">{t('admin.login.enrollTitle')}</h2>
          <p className="text-sm text-gray-600">{t('admin.login.enrollIntro')}</p>
          <Button onClick={() => void startEnroll()} loading={busy} data-testid="enroll-start">
            {t('admin.login.enrollStart')}
          </Button>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
        </>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-3">
          {enroll ? (
            <div className="flex flex-col gap-2 rounded-lg bg-gray-50 p-3 text-sm">
              <p className="text-gray-700">{t('admin.login.enrollIntro')}</p>
              <p className="text-gray-700">{t('admin.login.qr')}</p>
              <TotpQr uri={enroll.uri} />
              <p className="font-medium">{t('admin.login.secret')}</p>
              <div className="flex items-center gap-2">
                <code dir="ltr" className="break-all font-mono" data-testid="totp-secret">
                  {enroll.secret.replace(/(.{4})/g, '$1 ').trim()}
                </code>
                <Button variant="ghost" onClick={() => void copy(enroll.secret, 'secret')}>
                  {copied === 'secret' ? t('admin.login.copied') : t('admin.login.copy')}
                </Button>
              </div>
              <p className="font-medium">{t('admin.login.uri')}</p>
              <div className="flex items-center gap-2">
                <code dir="ltr" className="break-all font-mono text-xs">
                  {enroll.uri}
                </code>
                <Button variant="ghost" onClick={() => void copy(enroll.uri, 'uri')}>
                  {copied === 'uri' ? t('admin.login.copied') : t('admin.login.copy')}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-gray-600">{t('admin.login.intro')}</p>
          )}
          <Input
            label={t('admin.login.code')}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
            }}
            inputMode="numeric"
            autoComplete="one-time-code"
            dir="ltr"
            maxLength={6}
            error={error ?? undefined}
            data-testid="totp-code"
          />
          {status.canRememberBeta && (
            <label className="flex items-start gap-3 rounded-2xl border border-[#542536]/15 bg-[#faf7f3] p-4 text-sm leading-6">
              <input
                type="checkbox"
                className="mt-1 size-5 shrink-0 accent-[#542536]"
                checked={rememberBeta}
                onChange={(e) => {
                  setRememberBeta(e.target.checked);
                }}
              />
              <span>
                <strong className="block">اتاق پرو را ۳۰ روز در این مرورگر باز نگه دار</strong>
                فقط در دستگاه شخصی فعال کن. با خروج از حساب یا کنسول، این دسترسی لغو می‌شود.
              </span>
            </label>
          )}
          <Button type="submit" loading={busy}>
            {t('admin.login.submit')}
          </Button>
        </form>
      )}
    </main>
  );
}
