'use client';
import {
  type AdminCostReport,
  type AdminPricing,
  COST_GROUPS,
  type CostGroup,
  USD_RATE_JOB_HOURS,
  adminOpsEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, JalaliDateRange, formatJalali, formatToman } from '@stylist/ui';
import { type SubmitEvent, useCallback, useEffect, useState } from 'react';
import { messageOf } from '../../lib/api';
import { faN, jobTypeLabel, tehranDay, toLatinDigits, useAdmin } from '../../lib/admin';
import { Section } from './CreditsNav';

/**
 * ADR 0080: what the platform pays for AI, in toman at the dollar rate of each moment, per day,
 * shop, model or section, against the credits charged. SUPER_ADMIN only: shops and users see
 * credits, never a rial or dollar figure.
 */

const toman = (rial: string) => formatToman(BigInt(rial));
/** A whole toman amount typed in any digits, as rial; null when it is not one. */
function tomanToRial(s: string): string | null {
  const clean = toLatinDigits(s).replace(/[\s,٬]/g, '');
  if (!/^[1-9]\d{0,11}$/.test(clean)) return null;
  return (BigInt(clean) * 10n).toString();
}
const dayLabel = (key: string) => formatJalali(new Date(`${key}T12:00:00+03:30`));

function rowLabel(group: CostGroup, key: string, label: string): string {
  if (group === 'DAY') return dayLabel(key);
  if (group === 'SECTION') return jobTypeLabel(key);
  return label;
}

export function CostMonitor() {
  const { canChange } = useAdmin();
  const [pricingVersion, setPricingVersion] = useState(0);
  if (!canChange) return null;
  return (
    <>
      <CostReportSection version={pricingVersion} />
      <PricingSection
        onChanged={() => {
          setPricingVersion((v) => v + 1);
        }}
      />
    </>
  );
}

function CostReportSection({ version }: { version: number }) {
  const { call } = useAdmin();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [groupBy, setGroupBy] = useState<CostGroup>('DAY');
  const [shop, setShop] = useState<{ id: string; name: string } | null>(null);
  const [data, setData] = useState<AdminCostReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    const query: Record<string, string> = { groupBy };
    if (from) query.from = tehranDay(from);
    if (to) query.to = tehranDay(to, true);
    if (shop) query.shopId = shop.id;
    return call(adminOpsEndpoints.costReport, undefined, { query }).then(
      (d) => {
        setError(null);
        setData(d);
      },
      (err: unknown) => {
        setError(messageOf(err));
      },
    );
  }, [call, from, to, groupBy, shop]);

  // Grouping, the shop filter and a price change reload at once; the dates on submit.
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupBy, shop, version]);

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void load();
  }

  const total = data?.total;
  return (
    <Section title={t('admin.costReport.title')} testId="cost-report">
      <p className="text-xs text-gray-500">{t('admin.costReport.intro')}</p>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <JalaliDateRange
          fromLabel={t('admin.costs.from')}
          toLabel={t('admin.costs.to')}
          from={from}
          to={to}
          onChange={(r) => {
            setFrom(r.from);
            setTo(r.to);
          }}
        />
        <Button type="submit">{t('admin.costs.show')}</Button>
      </form>
      <div className="flex flex-wrap items-center gap-2" role="group">
        <span className="text-sm text-gray-500">{t('admin.costReport.groupBy')}</span>
        {COST_GROUPS.map((g) => (
          <button
            key={g}
            type="button"
            aria-pressed={groupBy === g}
            data-testid={`cost-group-${g}`}
            onClick={() => {
              setGroupBy(g);
            }}
            className={`rounded-full border px-3 py-1 text-sm ${
              groupBy === g
                ? 'border-brand-600 bg-brand-600 text-white'
                : 'border-gray-300 text-gray-700 hover:bg-gray-50'
            }`}
          >
            {t(`admin.costReport.group${g}` as MessageKey)}
          </button>
        ))}
        {shop ? (
          <button
            type="button"
            data-testid="cost-shop-filter"
            onClick={() => {
              setShop(null);
            }}
            className="rounded-full bg-amber-100 px-3 py-1 text-sm text-amber-900"
          >
            {t('admin.costReport.onlyShop', { name: shop.name })} ✕
          </button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {total ? (
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="cost-total">
          <Stat label={t('admin.costReport.cost')} value={toman(total.costRial)} />
          <Stat label={t('admin.costReport.revenue')} value={toman(total.revenueRial)} />
          <Stat
            label={t('admin.costReport.margin')}
            value={toman(total.marginRial)}
            tone={BigInt(total.marginRial) < 0n ? 'bad' : 'good'}
          />
          <Stat
            label={t('admin.costReport.perImage')}
            value={total.costPerImageRial === null ? '—' : toman(total.costPerImageRial)}
          />
        </dl>
      ) : null}
      {total && total.unpriced > 0 ? (
        <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-900" role="status">
          {t('admin.costReport.unpriced', { n: faN(total.unpriced) })}
        </p>
      ) : null}
      {data && data.rows.length === 0 ? (
        <p className="text-sm text-gray-500">{t('admin.costs.empty')}</p>
      ) : null}
      {data && data.rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="cost-rows">
            <thead className="text-gray-500">
              <tr>
                <th className="p-1 text-start">
                  {t(`admin.costReport.group${data.groupBy}` as MessageKey)}
                </th>
                <th className="p-1 text-end">{t('admin.costReport.images')}</th>
                <th className="p-1 text-end">{t('admin.costReport.usd')}</th>
                <th className="p-1 text-end">{t('admin.costReport.cost')}</th>
                <th className="p-1 text-end">{t('admin.costReport.perImage')}</th>
                <th className="p-1 text-end">{t('admin.costReport.credits')}</th>
                <th className="p-1 text-end">{t('admin.costReport.revenue')}</th>
                <th className="p-1 text-end">{t('admin.costReport.margin')}</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.key} className="border-t border-gray-100">
                  <td className="p-1">
                    {data.groupBy === 'SHOP' && !shop ? (
                      <button
                        type="button"
                        className="text-brand-700 hover:underline"
                        title={t('admin.costReport.filterShop')}
                        onClick={() => {
                          setShop({ id: r.key, name: r.label });
                          setGroupBy('DAY');
                        }}
                      >
                        {r.label}
                      </button>
                    ) : (
                      <span dir={data.groupBy === 'MODEL' ? 'ltr' : undefined}>
                        {rowLabel(data.groupBy, r.key, r.label)}
                      </span>
                    )}
                    {r.unpriced > 0 ? (
                      <span
                        className="ms-1 text-xs text-amber-700"
                        title={t('admin.costReport.unpricedRow')}
                      >
                        ({faN(r.unpriced)}⚠)
                      </span>
                    ) : null}
                  </td>
                  <td className="p-1 text-end">
                    {faN(r.images)}/{faN(r.attempts)}
                  </td>
                  <td className="p-1 text-end" dir="ltr">
                    ${r.usd}
                  </td>
                  <td className="p-1 text-end">{toman(r.costRial)}</td>
                  <td className="p-1 text-end">
                    {r.costPerImageRial === null ? '—' : toman(r.costPerImageRial)}
                  </td>
                  <td className="p-1 text-end">{faN(r.credits)}</td>
                  <td className="p-1 text-end">{toman(r.revenueRial)}</td>
                  <td className={`p-1 text-end ${BigInt(r.marginRial) < 0n ? 'text-red-700' : ''}`}>
                    {toman(r.marginRial)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </Section>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  const color = tone === 'bad' ? 'text-red-700' : tone === 'good' ? 'text-emerald-700' : '';
  return (
    <div className="rounded-lg border border-gray-200 p-2">
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className={`text-base font-semibold ${color}`}>{value}</dd>
    </div>
  );
}

function PricingSection({ onChanged }: { onChanged: () => void }) {
  const { call } = useAdmin();
  const [data, setData] = useState<AdminPricing | null>(null);
  // When the pricing was read: "now" for the job's lateness, without reading the clock in render.
  const [readAt, setReadAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [credit, setCredit] = useState('');
  const [rate, setRate] = useState('');
  const [modelPrice, setModelPrice] = useState<Record<string, string>>({});

  const load = useCallback(
    () =>
      call(adminOpsEndpoints.pricing).then(
        (d) => {
          setData(d);
          setReadAt(Date.now());
        },
        (err: unknown) => {
          setError(messageOf(err));
        },
      ),
    [call],
  );
  useEffect(() => {
    void load();
  }, [load]);

  /** Saves one change; the typed value is cleared only when it was stored. */
  async function save(run: () => Promise<AdminPricing>, clear: () => void) {
    setError(null);
    setNotice(null);
    try {
      setData(await run());
      setNotice(t('admin.costReport.saved'));
      clear();
      onChanged();
    } catch (err) {
      setError(messageOf(err));
    }
  }

  function saveCredit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const rial = tomanToRial(credit);
    if (!rial) {
      setError(t('admin.costReport.badToman'));
      return;
    }
    void save(
      () => call(adminOpsEndpoints.setCreditPrice, { rialPerCredit: rial }),
      () => {
        setCredit('');
      },
    );
  }

  function saveRate(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const rial = tomanToRial(rate);
    if (!rial) {
      setError(t('admin.costReport.badToman'));
      return;
    }
    void save(
      () => call(adminOpsEndpoints.setUsdRate, { rialPerUsd: rial }),
      () => {
        setRate('');
      },
    );
  }

  function saveModel(adapter: string, providerModel: string) {
    const key = `${adapter}|${providerModel}`;
    const usd = toLatinDigits(modelPrice[key] ?? '')
      .trim()
      .replace(/^\$/, '');
    if (!/^\d{1,3}(\.\d{1,6})?$/.test(usd)) {
      setError(t('admin.costReport.badUsd'));
      return;
    }
    void save(
      () => call(adminOpsEndpoints.setModelPrice, { adapter, providerModel, usdPerImage: usd }),
      () => {
        setModelPrice((p) => ({ ...p, [key]: '' }));
      },
    );
  }

  const latestRate = data?.rates[0];
  // The worker's job: the next automatic read is one interval after the last bonbast rate; well
  // past that (a tick plus the first retry) it has failed and is backing off.
  const lastJobRate = data?.rates.find((r) => r.source === 'BONBAST');
  const nextJob = lastJobRate
    ? (() => {
        const at = new Date(
          new Date(lastJobRate.fetchedAt).getTime() + USD_RATE_JOB_HOURS * 3_600_000,
        );
        return { at, late: readAt > at.getTime() + 20 * 60_000 };
      })()
    : null;
  const latestCredit = data?.creditPrices[0];
  return (
    <Section title={t('admin.costReport.pricingTitle')} testId="cost-pricing">
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-emerald-700">
          {notice}
        </p>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2">
        <form
          onSubmit={saveCredit}
          className="flex flex-col gap-2 rounded-lg border border-gray-200 p-3"
          data-testid="credit-price"
        >
          <h3 className="font-medium">{t('admin.costReport.creditValue')}</h3>
          <p className="text-2xl font-semibold">
            {latestCredit ? toman(latestCredit.rialPerCredit) : '—'}
          </p>
          <p className="text-xs text-gray-500">
            {latestCredit
              ? t('admin.costReport.since', {
                  date: formatJalali(new Date(latestCredit.effectiveFrom), true),
                })
              : null}{' '}
            {t('admin.costReport.creditHidden')}
          </p>
          <div className="flex items-end gap-2">
            <Input
              label={t('admin.costReport.newToman')}
              inputMode="numeric"
              value={credit}
              onChange={(e) => {
                setCredit(e.target.value);
              }}
            />
            <Button type="submit">{t('admin.costReport.save')}</Button>
          </div>
        </form>
        <form
          onSubmit={saveRate}
          className="flex flex-col gap-2 rounded-lg border border-gray-200 p-3"
          data-testid="usd-rate"
        >
          <h3 className="font-medium">{t('admin.costReport.usdRate')}</h3>
          <p className="text-2xl font-semibold">
            {latestRate ? toman(latestRate.rialPerUsd) : '—'}
          </p>
          <p className="text-xs text-gray-500">
            {latestRate
              ? t('admin.costReport.rateFrom', {
                  source: t(`admin.costReport.source${latestRate.source}` as MessageKey),
                  date: formatJalali(new Date(latestRate.fetchedAt), true),
                })
              : t('admin.costReport.noRate', { hours: faN(USD_RATE_JOB_HOURS) })}
          </p>
          {nextJob ? (
            <p
              className={`text-xs ${nextJob.late ? 'rounded-md bg-amber-50 p-2 text-amber-900' : 'text-gray-500'}`}
              data-testid="usd-rate-job"
            >
              {nextJob.late
                ? t('admin.costReport.rateLate')
                : t('admin.costReport.rateJob', {
                    hours: faN(USD_RATE_JOB_HOURS),
                    date: formatJalali(nextJob.at, true),
                  })}
            </p>
          ) : null}
          <div className="flex items-end gap-2">
            <Input
              label={t('admin.costReport.manualRate')}
              inputMode="numeric"
              value={rate}
              onChange={(e) => {
                setRate(e.target.value);
              }}
            />
            <Button type="submit" variant="secondary">
              {t('admin.costReport.save')}
            </Button>
          </div>
        </form>
      </div>
      <h3 className="mt-2 font-medium">{t('admin.costReport.models')}</h3>
      <p className="text-xs text-gray-500">{t('admin.costReport.modelsIntro')}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="model-prices">
          <thead className="text-gray-500">
            <tr>
              <th className="p-1 text-start">{t('admin.costReport.model')}</th>
              <th className="p-1 text-end">{t('admin.costReport.calls')}</th>
              <th className="p-1 text-end">{t('admin.costReport.usdPerImage')}</th>
              <th className="p-1" />
            </tr>
          </thead>
          <tbody>
            {(data?.models ?? []).map((m) => {
              const key = `${m.adapter}|${m.providerModel}`;
              const priced = m.unit === 'images' || m.providerModel === '*';
              return (
                <tr key={key} className="border-t border-gray-100">
                  <td className="p-1" dir="ltr">
                    {m.adapter} ·{' '}
                    {m.providerModel === '*' ? t('admin.costReport.anyModel') : m.providerModel}
                  </td>
                  <td className="p-1 text-end">{faN(m.attempts)}</td>
                  <td className="p-1 text-end" dir="ltr">
                    {priced
                      ? m.usdPerImage === null
                        ? '—'
                        : `$${m.usdPerImage}`
                      : t('admin.costReport.reported', { unit: m.unit ?? '—' })}
                  </td>
                  <td className="p-1">
                    {priced ? (
                      <span className="flex items-center justify-end gap-1">
                        <input
                          aria-label={t('admin.costReport.usdPerImage')}
                          dir="ltr"
                          inputMode="decimal"
                          placeholder="0.03"
                          className="w-20 rounded border border-gray-300 px-1 py-0.5"
                          value={modelPrice[key] ?? ''}
                          onChange={(e) => {
                            setModelPrice((p) => ({ ...p, [key]: e.target.value }));
                          }}
                        />
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => {
                            saveModel(m.adapter, m.providerModel);
                          }}
                        >
                          {t('admin.costReport.save')}
                        </Button>
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
