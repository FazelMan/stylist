'use client';
import { authEndpoints, normalizeIranMobile } from '@stylist/contracts';
import { errorMessage, t } from '@stylist/i18n';
import { Button, Input, formatPhoneFa } from '@stylist/ui';
import { useRouter } from 'next/navigation';
import { type SubmitEvent, useState } from 'react';
import { api, messageOf, setAccessToken } from '../../lib/api';
import { LegalLinks } from '../../components/LegalLinks';

/** `?next=` after login: a path on this site only (no open redirect); the panel by default. */
function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get('next');
  return next?.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')
    ? next
    : '/dashboard';
}

export default function LoginPage() {
  const router = useRouter();
  const [step, setStep] = useState<'phone' | 'code' | 'password'>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  async function requestCode(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const e164 = normalizeIranMobile(phoneInput);
    if (!e164) {
      setError(errorMessage('PHONE_INVALID'));
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await api.call(authEndpoints.otpRequest, { phone: e164 });
      setPhone(e164);
      setStep('code');
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const { accessToken } = await api.call(authEndpoints.otpVerify, { phone, code });
      setAccessToken(accessToken);
      router.replace(nextPath());
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  /** ADR 0049: staff (SUPPORT, SUPER_ADMIN) only; the API gives one error for any mismatch. */
  async function passwordLogin(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const e164 = normalizeIranMobile(phoneInput);
    if (!e164) {
      setError(errorMessage('PHONE_INVALID'));
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const { accessToken } = await api.call(authEndpoints.passwordLogin, {
        phone: e164,
        password,
      });
      setAccessToken(accessToken);
      router.replace(nextPath());
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  function switchTo(next: 'phone' | 'password') {
    setStep(next);
    setPassword('');
    setCode('');
    setError(undefined);
  }

  const phoneField = (
    <Input
      label={t('auth.phoneLabel')}
      name="phone"
      type="tel"
      inputMode="tel"
      autoComplete={step === 'password' ? 'username' : 'tel'}
      dir="ltr"
      placeholder={t('auth.phonePlaceholder')}
      value={phoneInput}
      onChange={(e) => {
        setPhoneInput(e.target.value);
      }}
      error={step === 'password' ? undefined : error}
      required
    />
  );

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-bold">{t('auth.loginTitle')}</h1>
      {step === 'password' ? (
        <form
          onSubmit={(e) => void passwordLogin(e)}
          className="flex flex-col gap-4"
          noValidate
          data-testid="password-login"
        >
          {phoneField}
          <Input
            label={t('auth.passwordLabel')}
            name="password"
            type="password"
            autoComplete="current-password"
            dir="ltr"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
            }}
            error={error}
            required
          />
          <Button type="submit" loading={busy}>
            {t('auth.verify')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              switchTo('phone');
            }}
          >
            {t('auth.otpLogin')}
          </Button>
        </form>
      ) : step === 'phone' ? (
        <form onSubmit={(e) => void requestCode(e)} className="flex flex-col gap-4" noValidate>
          {phoneField}
          <Button type="submit" loading={busy}>
            {t('auth.sendCode')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              switchTo('password');
            }}
            data-testid="staff-login"
          >
            {t('auth.staffLogin')}
          </Button>
        </form>
      ) : (
        <form onSubmit={(e) => void verify(e)} className="flex flex-col gap-4" noValidate>
          <p className="text-sm text-gray-600">
            {t('auth.codeSentTo', { phone: formatPhoneFa(phone) })}
          </p>
          <Input
            label={t('auth.codeLabel')}
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            dir="ltr"
            maxLength={6}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
            }}
            error={error}
            required
          />
          <Button type="submit" loading={busy}>
            {t('auth.verify')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setStep('phone');
              setCode('');
              setError(undefined);
            }}
          >
            {t('auth.changePhone')}
          </Button>
        </form>
      )}
      <p className="text-xs text-gray-600" data-testid="login-legal">
        {t('legal.loginNotice')}
      </p>
      <LegalLinks only={['terms', 'privacy']} className="flex gap-4 text-xs" />
    </main>
  );
}
