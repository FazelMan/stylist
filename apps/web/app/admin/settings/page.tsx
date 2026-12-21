'use client';
import {
  type AdminPlan,
  type Features,
  type ProviderOverrides,
  adminOpsEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Skeleton, formatJalali, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { Section } from '../../../components/admin/CreditsNav';
import { ReferralPricingSection } from '../../../components/admin/ReferralPricingSection';
import { messageOf } from '../../../lib/api';
import { parseAmount, useAdmin, useAdminData } from '../../../lib/admin';

const PROVIDERS = ['openrouter', 'apinex', 'local_gpu'] as const;
// M4.1: the domestic GPU provider is off in providers.yaml until it is deployed and benchmarked.
const OFF_BY_DEFAULT: readonly string[] = ['local_gpu'];
const FEATURES = ['tryon', 'photoshoot', 'woo', 'storefrontReports', 'publicSearch'] as const;
const label = (key: string) => t(`admin.settings.${key}` as MessageKey);
/** Rial in the database, toman in the UI (rule 4). */
const toToman = (rial: string) => (BigInt(rial) / 10n).toString();
const toRial = (toman: number) => (BigInt(toman) * 10n).toString();

function Toggle({
  checked,
  onChange,
  disabled,
  children,
  testId,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled: boolean;
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span>{children}</span>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.checked);
        }}
        className="h-5 w-5"
        data-testid={testId}
      />
    </label>
  );
}

/** Plans, feature flags and provider switches; QC thresholds and routing shown only (rule 12). */
export default function SettingsPage() {
  const { call, canChange } = useAdmin();
  const fetcher = useCallback(() => call(adminOpsEndpoints.settings), [call]);
  const { data, error: loadError, setData } = useAdminData(fetcher);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ part: string; text: string; ok: boolean } | null>(null);

  if (!data) {
    return loadError ? (
      <p role="alert" className="text-sm text-red-700">
        {loadError}
      </p>
    ) : (
      <Skeleton className="h-40" />
    );
  }

  async function save(part: 'plans' | 'features' | 'providers') {
    if (!data) return;
    setBusy(part);
    setMessage(null);
    try {
      if (part === 'plans') await call(adminOpsEndpoints.setPlans, { plans: data.plans });
      if (part === 'features') await call(adminOpsEndpoints.setFeatures, data.features);
      if (part === 'providers') await call(adminOpsEndpoints.setProviders, data.providers);
      setMessage({ part, text: label('saved'), ok: true });
    } catch (err) {
      setMessage({ part, text: messageOf(err), ok: false });
    } finally {
      setBusy(null);
    }
  }

  const status = (part: string) =>
    message?.part === part ? (
      <p
        role={message.ok ? 'status' : 'alert'}
        className={message.ok ? 'text-sm text-green-700' : 'text-sm text-red-700'}
      >
        {message.text}
      </p>
    ) : null;

  const setPlan = (code: string, patch: Partial<AdminPlan>) => {
    setData({ ...data, plans: data.plans.map((p) => (p.code === code ? { ...p, ...patch } : p)) });
  };
  const setFeature = (k: keyof Features, v: boolean) => {
    setData({ ...data, features: { ...data.features, [k]: v } });
  };
  const setProvider = (
    p: (typeof PROVIDERS)[number],
    k: 'enabled' | 'allows_personal_images',
    v: boolean,
  ) => {
    const next: ProviderOverrides = { ...data.providers, [p]: { ...data.providers[p], [k]: v } };
    setData({ ...data, providers: next });
  };
  const ro = !canChange;

  return (
    <div className="flex flex-col gap-4" data-testid="settings-page">
      {canChange && (
        <div className="grid gap-2 sm:grid-cols-2">
          <Link href="/admin/ai-accounts" className="rounded-xl border p-4 text-brand-700">
            {t('admin.aiAccounts.title')}
          </Link>
          <Link href="/admin/connectivity" className="rounded-xl border p-4 text-brand-700">
            {t('admin.connectivity.title')}
          </Link>
        </div>
      )}
      <Section title={label('plans')}>
        <p className="text-sm text-gray-500">
          <Link href="/admin/credits/pricing" className="text-brand-700">
            {label('pricing')}
          </Link>
        </p>
        {data.plans.map((p) => (
          <fieldset
            key={p.code}
            className="flex flex-col gap-2 border-t border-gray-100 pt-2"
            disabled={ro}
          >
            <legend className="text-xs text-gray-500" dir="ltr">
              {p.code}
            </legend>
            <Input
              label={label('planName')}
              value={p.nameFa}
              onChange={(e) => {
                setPlan(p.code, { nameFa: e.target.value });
              }}
            />
            <Input
              label={label('planPrice')}
              inputMode="numeric"
              value={toFaDigits(toToman(p.priceRial))}
              onChange={(e) => {
                const n = parseAmount(e.target.value || '0');
                if (n !== null) setPlan(p.code, { priceRial: toRial(n) });
              }}
              data-testid={`plan-price-${p.code}`}
            />
            <Input
              label={label('planCredits')}
              inputMode="numeric"
              value={toFaDigits(p.monthlyCredits)}
              onChange={(e) => {
                const n = parseAmount(e.target.value || '0');
                if (n !== null) setPlan(p.code, { monthlyCredits: n });
              }}
            />
            <Input
              label={label('planDiscount')}
              inputMode="numeric"
              value={toFaDigits(p.discountPct)}
              onChange={(e) => {
                const n = parseAmount(e.target.value || '0');
                if (n !== null) setPlan(p.code, { discountPct: n });
              }}
            />
            <Toggle
              checked={p.placeholder}
              disabled={ro}
              onChange={(v) => {
                setPlan(p.code, { placeholder: v });
              }}
            >
              {label('planPlaceholder')}
            </Toggle>
            <Toggle
              checked={p.active}
              disabled={ro}
              onChange={(v) => {
                setPlan(p.code, { active: v });
              }}
            >
              {label('planActive')}
            </Toggle>
          </fieldset>
        ))}
        {status('plans')}
        {canChange && data.plans.length > 0 ? (
          <Button
            loading={busy === 'plans'}
            onClick={() => void save('plans')}
            data-testid="plans-save"
          >
            {label('save')}
          </Button>
        ) : null}
      </Section>

      <Section title={label('features')}>
        <p className="text-xs text-gray-500">{label('featuresNote')}</p>
        {FEATURES.map((f) => (
          <Toggle
            key={f}
            checked={data.features[f]}
            disabled={ro}
            onChange={(v) => {
              setFeature(f, v);
            }}
            testId={`feature-${f}`}
          >
            {label(`feature${f}`)}
          </Toggle>
        ))}
        {status('features')}
        {canChange ? (
          <Button
            loading={busy === 'features'}
            onClick={() => void save('features')}
            data-testid="features-save"
          >
            {label('save')}
          </Button>
        ) : null}
      </Section>

      <Section title={label('providers')}>
        <p className="text-xs text-gray-500">{label('providersNote')}</p>
        {PROVIDERS.map((p) => (
          <div key={p} className="flex flex-col gap-1 border-t border-gray-100 pt-2">
            <span className="font-medium" dir="ltr">
              {p}
            </span>
            <Toggle
              checked={data.providers[p]?.enabled ?? !OFF_BY_DEFAULT.includes(p)}
              disabled={ro}
              onChange={(v) => {
                setProvider(p, 'enabled', v);
              }}
              testId={`provider-${p}-enabled`}
            >
              {label('providerEnabled')}
            </Toggle>
            <Toggle
              checked={data.providers[p]?.allows_personal_images !== false}
              disabled={ro}
              onChange={(v) => {
                setProvider(p, 'allows_personal_images', v);
              }}
            >
              {label('providerPersonal')}
            </Toggle>
          </div>
        ))}
        {status('providers')}
        {canChange ? (
          <Button
            loading={busy === 'providers'}
            onClick={() => void save('providers')}
            data-testid="providers-save"
          >
            {label('save')}
          </Button>
        ) : null}
      </Section>

      <Section title={label('ai')}>
        <p className="text-xs text-gray-500">{label('aiNote')}</p>
        <ul className="flex flex-col divide-y divide-gray-100 text-xs" dir="ltr">
          {data.ai.versions.map((v) => (
            <li
              key={`${v.routerConfigVersion}-${v.qcConfigVersion}-${v.promptVersion ?? ''}`}
              className="py-1"
            >
              router {v.routerConfigVersion} · qc {v.qcConfigVersion} · prompt{' '}
              {v.promptVersion ?? '—'} ·{' '}
              <span dir="rtl">{formatJalali(new Date(v.lastSeenAt), true)}</span>
            </li>
          ))}
        </ul>
        <div className="text-sm">
          {label('routing')}:{' '}
          {data.ai.routingOverrides === null ? (
            label('none')
          ) : (
            <pre dir="ltr" className="overflow-auto rounded bg-gray-50 p-2 text-xs">
              {JSON.stringify(data.ai.routingOverrides, null, 2)}
            </pre>
          )}
        </div>
      </Section>

      <ReferralPricingSection />
    </div>
  );
}
