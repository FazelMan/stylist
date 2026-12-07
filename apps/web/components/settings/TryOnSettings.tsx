'use client';
import { type ShopView, type TryonUsage, shopEndpoints, tryonEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, toFaDigits, useToast } from '@stylist/ui';
import { type SubmitEvent, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

/**
 * M1.9 task 1: the seller turns the shopper try-on on or off, sets the monthly cap and whether the
 * product page shows how many tried it; with this month's use and the price of one try-on.
 */
export function TryOnSettings({
  shop,
  canEdit,
  onChange,
}: {
  shop: ShopView;
  canEdit: boolean;
  onChange: (shop: ShopView) => void;
}) {
  const toast = useToast();
  const [enabled, setEnabled] = useState(shop.tryOnEnabled);
  const [cap, setCap] = useState(String(shop.tryOnMonthlyCap));
  const [showCount, setShowCount] = useState(shop.tryOnShowCount);
  const [usage, setUsage] = useState<TryonUsage | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    authedCall(tryonEndpoints.usage, undefined, { params: { shopId: shop.id } })
      .then(setUsage)
      .catch(() => {
        setUsage(null);
      });
  }, [shop.id, shop.tryOnMonthlyCap]);

  const capNumber = Number(cap.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
  const capValid = Number.isInteger(capNumber) && capNumber >= 0 && capNumber <= 100_000;

  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!capValid) return;
    setBusy(true);
    try {
      const updated = await authedCall(
        shopEndpoints.update,
        { tryOnEnabled: enabled, tryOnMonthlyCap: capNumber, tryOnShowCount: showCount },
        { params: { shopId: shop.id } },
      );
      onChange(updated);
      toast.show(t('tryon.saved'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="flex flex-col gap-4 rounded-xl bg-white p-4 shadow-sm sm:p-6"
      data-testid="tryon-settings"
    >
      <h2 className="text-lg font-bold">{t('tryon.settingsTitle')}</h2>
      {usage ? (
        <p className="text-sm text-gray-700" data-testid="tryon-usage">
          {t('tryon.usage', {
            used: toFaDigits(usage.usedThisMonth),
            cap: toFaDigits(usage.monthlyCap),
            cost: toFaDigits(usage.costCredits),
          })}
        </p>
      ) : null}
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
        <fieldset disabled={!canEdit} className="flex flex-col gap-4">
          <label className="flex items-start gap-3 text-sm text-gray-800">
            <input
              type="checkbox"
              className="mt-0.5 size-4"
              checked={enabled}
              onChange={(e) => {
                setEnabled(e.target.checked);
              }}
              data-testid="tryon-enabled"
            />
            {t('tryon.settingsEnabled')}
          </label>
          <Input
            label={t('tryon.settingsCap')}
            hint={t('tryon.settingsCapHint')}
            inputMode="numeric"
            value={cap}
            onChange={(e) => {
              setCap(e.target.value);
            }}
            data-testid="tryon-cap"
          />
          <label className="flex items-start gap-3 text-sm text-gray-800">
            <input
              type="checkbox"
              className="mt-0.5 size-4"
              checked={showCount}
              onChange={(e) => {
                setShowCount(e.target.checked);
              }}
            />
            {t('tryon.settingsShowCount')}
          </label>
        </fieldset>
        {canEdit ? (
          <Button type="submit" loading={busy} disabled={!capValid} data-testid="tryon-save">
            {t('tryon.save')}
          </Button>
        ) : null}
      </form>
    </section>
  );
}
