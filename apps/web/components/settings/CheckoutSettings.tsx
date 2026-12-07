'use client';
import { type ShopView, shopEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { useToast } from '@stylist/ui';
import { useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

/** M2.6 (ADR 0025): the owner switches cart and order on the storefront on or off. */
export function CheckoutSettings({
  shop,
  canEdit,
  onChange,
}: {
  shop: ShopView;
  canEdit: boolean;
  onChange: (shop: ShopView) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function toggle(next: boolean) {
    setBusy(true);
    try {
      onChange(
        await authedCall(
          shopEndpoints.update,
          { checkoutEnabled: next },
          { params: { shopId: shop.id } },
        ),
      );
      toast.show(t('common.saved'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm sm:p-6">
      <label className="flex items-start gap-3 text-sm font-medium text-gray-800">
        <input
          type="checkbox"
          className="mt-0.5 size-5"
          checked={shop.checkoutEnabled}
          disabled={!canEdit || busy}
          onChange={(e) => void toggle(e.target.checked)}
          data-testid="checkout-enabled"
        />
        {t('shop.checkoutEnabled')}
      </label>
      <p className="text-xs text-gray-600">{t('shop.checkoutHint')}</p>
    </section>
  );
}
