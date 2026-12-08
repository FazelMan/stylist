'use client';
import {
  type ProductListItem,
  RETURN_REASONS,
  type ReturnReason,
  type ReturnsReport,
  catalogEndpoints,
  returnsEndpoints,
  shopEndpoints,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Select, Skeleton, toFaDigits, useToast } from '@stylist/ui';
import { useCallback, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../../lib/api';
import { useShop } from '../../../lib/dashboard-context';

const pct = (r: number | null) =>
  r === null ? t('returns.noData') : `${toFaDigits((Math.round(r * 1000) / 10).toString())}٪`;

/**
 * M3.3 (ADR 0031): returns and the size feedback loop. The seller consents to recording, records
 * a return with a structured reason, and sees which products' sizing goes wrong. A «fewer
 * returns» sentence appears only from the shop's own A/B test.
 */
export default function ReturnsPage() {
  const shop = useShop();
  const toast = useToast();
  const canEdit = shop.role === 'OWNER';
  const canRecord = shop.role !== 'VIEWER';
  const [report, setReport] = useState<ReturnsReport | null>(null);
  const [products, setProducts] = useState<ProductListItem[]>([]);
  const [productId, setProductId] = useState('');
  const [sizes, setSizes] = useState<string[]>([]);
  const [size, setSize] = useState('');
  const [reason, setReason] = useState<ReturnReason>('SMALL');
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () => authedCall(returnsEndpoints.report, undefined, { params: { shopId: shop.id } }),
    [shop.id],
  );

  useEffect(() => {
    let cancelled = false;
    load()
      .then((r) => {
        if (!cancelled) setReport(r);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    authedCall(catalogEndpoints.list, undefined, {
      params: { shopId: shop.id },
      query: { limit: '50' },
    })
      .then((r) => {
        if (!cancelled) setProducts(r.items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [load, shop.id, toast]);

  async function pickProduct(id: string) {
    setProductId(id);
    setSize('');
    setSizes([]);
    if (!id) return;
    try {
      const p = await authedCall(catalogEndpoints.get, undefined, {
        params: { shopId: shop.id, productId: id },
      });
      const list = [...new Set(p.variants.map((v) => v.size))];
      setSizes(list);
      setSize(list[0] ?? '');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  async function toggle(patch: { returnsConsent?: boolean; adviceExperiment?: boolean }) {
    try {
      shop.setShop(await authedCall(shopEndpoints.update, patch, { params: { shopId: shop.id } }));
      setReport(await load());
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  async function record() {
    setBusy(true);
    try {
      await authedCall(
        returnsEndpoints.record,
        { productId, size, reason, quantity: 1 },
        { params: { shopId: shop.id } },
      );
      toast.show(t('returns.recorded'), 'success');
      setReport(await load());
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-bold">{t('returns.title')}</h1>
      <p className="text-sm text-gray-600">{t('returns.intro')}</p>

      <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={shop.returnsConsent}
            disabled={!canEdit}
            onChange={(e) => void toggle({ returnsConsent: e.target.checked })}
            data-testid="returns-consent"
          />
          <span>
            <span className="font-medium">{t('returns.consent')}</span>
            <span className="block text-xs text-gray-600">{t('returns.consentHint')}</span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={shop.adviceExperiment}
            disabled={!canEdit}
            onChange={(e) => void toggle({ adviceExperiment: e.target.checked })}
            data-testid="returns-experiment"
          />
          <span>
            <span className="font-medium">{t('returns.experiment')}</span>
            <span className="block text-xs text-gray-600">{t('returns.experimentHint')}</span>
          </span>
        </label>
      </section>

      {shop.returnsConsent && canRecord ? (
        <section
          className="grid grid-cols-1 gap-2 rounded-xl bg-white p-4 shadow-sm md:grid-cols-4"
          data-testid="returns-form"
        >
          <h2 className="font-bold md:col-span-4">{t('returns.recordTitle')}</h2>
          <Select
            label={t('returns.product')}
            value={productId}
            onChange={(e) => void pickProduct(e.target.value)}
            options={[
              { value: '', label: t('returns.chooseProduct') },
              ...products.map((p) => ({ value: p.id, label: p.title })),
            ]}
            data-testid="returns-product"
          />
          <Select
            label={t('returns.size')}
            value={size}
            onChange={(e) => {
              setSize(e.target.value);
            }}
            options={sizes.map((s) => ({ value: s, label: toFaDigits(s) }))}
            data-testid="returns-size"
          />
          <Select
            label={t('returns.reason')}
            value={reason}
            onChange={(e) => {
              const r = RETURN_REASONS.find((x) => x === e.target.value);
              if (r) setReason(r);
            }}
            options={RETURN_REASONS.map((r) => ({ value: r, label: t(`returns.reasons.${r}`) }))}
            data-testid="returns-reason"
          />
          <Button
            className="self-end"
            loading={busy}
            disabled={!productId || !size}
            onClick={() => void record()}
            data-testid="returns-submit"
          >
            {t('returns.record')}
          </Button>
        </section>
      ) : null}

      {!report ? (
        <Skeleton className="h-48" />
      ) : (
        <>
          <section className="grid grid-cols-3 gap-2" data-testid="returns-totals">
            {(
              [
                ['returns.sold', toFaDigits(report.totals.soldUnits)],
                ['returns.returned', toFaDigits(report.totals.returnedUnits)],
                ['returns.rate', pct(report.totals.rate)],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex flex-col rounded-xl bg-white p-3 shadow-sm">
                <span className="text-xs text-gray-600">{t(k)}</span>
                <span className="text-xl font-bold">{v}</span>
              </div>
            ))}
          </section>

          <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
            <h2 className="font-bold">{t('returns.problemsTitle')}</h2>
            {report.problems.length === 0 ? (
              <p className="text-sm text-gray-600">{t('returns.noProblems')}</p>
            ) : (
              <ul className="flex flex-col gap-2" data-testid="returns-problems">
                {report.problems.map((p) => (
                  <li key={p.productId} className="text-sm" data-testid="returns-problem">
                    <p className="font-medium">
                      {p.returnShare !== null && p.returns > 0
                        ? t('returns.problemSentence', {
                            title: p.title,
                            share: pct(p.returnShare),
                            reason: t(`returns.reasons.${p.runs}`),
                          })
                        : t('returns.problemFeedback', {
                            title: p.title,
                            reason: t(`returns.reasons.${p.runs}`),
                          })}
                    </p>
                    <p className="text-xs text-gray-600">
                      {t('returns.problemBasis', {
                        returns: toFaDigits(p.returns),
                        feedback: toFaDigits(p.feedback),
                        probability: pct(p.probability),
                      })}
                      {p.sizes.some((s) => s.runs)
                        ? ` ${t('returns.problemSizes', {
                            sizes: p.sizes
                              .filter((s) => s.runs)
                              .map((s) => toFaDigits(s.size))
                              .join('، '),
                          })}`
                        : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm"
            data-testid="returns-ab"
          >
            <h2 className="font-bold">{t('returns.abTitle')}</h2>
            {report.adviceAb.verdict === 'NO_TEST' ? (
              <p className="text-sm text-gray-600">{t('returns.abOff')}</p>
            ) : (
              <>
                <ul className="grid grid-cols-2 gap-2 text-sm">
                  {report.adviceAb.arms.map((a) => (
                    <li key={a.arm} className="rounded-lg bg-gray-50 p-2">
                      <span className="block text-xs text-gray-600">
                        {t(`returns.arms.${a.arm}`)}
                      </span>
                      {t('returns.armLine', {
                        orders: toFaDigits(a.orders),
                        returns: toFaDigits(a.sizeReturns),
                        rate: pct(a.rate),
                      })}
                    </li>
                  ))}
                </ul>
                <p className="text-sm" data-testid="returns-ab-verdict">
                  {report.adviceAb.claim
                    ? t(
                        report.adviceAb.claim.points < 0
                          ? 'returns.claimFewer'
                          : 'returns.claimMore',
                        {
                          points: toFaDigits(Math.abs(report.adviceAb.claim.points).toString()),
                        },
                      )
                    : t(`returns.verdicts.${report.adviceAb.verdict}`)}
                </p>
              </>
            )}
            <p className="text-xs text-gray-500">{t('returns.causalNote')}</p>
          </section>
        </>
      )}
    </div>
  );
}
