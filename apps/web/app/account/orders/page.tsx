'use client';
import { type OrderSummary, orderEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Skeleton, formatJalali, formatToman, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { OrderStatusBadge } from '../../../components/orders/OrderDetails';
import { authedCall, messageOf } from '../../../lib/api';
import { useRequireLogin } from '../../../lib/require-login';

/** The buyer's orders across shops (M2.6). */
export default function MyOrdersPage() {
  const ok = useRequireLogin('/account/orders');
  const toast = useToast();
  const [items, setItems] = useState<OrderSummary[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);

  useEffect(() => {
    if (!ok) return;
    authedCall(orderEndpoints.mine)
      .then((r) => {
        setItems(r.items);
        setCursor(r.nextCursor);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
  }, [ok, toast]);

  async function more() {
    if (!cursor) return;
    const r = await authedCall(orderEndpoints.mine, undefined, { query: { cursor } });
    setItems([...(items ?? []), ...r.items]);
    setCursor(r.nextCursor);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <Link href="/account" className="text-sm underline">
        {t('buyer.account')}
      </Link>
      <h1 className="text-xl font-bold">{t('orders.myOrders')}</h1>
      {items === null ? (
        <Skeleton className="h-32 w-full" />
      ) : items.length === 0 ? (
        <div className="account-empty">
          <p>{t('orders.noOrders')}</p>
          <Link href="/search">{t('editorial.explore')}</Link>
        </div>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="my-orders">
          {items.map((o) => (
            <li key={o.id}>
              <Link
                href={`/account/orders/${o.id}`}
                className="flex flex-col gap-1 rounded-xl border border-gray-200 bg-white p-3 text-sm hover:bg-gray-50"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium">{t('orders.orderTitle', { code: o.code })}</span>
                  <OrderStatusBadge status={o.status} />
                </span>
                <span className="text-gray-600">
                  {o.shop.name} · {formatToman(BigInt(o.totalRial))} ·{' '}
                  {formatJalali(new Date(o.createdAt))}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {cursor ? (
        <Button variant="secondary" onClick={() => void more()}>
          {t('directory.more')}
        </Button>
      ) : null}
    </main>
  );
}
