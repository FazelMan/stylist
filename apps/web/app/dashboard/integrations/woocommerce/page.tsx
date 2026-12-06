'use client';
import { type SyncRunView, type WooConnectionView, wooEndpoints as ep } from '@stylist/contracts';
import { fa, t } from '@stylist/i18n';
import { Button, Modal, Skeleton, formatJalali, toFaDigits, useToast } from '@stylist/ui';
import { useCallback, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../../../lib/api';
import { useShop } from '../../../../lib/dashboard-context';

const COUNT_KEYS = [
  'created',
  'updated',
  'unchanged',
  'unmapped',
  'skippedInvalid',
  'failed',
  'archived',
  'imagesImported',
  'imagesFailed',
] as const;

/** A stored error code in Persian: sync codes first, then the API's domain errors. */
function errorText(code: string): string {
  const sync = (fa.woo.errors as Record<string, string | undefined>)[code];
  const domain = (fa.errors as Record<string, string | undefined>)[code];
  return sync ?? domain ?? code;
}

function countsText(run: SyncRunView): string {
  return COUNT_KEYS.filter((k) => (run.counts[k] ?? 0) > 0)
    .map((k) => `${t(`woo.counts.${k}`)}: ${toFaDigits(run.counts[k] ?? 0)}`)
    .join('، ');
}

/** M1.10: connect the seller's WooCommerce store, its status, sync runs and disconnect. */
export default function WooCommercePage() {
  const shop = useShop();
  const toast = useToast();
  const isOwner = shop.role === 'OWNER';
  const canSync = shop.role !== 'VIEWER';
  const [view, setView] = useState<WooConnectionView | null>(null);
  const [runs, setRuns] = useState<SyncRunView[]>([]);
  const [code, setCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const params = { shopId: shop.id };
    const v = await authedCall(ep.get, undefined, { params });
    const r = v.connected ? await authedCall(ep.syncRuns, undefined, { params }) : [];
    return { v, r };
  }, [shop.id]);

  const refresh = useCallback(async () => {
    try {
      const { v, r } = await load();
      setView(v);
      setRuns(r);
      if (v.connected && v.status !== 'PENDING') setCode(null);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }, [load, toast]);

  useEffect(() => {
    let cancelled = false;
    load()
      .then(({ v, r }) => {
        if (cancelled) return;
        setView(v);
        setRuns(r);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [load, toast]);

  // Waiting for the seller to approve in WordPress, or a sync is running: refresh.
  const running = runs[0]?.status === 'RUNNING' || runs[0]?.status === 'QUEUED';
  useEffect(() => {
    if (!code && !running) return;
    const timer = setInterval(() => void refresh(), 4000);
    return () => {
      clearInterval(timer);
    };
  }, [code, running, refresh]);

  async function makeCode() {
    setBusy(true);
    try {
      setCode(await authedCall(ep.pairing, undefined, { params: { shopId: shop.id } }));
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function sync() {
    setBusy(true);
    try {
      const run = await authedCall(ep.sync, undefined, { params: { shopId: shop.id } });
      setRuns((r) => [run, ...r.filter((x) => x.id !== run.id)]);
      toast.show(t('woo.syncStarted'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      setView(await authedCall(ep.disconnect, undefined, { params: { shopId: shop.id } }));
      setRuns([]);
      setConfirm(false);
      toast.show(t('woo.disconnected'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (!view) return <Skeleton className="h-60 w-full" />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">{t('woo.title')}</h1>
        <p className="text-sm text-gray-600">{t('woo.intro')}</p>
      </div>

      {!view.connected || view.status === 'PENDING' ? (
        <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
          <h2 className="font-medium">{t('woo.stepsTitle')}</h2>
          <ol className="list-decimal ps-5 text-sm leading-7 text-gray-700">
            <li>{t('woo.step1')}</li>
            <li>{t('woo.step2')}</li>
            <li>{t('woo.step3')}</li>
            <li>{t('woo.step4')}</li>
          </ol>
          {code ? (
            <div className="flex flex-col gap-2 rounded-lg bg-brand-50 p-3" data-testid="pairing">
              <span className="text-sm text-gray-600">{t('woo.code')}</span>
              <div className="flex flex-wrap items-center gap-3">
                <code
                  dir="ltr"
                  className="rounded bg-white px-3 py-1 font-mono text-2xl tracking-widest"
                  data-testid="pairing-code"
                >
                  {code.code}
                </code>
                <Button
                  variant="secondary"
                  onClick={() => {
                    void navigator.clipboard.writeText(code.code).then(() => {
                      toast.show(t('woo.copied'), 'success');
                    });
                  }}
                >
                  {t('woo.copy')}
                </Button>
              </div>
              <span className="text-xs text-gray-600">
                {t('woo.codeExpires', {
                  time: toFaDigits(
                    new Date(code.expiresAt).toLocaleTimeString('en-GB', {
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'Asia/Tehran',
                    }),
                  ),
                })}
              </span>
              <span className="text-sm text-gray-700">{t('woo.waiting')}</span>
            </div>
          ) : isOwner ? (
            <div>
              <Button onClick={() => void makeCode()} disabled={busy}>
                {t('woo.makeCode')}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-gray-500">{t('woo.ownerOnly')}</p>
          )}
        </section>
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
            <dl className="grid grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-2">
              <div className="flex min-w-0 gap-2">
                <dt className="text-gray-500">{t('woo.site')}:</dt>
                <dd dir="ltr" className="truncate" data-testid="woo-site">
                  {view.siteUrl}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-gray-500">{t('woo.statusLabel')}:</dt>
                <dd
                  data-testid="woo-status"
                  className={
                    view.status === 'ERROR'
                      ? 'font-medium text-red-700'
                      : 'font-medium text-green-700'
                  }
                >
                  {view.status ? t(`woo.status.${view.status}`) : ''}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-gray-500">{t('woo.currency')}:</dt>
                <dd>
                  {view.currency === 'IRT'
                    ? t('woo.currencyIRT')
                    : view.currency === 'IRR'
                      ? t('woo.currencyIRR')
                      : (view.currency ?? '—')}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-gray-500">{t('woo.pluginVersion')}:</dt>
                <dd dir="ltr">{view.pluginVersion ? toFaDigits(view.pluginVersion) : '—'}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-gray-500">{t('woo.lastSync')}:</dt>
                <dd>
                  {view.lastSyncAt ? formatJalali(new Date(view.lastSyncAt), true) : t('woo.never')}
                </dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-gray-500">{t('woo.mapped')}:</dt>
                <dd>{toFaDigits(view.mappedCategories)}</dd>
              </div>
              {view.lastError ? (
                <div className="flex gap-2 sm:col-span-2">
                  <dt className="text-gray-500">{t('woo.lastError')}:</dt>
                  <dd className="text-red-700" data-testid="woo-error">
                    {errorText(view.lastError)}
                  </dd>
                </div>
              ) : null}
            </dl>
            {view.mappedCategories === 0 ? (
              <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{t('woo.noMaps')}</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {canSync ? (
                <Button onClick={() => void sync()} disabled={busy || running}>
                  {t('woo.sync')}
                </Button>
              ) : null}
              {isOwner ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setConfirm(true);
                  }}
                  disabled={busy}
                >
                  {t('woo.disconnect')}
                </Button>
              ) : null}
            </div>
          </section>

          <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
            <h2 className="font-medium">{t('woo.runsTitle')}</h2>
            {runs.length === 0 ? (
              <p className="text-sm text-gray-500">{t('woo.runsEmpty')}</p>
            ) : (
              <ul className="flex flex-col divide-y text-sm" data-testid="woo-runs">
                {runs.map((r) => (
                  <li key={r.id} className="flex flex-col gap-1 py-2">
                    <span>
                      {formatJalali(new Date(r.startedAt), true)} · {t(`woo.runType.${r.type}`)} ·{' '}
                      <span className={r.status === 'FAILED' ? 'text-red-700' : ''}>
                        {t(`woo.runStatus.${r.status}`)}
                      </span>
                    </span>
                    <span className="text-xs text-gray-600">
                      {countsText(r)}
                      {r.error ? ` — ${errorText(r.error)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <Modal
        open={confirm}
        title={t('woo.disconnectTitle')}
        closeLabel={t('woo.cancel')}
        onClose={() => {
          setConfirm(false);
        }}
      >
        <div className="flex flex-col gap-3 p-4">
          <p className="text-sm">{t('woo.disconnectBody')}</p>
          <div className="flex gap-2">
            <Button onClick={() => void disconnect()} disabled={busy}>
              {t('woo.disconnect')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setConfirm(false);
              }}
            >
              {t('woo.cancel')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
