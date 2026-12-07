'use client';
import {
  type IdentityPackView,
  type PreflightResult,
  type ProductListItem,
  SHOT_TYPES,
  type ShotType,
  catalogEndpoints,
  photoshootEndpoints as ep,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Select, toFaDigits, useToast } from '@stylist/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useAiStatus } from '../../lib/ai-status';
import { authedCall, messageOf } from '../../lib/api';

/** A new collection: products, shots and the locked pack; preflight, cost, run (docs/08 §1.3). */
export function NewBatchSection({
  shopId,
  packs,
  brandPackId = null,
  preselected = [],
}: {
  shopId: string;
  packs: IdentityPackView[];
  /** «Persona برند» (M2.5): the default pack when it is still locked. */
  brandPackId?: string | null;
  /** Products chosen elsewhere (the WooCommerce plugin's bulk action, M1.10). */
  preselected?: string[];
}) {
  const toast = useToast();
  const router = useRouter();
  const locked = packs.filter((p) => p.status === 'LOCKED');
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(preselected));
  // New preselection (it arrives after the first render): adopt it during render.
  const preselectedKey = preselected.join(',');
  const [seenKey, setSeenKey] = useState(preselectedKey);
  if (preselectedKey !== seenKey) {
    setSeenKey(preselectedKey);
    if (preselectedKey) setChosen(new Set(preselected));
  }
  const [shots, setShots] = useState<Set<ShotType>>(new Set(['FRONT_FULL', 'BACK_FULL']));
  const [chosenPack, setPackId] = useState('');
  // The brand persona, else the first locked pack, until the seller picks one (packs may load
  // after this renders).
  const brand = locked.find((p) => p.id === brandPackId);
  const packId = chosenPack || (brand?.id ?? locked[0]?.id ?? '');
  const [result, setResult] = useState<PreflightResult | null>(null);
  const [busy, setBusy] = useState(false);
  const ai = useAiStatus();
  // One key per collection: a double click or retry never reserves twice.
  const [key, setKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    let cancelled = false;
    authedCall(catalogEndpoints.list, undefined, {
      params: { shopId },
      query: { limit: '50', sort: 'updated' },
    })
      .then((r) => {
        if (!cancelled) setProducts(r.items.filter((p) => p.status !== 'ARCHIVED'));
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [shopId, toast]);

  const body = () => ({
    productIds: [...chosen],
    shotTypes: SHOT_TYPES.filter((s) => shots.has(s)),
    identityPackId: packId,
    colors: {},
  });

  function toggle<T>(set: Set<T>, value: T, update: (s: Set<T>) => void) {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    update(next);
    setResult(null);
  }

  async function check() {
    setBusy(true);
    try {
      setResult(await authedCall(ep.preflight, body(), { params: { shopId } }));
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    setBusy(true);
    try {
      const batch = await authedCall(ep.batchCreate, body(), {
        params: { shopId },
        headers: { 'Idempotency-Key': key },
      });
      setKey(crypto.randomUUID());
      router.push(`/dashboard/photoshoot/batches/${batch.id}`);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (locked.length === 0) {
    return (
      <section className="rounded-xl bg-white p-4 text-sm text-gray-600 shadow-sm">
        <h2 className="mb-2 font-medium text-gray-900">{t('photoshoot.batches.new')}</h2>
        {t('photoshoot.batches.noLockedPack')}
      </section>
    );
  }
  const titleOf = (id: string | null) => products.find((p) => p.id === id)?.title ?? '';
  const enough = result ? result.balance >= result.costCredits : false;

  return (
    <section
      className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
      data-testid="new-batch"
    >
      <h2 className="font-medium">{t('photoshoot.batches.new')}</h2>
      <Select
        label={t('photoshoot.batches.pack')}
        value={packId}
        onChange={(e) => {
          setPackId(e.target.value);
          setResult(null);
        }}
        options={locked.map((p) => ({ value: p.id, label: p.name }))}
      />
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">{t('photoshoot.batches.shots')}</legend>
        <div className="flex flex-wrap gap-3 text-sm">
          {SHOT_TYPES.map((s) => (
            <label key={s} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={shots.has(s)}
                onChange={() => {
                  toggle(shots, s, setShots);
                }}
                data-testid={`shot-${s}`}
              />
              {t(`photoshoot.shots.${s}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">{t('photoshoot.batches.products')}</legend>
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto text-sm">
          {products.map((p) => (
            <li key={p.id}>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={chosen.has(p.id)}
                  onChange={() => {
                    toggle(chosen, p.id, setChosen);
                  }}
                  data-testid="batch-product"
                />
                {p.title}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div>
        <Button
          variant="secondary"
          loading={busy}
          disabled={chosen.size === 0 || shots.size === 0 || !packId}
          onClick={() => void check()}
          data-testid="preflight"
        >
          {t('photoshoot.batches.check')}
        </Button>
      </div>
      {result ? (
        <div className="flex flex-col gap-2" data-testid="preflight-result">
          {result.issues.length === 0 ? (
            <p className="text-sm text-green-700">{t('photoshoot.batches.noIssues')}</p>
          ) : (
            <>
              <h3 className="text-sm font-medium">{t('photoshoot.batches.issuesTitle')}</h3>
              <ul className="flex flex-col gap-1 text-sm" data-testid="preflight-issues">
                {result.issues.map((i, n) => (
                  <li
                    key={`${i.code}-${i.productId ?? ''}-${i.shotType ?? ''}-${String(n)}`}
                    className={i.severity === 'ERROR' ? 'text-red-700' : 'text-amber-700'}
                    data-code={i.code}
                  >
                    {i.productId ? <strong>{titleOf(i.productId)}</strong> : null}
                    {i.shotType ? ` · ${t(`photoshoot.shots.${i.shotType}`)}` : null}
                    {i.productId || i.shotType ? ': ' : null}
                    {t(`photoshoot.issues.${i.code}`)} ({t(`photoshoot.severity.${i.severity}`)})
                  </li>
                ))}
              </ul>
            </>
          )}
          <p className="text-sm" data-testid="preflight-cost">
            {t('photoshoot.batches.runnable', { count: toFaDigits(result.runnable.length) })} ·{' '}
            {t('photoshoot.batches.cost', {
              cost: toFaDigits(result.costCredits),
              balance: toFaDigits(result.balance),
            })}
          </p>
          {!enough ? (
            <p className="text-sm text-red-700">{t('photoshoot.batches.insufficient')}</p>
          ) : null}
          <div>
            <Button
              loading={busy}
              disabled={result.runnable.length === 0 || !enough || !ai.available}
              onClick={() => void run()}
              data-testid="batch-run"
            >
              {t('photoshoot.batches.run', {
                count: toFaDigits(result.runnable.length),
                cost: toFaDigits(result.costCredits),
              })}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
