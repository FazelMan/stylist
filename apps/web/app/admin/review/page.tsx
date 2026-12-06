'use client';
import { type EvalAnswers, adminOpsEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Skeleton, toFaDigits } from '@stylist/ui';
import { useCallback, useState } from 'react';
import { Section } from '../../../components/admin/CreditsNav';
import { messageOf } from '../../../lib/api';
import { faN, useAdmin, useAdminData } from '../../../lib/admin';

const QUESTIONS = ['colorOk', 'shapeOk', 'lengthOk', 'detailsOk', 'faceOk', 'publishable'] as const;
type Draft = Partial<Record<(typeof QUESTIONS)[number], boolean>>;
const ratio = (x: number | null) => (x === null ? '—' : `${toFaDigits(Math.round(x * 100))}٪`);

/** Human review of studio and photoshoot outputs (docs/06 §5, Q145) and QC precision/recall. */
export default function ReviewPage() {
  const { call, canChange } = useAdmin();
  const queueFetcher = useCallback(() => call(adminOpsEndpoints.reviewQueue), [call]);
  const metricsFetcher = useCallback(() => call(adminOpsEndpoints.qcMetrics), [call]);
  const queue = useAdminData(queueFetcher);
  const metrics = useAdminData(metricsFetcher);
  const [draft, setDraft] = useState<Draft>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const item = queue.data?.items[0];
  const complete = QUESTIONS.every((q) => draft[q] !== undefined);

  async function save() {
    if (!item || !complete) return;
    setBusy(true);
    setError(null);
    try {
      await call(
        adminOpsEndpoints.label,
        { answers: draft as EvalAnswers },
        { params: { jobId: item.jobId } },
      );
      setDraft({});
      await Promise.all([queue.reload(), metrics.reload()]);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Section title={t('admin.review.title')} testId="review-page">
        <p className="text-sm text-gray-600">{t('admin.review.intro')}</p>
        {queue.error ? (
          <p role="alert" className="text-sm text-red-700">
            {queue.error}
          </p>
        ) : null}
        {!queue.data && !queue.error ? <Skeleton className="h-40" /> : null}
        {queue.data ? (
          <p className="text-sm" data-testid="review-remaining">
            {t('admin.review.remaining', { n: faN(queue.data.remaining) })}
          </p>
        ) : null}
        {queue.data && !item ? (
          <p className="text-sm text-gray-500">{t('admin.review.empty')}</p>
        ) : null}
        {item ? (
          <div className="flex flex-col gap-3" data-testid="review-item">
            <p className="text-xs text-gray-500" dir="ltr">
              {item.type} · {item.adapter ?? '—'} · qc {item.qcConfigVersion ?? '—'}
            </p>
            <p className="text-sm">
              {t('admin.review.qcVerdict', { v: item.finalVerdict ?? '—' })}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {item.outputs.map((url) => (
                // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimisable
                <img
                  key={url}
                  src={url}
                  alt=""
                  className="w-full rounded border border-gray-100 object-contain"
                />
              ))}
            </div>
            {canChange ? (
              <>
                <fieldset className="flex flex-col gap-2">
                  {QUESTIONS.map((q) => (
                    <div key={q} className="flex items-center justify-between gap-2 text-sm">
                      <span>{t(`admin.review.${q}` as MessageKey)}</span>
                      <span className="flex gap-1">
                        {[true, false].map((v) => (
                          <button
                            key={String(v)}
                            type="button"
                            aria-pressed={draft[q] === v}
                            onClick={() => {
                              setDraft((d) => ({ ...d, [q]: v }));
                            }}
                            className="rounded-full border border-gray-200 px-3 py-1 aria-pressed:border-brand-600 aria-pressed:bg-brand-50 aria-pressed:text-brand-700"
                            data-testid={`review-${q}-${v ? 'yes' : 'no'}`}
                          >
                            {v ? t('admin.review.yes') : t('admin.review.no')}
                          </button>
                        ))}
                      </span>
                    </div>
                  ))}
                </fieldset>
                {error ? (
                  <p role="alert" className="text-sm text-red-700">
                    {error}
                  </p>
                ) : null}
                <Button
                  disabled={!complete}
                  loading={busy}
                  onClick={() => void save()}
                  data-testid="review-save"
                >
                  {t('admin.review.save')}
                </Button>
              </>
            ) : (
              <p className="text-sm text-gray-500">{t('admin.review.superOnly')}</p>
            )}
          </div>
        ) : null}
      </Section>

      <Section title={t('admin.review.metrics')}>
        {metrics.data && metrics.data.rows.length === 0 ? (
          <p className="text-sm text-gray-500">{t('admin.review.noMetrics')}</p>
        ) : null}
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="review-metrics">
            <thead className="text-gray-500">
              <tr>
                <th className="p-1 text-start">{t('admin.costs.adapter')}</th>
                <th className="p-1 text-start">{t('admin.review.qcVersion')}</th>
                <th className="p-1 text-end">{t('admin.review.labeled')}</th>
                <th className="p-1 text-end">{t('admin.review.precision')}</th>
                <th className="p-1 text-end">{t('admin.review.recall')}</th>
              </tr>
            </thead>
            <tbody>
              {(metrics.data?.rows ?? []).map((r) => (
                <tr key={`${r.adapter}-${r.qcConfigVersion}`} className="border-t border-gray-100">
                  <td className="p-1" dir="ltr">
                    {r.adapter}
                  </td>
                  <td className="p-1" dir="ltr">
                    {r.qcConfigVersion}
                  </td>
                  <td className="p-1 text-end">{faN(r.labeled)}</td>
                  <td className="p-1 text-end">{ratio(r.precision)}</td>
                  <td className="p-1 text-end">{ratio(r.recall)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </div>
  );
}
