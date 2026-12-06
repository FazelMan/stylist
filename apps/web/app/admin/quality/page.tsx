'use client';
import { type QualityFailure, type QualityFailures, qualityEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Select, formatJalali, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Section } from '../../../components/admin/CreditsNav';
import { messageOf } from '../../../lib/api';
import { jobStatusLabel, reasonLabel, useAdmin } from '../../../lib/admin';

type Filters = Record<
  'reason' | 'category' | 'adapter' | 'promptVersion' | 'experimentKey',
  string
>;
const EMPTY: Filters = {
  reason: '',
  category: '',
  adapter: '',
  promptVersion: '',
  experimentKey: '',
};

/** A day input (YYYY-MM-DD) as the start of that day in Tehran, as an ISO time. */
const dayStart = (day: string) => (day ? new Date(`${day}T00:00:00+03:30`).toISOString() : '');

/**
 * Quality console (M1.13 task 7, docs/06 §8): failed and rejected attempts with their reasons.
 * A row opens the job, where its full trace is shown and it can join the evaluation set.
 */
export default function QualityPage() {
  const { call } = useAdmin();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState<QualityFailures | null>(null);
  const [items, setItems] = useState<QualityFailure[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    (cursor?: string) => {
      const query: Record<string, string> = {};
      for (const [k, v] of Object.entries(filters)) if (v) query[k] = v;
      if (from) query.from = dayStart(from);
      if (to) query.to = dayStart(to);
      if (cursor) query.cursor = cursor;
      return call(qualityEndpoints.failures, undefined, { query }).then(
        (res) => {
          setError(null);
          setPage(res);
          setItems((prev) => (cursor ? [...prev, ...res.items] : res.items));
          setBusy(false);
        },
        (err: unknown) => {
          setError(messageOf(err));
          setBusy(false);
        },
      );
    },
    [call, filters, from, to],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const any = { value: '', label: t('admin.credits.any') };
  const facet = (key: keyof Filters, values: string[], label: string) => (
    <Select
      label={label}
      value={filters[key]}
      onChange={(e) => {
        setFilters((f) => ({ ...f, [key]: e.target.value }));
      }}
      options={[any, ...values.map((v) => ({ value: v, label: reasonLabel(v) }))]}
      data-testid={`quality-${key}`}
    />
  );
  const f = page?.facets;

  return (
    <Section title={t('admin.quality.title')} testId="quality-page">
      <p className="text-xs text-gray-500">{t('admin.quality.intro')}</p>
      <div className="flex flex-wrap items-end gap-2">
        {facet('reason', f?.reasons ?? [], t('admin.quality.reason'))}
        {facet('category', f?.categories ?? [], t('admin.quality.category'))}
        {facet('adapter', f?.adapters ?? [], t('admin.quality.adapter'))}
        {facet('promptVersion', f?.promptVersions ?? [], t('admin.quality.promptVersion'))}
        {facet('experimentKey', f?.experimentKeys ?? [], t('admin.quality.experiment'))}
        <Input
          type="date"
          label={t('admin.quality.from')}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
          }}
        />
        <Input
          type="date"
          label={t('admin.quality.to')}
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
          }}
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {page && items.length === 0 ? (
        <p className="text-sm text-gray-500">{t('admin.quality.empty')}</p>
      ) : null}
      <ul className="flex flex-col divide-y divide-gray-100 text-sm" data-testid="quality-list">
        {items.map((r) => (
          <li key={r.id}>
            <Link
              href={`/admin/jobs/${r.jobId}`}
              className="flex justify-between gap-2 py-2 hover:bg-gray-50"
              data-testid="quality-row"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium" dir="ltr">
                  {r.jobType} · {r.adapter}
                </span>
                <span className="block truncate text-xs text-gray-500">
                  {[
                    r.fallbackReason ?? (r.finalVerdict !== 'PASS' ? r.finalVerdict : null),
                    ...r.feedbackReasons,
                  ]
                    .filter((x): x is string => Boolean(x))
                    .map(reasonLabel)
                    .join('، ')}
                  {r.rating !== null
                    ? ` · ${t('admin.quality.rating')} ${toFaDigits(r.rating)}`
                    : ''}
                </span>
                <span className="block truncate text-xs text-gray-400" dir="ltr">
                  {r.category ?? '—'} · {r.promptVersion ?? '—'}
                  {r.experimentKey ? ` · ${r.experimentKey}` : ''}
                </span>
              </span>
              <span className="shrink-0 text-end text-xs text-gray-500">
                <span className="block">{jobStatusLabel(r.jobStatus)}</span>
                <span className="block">{formatJalali(new Date(r.createdAt), true)}</span>
                {!r.canAddToEval ? (
                  <span className="block text-amber-700">{t('admin.quality.tryonNoEval')}</span>
                ) : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {page?.nextCursor ? (
        <Button
          variant="secondary"
          loading={busy}
          onClick={() => {
            setBusy(true);
            void load(page.nextCursor ?? '');
          }}
        >
          {t('admin.quality.more')}
        </Button>
      ) : null}
    </Section>
  );
}
