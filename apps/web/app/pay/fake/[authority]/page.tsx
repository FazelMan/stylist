'use client';
import { creditEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Skeleton, formatToman } from '@stylist/ui';
import { notFound, useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, messageOf } from '../../../../lib/api';

interface View {
  amountRial: string;
  state: 'PENDING' | 'PAID' | 'CANCELED';
}

/**
 * The fake payment gateway (development only, Q117). The API answers 404 for it unless
 * PAYMENT_GATEWAY=fake outside production, so in production this page is a 404.
 */
export default function FakeGatewayPage() {
  const { authority } = useParams<{ authority: string }>();
  const [view, setView] = useState<View | null | 'missing'>(null);
  const [busy, setBusy] = useState<'OK' | 'NOK' | null>(null);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;
    api
      .call(creditEndpoints.fakePayment, undefined, { params: { authority } })
      .then((v) => {
        if (!cancelled) setView(v);
      })
      .catch(() => {
        if (!cancelled) setView('missing');
      });
    return () => {
      cancelled = true;
    };
  }, [authority]);

  if (view === 'missing') notFound();

  async function finish(result: 'OK' | 'NOK') {
    setBusy(result);
    setError(undefined);
    try {
      const { callbackUrl } = await api.call(
        creditEndpoints.fakeComplete,
        { result },
        { params: { authority } },
      );
      window.location.assign(callbackUrl);
    } catch (err) {
      setError(messageOf(err));
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 p-6">
      <h1 className="text-xl font-bold">{t('pay.fakeTitle')}</h1>
      <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t('pay.fakeNotice')}</p>
      {view === null ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <>
          <p className="text-lg" data-testid="fake-amount">
            {t('pay.amount', { amount: formatToman(BigInt(view.amountRial)) })}
          </p>
          {view.state !== 'PENDING' ? (
            <p className="text-sm text-gray-600">{t('pay.done')}</p>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button
              className="flex-1"
              loading={busy === 'OK'}
              disabled={busy !== null || view.state !== 'PENDING'}
              onClick={() => void finish('OK')}
            >
              {t('pay.pay')}
            </Button>
            <Button
              variant="secondary"
              className="flex-1"
              loading={busy === 'NOK'}
              disabled={busy !== null || view.state !== 'PENDING'}
              onClick={() => void finish('NOK')}
            >
              {t('pay.cancel')}
            </Button>
          </div>
        </>
      )}
    </main>
  );
}
