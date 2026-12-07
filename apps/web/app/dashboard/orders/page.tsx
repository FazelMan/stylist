'use client';
import {
  ORDER_STATUSES,
  type OrderStatus,
  type OrderSummary,
  orderEndpoints,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Select, Skeleton, formatJalali, formatToman, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { OrderStatusBadge } from '../../../components/orders/OrderDetails';
import { authedCall, messageOf } from '../../../lib/api';
import { useShop } from '../../../lib/dashboard-context';

/** The seller's storefront orders (M2.6, ADR 0025); EDITOR and up. */
export default function SellerOrdersPage() {
  const shop = useShop();
  const toast = useToast();
  const [status, setStatus] = useState<OrderStatus | ''>('');
  const [items, setItems] = useState<OrderSummary[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const canRead = shop.role !== 'VIEWER';

  useEffect(() => {
    if (!canRead) return;
    authedCall(orderEndpoints.shopList, undefined, {
      params: { shopId: shop.id },
      query: status ? { status } : {},
    })
      .then((r) => {
        setItems(r.items);
        setCursor(r.nextCursor);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
  }, [shop.id, status, canRead, toast]);

  async function more() {
    if (!cursor) return;
    const r = await authedCall(orderEndpoints.shopList, undefined, {
      params: { shopId: shop.id },
      query: { cursor, ...(status ? { status } : {}) },
    });
    setItems([...(items ?? []), ...r.items]);
    setCursor(r.nextCursor);
  }

  return (
    <section className="flex flex-col gap-4 rounded-xl bg-white p-4 shadow-sm sm:p-6">
      <h1 className="text-xl font-bold">{t('orders.seller.title')}</h1>
      <p className="text-sm text-gray-600">{t('orders.seller.intro')}</p>
      {!shop.checkoutEnabled ? (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t('orders.seller.checkoutOff')}{' '}
          <Link href="/dashboard/settings/shop" className="underline">
            {t('dashboard.settingsShop')}
          </Link>
        </p>
      ) : null}
      {!canRead ? (
        <p className="text-sm text-gray-600">{t('common.readOnly')}</p>
      ) : (
        <>
          <Select
            label={t('orders.status')}
            value={status}
            options={[
              { value: '', label: t('orders.seller.all') },
              ...ORDER_STATUSES.map((s) => ({ value: s, label: t(`orders.statuses.${s}`) })),
            ]}
            onChange={(e) => {
              setStatus(e.target.value as OrderStatus | '');
            }}
          />
          {items === null ? (
            <Skeleton className="h-32 w-full" />
          ) : items.length === 0 ? (
            <p className="text-sm text-gray-700">{t('orders.seller.empty')}</p>
          ) : (
            <ul className="flex flex-col gap-2" data-testid="seller-orders">
              {items.map((o) => (
                <li key={o.id}>
                  <Link
                    href={`/dashboard/orders/${o.id}`}
                    className="flex flex-col gap-1 rounded-lg border border-gray-200 p-3 text-sm hover:bg-gray-50"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium">
                        {t('orders.orderTitle', { code: o.code })}
                      </span>
                      <OrderStatusBadge status={o.status} />
                    </span>
                    <span className="text-gray-600">
                      {formatToman(BigInt(o.totalRial))} · {t(`orders.payment.${o.paymentMethod}`)}{' '}
                      · {formatJalali(new Date(o.createdAt), true)}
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
        </>
      )}
    </section>
  );
}
