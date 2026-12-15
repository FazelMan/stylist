'use client';
import { DetailFailure } from '../../../../components/DetailFailure';
import { type OrderView, orderEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Skeleton, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { OrderDetails } from '../../../../components/orders/OrderDetails';
import { authedCall, messageOf } from '../../../../lib/api';
import { useShop } from '../../../../lib/dashboard-context';

/** One storefront order for the seller (M2.6): the status moves forward only. */
export default function SellerOrderPage() {
  const { id } = useParams<{ id: string }>();
  const shop = useShop();
  const toast = useToast();
  const [failure, setFailure] = useState<string | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  const [busy, setBusy] = useState(false);
  const params = { shopId: shop.id, orderId: id };

  useEffect(() => {
    if (shop.role === 'VIEWER') return;
    let live = true;
    authedCall(orderEndpoints.shopGet, undefined, { params: { shopId: shop.id, orderId: id } })
      .then((value) => {
        if (live) setOrder(value);
      })
      .catch((err: unknown) => {
        if (live) setFailure(messageOf(err));
      });
    return () => {
      live = false;
    };
  }, [shop.id, shop.role, id]);

  async function move(status: OrderView['status']) {
    setBusy(true);
    try {
      setOrder(await authedCall(orderEndpoints.shopStatus, { status }, { params }));
      toast.show(t('orders.seller.moved'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Link href="/dashboard/orders" className="text-sm underline">
        {t('orders.seller.back')}
      </Link>
      {shop.role === 'VIEWER' ? (
        <p role="status">{t('common.readOnly')}</p>
      ) : failure ? (
        <DetailFailure message={failure} back="/dashboard/orders" />
      ) : order ? (
        <OrderDetails order={order}>
          {order.actions.next.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {order.actions.next.map((s) => (
                <Button
                  key={s}
                  variant={s === 'CANCELED' ? 'secondary' : 'primary'}
                  loading={busy}
                  onClick={() => void move(s)}
                  data-testid={`order-move-${s}`}
                >
                  {t('orders.seller.moveTo', { status: t(`orders.statuses.${s}`) })}
                </Button>
              ))}
            </div>
          ) : null}
        </OrderDetails>
      ) : (
        <Skeleton className="h-64 w-full" />
      )}
    </div>
  );
}
