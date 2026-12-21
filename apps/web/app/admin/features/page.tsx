'use client';
import {
  type AdminFeaturesView,
  type FeatureChangeBody,
  type FeatureReadiness,
  featureEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Skeleton } from '@stylist/ui';
import { useCallback, useState } from 'react';
import { messageOf } from '../../../lib/api';
import { useAdmin, useAdminData } from '../../../lib/admin';

type Feature = AdminFeaturesView['features'][number];
type Choice = boolean | null;

const tf = (key: string) => t(`admin.features.${key}` as MessageKey);
const BADGE: Record<FeatureReadiness, string> = {
  READY: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  BETA: 'bg-amber-50 text-amber-900 border-amber-200',
  NOT_READY: 'bg-neutral-100 text-neutral-700 border-neutral-300',
};

/** Three-way switch: on, off, or no switch here (the next level decides). */
function Tri({
  value,
  onChange,
  disabled,
  allowInherit,
  testId,
}: {
  value: Choice;
  onChange: (v: Choice) => void;
  disabled: boolean;
  allowInherit: boolean;
  testId: string;
}) {
  const options: { v: Choice; label: string }[] = [
    ...(allowInherit ? [{ v: null, label: tf('inherit') }] : []),
    { v: true, label: tf('on') },
    { v: false, label: tf('off') },
  ];
  return (
    <div
      role="radiogroup"
      className="inline-flex overflow-hidden rounded-md border"
      data-testid={testId}
    >
      {options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          role="radio"
          aria-checked={value === o.v}
          disabled={disabled}
          onClick={() => {
            if (value !== o.v) onChange(o.v);
          }}
          className={`min-h-9 px-3 text-xs ${
            value === o.v ? 'bg-neutral-900 text-white' : 'bg-white text-neutral-700'
          } disabled:opacity-60`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** ADR 0074: feature readiness and switches for the platform, one shop or one user. */
export default function FeaturesPage() {
  const { call } = useAdmin();
  const fetcher = useCallback(() => call(featureEndpoints.adminView), [call]);
  const { data, error: loadError, setData } = useAdminData(fetcher);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [shopId, setShopId] = useState('');
  const [userId, setUserId] = useState('');

  if (!data) {
    return loadError ? (
      <p role="alert" className="text-sm text-red-700">
        {loadError}
      </p>
    ) : (
      <Skeleton className="h-40" />
    );
  }

  const edit = !data.canEdit || busy;
  const shop = data.shops.find((s) => s.id === shopId) ?? data.shops[0];
  const shopFeatures = data.features.filter((f) => f.targets.includes('SHOP'));
  const userFeatures = data.features.filter((f) => f.targets.includes('USER'));

  async function apply(body: FeatureChangeBody) {
    setBusy(true);
    setMessage(null);
    try {
      setData(await call(featureEndpoints.adminChange, body));
      setMessage({ text: tf('saved'), ok: true });
    } catch (err) {
      setMessage({ text: messageOf(err), ok: false });
    } finally {
      setBusy(false);
    }
  }

  const userRow = data.users.find((u) => u.id === userId.trim());

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-xl font-bold">{tf('title')}</h1>
        <p className="text-sm leading-7 text-neutral-700">{tf('intro')}</p>
        {!data.canEdit && (
          <p role="status" className="rounded-md bg-neutral-100 p-3 text-sm">
            {tf('readOnly')}
          </p>
        )}
        {message && (
          <p
            role={message.ok ? 'status' : 'alert'}
            className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-700'}`}
          >
            {message.text}
          </p>
        )}
      </header>

      <section className="space-y-3" aria-labelledby="global-features">
        <h2 id="global-features" className="text-base font-bold">
          {tf('global')}
        </h2>
        <ul className="space-y-3">
          {data.features.map((f) => (
            <FeatureCard key={f.key} f={f} disabled={edit || !f.enforced} onSet={apply} />
          ))}
        </ul>
      </section>

      <section className="space-y-3 rounded-lg border p-4" aria-labelledby="shop-features">
        <h2 id="shop-features" className="text-base font-bold">
          {tf('shops')}
        </h2>
        <label className="flex max-w-md flex-col gap-1 text-sm">
          {tf('shopPick')}
          <select
            className="min-h-10 rounded-md border px-2"
            value={shop?.id ?? ''}
            onChange={(e) => {
              setShopId(e.target.value);
            }}
            data-testid="feature-shop"
          >
            {data.shops.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        {shop && (
          <ul className="divide-y">
            {shopFeatures.map((f) => (
              <li key={f.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-sm">
                  {f.title}{' '}
                  <span className="text-xs text-neutral-500">
                    · {tf('effective')}: {shop.effective[f.key] ? tf('on') : tf('off')}
                  </span>
                </span>
                <Tri
                  value={shop.switches[f.key] ?? null}
                  allowInherit
                  disabled={edit || !f.enforced}
                  testId={`shop-${f.key}`}
                  onChange={(v) =>
                    void apply({
                      feature: f.key,
                      target: { kind: 'SHOP', id: shop.id },
                      enabled: v,
                    })
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3 rounded-lg border p-4" aria-labelledby="user-features">
        <h2 id="user-features" className="text-base font-bold">
          {tf('users')}
        </h2>
        {data.users.length === 0 ? (
          <p className="text-sm text-neutral-600">{tf('noUsers')}</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {data.users.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  className="text-brand-700 underline"
                  onClick={() => {
                    setUserId(u.id);
                  }}
                >
                  <bdi dir="ltr">{u.phone}</bdi>
                  {u.name ? ` · ${u.name}` : ''}
                </button>{' '}
                <span className="text-xs text-neutral-500">
                  {Object.entries(u.switches)
                    .map(([k, v]) => `${titleOf(data, k)}: ${v ? tf('on') : tf('off')}`)
                    .join('، ')}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="max-w-md space-y-1">
          <Input
            label={tf('userId')}
            dir="ltr"
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
            }}
            data-testid="feature-user"
          />
          <p className="text-xs text-neutral-500">{tf('userHint')}</p>
        </div>
        {userId.trim() && (
          <ul className="divide-y">
            {userFeatures.map((f) => (
              <li key={f.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-sm">{f.title}</span>
                <Tri
                  value={userRow?.switches[f.key] ?? null}
                  allowInherit
                  disabled={edit || !f.enforced}
                  testId={`user-${f.key}`}
                  onChange={(v) =>
                    void apply({
                      feature: f.key,
                      target: { kind: 'USER', id: userId.trim() },
                      enabled: v,
                    })
                  }
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function titleOf(data: AdminFeaturesView, key: string): string {
  return data.features.find((f) => f.key === key)?.title ?? key;
}

function FeatureCard({
  f,
  disabled,
  onSet,
}: {
  f: Feature;
  disabled: boolean;
  onSet: (body: FeatureChangeBody) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-lg border p-4" data-testid={`feature-${f.key}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="flex flex-wrap items-center gap-2 font-bold">
            {f.title}
            <span className={`rounded-full border px-2 py-0.5 text-xs ${BADGE[f.readiness]}`}>
              {tf(`readiness_${f.readiness}`)}
            </span>
          </h3>
          <p className="text-xs text-neutral-500">
            {tf('default')}: {f.defaultOn ? tf('defaultOn') : tf('defaultOff')}
            {f.globalSet ? ` · ${tf('custom')}` : ''}
          </p>
        </div>
        <Tri
          value={f.globalOn}
          allowInherit={false}
          disabled={disabled}
          testId={`global-${f.key}`}
          onChange={(v) => void onSet({ feature: f.key, target: { kind: 'GLOBAL' }, enabled: v })}
        />
      </div>
      {!f.enforced && <p className="mt-2 text-xs text-amber-800">{tf('notEnforced')}</p>}
      <Button
        type="button"
        variant="ghost"
        className="mt-2 px-0 text-sm"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {tf('works')}
      </Button>
      {open && (
        <div className="space-y-2 text-sm leading-7">
          <p>{f.detail}</p>
          {f.missing.length > 0 && (
            <>
              <p className="font-bold">{tf('missing')}</p>
              <ul className="list-disc ps-5">
                {f.missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </li>
  );
}
