'use client';
import { type TryonHistoryItem, buyerEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, formatJalali, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

/**
 * Try-on history (M2.6, ADR 0025): this device's try-ons join the account only by the button;
 * results show with short signed URLs while they still exist (30 days, rule 7).
 */
export function TryonHistorySection() {
  const toast = useToast();
  const [items, setItems] = useState<TryonHistoryItem[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems((await authedCall(buyerEndpoints.tryonHistory)).items);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }, [toast]);

  useEffect(() => {
    let live = true;
    authedCall(buyerEndpoints.tryonHistory)
      .then((r) => {
        if (live) setItems(r.items);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      live = false;
    };
  }, [toast]);

  async function claim() {
    setBusy(true);
    try {
      const r = await authedCall(buyerEndpoints.tryonClaim, {});
      toast.show(r.linked ? t('buyer.tryonClaimed') : t('buyer.tryonNothing'), 'success');
      await load();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function forget() {
    setBusy(true);
    try {
      await authedCall(buyerEndpoints.tryonForget);
      toast.show(t('buyer.tryonForgotten'), 'success');
      await load();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
      data-testid="tryon-history"
    >
      <h2 className="text-lg font-semibold">{t('buyer.tryonHistory')}</h2>
      <p className="text-xs text-gray-600">{t('buyer.tryonNote')}</p>
      {items?.length === 0 ? <p className="text-sm">{t('buyer.tryonEmpty')}</p> : null}
      {items && items.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {items.map((i) => (
            <li key={i.jobId} className="flex flex-col gap-1 text-xs">
              <div className="flex aspect-[3/4] items-center justify-center overflow-hidden rounded-lg bg-gray-100 text-gray-500">
                {i.resultUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- short signed URL (rule 7)
                  <img src={i.resultUrl} alt="" className="size-full object-cover" />
                ) : (
                  t('buyer.tryonExpired')
                )}
              </div>
              {i.productId && i.productTitle ? (
                <Link href={`/s/${i.shop.slug}/p/${i.productId}`} className="underline">
                  {i.productTitle}
                </Link>
              ) : null}
              <span className="text-gray-600">
                {i.shop.name} · {formatJalali(new Date(i.createdAt))}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          loading={busy}
          onClick={() => void claim()}
          data-testid="tryon-claim"
        >
          {t('buyer.tryonClaim')}
        </Button>
        {items && items.length > 0 ? (
          <Button variant="ghost" loading={busy} onClick={() => void forget()}>
            {t('buyer.tryonForget')}
          </Button>
        ) : null}
      </div>
    </section>
  );
}
