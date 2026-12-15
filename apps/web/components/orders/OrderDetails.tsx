'use client';
import type { OrderView } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { formatJalali, formatPhoneFa, formatToman, toFaDigits } from '@stylist/ui';
import type { ReactNode } from 'react';

const STATUS_COLOR: Record<OrderView['status'], string> = {
  PENDING_PAYMENT: 'bg-amber-100 text-amber-900',
  PLACED: 'bg-blue-100 text-blue-900',
  CONFIRMED: 'bg-indigo-100 text-indigo-900',
  SHIPPED: 'bg-purple-100 text-purple-900',
  DELIVERED: 'bg-green-100 text-green-900',
  CANCELED: 'bg-gray-200 text-gray-800',
};

export function OrderStatusBadge({ status }: { status: OrderView['status'] }) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_COLOR[status]}`}
      data-testid="order-status"
    >
      {t(`orders.statuses.${status}`)}
    </span>
  );
}

/** One order (M2.6): lines, totals, recipient and the reader's actions (buyer or seller). */
export function OrderDetails({ order, children }: { order: OrderView; children?: ReactNode }) {
  return (
    <article
      className="order-paper flex flex-col gap-4 rounded-xl bg-white p-4 shadow-sm"
      data-testid="order"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-bold">{t('orders.orderTitle', { code: order.code })}</h1>
        <OrderStatusBadge status={order.status} />
      </header>
      <p className="text-sm text-gray-700">
        {t('orders.orderFromShop', { shop: order.shop.name })} ·{' '}
        {t(`orders.payment.${order.paymentMethod}`)}
      </p>
      <p className="text-xs text-gray-600">
        {t('orders.createdAt', { date: formatJalali(new Date(order.createdAt), true) })}
        {order.paidAt
          ? ` · ${t('orders.paidAt', { date: formatJalali(new Date(order.paidAt), true) })}`
          : ''}
      </p>
      <section className="flex flex-col gap-2">
        <h2 className="font-medium">{t('orders.items')}</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {order.items.map((i) => (
            <li
              key={i.variantId}
              className="flex flex-wrap justify-between gap-2"
              data-testid="order-item"
            >
              <span>
                {i.title} · {i.colorName} · {toFaDigits(i.size)} × {toFaDigits(i.quantity)}
              </span>
              <span>{formatToman(BigInt(i.unitPriceRial) * BigInt(i.quantity))}</span>
            </li>
          ))}
        </ul>
        <p className="font-bold" data-testid="order-total">
          {t('orders.itemsTotal', { price: formatToman(BigInt(order.totalRial)) })}
        </p>
      </section>
      <section className="flex flex-col gap-1 text-sm">
        <h2 className="font-medium">{t('orders.recipient')}</h2>
        <p>
          {order.recipient.recipientName} ·{' '}
          <span dir="ltr">{formatPhoneFa(order.recipient.phone)}</span>
        </p>
        <p>
          {order.recipient.province}، {order.recipient.city}، {order.recipient.address}
        </p>
        <p>{toFaDigits(order.recipient.postalCode)}</p>
        {order.note ? <p className="text-gray-700">{order.note}</p> : null}
      </section>
      {children}
    </article>
  );
}
