'use client';
import { adminOpsEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Modal, Skeleton, formatJalali, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { Section } from '../../../../components/admin/CreditsNav';
import { messageOf } from '../../../../lib/api';
import {
  faN,
  jobStatusLabel,
  newIdempotencyKey,
  useAdmin,
  useAdminData,
} from '../../../../lib/admin';

/** One job: input, every attempt with its QC checks, and the re-run (Q144). */
export default function JobPage() {
  const { jobId } = useParams<{ jobId: string }>();
  const { call, canChange } = useAdmin();
  const fetcher = useCallback(
    () => call(adminOpsEndpoints.job, undefined, { params: { jobId } }),
    [call, jobId],
  );
  const { data: job, error: loadError } = useAdminData(fetcher);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newJob, setNewJob] = useState<string | null>(null);

  if (!job) {
    return loadError ? (
      <p role="alert" className="text-sm text-red-700">
        {loadError}
      </p>
    ) : (
      <Skeleton className="h-40" />
    );
  }

  async function rerun() {
    setBusy(true);
    setError(null);
    try {
      const res = await call(adminOpsEndpoints.rerun, undefined, {
        params: { jobId },
        headers: { 'idempotency-key': newIdempotencyKey() },
      });
      setNewJob(res.jobId);
      setConfirm(false);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Section title={job.type} testId="job-detail">
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-gray-500">{t('admin.jobs.status')}</dt>
          <dd data-testid="job-detail-status">{jobStatusLabel(job.status)}</dd>
          <dt className="text-gray-500">{t('admin.jobs.shop')}</dt>
          <dd>
            <Link href={`/admin/shops/${job.shopId}`} className="text-brand-700" dir="auto">
              {job.shopName}
            </Link>
          </dd>
          <dt className="text-gray-500">{t('admin.jobs.provider')}</dt>
          <dd dir="ltr" className="text-end">
            {job.provider ? `${job.provider} / ${job.providerModel ?? ''}` : '—'}
          </dd>
          <dt className="text-gray-500">{t('admin.jobs.cost')}</dt>
          <dd>{faN(job.costCredits)}</dd>
          <dt className="text-gray-500">{t('admin.jobs.attempts')}</dt>
          <dd>{faN(job.attempts)}</dd>
          <dt className="text-gray-500">{t('admin.jobs.error')}</dt>
          <dd dir="ltr" className="text-end">
            {job.errorCode ?? '—'}
          </dd>
          <dt className="text-gray-500">{t('admin.jobs.created')}</dt>
          <dd>{formatJalali(new Date(job.createdAt), true)}</dd>
          <dt className="text-gray-500">{t('admin.jobs.finished')}</dt>
          <dd>{job.finishedAt ? formatJalali(new Date(job.finishedAt), true) : '—'}</dd>
          {job.rerunOf ? (
            <>
              <dt className="text-gray-500">{t('admin.jobs.rerunOf')}</dt>
              <dd>
                <Link href={`/admin/jobs/${job.rerunOf}`} className="text-brand-700" dir="ltr">
                  {job.rerunOf}
                </Link>
              </dd>
            </>
          ) : null}
        </dl>
        {canChange && job.canRerun ? (
          <div>
            <Button
              variant="secondary"
              onClick={() => {
                setConfirm(true);
              }}
              data-testid="job-rerun"
            >
              {t('admin.jobs.rerun')}
            </Button>
          </div>
        ) : null}
        {newJob ? (
          <p className="text-sm text-green-700" data-testid="job-rerun-done">
            {t('admin.jobs.rerunDone')}{' '}
            <Link href={`/admin/jobs/${newJob}`} className="text-brand-700">
              {t('admin.jobs.openNew')}
            </Link>
          </p>
        ) : null}
      </Section>

      <Section title={t('admin.jobs.input')}>
        {job.input === null ? (
          <p className="text-sm text-gray-500">{t('admin.jobs.inputHidden')}</p>
        ) : (
          <pre dir="ltr" className="max-h-64 overflow-auto rounded bg-gray-50 p-2 text-xs">
            {JSON.stringify(job.input, null, 2)}
          </pre>
        )}
      </Section>

      <Section title={t('admin.jobs.traces')}>
        {job.traces.length === 0 ? (
          <p className="text-sm text-gray-500">{t('admin.jobs.noTraces')}</p>
        ) : null}
        {job.traces.map((tr) => (
          <div
            key={tr.id}
            className="flex flex-col gap-1 border-t border-gray-100 pt-2 text-sm"
            data-testid="job-trace"
          >
            <p className="font-medium" dir="ltr">
              #{tr.attempt} {tr.adapter} / {tr.providerModel} — {tr.finalVerdict}
            </p>
            <p className="text-xs text-gray-500" dir="ltr">
              router {tr.routerConfigVersion} · qc {tr.qcConfigVersion} · prompt{' '}
              {tr.promptVersion ?? '—'} · worker {tr.workerVersion}
            </p>
            <p className="text-xs text-gray-500">
              {t('admin.jobs.timing')}: {toFaDigits(tr.queueMs)} / {toFaDigits(tr.runMs)} ms ·{' '}
              {t('admin.jobs.providerCost')}:{' '}
              <span dir="ltr">
                {tr.providerCost ?? '—'} {tr.providerCostUnit ?? ''}
              </span>
              {tr.fallbackReason ? ` · ${t('admin.jobs.fallback')}: ${tr.fallbackReason}` : ''}
            </p>
            <ul className="flex flex-wrap gap-1" dir="ltr">
              {tr.qcResults.map((q) => (
                <li key={q.check} className="rounded bg-gray-100 px-2 py-0.5 text-xs">
                  {q.check}: {q.verdict}
                  {q.score !== null
                    ? ` (${String(q.score)}${q.threshold !== null ? ` / ${String(q.threshold)}` : ''})`
                    : ''}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Modal
        open={confirm}
        title={t('admin.jobs.rerun')}
        closeLabel={t('common.close')}
        onClose={() => {
          setConfirm(false);
        }}
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm text-gray-600">{t('admin.jobs.rerunIntro')}</p>
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
          <Button loading={busy} onClick={() => void rerun()} data-testid="job-rerun-confirm">
            {t('admin.jobs.rerun')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
