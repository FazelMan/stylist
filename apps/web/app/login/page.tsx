'use client';
import { PASSWORD_MIN_LENGTH, authEndpoints, normalizeIranMobile } from '@stylist/contracts';
import { errorMessage, t } from '@stylist/i18n';
import { Button, Input, formatPhoneFa, toFaDigits } from '@stylist/ui';
import { useRouter, useSearchParams } from 'next/navigation';
import { type SubmitEvent, Suspense, useState } from 'react';
import { api, messageOf, setAccessToken } from '../../lib/api';
import { Brand } from '../../components/Brand';
import { LegalLinks } from '../../components/LegalLinks';

/** `?next=` after login: a path on this site only (no open redirect); the panel by default. */
function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get('next');
  return next?.startsWith('/') && !next.startsWith('//') && !next.startsWith('/\\')
    ? next
    : '/dashboard';
}

/**
 * ADR 0054: login with an SMS code or with a fixed password, for every user. «تنظیم رمز» sets or
 * replaces the password with an SMS code (also a forgotten one) and logs in.
 */
type Mode = 'otp' | 'password' | 'set';
type Step = 'phone' | 'code';

/** `?mode=password` or `?mode=set` opens that form (e.g. «تغییر رمز» from the panel). */
function modeOf(value: string | null): Mode {
  return value === 'password' || value === 'set' ? value : 'otp';
}

export default function LoginPageShell() {
  return (
    <Suspense>
      <LoginPage />
    </Suspense>
  );
}

function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>(() => modeOf(params.get('mode')));
  const [step, setStep] = useState<Step>('phone');
  const [phoneInput, setPhoneInput] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  function switchTo(next: Mode) {
    setMode(next);
    setStep('phone');
    setPassword('');
    setAgain('');
    setCode('');
    setError(undefined);
  }

  function readPhone(): string | null {
    const e164 = normalizeIranMobile(phoneInput);
    if (!e164) setError(errorMessage('PHONE_INVALID'));
    return e164;
  }

  async function run(work: () => Promise<void>, keepBusy = false) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
      if (!keepBusy) setBusy(false);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  function loggedIn(accessToken: string) {
    setAccessToken(accessToken);
    router.replace(nextPath());
  }

  async function requestCode(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const e164 = readPhone();
    if (!e164) return;
    await run(async () => {
      await api.call(authEndpoints.otpRequest, { phone: e164 });
      setPhone(e164);
      setStep('code');
    });
  }

  async function verify(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    await run(async () => {
      const { accessToken } = await api.call(authEndpoints.otpVerify, { phone, code });
      loggedIn(accessToken);
    }, true);
  }

  async function passwordLogin(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const e164 = readPhone();
    if (!e164) return;
    await run(async () => {
      const { accessToken } = await api.call(authEndpoints.passwordLogin, {
        phone: e164,
        password,
      });
      loggedIn(accessToken);
    }, true);
  }

  async function setNewPassword(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(errorMessage('PASSWORD_WEAK'));
      return;
    }
    if (password !== again) {
      setError(t('auth.passwordMismatch'));
      return;
    }
    await run(async () => {
      const { accessToken } = await api.call(authEndpoints.passwordSet, { phone, code, password });
      loggedIn(accessToken);
    }, true);
  }

  const phoneField = (
    <Input
      label={t('auth.phoneLabel')}
      name="phone"
      type="tel"
      inputMode="tel"
      autoComplete={mode === 'otp' ? 'tel' : 'username'}
      dir="ltr"
      placeholder={t('auth.phonePlaceholder')}
      value={phoneInput}
      onChange={(e) => {
        setPhoneInput(e.target.value);
      }}
      error={mode === 'password' ? undefined : error}
      required
    />
  );

  const codeField = (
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
      error={mode === 'otp' ? error : undefined}
      required
    />
  );

  const changePhone = (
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
  );

  return (
    <main className="auth-page mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <Brand />
      <h1 className="text-2xl font-bold">
        {mode === 'set' ? t('auth.setPasswordTitle') : t('auth.loginTitle')}
      </h1>

      {mode !== 'set' ? (
        <div
          className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 text-sm"
          role="group"
          aria-label={t('auth.methodLabel')}
          data-testid="login-methods"
        >
          {(['otp', 'password'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => {
                switchTo(m);
              }}
              className={`rounded-md px-3 py-2 ${
                mode === m ? 'bg-white font-medium text-gray-900 shadow-sm' : 'text-gray-600'
              }`}
              data-testid={`login-method-${m}`}
            >
              {m === 'otp' ? t('auth.methodOtp') : t('auth.methodPassword')}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-sm text-gray-600">{t('auth.setPasswordIntro')}</p>
      )}

      {mode === 'password' ? (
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
              switchTo('set');
            }}
            data-testid="forgot-password"
          >
            {t('auth.forgotPassword')}
          </Button>
        </form>
      ) : step === 'phone' ? (
        <form onSubmit={(e) => void requestCode(e)} className="flex flex-col gap-4" noValidate>
          {phoneField}
          <Button type="submit" loading={busy}>
            {t('auth.sendCode')}
          </Button>
          {mode === 'set' ? (
            <Button
              variant="ghost"
              onClick={() => {
                switchTo('password');
              }}
            >
              {t('auth.backToLogin')}
            </Button>
          ) : null}
        </form>
      ) : mode === 'otp' ? (
        <form onSubmit={(e) => void verify(e)} className="flex flex-col gap-4" noValidate>
          <p className="text-sm text-gray-600">
            {t('auth.codeSentTo', { phone: formatPhoneFa(phone) })}
          </p>
          {codeField}
          <Button type="submit" loading={busy}>
            {t('auth.verify')}
          </Button>
          {changePhone}
        </form>
      ) : (
        <form
          onSubmit={(e) => void setNewPassword(e)}
          className="flex flex-col gap-4"
          noValidate
          data-testid="password-set"
        >
          <p className="text-sm text-gray-600">
            {t('auth.codeSentTo', { phone: formatPhoneFa(phone) })}
          </p>
          {codeField}
          <Input
            label={t('auth.newPasswordLabel')}
            hint={t('auth.newPasswordHint', { min: toFaDigits(PASSWORD_MIN_LENGTH) })}
            name="new-password"
            type="password"
            autoComplete="new-password"
            dir="ltr"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
            }}
            required
          />
          <Input
            label={t('auth.repeatPassword')}
            name="repeat-password"
            type="password"
            autoComplete="new-password"
            dir="ltr"
            value={again}
            onChange={(e) => {
              setAgain(e.target.value);
            }}
            error={error}
            required
          />
          <Button type="submit" loading={busy}>
            {t('auth.savePassword')}
          </Button>
          {changePhone}
        </form>
      )}
      <p className="text-xs text-gray-600" data-testid="login-legal">
        {t('legal.loginNotice')}
      </p>
      <LegalLinks only={['terms', 'privacy']} className="flex gap-4 text-xs" />
    </main>
  );
}
