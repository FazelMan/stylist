'use client';
import {
  type BrandKit,
  type IdentityPackView,
  type ResponseOf,
  photoshootEndpoints as ep,
  wooEndpoints,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Skeleton, formatJalali, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { BrandKitSection } from '../../../components/photoshoot/BrandKitSection';
import { NewBatchSection } from '../../../components/photoshoot/NewBatchSection';
import { PacksSection } from '../../../components/photoshoot/PacksSection';
import { AiUnavailableBanner, useAiStatus } from '../../../lib/ai-status';
import { authedCall, messageOf } from '../../../lib/api';
import { useShop } from '../../../lib/dashboard-context';

type Batches = ResponseOf<typeof ep.batchList>;

/** Virtual photoshoot (M1.7 الف): brand model, Brand Kit, collections. */
export default function PhotoshootPage() {
  const shop = useShop();
  const ai = useAiStatus('PHOTOSHOOT_SHOT');
  const toast = useToast();
  const readOnly = shop.role === 'VIEWER';
  const [packs, setPacks] = useState<IdentityPackView[] | null>(null);
  const [kit, setKit] = useState<BrandKit | null>(null);
  const [batches, setBatches] = useState<Batches | null>(null);
  const [preselected, setPreselected] = useState<string[]>([]);

  // The plugin's bulk action opens this page with ?wooIds=… (WooCommerce product ids, M1.10).
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get('wooIds') ?? '';
    const wooIds = new Set(raw.split(',').filter((id) => /^\d{1,20}$/.test(id)));
    if (wooIds.size === 0) return;
    authedCall(wooEndpoints.products, undefined, { params: { shopId: shop.id } })
      .then((r) => {
        setPreselected(r.items.filter((i) => wooIds.has(i.externalId)).map((i) => i.productId));
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
  }, [shop.id, toast]);

  const fetchAll = useCallback(async () => {
    const params = { shopId: shop.id };
    const p = await authedCall(ep.packList, undefined, { params });
    const k = await authedCall(ep.brandKitGet, undefined, { params });
    const b = await authedCall(ep.batchList, undefined, { params });
    return { p, k, b };
  }, [shop.id]);
  const apply = useCallback((d: Awaited<ReturnType<typeof fetchAll>>) => {
    setPacks(d.p);
    setKit(d.k);
    setBatches(d.b);
  }, []);
  const load = useCallback(async () => {
    try {
      apply(await fetchAll());
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }, [fetchAll, apply, toast]);

  useEffect(() => {
    let cancelled = false;
    fetchAll()
      .then((d) => {
        if (!cancelled) apply(d);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [fetchAll, apply, toast]);

  // A synthetic pack is being made: refresh until it is ready.
  const generating = packs?.some((p) => p.status === 'GENERATING') ?? false;
  useEffect(() => {
    if (!generating) return;
    const timer = setInterval(() => void load(), 3000);
    return () => {
      clearInterval(timer);
    };
  }, [generating, load]);

  if (!packs || !kit || !batches) return <Skeleton className="h-60 w-full" />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">{t('photoshoot.title')}</h1>
        <p className="text-sm text-gray-600">{t('photoshoot.intro')}</p>
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
          {t('photoshoot.provisional')}
        </p>
        <AiUnavailableBanner status={ai} />
      </div>
      <PacksSection shopId={shop.id} packs={packs} readOnly={readOnly} onChanged={load} />
      <BrandKitSection
        shopId={shop.id}
        initial={kit}
        packs={packs}
        readOnly={readOnly}
        onSaved={setKit}
      />
      {readOnly ? null : (
        <NewBatchSection
          shopId={shop.id}
          packs={packs}
          brandPackId={kit.identityPackId}
          preselected={preselected}
        />
      )}
      <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-medium">{t('photoshoot.batches.title')}</h2>
        {batches.length === 0 ? (
          <p className="text-sm text-gray-500">{t('photoshoot.batches.empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y text-sm" data-testid="batch-list">
            {batches.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2 py-2">
                <span>
                  {formatJalali(new Date(b.createdAt))} ·{' '}
                  {t('photoshoot.batches.count', {
                    products: toFaDigits(b.products),
                    shots: toFaDigits(b.shots),
                  })}{' '}
                  · {t(`photoshoot.batches.status.${b.status}`)}
                </span>
                <Link
                  href={`/dashboard/photoshoot/batches/${b.id}`}
                  className="text-brand-700 underline"
                >
                  {t('photoshoot.batches.open')}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
