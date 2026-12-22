'use client';
import { DetailFailure } from '../../../../../components/DetailFailure';
import {
  type BatchView,
  FEEDBACK_REASONS,
  FIDELITY_REASONS,
  type FeedbackReason,
  type ShotCell,
  type ShotType,
  photoshootEndpoints as ep,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Modal, Select, Skeleton, toFaDigits, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AiUnavailableBanner, useAiStatus } from '../../../../../lib/ai-status';
import { authedCall, messageOf } from '../../../../../lib/api';
import { useShop } from '../../../../../lib/dashboard-context';

const RUNNING = new Set(['QUEUED', 'RUNNING']);
/** Reasons offered for a photoshoot shot (docs/06 §3, seller studio result). */
const SHOT_REASONS = FEEDBACK_REASONS.filter((r) => r !== 'SLOW');

type Action = { kind: 'reject' | 'regenerate'; cell: ShotCell };

function ShotImage({
  img,
  selected,
  onToggle,
  disabled,
}: {
  img: ShotCell['images'][number];
  selected: boolean;
  onToggle: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled || img.status === 'REJECTED' || img.status === 'PUBLISHED'}
      onClick={onToggle}
      aria-pressed={selected}
      className="relative overflow-hidden rounded border-2 border-transparent aria-pressed:border-brand-600 disabled:opacity-60"
      data-testid="shot-image"
      data-status={img.status}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
      <img src={img.url} alt="" className="aspect-[4/5] w-full object-cover" />
      <span className="absolute start-1 top-1 rounded bg-black/60 px-1 text-[10px] text-white">
        {t('photoshoot.review.aiLabel')}
      </span>
      <span className="absolute bottom-1 end-1 rounded bg-white/90 px-1 text-[10px]">
        {t(`photoshoot.review.imageStatus.${img.status}`)}
      </span>
    </button>
  );
}

/** Review grid (docs/08 §2 step 9): product rows × shot columns, reference beside the result. */
export default function BatchReviewPage() {
  const shop = useShop();
  const ai = useAiStatus('PHOTOSHOOT_SHOT');
  const toast = useToast();
  const [failure, setFailure] = useState<string | null>(null);
  const { id } = useParams<{ id: string }>();
  const readOnly = shop.role === 'VIEWER';
  const [batch, setBatch] = useState<BatchView | null>(null);
  const [selected, setSelected] = useState<Record<string, Set<string>>>({});
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState<FeedbackReason>('SHAPE_CHANGED');
  const [comment, setComment] = useState('');
  const [featured, setFeatured] = useState<ShotType | ''>('FRONT_FULL');
  const [showOthers, setShowOthers] = useState<Record<string, boolean>>({});

  const fetchBatch = useCallback(
    () => authedCall(ep.batchGet, undefined, { params: { shopId: shop.id, batchId: id } }),
    [shop.id, id],
  );
  const load = useCallback(async () => {
    try {
      setBatch(await fetchBatch());
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }, [fetchBatch, toast]);

  useEffect(() => {
    let cancelled = false;
    fetchBatch()
      .then((b) => {
        if (!cancelled) setBatch(b);
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailure(messageOf(err));
      });
    return () => {
      cancelled = true;
    };
  }, [fetchBatch]);

  const running = batch?.rows.some((r) => r.shots.some((s) => RUNNING.has(s.status))) ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void load(), 4000);
    return () => {
      clearInterval(timer);
    };
  }, [running, load]);

  async function act(fn: () => Promise<BatchView>) {
    setBusy(true);
    try {
      setBatch(await fn());
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (failure) return <DetailFailure message={failure} back="/dashboard/photoshoot/batches" />;
  if (!batch) return <Skeleton className="h-60 w-full" />;
  const shopId = shop.id;

  const approve = (cell: ShotCell) => {
    const ids = [...(selected[cell.jobId] ?? new Set<string>())];
    const mediaIds = ids.length > 0 ? ids : cell.images.slice(0, 1).map((i) => i.mediaId);
    void act(() =>
      authedCall(ep.shotApprove, { mediaIds }, { params: { shopId, jobId: cell.jobId } }),
    );
  };

  async function submitAction() {
    if (!action) return;
    const params = { shopId, jobId: action.cell.jobId };
    const c = comment.trim() || null;
    await act(() =>
      action.kind === 'reject'
        ? authedCall(ep.shotReject, { reasons: [reason], comment: c }, { params })
        : authedCall(
            ep.shotRegenerate,
            { reason, comment: c },
            { params, headers: { 'Idempotency-Key': crypto.randomUUID() } },
          ),
    );
    setAction(null);
    setComment('');
  }

  async function publish(target: 'STOREFRONT' | 'ZIP') {
    setBusy(true);
    try {
      const res = await authedCall(
        ep.batchPublish,
        { target, featuredShot: featured || null },
        {
          params: { shopId, batchId: batch?.id ?? id },
          headers: { 'Idempotency-Key': crypto.randomUUID() },
        },
      );
      toast.show(
        target === 'ZIP'
          ? t('photoshoot.review.zipReady')
          : t('photoshoot.review.published', { count: toFaDigits(res.published) }),
        'success',
      );
      await load();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const freeLeft = action?.cell.freeRegenerationsLeft ?? 0;
  const isFree = action?.kind === 'regenerate' && FIDELITY_REASONS.includes(reason) && freeLeft > 0;

  return (
    <div className="flex flex-col gap-4">
      <Link href="/dashboard/photoshoot" className="text-sm text-brand-700 underline">
        {t('photoshoot.review.back')}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{t('photoshoot.review.title')}</h1>
        <AiUnavailableBanner status={ai} />
        <span className="text-sm text-gray-600" data-testid="batch-status">
          {t(`photoshoot.batches.status.${batch.status}`)}
        </span>
      </div>
      {readOnly ? null : (
        <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              loading={busy}
              onClick={() =>
                void act(() =>
                  authedCall(ep.batchApproveAll, {}, { params: { shopId, batchId: batch.id } }),
                )
              }
              data-testid="approve-all"
            >
              {t('photoshoot.review.approveAll')}
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Select
              label={t('photoshoot.review.featured')}
              value={featured}
              onChange={(e) => {
                setFeatured(e.target.value as ShotType | '');
              }}
              options={batch.shotTypes.map((s) => ({
                value: s,
                label: t(`photoshoot.shots.${s}`),
              }))}
            />
            <Button
              loading={busy}
              onClick={() => void publish('STOREFRONT')}
              data-testid="publish-storefront"
            >
              {t('photoshoot.review.publishStorefront')}
            </Button>
            <Button variant="secondary" loading={busy} onClick={() => void publish('ZIP')}>
              {t('photoshoot.review.publishZip')}
            </Button>
            {batch.zipUrl ? (
              <a href={batch.zipUrl} className="text-sm text-brand-700 underline" download>
                {t('photoshoot.review.download')}
              </a>
            ) : null}
          </div>
        </section>
      )}
      {batch.issues.length > 0 ? (
        <ul className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
          {batch.issues.map((i, n) => (
            <li key={`${i.code}-${String(n)}`}>
              {i.shotType ? `${t(`photoshoot.shots.${i.shotType}`)}: ` : null}
              {t(`photoshoot.issues.${i.code}`)}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-col gap-4" data-testid="review-grid">
        {batch.rows.map((row) => (
          <section
            key={row.productId}
            className="flex flex-col gap-2 rounded-xl bg-white p-3 shadow-sm"
            data-testid="review-row"
          >
            <h2 className="font-medium">
              {row.title}
              {row.colorName ? (
                <span className="text-sm text-gray-500"> · {row.colorName}</span>
              ) : null}
            </h2>
            <div className="flex gap-3 overflow-x-auto pb-1">
              {row.garmentRef ? (
                <figure className="flex w-28 shrink-0 flex-col gap-1 text-xs text-gray-500">
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL */}
                  <img
                    src={row.garmentRef.url}
                    alt=""
                    className="aspect-[4/5] w-full rounded object-cover"
                  />
                  <figcaption>{t('photoshoot.review.reference')}</figcaption>
                </figure>
              ) : null}
              {row.shots.map((cell) => {
                const sel = selected[cell.jobId] ?? new Set<string>();
                const done = cell.status === 'SUCCEEDED' || cell.status === 'NEEDS_REVIEW';
                const imgs = showOthers[cell.jobId]
                  ? [...cell.images, ...cell.others]
                  : cell.images;
                return (
                  <div
                    key={cell.jobId}
                    className="flex w-56 shrink-0 flex-col gap-1 text-xs"
                    data-testid="shot-cell"
                    data-shot={cell.shotType}
                    data-status={cell.status}
                  >
                    <span className="font-medium">{t(`photoshoot.shots.${cell.shotType}`)}</span>
                    {RUNNING.has(cell.status) ? (
                      <Skeleton className="aspect-[4/5] w-full" />
                    ) : !done ? (
                      <p className="text-red-700">{t('photoshoot.review.failed')}</p>
                    ) : (
                      <div className="grid grid-cols-2 gap-1">
                        {imgs.map((img) => (
                          <ShotImage
                            key={img.mediaId}
                            img={img}
                            selected={sel.has(img.mediaId)}
                            disabled={readOnly}
                            onToggle={() => {
                              const next = new Set(sel);
                              if (next.has(img.mediaId)) next.delete(img.mediaId);
                              else next.add(img.mediaId);
                              setSelected({ ...selected, [cell.jobId]: next });
                            }}
                          />
                        ))}
                      </div>
                    )}
                    {cell.others.length > 0 && done ? (
                      <button
                        type="button"
                        className="text-start text-brand-700 underline"
                        onClick={() => {
                          setShowOthers({ ...showOthers, [cell.jobId]: !showOthers[cell.jobId] });
                        }}
                      >
                        {t('photoshoot.review.others', { count: toFaDigits(cell.others.length) })}
                      </button>
                    ) : null}
                    {cell.qc.length > 0 ? (
                      <p className="text-gray-500">
                        {t('photoshoot.review.qc')}:{' '}
                        {cell.qc
                          .filter((q) => q.verdict !== 'SKIPPED')
                          .map((q) => t(`photoshoot.review.qcVerdict.${q.verdict}`))
                          .join('، ')}
                      </p>
                    ) : null}
                    {cell.regenerations > 0 ? (
                      <p className="text-gray-500">
                        {t('photoshoot.review.regenerations', {
                          count: toFaDigits(cell.regenerations + 1),
                        })}
                      </p>
                    ) : null}
                    {!readOnly && done ? (
                      <div className="flex flex-wrap gap-1">
                        <Button
                          disabled={busy}
                          onClick={() => {
                            approve(cell);
                          }}
                          data-testid="shot-approve"
                        >
                          {t('photoshoot.review.approve')}
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={busy}
                          onClick={() => {
                            setAction({ kind: 'reject', cell });
                          }}
                        >
                          {t('photoshoot.review.reject')}
                        </Button>
                        <Button
                          variant="secondary"
                          disabled={busy || !ai.available}
                          onClick={() => {
                            setAction({ kind: 'regenerate', cell });
                          }}
                          data-testid="shot-regenerate"
                        >
                          {t('photoshoot.review.regenerate')}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      <Modal
        open={action !== null}
        title={
          action?.kind === 'reject'
            ? t('photoshoot.review.reject')
            : t('photoshoot.review.regenerate')
        }
        closeLabel={t('common.close')}
        onClose={() => {
          setAction(null);
        }}
      >
        <div className="flex flex-col gap-3 p-4">
          <Select
            label={t('photoshoot.review.reason')}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value as FeedbackReason);
            }}
            options={SHOT_REASONS.map((r) => ({ value: r, label: t(`feedbackReasons.${r}`) }))}
            data-testid="action-reason"
          />
          <Input
            label={t('photoshoot.review.comment')}
            value={comment}
            maxLength={500}
            onChange={(e) => {
              setComment(e.target.value);
            }}
          />
          {action?.kind === 'regenerate' ? (
            <p className="text-sm text-gray-600">
              {isFree
                ? t('photoshoot.review.free', { count: toFaDigits(freeLeft) })
                : t('photoshoot.review.paid')}
            </p>
          ) : null}
          <div>
            <Button loading={busy} onClick={() => void submitAction()} data-testid="action-send">
              {t('photoshoot.review.send')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
