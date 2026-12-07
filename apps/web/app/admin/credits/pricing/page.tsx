'use client';
import { type Pricing, adminCreditEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Select } from '@stylist/ui';
import { type SubmitEvent, useCallback, useState } from 'react';
import { CreditsNav, Section } from '../../../../components/admin/CreditsNav';
import { messageOf } from '../../../../lib/api';
import { toLatinDigits, useAdmin, useAdminData } from '../../../../lib/admin';

type Payer = Pricing['tryonPayer'];
const PAYERS: Payer[] = ['SHOP', 'USER', 'SHOP_THEN_USER'];
const payerOptions = PAYERS.map((p) => ({ value: p, label: t(`admin.credits.payer${p}`) }));
const asPayer = (v: string): Payer => PAYERS.find((p) => p === v) ?? 'SHOP';

/** Integer from any digits, or NaN. */
const int = (s: string) => {
  const clean = toLatinDigits(s.trim()).replace(/[,٬]/g, '');
  return /^\d+$/.test(clean) ? Number(clean) : Number.NaN;
};

/** Prices and policies (docs/07 §5.1 item 9). Package prices are typed in toman, stored in rial. */
export default function PricingPage() {
  const { call } = useAdmin();
  const fetcher = useCallback(() => call(adminCreditEndpoints.pricing), [call]);
  const { data, error } = useAdminData(fetcher);
  return (
    <div className="flex flex-col gap-4">
      <CreditsNav />
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {data ? <PricingForm initial={data} /> : null}
    </div>
  );
}

function PricingForm({ initial }: { initial: Pricing }) {
  const { call, canChange } = useAdmin();
  const [costs, setCosts] = useState(
    Object.fromEntries(Object.entries(initial.costs).map(([k, v]) => [k, String(v)])),
  );
  const [fields, setFields] = useState({
    cacheHitCost: String(initial.cacheHitCost),
    tryonShopDailyQuota: String(initial.tryonShopDailyQuota),
    lowBalanceAt: String(initial.lowBalanceAt),
    confirmTypingAbove: String(initial.confirmTypingAbove),
  });
  const [unitNameFa, setUnitNameFa] = useState(initial.unitNameFa);
  const [tryonPayer, setTryonPayer] = useState<Payer>(initial.tryonPayer);
  const [byShop, setByShop] = useState(Object.entries(initial.tryonPayerByShop));
  const [newShop, setNewShop] = useState('');
  const [packages, setPackages] = useState(
    initial.packages.map((p) => ({
      ...p,
      credits: String(p.credits),
      toman: (BigInt(p.priceRial) / 10n).toString(),
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const numbers = [
      ...Object.values(costs),
      ...Object.values(fields),
      ...packages.flatMap((p) => [p.credits, p.toman]),
    ].map(int);
    if (numbers.some((n) => Number.isNaN(n))) {
      setError(t('errors.VALIDATION_FAILED'));
      return;
    }
    const body: Pricing = {
      costs: Object.fromEntries(Object.entries(costs).map(([k, v]) => [k, int(v)])),
      cacheHitCost: int(fields.cacheHitCost),
      tryonPayer,
      tryonPayerByShop: Object.fromEntries(byShop),
      tryonShopDailyQuota: int(fields.tryonShopDailyQuota),
      lowBalanceAt: int(fields.lowBalanceAt),
      confirmTypingAbove: int(fields.confirmTypingAbove),
      unitNameFa: unitNameFa.trim(),
      packages: packages.map((p) => ({
        id: p.id,
        credits: int(p.credits),
        priceRial: (BigInt(int(p.toman)) * 10n).toString(),
        ...(p.placeholder ? { placeholder: true } : {}),
      })),
    };
    setBusy(true);
    try {
      await call(adminCreditEndpoints.setPricing, body);
      setSaved(true);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const num = (label: string, value: string, onChange: (v: string) => void, testId?: string) => (
    <Input
      label={label}
      value={value}
      onChange={(e) => {
        onChange(e.target.value);
      }}
      inputMode="numeric"
      dir="ltr"
      disabled={!canChange}
      data-testid={testId}
    />
  );

  return (
    <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" data-testid="pricing-form">
      <Section title={t('admin.credits.costs')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Object.entries(costs).map(([type, v]) =>
            num(t(`credits.jobTypes.${type}` as MessageKey), v, (x) => {
              setCosts((c) => ({ ...c, [type]: x }));
            }),
          )}
          {num(t('admin.credits.cacheHitCost'), fields.cacheHitCost, (x) => {
            setFields((f) => ({ ...f, cacheHitCost: x }));
          })}
        </div>
      </Section>
      <Section title={t('admin.credits.tryonPayer')}>
        <Select
          label={t('admin.credits.tryonPayer')}
          value={tryonPayer}
          disabled={!canChange}
          onChange={(e) => {
            setTryonPayer(asPayer(e.target.value));
          }}
          options={payerOptions}
        />
        {num(t('admin.credits.tryonShopDailyQuota'), fields.tryonShopDailyQuota, (x) => {
          setFields((f) => ({ ...f, tryonShopDailyQuota: x }));
        })}
        <h3 className="text-sm font-medium">{t('admin.credits.tryonPayerByShop')}</h3>
        <ul className="flex flex-col gap-2">
          {byShop.map(([shopId, payer], i) => (
            <li key={shopId} className="flex items-end gap-2">
              <span className="flex-1 truncate font-mono text-xs" dir="ltr">
                {shopId}
              </span>
              <Select
                label={t('admin.credits.tryonPayer')}
                value={payer}
                disabled={!canChange}
                onChange={(e) => {
                  const next = asPayer(e.target.value);
                  setByShop((rows) => rows.map((r, j) => (j === i ? [shopId, next] : r)));
                }}
                options={payerOptions}
              />
              {canChange ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setByShop((rows) => rows.filter((_, j) => j !== i));
                  }}
                >
                  {t('admin.credits.remove')}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
        {canChange ? (
          <div className="flex items-end gap-2">
            <Input
              label={t('admin.credits.shopId')}
              value={newShop}
              onChange={(e) => {
                setNewShop(e.target.value);
              }}
              dir="ltr"
            />
            <Button
              variant="secondary"
              onClick={() => {
                const id = newShop.trim();
                if (id && !byShop.some(([s]) => s === id))
                  setByShop((rows) => [...rows, [id, 'USER']]);
                setNewShop('');
              }}
            >
              {t('admin.credits.add')}
            </Button>
          </div>
        ) : null}
      </Section>
      <Section title={t('admin.credits.pricing')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {num(t('admin.credits.lowBalanceAt'), fields.lowBalanceAt, (x) => {
            setFields((f) => ({ ...f, lowBalanceAt: x }));
          })}
          {num(
            t('admin.credits.confirmTypingAbove'),
            fields.confirmTypingAbove,
            (x) => {
              setFields((f) => ({ ...f, confirmTypingAbove: x }));
            },
            'pricing-confirm-typing',
          )}
          <Input
            label={t('admin.credits.unitNameFa')}
            value={unitNameFa}
            disabled={!canChange}
            onChange={(e) => {
              setUnitNameFa(e.target.value);
            }}
          />
        </div>
      </Section>
      <Section title={t('admin.credits.packages')}>
        <ul className="flex flex-col gap-2">
          {packages.map((p, i) => (
            <li key={p.id} className="grid grid-cols-2 gap-2">
              {num(`${t('admin.credits.packageCredits')} (${p.id})`, p.credits, (x) => {
                setPackages((rows) => rows.map((r, j) => (j === i ? { ...r, credits: x } : r)));
              })}
              {num(t('admin.credits.packagePrice'), p.toman, (x) => {
                setPackages((rows) => rows.map((r, j) => (j === i ? { ...r, toman: x } : r)));
              })}
            </li>
          ))}
        </ul>
      </Section>
      <p className="text-xs text-gray-500">{t('admin.credits.pricingNote')}</p>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="text-sm text-green-700">
          {t('admin.credits.saved')}
        </p>
      ) : null}
      {canChange ? (
        <Button type="submit" loading={busy} data-testid="pricing-save">
          {t('admin.credits.save')}
        </Button>
      ) : null}
    </form>
  );
}
