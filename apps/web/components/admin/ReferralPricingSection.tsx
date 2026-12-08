'use client';
import { REFERRAL_MODELS, type ReferralPricing, referralEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Skeleton, toFaDigits } from '@stylist/ui';
import { useCallback, useState } from 'react';
import { messageOf } from '../../lib/api';
import { toLatinDigits, useAdmin, useAdminData } from '../../lib/admin';
import { Section } from './CreditsNav';

const label = (key: string) => t(`admin.referrals.${key}` as MessageKey);
/** Rial in the API, toman in the UI (rule 4). */
const toToman = (rial: string) => (BigInt(rial) / 10n).toString();
const digits = (s: string) => toLatinDigits(s).replace(/[^\d]/g, '').slice(0, 14) || '0';

/**
 * M2.9 (ADR 0028): the price model of order clicks from public search [مدل قیمت پیکربندی].
 * SUPER_ADMIN with step-up saves; every change is in the audit log. The note restates the
 * neutrality rule: the fee never changes ranking.
 */
export function ReferralPricingSection() {
  const { call, canChange } = useAdmin();
  const fetcher = useCallback(() => call(referralEndpoints.pricing), [call]);
  const { data, error, setData } = useAdminData(fetcher);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);

  if (!data) {
    return error ? (
      <p role="alert" className="text-sm text-red-700">
        {error}
      </p>
    ) : (
      <Skeleton className="h-24" />
    );
  }
  const set = (patch: Partial<ReferralPricing>) => {
    setData({ ...data, ...patch });
  };
  const ro = !canChange;

  async function save() {
    if (!data) return;
    setBusy(true);
    setMessage(null);
    try {
      setData(await call(referralEndpoints.setPricing, data));
      setMessage({ text: label('saved'), ok: true });
    } catch (err) {
      setMessage({ text: messageOf(err), ok: false });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={label('title')} testId="referral-pricing">
      <p className="text-xs text-gray-600">{label('neutrality')}</p>
      <fieldset className="flex flex-wrap gap-3 text-sm" disabled={ro}>
        <legend className="mb-1 text-gray-700">{label('model')}</legend>
        {REFERRAL_MODELS.map((m) => (
          <label key={m} className="flex items-center gap-1">
            <input
              type="radio"
              name="referral-model"
              checked={data.model === m}
              onChange={() => {
                set({ model: m });
              }}
              data-testid={`referral-model-${m}`}
            />
            {label(`models.${m}`)}
          </label>
        ))}
      </fieldset>
      {data.model === 'CPC' ? (
        <Input
          label={label('cpc')}
          inputMode="numeric"
          disabled={ro}
          value={toFaDigits(toToman(data.cpcRial))}
          onChange={(e) => {
            set({ cpcRial: (BigInt(digits(e.target.value)) * 10n).toString() });
          }}
          data-testid="referral-cpc"
        />
      ) : null}
      {data.model === 'COMMISSION' ? (
        <Input
          label={label('commission')}
          inputMode="decimal"
          disabled={ro}
          value={toFaDigits((data.commissionBps / 100).toString())}
          onChange={(e) => {
            const pct = Number(toLatinDigits(e.target.value).replace(/[^\d.]/g, '')) || 0;
            set({ commissionBps: Math.min(3000, Math.round(pct * 100)) });
          }}
          data-testid="referral-commission"
        />
      ) : null}
      {data.model !== 'OFF' ? (
        <>
          <Input
            label={label('cap')}
            inputMode="numeric"
            disabled={ro}
            value={toFaDigits(toToman(data.dailyCapRial))}
            onChange={(e) => {
              set({ dailyCapRial: (BigInt(digits(e.target.value)) * 10n).toString() });
            }}
          />
          <Input
            label={label('window')}
            inputMode="numeric"
            disabled={ro}
            value={toFaDigits(data.windowHours)}
            onChange={(e) => {
              const h = Number(digits(e.target.value));
              set({ windowHours: Math.min(168, Math.max(1, h)) });
            }}
          />
        </>
      ) : null}
      {message ? (
        <p role="status" className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-700'}`}>
          {message.text}
        </p>
      ) : null}
      {canChange ? (
        <Button loading={busy} onClick={() => void save()} data-testid="referral-save">
          {label('save')}
        </Button>
      ) : null}
    </Section>
  );
}
