'use client';
import { type TrendDashboard, trendsEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Skeleton, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { TrendTable } from '../../../components/trends/TrendTable';
import { ApiError } from '@stylist/contracts';
import { authedCall, messageOf } from '../../../lib/api';
import { useShop } from '../../../lib/dashboard-context';

const DAY_MS = 86_400_000;
const tehranDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Tehran' });

/** A tiny weekly line of one key (plain SVG, rule 9). */
function Spark({ points }: { points: readonly (number | null)[] }) {
  const max = Math.max(1, ...points.map((p) => p ?? 0));
  const step = points.length > 1 ? 100 / (points.length - 1) : 100;
  const d = points
    .map((p, i) => (p === null ? null : `${String(i * step)},${String(30 - (p / max) * 28)}`))
    .filter((x): x is string => x !== null)
    .join(' ');
  return (
    <svg viewBox="0 0 100 30" className="h-6 w-24" aria-hidden>
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

const initialTo = tehranDay(new Date());
const initialFrom = tehranDay(new Date(Date.now() - 83 * DAY_MS));

/** M3.6 (ADR 0034): the paid trend dashboard — the market's aggregated, anonymous trends. */
export default function TrendsPage() {
  const shop = useShop();
  const [to, setTo] = useState(initialTo);
  const [from, setFrom] = useState(initialFrom);
  const [data, setData] = useState<TrendDashboard | null>(null);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fetchRange = useCallback(
    (f: string, t2: string) =>
      authedCall(trendsEndpoints.dashboard, undefined, {
        params: { shopId: shop.id },
        query: { from: f, to: t2 },
      }),
    [shop.id],
  );
  const onError = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.code === 'TRENDS_PLAN_REQUIRED') setLocked(true);
    else setError(messageOf(err));
  }, []);

  const load = () => {
    setBusy(true);
    setError(null);
    fetchRange(from, to)
      .then((d) => {
        setData(d);
        setLocked(false);
      })
      .catch(onError)
      .finally(() => {
        setBusy(false);
      });
  };

  // The first range loads by itself; later ranges load on the button.
  useEffect(() => {
    let cancelled = false;
    fetchRange(initialFrom, initialTo)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((err: unknown) => {
        if (!cancelled) onError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchRange, onError]);

  return (
    <div className="flex flex-col gap-4" data-testid="trends-dashboard">
      <div>
        <h1 className="text-lg font-bold">{t('trends.dashboardTitle')}</h1>
        <p className="text-sm text-gray-600">{t('trends.dashboardHelp')}</p>
      </div>
      {locked ? (
        <div
          className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm"
          data-testid="trends-locked"
        >
          <p>{t('trends.locked')}</p>
          <Link href="/dashboard/credits" className="text-brand-700 underline">
            {t('trends.seePlans')}
          </Link>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <Input
              type="date"
              dir="ltr"
              label={t('trends.from')}
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
              }}
            />
            <Input
              type="date"
              dir="ltr"
              label={t('trends.to')}
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
              }}
            />
            <Button variant="ghost" onClick={load} disabled={busy}>
              {t('trends.load')}
            </Button>
          </div>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
          {data === null ? (
            <Skeleton className="h-40" />
          ) : (
            <>
              <p className="text-xs text-gray-500">
                {t('trends.thresholds', {
                  events: toFaDigits(String(data.thresholds.minEvents)),
                  shops: toFaDigits(String(data.thresholds.minShops)),
                })}
              </p>
              <section className="flex flex-col gap-2">
                <h2 className="font-bold">{t('trends.categories')}</h2>
                <TrendTable rows={data.rows} dimension="CATEGORY" testId="trend-categories" />
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="font-bold">{t('trends.colors')}</h2>
                <TrendTable rows={data.rows} dimension="COLOR" testId="trend-colors" />
              </section>
              <section className="flex flex-col gap-2">
                <h2 className="font-bold">{t('trends.weekly')}</h2>
                <ul className="flex flex-col gap-1 text-sm" data-testid="trend-series">
                  {data.series.slice(0, 20).map((s) => (
                    <li
                      key={`${s.dimension}:${s.key}`}
                      className="flex items-center justify-between gap-2"
                    >
                      <span>
                        {data.rows.find((r) => r.dimension === s.dimension && r.key === s.key)
                          ?.label ?? s.key}
                      </span>
                      <span className="text-brand-700">
                        <Spark points={s.points} />
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
