'use client';
import {
  INSIGHT_PERIODS,
  type InsightPeriod,
  type Insights,
  insightsEndpoints,
  shopEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Skeleton, formatJalali, formatToman, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../../lib/api';
import { useShop } from '../../../lib/dashboard-context';

const pct = (r: number | null) =>
  r === null ? t('insights.noData') : `${toFaDigits((Math.round(r * 1000) / 10).toString())}٪`;

function Tile({
  label,
  value,
  hint,
  testId,
}: {
  label: string;
  value: string;
  hint?: string;
  testId: string;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-white p-3 shadow-sm" data-testid={testId}>
      <span className="text-xs text-gray-600">{label}</span>
      <span className="text-xl font-bold">{value}</span>
      {hint ? <span className="text-xs text-gray-500">{hint}</span> : null}
    </div>
  );
}

/** Daily bars of views and order clicks: plain SVG, no outside library (rule 9). */
function DailyChart({ daily }: { daily: Insights['daily'] }) {
  const max = Math.max(1, ...daily.map((d) => Math.max(d.views, d.orderClicks)));
  const w = 100 / daily.length;
  return (
    <figure className="flex flex-col gap-2">
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-40 w-full rounded bg-gray-50"
        role="img"
        aria-label={t('insights.daily')}
        style={{ transform: 'scaleX(-1)' }}
      >
        {daily.map((d, i) => {
          const hv = (d.views / max) * 38;
          const ho = (d.orderClicks / max) * 38;
          return (
            <g key={d.day}>
              <title>
                {`${formatJalali(new Date(`${d.day}T12:00:00Z`))}: ${toFaDigits(d.views)} / ${toFaDigits(d.orderClicks)}`}
              </title>
              <rect
                x={i * w + w * 0.1}
                y={40 - hv}
                width={w * 0.4}
                height={hv}
                className="fill-brand-300"
              />
              <rect
                x={i * w + w * 0.5}
                y={40 - ho}
                width={w * 0.4}
                height={ho}
                className="fill-brand-700"
              />
            </g>
          );
        })}
      </svg>
      <figcaption className="flex gap-4 text-xs text-gray-600">
        <span className="flex items-center gap-1">
          <span className="inline-block size-3 rounded-sm bg-brand-300" />{' '}
          {t('insights.legendViews')}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-3 rounded-sm bg-brand-700" />{' '}
          {t('insights.legendOrders')}
        </span>
      </figcaption>
    </figure>
  );
}

/** M2.8 (ADR 0027): the seller's own numbers. */
export default function InsightsPage() {
  const shop = useShop();
  const toast = useToast();
  // The switch is a shop setting: PATCH /v1/shops/:shopId is OWNER only.
  const canEdit = shop.role === 'OWNER';
  const [days, setDays] = useState<InsightPeriod>(30);
  const [data, setData] = useState<Insights | null>(null);

  const fetchData = useCallback(
    (d: InsightPeriod) =>
      authedCall(insightsEndpoints.get, undefined, {
        params: { shopId: shop.id },
        query: { days: String(d) },
      }),
    [shop.id],
  );

  useEffect(() => {
    let cancelled = false;
    fetchData(days)
      .then((r) => {
        if (!cancelled) setData(r);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
    return () => {
      cancelled = true;
    };
  }, [days, fetchData, toast]);

  async function toggleAb(next: boolean) {
    try {
      shop.setShop(
        await authedCall(
          shopEndpoints.update,
          { imageAbTest: next },
          { params: { shopId: shop.id } },
        ),
      );
      setData(await fetchData(days));
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{t('insights.title')}</h1>
        <div role="group" aria-label={t('insights.period')} className="flex gap-1">
          {INSIGHT_PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={days === p}
              onClick={() => {
                setDays(p);
              }}
              className={`rounded-full px-3 py-1 text-sm ${days === p ? 'bg-brand-600 text-white' : 'bg-white text-gray-700'}`}
              data-testid={`period-${String(p)}`}
            >
              {t('insights.days', { count: toFaDigits(p) })}
            </button>
          ))}
        </div>
      </div>
      <p className="text-sm text-gray-600">{t('insights.intro')}</p>

      {!data ? (
        <Skeleton className="h-64" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <Tile
              label={t('insights.views')}
              value={toFaDigits(data.views.shop)}
              testId="tile-views"
            />
            <Tile
              label={t('insights.productViews')}
              value={toFaDigits(data.views.product)}
              testId="tile-product-views"
            />
            <Tile
              label={t('insights.tryonsDelivered')}
              value={toFaDigits(data.tryons.delivered)}
              hint={`${t('insights.tryonsStarted')}: ${toFaDigits(data.tryons.started)}`}
              testId="tile-tryons"
            />
            <Tile
              label={t('insights.orderClicks')}
              value={toFaDigits(data.orderClicks.total)}
              hint={t('insights.fromSearch', { count: toFaDigits(data.orderClicks.fromSearch) })}
              testId="tile-orders"
            />
            <Tile
              label={t('insights.conversion')}
              value={pct(data.tryonToOrder.rate)}
              hint={t('insights.conversionHint', {
                orders: toFaDigits(data.tryonToOrder.orders),
                tryons: toFaDigits(data.tryonToOrder.tryons),
              })}
              testId="tile-conversion"
            />
          </div>

          <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
            <h2 className="font-bold">{t('insights.daily')}</h2>
            <DailyChart daily={data.daily} />
          </section>

          <section className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm">
            <h2 className="font-bold">{t('insights.byChannel')}</h2>
            {data.orderClicks.byChannel.length === 0 ? (
              <p className="text-sm text-gray-500">{t('insights.noOrders')}</p>
            ) : (
              <table className="text-sm" data-testid="channels-table">
                <thead>
                  <tr className="text-gray-600">
                    <th className="p-1 text-start font-medium">{t('insights.channel')}</th>
                    <th className="p-1 text-start font-medium">{t('insights.count')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.orderClicks.byChannel.map((c) => (
                    <tr key={c.channel} className="border-t border-gray-100">
                      <td className="p-1">{t(`channels.types.${c.channel}` as MessageKey)}</td>
                      <td className="p-1">{toFaDigits(c.count)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section
            className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm"
            data-testid="referrals"
          >
            <h2 className="font-bold">{t('insights.referrals.title')}</h2>
            <dl className="grid grid-cols-3 gap-2 text-sm">
              <div>
                <dt className="text-gray-600">{t('insights.referrals.clicks')}</dt>
                <dd className="font-bold">{toFaDigits(data.orderClicks.fromSearch)}</dd>
              </div>
              <div>
                <dt className="text-gray-600">{t('insights.referrals.charges')}</dt>
                <dd className="font-bold">{toFaDigits(data.searchReferrals.charges)}</dd>
              </div>
              <div>
                <dt className="text-gray-600">{t('insights.referrals.total')}</dt>
                <dd className="font-bold" data-testid="referrals-total">
                  {formatToman(BigInt(data.searchReferrals.totalRial))}
                </dd>
              </div>
            </dl>
            <p className="text-xs text-gray-600">
              {t('insights.referrals.model', {
                model: t(`insights.referrals.models.${data.searchReferrals.model}` as MessageKey),
              })}
            </p>
            <p className="text-xs text-gray-500">{t('insights.referrals.chargesHint')}</p>
            <p className="text-xs text-gray-500">{t('insights.referrals.neutrality')}</p>
          </section>

          <section
            className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm"
            data-testid="missing"
          >
            <h2 className="font-bold">{t('insights.missing')}</h2>
            {data.missingMeasurements.count === 0 ? (
              <p className="text-sm text-gray-500">{t('insights.missingNone')}</p>
            ) : (
              <>
                <p className="text-sm text-gray-600">
                  {t('insights.missingHint', { count: toFaDigits(data.missingMeasurements.count) })}
                </p>
                <ul className="flex flex-col gap-1 text-sm">
                  {data.missingMeasurements.items.map((p) => (
                    <li key={p.id} className="flex justify-between gap-2">
                      <span>{p.title}</span>
                      <Link
                        href={`/dashboard/products/${p.id}`}
                        className="text-brand-600 underline"
                      >
                        {t('insights.edit')}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section
            className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm"
            data-testid="zero"
          >
            <h2 className="font-bold">{t('insights.zero')}</h2>
            {data.zeroResultSearches.length === 0 ? (
              <p className="text-sm text-gray-500">{t('insights.zeroNone')}</p>
            ) : (
              <>
                <p className="text-sm text-gray-600">{t('insights.zeroHint')}</p>
                <ul className="flex flex-col gap-1 text-sm">
                  {data.zeroResultSearches.map((z) => (
                    <li key={z.query} className="flex justify-between gap-2">
                      <span>«{z.query}»</span>
                      <span>{toFaDigits(z.count)}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section
            className="flex flex-col gap-2 rounded-xl bg-white p-4 shadow-sm"
            data-testid="ab"
          >
            <h2 className="font-bold">{t('insights.ab.title')}</h2>
            <p className="text-sm text-gray-600">{t('insights.ab.help')}</p>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={data.imageAb.enabled}
                disabled={!canEdit}
                onChange={(e) => void toggleAb(e.target.checked)}
                data-testid="ab-toggle"
              />
              {t('insights.ab.enable')}
            </label>
            <p className="text-xs text-gray-500">
              {t('insights.ab.eligible', { count: toFaDigits(data.imageAb.eligibleProducts) })}
            </p>
            <table className="text-sm">
              <thead>
                <tr className="text-gray-600">
                  <th className="p-1 text-start font-medium">{t('insights.ab.arm')}</th>
                  <th className="p-1 text-start font-medium">{t('insights.ab.views')}</th>
                  <th className="p-1 text-start font-medium">{t('insights.ab.clicks')}</th>
                  <th className="p-1 text-start font-medium">{t('insights.ab.rate')}</th>
                </tr>
              </thead>
              <tbody>
                {data.imageAb.arms.map((a) => (
                  <tr key={a.arm} className="border-t border-gray-100">
                    <td className="p-1">{t(`insights.ab.arms.${a.arm}` as MessageKey)}</td>
                    <td className="p-1">{toFaDigits(a.views)}</td>
                    <td className="p-1">{toFaDigits(a.orderClicks)}</td>
                    <td className="p-1">{pct(a.rate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-sm font-medium" data-testid="ab-verdict">
              {t(`insights.ab.verdicts.${data.imageAb.verdict}` as MessageKey)}
            </p>
          </section>
        </>
      )}
    </div>
  );
}
