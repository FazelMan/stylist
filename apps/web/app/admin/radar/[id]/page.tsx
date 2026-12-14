'use client';
import {
  RADAR_REPORT_PERIODS,
  type RadarReport,
  type RadarReportPeriod,
  adminRadarEndpoints,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Skeleton, formatJalali, formatToman, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Section } from '../../../../components/admin/CreditsNav';
import { faN, useAdmin, useAdminData } from '../../../../lib/admin';

const label = (key: string, params?: Record<string, string>) =>
  t(`admin.radarReport.${key}` as MessageKey, params);
const day = (d: string) => formatJalali(new Date(`${d}T12:00:00Z`));
const pct = (part: number, whole: number) =>
  whole > 0 ? `${toFaDigits(((part / whole) * 100).toFixed(1))}٪` : '—';
const pos = (p: number | null) => (p === null ? '—' : toFaDigits(p.toFixed(1)));
/** «۱۲ (۴۰٪)», or the count alone when there is nothing to divide by. */
const share = (part: number, whole: number) =>
  whole > 0 ? `${faN(part)} (${pct(part, whole)})` : faN(part);

/** Change against the period before, or nothing when there was nothing to compare with. */
function Change({ now, before }: { now: number; before: number }) {
  if (before === 0) return null;
  const change = Math.round(((now - before) / before) * 100);
  const color = change > 0 ? 'text-green-700' : change < 0 ? 'text-red-700' : 'text-gray-500';
  return (
    <span className={`text-xs ${color}`} dir="ltr">
      {change > 0 ? '+' : ''}
      {toFaDigits(change)}٪
    </span>
  );
}

function Tile({
  title,
  value,
  hint,
  children,
}: {
  title: string;
  value: string;
  hint?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-gray-100 p-3">
      <span className="text-xs text-gray-500">{title}</span>
      <span className="flex items-baseline gap-2 text-xl font-bold">
        {value}
        {children}
      </span>
      {hint ? <span className="text-[11px] text-gray-500">{hint}</span> : null}
    </div>
  );
}

function DailyChart({ daily }: { daily: RadarReport['daily'] }) {
  const max = Math.max(1, ...daily.map((d) => Math.max(d.impressions, d.clicks)));
  const w = 100 / daily.length;
  return (
    <figure className="flex flex-col gap-2">
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-40 w-full rounded bg-gray-50"
        role="img"
        aria-label={label('daily')}
        style={{ transform: 'scaleX(-1)' }}
      >
        {daily.map((d, i) => {
          const hi = (d.impressions / max) * 38;
          const hc = (d.clicks / max) * 38;
          return (
            <g key={d.day}>
              <title>{`${day(d.day)}: ${faN(d.impressions)} / ${faN(d.clicks)}`}</title>
              <rect
                x={i * w + w * 0.1}
                y={40 - hi}
                width={w * 0.4}
                height={hi}
                className="fill-brand-300"
              />
              <rect
                x={i * w + w * 0.5}
                y={40 - hc}
                width={w * 0.4}
                height={hc}
                className="fill-brand-700"
              />
            </g>
          );
        })}
      </svg>
      <figcaption className="flex gap-4 text-xs text-gray-600">
        <span className="flex items-center gap-1">
          <span className="inline-block size-3 rounded-sm bg-brand-300" /> {label('impressions')}
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block size-3 rounded-sm bg-brand-700" /> {label('clicks')}
        </span>
      </figcaption>
    </figure>
  );
}

/** A table, or a short note when it has no rows. */
function Table({
  head,
  rows,
  empty,
  testId,
}: {
  head: string[];
  rows: React.ReactNode[][];
  empty: string;
  testId?: string;
}) {
  if (rows.length === 0) return <p className="text-sm text-gray-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" data-testid={testId}>
        <thead className="text-xs text-gray-500">
          <tr>
            {head.map((h) => (
              <th key={h} className="pe-2 text-start font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-gray-100">
              {r.map((c, j) => (
                <td key={j} className={`py-1 pe-2 ${j === 0 ? '' : 'whitespace-nowrap'}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Price of the shop against the market median, in words («۱۲٪ ارزان‌تر»). */
function priceGap(shop: string, market: string | null): string {
  if (market === null) return label('priceNoMarket');
  const s = Number(shop);
  const m = Number(market);
  if (m === 0) return '—';
  const diff = Math.round(((s - m) / m) * 100);
  if (Math.abs(diff) < 3) return label('priceSame');
  return label(diff < 0 ? 'priceCheaper' : 'pricePricier', { pct: toFaDigits(Math.abs(diff)) });
}

/**
 * ADR 0053: what one radar shop got from the public search, for the brand report. ADR 0055: the
 * same page prints (or saves as PDF from the print dialog) as the report sent to the brand: a
 * cover with the owner's note, no console chrome, no controls.
 */
export default function RadarReportPage() {
  const { id } = useParams<{ id: string }>();
  const { call } = useAdmin();
  const [days, setDays] = useState<RadarReportPeriod>(30);
  // The owner's note on the cover; null until edited (then the default follows the shop name).
  const [note, setNote] = useState<string | null>(null);
  const fetcher = useCallback(
    () =>
      call(adminRadarEndpoints.report, undefined, {
        params: { id },
        query: { days: String(days) },
      }),
    [call, id, days],
  );
  const { data: r, error } = useAdminData(fetcher);
  const shopName = r?.source.name ?? null;

  // The saved PDF is named after the page title.
  useEffect(() => {
    if (!shopName) return undefined;
    const before = document.title;
    document.title = label('printTitle', { shop: shopName });
    return () => {
      document.title = before;
    };
  }, [shopName]);

  if (!r) {
    return error ? (
      <p role="alert" className="text-sm text-red-700">
        {error}
      </p>
    ) : (
      <Skeleton className="h-40" />
    );
  }
  const tot = r.totals;
  const c = r.catalog;
  const noteText = note ?? label('noteDefault', { shop: r.source.name, days: toFaDigits(r.days) });

  return (
    <div className="report-print flex flex-col gap-4" data-testid="radar-report">
      {/* Printed only: the cover of the report sent to the brand. */}
      <header className="hidden flex-col gap-2 border-b border-gray-200 pb-4 print:flex">
        <p className="text-sm font-bold text-brand-700">{t('discovery.siteName')}</p>
        <h1 className="text-2xl font-bold">{label('printHeading', { shop: r.source.name })}</h1>
        <p className="text-sm text-gray-600">
          <span dir="ltr">{r.source.domain}</span> ·{' '}
          {label('period', { from: day(r.from), to: day(r.to) })}
        </p>
        {noteText.trim() ? (
          <p
            className="text-sm leading-7 whitespace-pre-line"
            data-testid="radar-report-note-print"
          >
            {noteText}
          </p>
        ) : null}
      </header>

      <div className="print:hidden">
        <Section title={label('send')} testId="radar-report-send">
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{label('noteLabel')}</span>
              <textarea
                value={noteText}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
                rows={4}
                maxLength={1500}
                className="rounded-lg border border-gray-200 p-2 text-sm leading-6"
                data-testid="radar-report-note"
              />
            </label>
            <p className="text-xs text-gray-500">{label('sendHint')}</p>
            <div>
              <Button
                onClick={() => {
                  window.print();
                }}
                data-testid="radar-report-print"
              >
                {label('print')}
              </Button>
            </div>
          </div>
        </Section>
      </div>

      <h1 className="text-lg font-bold print:hidden">{label('title', { shop: r.source.name })}</h1>

      <Section title={label('summary')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-gray-600 print:hidden">
            <span dir="ltr">{r.source.domain}</span> ·{' '}
            {label('period', { from: day(r.from), to: day(r.to) })}
          </p>
          <nav className="flex gap-2 print:hidden" aria-label={label('periodLabel')}>
            {RADAR_REPORT_PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={days === p}
                onClick={() => {
                  setDays(p);
                }}
                className={`rounded-full border px-3 py-1 text-xs ${
                  days === p
                    ? 'border-brand-600 bg-brand-50 text-brand-700'
                    : 'border-gray-200 text-gray-700'
                }`}
              >
                {label('days', { days: toFaDigits(p) })}
              </button>
            ))}
          </nav>
        </div>
        <p className="text-xs text-gray-500">
          {r.countingSince
            ? label('countingSince', { date: day(r.countingSince) })
            : label('noCountsYet')}
        </p>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4" data-testid="radar-report-totals">
          <Tile
            title={label('impressions')}
            value={faN(tot.impressions)}
            hint={label('impressionsHint')}
          >
            <Change now={tot.impressions} before={tot.prevImpressions} />
          </Tile>
          <Tile title={label('clicks')} value={faN(tot.clicks)} hint={label('clicksHint')}>
            <Change now={tot.clicks} before={tot.prevClicks} />
          </Tile>
          <Tile
            title={label('ctr')}
            value={pct(tot.clicks, tot.impressions)}
            hint={label('ctrHint')}
          />
          <Tile
            title={label('avgPosition')}
            value={pos(tot.avgPosition)}
            hint={label('avgPositionHint')}
          />
        </div>
        <DailyChart daily={r.daily} />
      </Section>

      <Section title={label('demand')} testId="radar-report-demand">
        <p className="text-sm">
          {r.demand.searches > 0
            ? label('demandLine', { count: faN(r.demand.searches) })
            : label('demandNone')}
        </p>
        <Table
          head={[label('colCategory'), label('colSearches')]}
          rows={r.demand.categories.map((x) => [x.nameFa, faN(x.searches)])}
          empty={label('emptyRows')}
        />
        {r.demand.queries.length > 0 ? (
          <>
            <h3 className="text-sm font-bold">{label('demandQueries')}</h3>
            <Table
              head={[label('colQuery'), label('colSearches')]}
              rows={r.demand.queries.map((q) => [<span dir="auto">{q.query}</span>, faN(q.count)])}
              empty={label('emptyRows')}
            />
          </>
        ) : null}
      </Section>

      <Section title={label('topItems')} testId="radar-report-items">
        <Table
          head={[
            label('colTitle'),
            label('impressions'),
            label('clicks'),
            label('ctr'),
            label('avgPosition'),
          ]}
          rows={r.topItems.map((i) => [
            <span dir="auto">{i.title}</span>,
            faN(i.impressions),
            faN(i.clicks),
            pct(i.clicks, i.impressions),
            pos(i.avgPosition),
          ])}
          empty={label('emptyRows')}
        />
      </Section>

      <Section title={label('topQueries')} testId="radar-report-queries">
        <Table
          head={[label('colQuery'), label('colSearches'), label('clicks')]}
          rows={r.topQueries.map((q) => [
            <span dir="auto">{q.query}</span>,
            faN(q.impressions),
            faN(q.clicks),
          ])}
          empty={label('emptyRows')}
        />
        <p className="text-xs text-gray-500">
          {label('queriesPrivacy', {
            min: toFaDigits(r.minQueryCount),
            hidden: faN(r.hiddenQueries),
          })}
        </p>
      </Section>

      <Section title={label('prices')} testId="radar-report-prices">
        <Table
          head={[
            label('colCategory'),
            label('colItems'),
            label('colShopMedian'),
            label('colMarketMedian'),
            label('colGap'),
          ]}
          rows={r.prices.map((p) => [
            p.nameFa,
            faN(p.items),
            formatToman(BigInt(p.shopMedianRial)),
            p.marketMedianRial === null
              ? '—'
              : `${formatToman(BigInt(p.marketMedianRial))} (${label('shops', { n: toFaDigits(p.marketShops) })})`,
            priceGap(p.shopMedianRial, p.marketMedianRial),
          ])}
          empty={label('pricesEmpty')}
        />
      </Section>

      <Section title={label('catalog')} testId="radar-report-catalog">
        <ul className="grid grid-cols-2 gap-2 text-sm md:grid-cols-3">
          <li>{label('live', { n: faN(c.live) })}</li>
          <li>{label('inSearch', { n: share(c.inSearch, c.live) })}</li>
          <li>{label('withPhoto', { n: share(c.withPhoto, c.live) })}</li>
          <li>{label('unpriced', { n: faN(c.live - c.priced) })}</li>
          <li>{label('inStock', { n: faN(c.inStock) })}</li>
          <li>{label('uncategorized', { n: faN(c.uncategorized) })}</li>
        </ul>
      </Section>

      <Section title={label('verified')}>
        <ul className="list-disc ps-5 text-sm text-gray-700">
          <li>{label('verified1')}</li>
          <li>{label('verified2')}</li>
          <li>{label('verified3')}</li>
          <li>{label('verified4')}</li>
        </ul>
        <p className="text-xs text-gray-500">{label('verifiedFair')}</p>
      </Section>

      <Section title={label('method')}>
        <ul className="list-disc ps-5 text-xs text-gray-600">
          <li>{label('method1')}</li>
          <li>{label('method2')}</li>
          <li>{label('method3')}</li>
          <li>{label('method4')}</li>
        </ul>
        <p className="text-xs text-gray-500">
          {label('generatedAt', { date: formatJalali(new Date(r.generatedAt), true) })}
        </p>
      </Section>

      <Link href="/admin/radar" className="text-sm text-brand-700 print:hidden">
        {label('back')}
      </Link>
    </div>
  );
}
