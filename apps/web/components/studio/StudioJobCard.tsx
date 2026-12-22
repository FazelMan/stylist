'use client';
import Image from 'next/image';
import {
  FEEDBACK_REASONS,
  type FeedbackReason,
  type StudioJobView,
  studioEndpoints as ep,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Select, formatJalali, toFaDigits, useToast } from '@stylist/ui';
import { useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

const label = (key: string) => t(key as never);

/** One studio job: result beside its reference, QC in plain words, approve / reject / again. */
export function StudioJobCard({
  shopId,
  job,
  readOnly,
  products,
  onChanged,
  wooConnected = false,
}: {
  shopId: string;
  job: StudioJobView;
  readOnly: boolean;
  /** Products a free image (made without a product) can be published to. */
  products: readonly { id: string; title: string }[];
  onChanged: () => Promise<void>;
  /** ADR 0079: the shop's WooCommerce site is connected (and its switch is on). */
  wooConnected?: boolean;
}) {
  const toast = useToast();
  const [mode, setMode] = useState<'reject' | 'regenerate' | null>(null);
  const [reason, setReason] = useState<FeedbackReason>('SHAPE_CHANGED');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState('');
  const [color, setColor] = useState('');
  const [asMain, setAsMain] = useState(false);
  // One key per card: a double click never sends the image twice (the API claims it too).
  const [wooKey] = useState(() => crypto.randomUUID());
  // ADR 0079: an approved product image may go to the product's WooCommerce gallery.
  const wooReady =
    wooConnected &&
    !readOnly &&
    job.tool !== 'MODEL_CREATE' &&
    job.decision === 'APPROVED' &&
    job.output !== null;
  const params = { shopId, jobId: job.id };
  const decidable =
    !readOnly &&
    job.output !== null &&
    job.decision === 'PENDING' &&
    (job.status === 'SUCCEEDED' || job.status === 'NEEDS_REVIEW');
  // M1.7 ب task 5: approving a free image asks which product (and colour) it belongs to.
  const needsTarget = job.tool !== 'MODEL_CREATE' && job.productId === null;

  async function run(action: () => Promise<StudioJobView>, done?: (v: StudioJobView) => string) {
    setBusy(true);
    try {
      const v = await action();
      if (done) toast.show(done(v), 'success');
      setMode(null);
      setComment('');
      await onChanged();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      className="flex flex-col gap-3 rounded-lg border border-gray-200 p-3"
      data-testid="studio-job"
      data-job-id={job.id}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium">
          {label(`studio.tools.${job.tool}`)}
          {job.productTitle ? ` — ${job.productTitle}` : ''}
        </span>
        <span
          className={
            job.status === 'NEEDS_REVIEW'
              ? 'rounded bg-amber-100 px-2 py-0.5 text-amber-900'
              : 'rounded bg-gray-100 px-2 py-0.5 text-gray-700'
          }
          data-testid="studio-job-status"
        >
          {label(`studio.status.${job.status}`)}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <figure className="flex flex-col gap-1">
          {job.referenceUrl ? (
            <Image
              unoptimized
              width={400}
              height={600}
              src={job.referenceUrl}
              alt=""
              className="aspect-[2/3] w-full rounded-xl bg-gray-50 object-contain"
            />
          ) : (
            <div className="aspect-[2/3] w-full rounded-xl bg-gray-50" />
          )}
          <figcaption className="text-xs text-gray-600">{t('studio.reference')}</figcaption>
        </figure>
        <figure className="relative flex flex-col gap-1">
          {job.output ? (
            <Image
              unoptimized
              width={400}
              height={600}
              src={job.output.url}
              alt=""
              className="aspect-[2/3] w-full rounded-xl bg-gray-50 object-contain"
              data-testid="studio-output"
            />
          ) : (
            <div className="flex aspect-[2/3] w-full items-center justify-center rounded bg-gray-50 text-xs text-gray-500">
              {job.status === 'FAILED'
                ? (job.errorMessage ?? t('studio.status.FAILED'))
                : t('studio.status.RUNNING')}
            </div>
          )}
          {job.output ? (
            <span className="absolute bottom-6 start-1 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-white">
              {t('studio.aiLabel')}
            </span>
          ) : null}
          <figcaption className="text-xs text-gray-600">{t('studio.result')}</figcaption>
        </figure>
      </div>
      {job.wornSize && job.modelSize ? (
        <p className="text-xs text-gray-700" data-testid="studio-job-fit">
          {t('studio.fit.jobTag', { size: job.wornSize, model: job.modelSize })}
        </p>
      ) : null}
      {job.warnings.map((w) => (
        <p key={w} className="rounded bg-amber-50 p-2 text-xs text-amber-900" role="note">
          {label(`studio.warnings.${w}`)}
        </p>
      ))}
      {job.qc.length > 0 ? (
        <ul className="flex flex-wrap gap-1 text-xs" aria-label={t('studio.qcTitle')}>
          {job.qc.map((c) => (
            <li
              key={c.check}
              className={
                c.verdict === 'PASS'
                  ? 'rounded bg-green-50 px-2 py-0.5 text-green-800'
                  : c.verdict === 'SKIPPED'
                    ? 'rounded bg-gray-50 px-2 py-0.5 text-gray-600'
                    : 'rounded bg-amber-50 px-2 py-0.5 text-amber-900'
              }
            >
              {t(`studio.qcPlain.${c.verdict}` as never, {
                check: label(`studio.qcChecks.${c.check}`),
              })}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
        {/* Nothing to decide while the image is being made or when it failed. */}
        <span data-testid="studio-job-decision">
          {job.decision === 'PENDING' && !job.output
            ? ''
            : label(`studio.decision.${job.decision}`)}
        </span>
        <span data-testid="studio-job-cost">
          {job.status === 'FAILED'
            ? t('studio.notCharged')
            : t('credits.unit', { n: toFaDigits(String(job.costCredits)) })}
          {job.refundedCredits > 0
            ? ` — ${t('studio.refunded', { count: toFaDigits(String(job.refundedCredits)) })}`
            : ''}
          {' · '}
          {formatJalali(new Date(job.createdAt))}
        </span>
      </div>
      {wooReady ? (
        job.wooImageId ? (
          <p className="text-xs text-green-800" data-testid="studio-woo-published">
            {t('studio.woo.published')}
          </p>
        ) : (
          <div className="flex flex-wrap items-end gap-3">
            {job.productId === null ? (
              <Select
                label={t('studio.approveTarget')}
                value={target}
                options={[
                  { value: '', label: '—' },
                  ...products.map((p) => ({ value: p.id, label: p.title })),
                ]}
                onChange={(e) => {
                  setTarget(e.target.value);
                }}
                data-testid="studio-woo-product"
              />
            ) : null}
            <Button
              variant="secondary"
              loading={busy}
              disabled={job.productId === null && !target}
              onClick={() => {
                void run(
                  () =>
                    authedCall(
                      ep.publishWoo,
                      { productId: job.productId ?? (target || null), asMain },
                      { params, headers: { 'Idempotency-Key': wooKey } },
                    ),
                  () => t('studio.woo.done'),
                );
              }}
              data-testid="studio-woo-publish"
            >
              {t('studio.woo.publish')}
            </Button>
            <label className="flex items-center gap-1 text-xs">
              <input
                type="checkbox"
                checked={asMain}
                onChange={(e) => {
                  setAsMain(e.target.checked);
                }}
                data-testid="studio-woo-main"
              />
              {t('studio.woo.asMain')}
            </label>
          </div>
        )
      ) : null}
      {decidable && needsTarget ? (
        <div className="grid gap-2 sm:grid-cols-2">
          <Select
            label={t('studio.approveTarget')}
            value={target}
            options={[
              { value: '', label: '—' },
              ...products.map((p) => ({ value: p.id, label: p.title })),
            ]}
            onChange={(e) => {
              setTarget(e.target.value);
            }}
            data-testid="studio-approve-product"
          />
          <Input
            label={t('studio.approveColor')}
            value={color}
            maxLength={40}
            onChange={(e) => {
              setColor(e.target.value);
            }}
          />
        </div>
      ) : null}
      {decidable ? (
        <div className="flex flex-wrap gap-2">
          <Button
            loading={busy}
            disabled={needsTarget && !target}
            onClick={() => {
              const body = needsTarget
                ? { productId: target, colorName: color.trim() || null }
                : {};
              void run(
                () => authedCall(ep.approve, body, { params }),
                () =>
                  job.tool === 'MODEL_CREATE'
                    ? t('studio.decision.APPROVED')
                    : t('studio.approved'),
              );
            }}
            data-testid="studio-approve"
          >
            {job.tool === 'MODEL_CREATE' ? t('studio.approveModel') : t('studio.approve')}
          </Button>
          <Button
            variant="secondary"
            onClick={() => {
              setMode('reject');
            }}
            data-testid="studio-reject"
          >
            {t('studio.reject')}
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setMode('regenerate');
            }}
          >
            {t('studio.regenerate')}
          </Button>
        </div>
      ) : null}
      {mode ? (
        <div className="flex flex-col gap-2 rounded border border-gray-200 p-2">
          <Select
            label={t('studio.reason')}
            value={reason}
            options={FEEDBACK_REASONS.map((r) => ({
              value: r,
              label: label(`feedbackReasons.${r}`),
            }))}
            onChange={(e) => {
              setReason(e.target.value as FeedbackReason);
            }}
            data-testid="studio-reason"
          />
          <label className="flex flex-col gap-1 text-sm">
            {t('studio.comment')}
            <textarea
              className="rounded-lg border border-gray-300 p-2"
              maxLength={500}
              value={comment}
              onChange={(e) => {
                setComment(e.target.value);
              }}
            />
          </label>
          <div>
            <Button
              loading={busy}
              onClick={() => {
                const body = { reason, comment: comment.trim() || null };
                void run(
                  () =>
                    mode === 'reject'
                      ? authedCall(ep.reject, body, { params })
                      : authedCall(ep.regenerate, body, {
                          params,
                          headers: { 'Idempotency-Key': crypto.randomUUID() },
                        }),
                  (v) =>
                    v.refundedCredits > 0
                      ? t('studio.refunded', { count: toFaDigits(String(v.refundedCredits)) })
                      : t('studio.created'),
                );
              }}
              data-testid="studio-send"
            >
              {t('studio.send')}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
