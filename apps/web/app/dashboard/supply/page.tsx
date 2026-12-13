'use client';
import {
  type ForecastReport,
  type SizeCurveReport,
  type SustainabilityReport,
  supplyEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Input, Skeleton, toFaDigits, useToast } from '@stylist/ui';
import { useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../../lib/api';
import { categoryLabel, useCategories } from '../../../lib/catalog';
import { useShop } from '../../../lib/dashboard-context';

const label = (key: string, vars?: Record<string, string>) =>
  t(`supply.${key}` as MessageKey, vars);
const pct = (x: number) => `${toFaDigits((Math.round(x * 1000) / 10).toString())}٪`;
const num = (x: number) => toFaDigits(String(Math.round(x)));

/**
 * M4.5 (ADR 0040): production and supply. Every figure is an estimate from the shop's own data,
 * shown as a range with a confidence level; «fewer returns» comes only from the A/B test.
 */

/** A decimal in Persian digits with the Persian decimal separator (٫). */
const dec = (x: number) => toFaDigits(x.toString()).replace('.', '٫');

export default function SupplyPage() {
  const shop = useShop();
  const toast = useToast();
  const categories = useCategories();
  const [forecast, setForecast] = useState<ForecastReport | null>(null);
  const [curves, setCurves] = useState<SizeCurveReport | null>(null);
  const [green, setGreen] = useState<SustainabilityReport | null>(null);
  const [run, setRun] = useState('100');

  useEffect(() => {
    let live = true;
    const params = { shopId: shop.id };
    Promise.all([
      authedCall(supplyEndpoints.forecast, undefined, { params }),
      authedCall(supplyEndpoints.sustainability, undefined, { params }),
    ])
      .then(([f, s]) => {
        if (!live) return;
        setForecast(f);
        setGreen(s);
      })
      .catch((err: unknown) => {
        if (live) toast.show(messageOf(err), 'error');
      });
    return () => {
      live = false;
    };
  }, [shop.id, toast]);

  useEffect(() => {
    const n = Number(run.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))));
    if (!Number.isInteger(n) || n < 10 || n > 100_000) return;
    let live = true;
    authedCall(supplyEndpoints.sizeCurves, undefined, {
      params: { shopId: shop.id },
      query: { run: String(n) },
    })
      .then((c) => {
        if (live) setCurves(c);
      })
      .catch((err: unknown) => {
        if (live) toast.show(messageOf(err), 'error');
      });
    return () => {
      live = false;
    };
  }, [shop.id, run, toast]);

  const cat = (id: string) => (categories ? categoryLabel(categories, id) : id);

  return (
    <div className="flex flex-col gap-4" data-testid="supply-page">
      <h1 className="text-xl font-bold">{label('title')}</h1>
      <p className="text-sm text-gray-600">{label('intro')}</p>

      <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">{label('forecastTitle', { weeks: toFaDigits(4) })}</h2>
        {!forecast ? (
          <Skeleton className="h-24" />
        ) : (
          <>
            <p className="text-xs text-gray-600" data-testid="supply-backtest">
              {forecast.backtest.wape === null
                ? label('backtestNone')
                : label(`backtest${forecast.backtest.method}`, {
                    model: pct(forecast.backtest.wape),
                    naive:
                      forecast.backtest.naiveWape === null ? '—' : pct(forecast.backtest.naiveWape),
                  })}
            </p>
            {forecast.products.length === 0 ? (
              <p className="text-sm text-gray-600">{label('noSales')}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-gray-100 text-sm">
                {forecast.products.slice(0, 20).map((p) => (
                  <li
                    key={p.productId}
                    className="flex flex-col gap-1 py-2"
                    data-testid="supply-forecast"
                  >
                    <span className="font-medium">{p.title}</span>
                    <span className="text-gray-600">
                      {label('range', { low: num(p.range[0]), high: num(p.range[1]) })} ·{' '}
                      {label(`confidence.${p.confidence}`)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">{label('curveTitle')}</h2>
        <p className="text-xs text-gray-600">{label('curveIntro')}</p>
        <Input
          label={label('run')}
          inputMode="numeric"
          value={toFaDigits(run)}
          onChange={(e) => {
            setRun(e.target.value);
          }}
          data-testid="supply-run"
        />
        {!curves ? (
          <Skeleton className="h-24" />
        ) : curves.categories.length === 0 ? (
          <p className="text-sm text-gray-600">{label('noSales')}</p>
        ) : (
          curves.categories.map((c) => (
            <div key={c.categoryId} className="flex flex-col gap-1" data-testid="supply-curve">
              <h3 className="text-sm font-medium">
                {cat(c.categoryId)} ·{' '}
                <span className="text-gray-500">
                  {label('curveBasis', { sold: num(c.soldUnits), returns: num(c.fitReturns) })} ·{' '}
                  {label(`confidence.${c.confidence}`)}
                </span>
              </h3>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-gray-500">
                    <th className="text-start font-normal">{label('size')}</th>
                    <th className="text-start font-normal">{label('soldShare')}</th>
                    <th className="text-start font-normal">{label('share')}</th>
                    <th className="text-start font-normal">{label('units')}</th>
                  </tr>
                </thead>
                <tbody>
                  {c.sizes.map((s) => (
                    <tr key={s.size}>
                      <td>{toFaDigits(s.size)}</td>
                      <td>{pct(s.soldShare)}</td>
                      <td>{pct(s.share)}</td>
                      <td data-testid={`supply-units-${s.size}`}>{num(s.units)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))
        )}
      </section>

      <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
        <h2 className="font-bold">{label('greenTitle')}</h2>
        {!green ? (
          <Skeleton className="h-16" />
        ) : green.measured ? (
          <div className="flex flex-col gap-1 text-sm" data-testid="supply-green">
            <p>
              {label('greenMeasured', {
                points: dec(green.measured.points),
                low: dec(green.measured.interval[0]),
                high: dec(green.measured.interval[1]),
              })}
            </p>
            <p>
              {label('greenAvoided', {
                returns: num(green.measured.avoidedReturns),
                shipments: num(green.measured.avoidedShipments),
              })}
            </p>
            {green.measured.co2Kg !== null ? (
              <p>{label('greenCo2', { kg: dec(green.measured.co2Kg) })}</p>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-gray-600" data-testid="supply-green">
            {label(`greenVerdict.${green.verdict}`)}
          </p>
        )}
      </section>
    </div>
  );
}
