'use client';
import { DetailFailure } from '../../../../components/DetailFailure';
import { type OrderView, orderEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Skeleton, cn, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { OrderDetails } from '../../../../components/orders/OrderDetails';
import { authedCall, messageOf } from '../../../../lib/api';
import { useRequireLogin } from '../../../../lib/require-login';

function PaymentBanner() {
  const result = useSearchParams().get('payment');
  if (result !== 'ok' && result !== 'failed') return null;
  return (
    <p
      role="status"
      className={cn(
        'rounded-lg p-3 text-sm',
        result === 'ok' ? 'bg-green-50 text-green-900' : 'bg-amber-50 text-amber-900',
      )}
      data-testid="payment-result"
    >
      {result === 'ok' ? t('orders.paymentOk') : t('orders.paymentFailed')}
    </p>
  );
}

/** One of the buyer's orders (M2.6): status, pay again, cancel, rate. */
export default function MyOrderPage() {
  const { id } = useParams<{ id: string }>();
  const ok = useRequireLogin(`/account/orders/${id}`);
  const toast = useToast();
  const [failure, setFailure] = useState<string | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [stars, setStars] = useState(0);
  const [busy, setBusy] = useState(false);
  const params = { orderId: id };

  useEffect(() => {
    if (!ok) return;
    let live = true;
    authedCall(orderEndpoints.get, undefined, { params: { orderId: id } })
      .then((value) => {
        if (live) setOrder(value);
      })
      .catch((err: unknown) => {
        if (live) setFailure(messageOf(err));
      });
    return () => {
      live = false;
    };
  }, [ok, id]);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <Link href="/account/orders" className="text-sm underline">
        {t('orders.myOrders')}
      </Link>
      <Suspense fallback={null}>
        <PaymentBanner />
      </Suspense>
      {failure ? (
        <DetailFailure message={failure} back="/account/orders" />
      ) : order ? (
        <OrderDetails order={order}>
          <div className="flex flex-wrap gap-2">
            {order.actions.pay ? (
              <Button
                loading={busy}
                onClick={() =>
                  void act(async () => {
                    const r = await authedCall(orderEndpoints.pay, {}, { params });
                    window.location.assign(r.payUrl);
                  })
                }
                data-testid="order-pay"
              >
                {t('orders.pay')}
              </Button>
            ) : null}
            {order.actions.cancel ? (
              <Button
                variant="secondary"
                loading={busy}
                onClick={() =>
                  void act(async () => {
                    setOrder(await authedCall(orderEndpoints.cancel, {}, { params }));
                    toast.show(t('orders.canceled'), 'success');
                  })
                }
                data-testid="order-cancel"
              >
                {t('orders.cancel')}
              </Button>
            ) : null}
          </div>
          {order.actions.rate ? (
            <section className="flex flex-col gap-2" data-testid="order-rate">
              <h2 className="font-medium">{t('orders.rateTitle')}</h2>
              <div className="flex gap-1" role="radiogroup" aria-label={t('orders.rateTitle')}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={stars === n}
                    aria-label={t('orders.star', { n: toFaDigits(n) })}
                    onClick={() => {
                      setStars(n);
                    }}
                    className="min-h-11 min-w-11 text-2xl"
                    data-testid={`order-star-${String(n)}`}
                  >
                    {n <= stars ? '★' : '☆'}
                  </button>
                ))}
              </div>
              <Button
                className="self-start"
                loading={busy}
                disabled={stars === 0}
                onClick={() =>
                  void act(async () => {
                    setOrder(await authedCall(orderEndpoints.rate, { stars }, { params }));
                    toast.show(t('orders.thanks'), 'success');
                  })
                }
                data-testid="order-rate-send"
              >
                {t('orders.rate')}
              </Button>
            </section>
          ) : order.rating ? (
            <p className="text-sm">{t('orders.rated', { stars: toFaDigits(order.rating) })}</p>
          ) : null}
        </OrderDetails>
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </main>
  );
}
