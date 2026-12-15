'use client';
import { DetailFailure } from '../../../../../components/DetailFailure';
import { adminCreditEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Modal, Skeleton, formatJalali } from '@stylist/ui';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { CreditsNav, Section } from '../../../../../components/admin/CreditsNav';
import { messageOf } from '../../../../../lib/api';
import { faN, useAdmin, useAdminData } from '../../../../../lib/admin';

/** One batch: invalid rows, preview, execute with progress, reverse (docs/07 §5.1 item 5). */
export default function BatchPage() {
  const { batchId } = useParams<{ batchId: string }>();
  const { call, canChange } = useAdmin();
  const fetcher = useCallback(
    () => call(adminCreditEndpoints.batch, undefined, { params: { batchId } }),
    [batchId, call],
  );
  const { data: batch, error: loadError, reload, setData } = useAdminData(fetcher);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reversing, setReversing] = useState(false);
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<string | null>(null);

  // Polls while the batch runs in the background.
  const running = batch?.status === 'RUNNING';
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void reload(), 1500);
    return () => {
      clearInterval(timer);
    };
  }, [running, reload]);

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await reload();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  if (!batch) {
    return (
      <div className="flex flex-col gap-4">
        <CreditsNav />
        {loadError ? (
          <DetailFailure message={loadError} back="/admin/credits/batches" />
        ) : (
          <Skeleton className="h-40" />
        )}
      </div>
    );
  }
  const params = { params: { batchId } };

  return (
    <div className="flex flex-col gap-4">
      <CreditsNav />
      <Section title={batch.name} testId="batch-detail">
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-gray-500">{t('admin.credits.batchStatus')}</dt>
          <dd data-testid="batch-status">
            {t(`admin.credits.status${batch.status}` as MessageKey)}
          </dd>
          <dt className="text-gray-500">{t('admin.credits.source')}</dt>
          <dd>{t(`admin.credits.source${batch.source}` as MessageKey)}</dd>
          <dt className="text-gray-500">{t('admin.credits.reasonCode')}</dt>
          <dd>
            {t(`grantReasons.${batch.reasonCode}` as MessageKey)} ·{' '}
            <span dir="auto">{batch.reasonText}</span>
          </dd>
          <dt className="text-gray-500">{t('admin.credits.target')}</dt>
          <dd>{t('admin.credits.recipientsCount', { n: faN(batch.recipients) })}</dd>
          {batch.expiresAt ? (
            <>
              <dt className="text-gray-500">{t('admin.credits.expiresAt')}</dt>
              <dd>{formatJalali(new Date(batch.expiresAt))}</dd>
            </>
          ) : null}
        </dl>
        {batch.previewCount !== null && batch.previewTotal !== null ? (
          <p className="font-bold" data-testid="batch-preview">
            {t('admin.credits.previewResult', {
              count: faN(batch.previewCount),
              total: faN(batch.previewTotal),
            })}
          </p>
        ) : null}
        {batch.status === 'RUNNING' || batch.status === 'DONE' || batch.status === 'FAILED' ? (
          <p className="text-sm" data-testid="batch-progress">
            {t('admin.credits.progress', {
              done: faN(batch.doneCount),
              total: faN(batch.recipients),
            })}
          </p>
        ) : null}
        {result ? (
          <p role="status" className="text-sm text-green-700">
            {result}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {canChange ? (
          <div className="flex flex-wrap gap-2">
            {batch.status === 'DRAFT' || batch.status === 'PREVIEWED' ? (
              <Button
                variant="secondary"
                loading={busy}
                onClick={() =>
                  void act(() => call(adminCreditEndpoints.previewBatch, undefined, params))
                }
                data-testid="batch-preview-button"
              >
                {t('admin.credits.preview')}
              </Button>
            ) : null}
            {batch.status === 'PREVIEWED' || batch.status === 'FAILED' ? (
              <Button
                loading={busy}
                onClick={() =>
                  void act(async () => {
                    setData(await call(adminCreditEndpoints.executeBatch, undefined, params));
                  })
                }
                data-testid="batch-execute"
              >
                {batch.status === 'FAILED' ? t('admin.credits.resume') : t('admin.credits.execute')}
              </Button>
            ) : null}
            {batch.status === 'DONE' ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setReversing(true);
                }}
                data-testid="batch-reverse"
              >
                {t('admin.credits.reverseBatch')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </Section>

      {batch.invalidRows.length > 0 ? (
        <Section title={t('admin.credits.invalidRows')} testId="batch-invalid">
          <p className="text-xs text-gray-500">{t('admin.credits.csvPreviewOnly')}</p>
          <ul className="flex flex-col divide-y divide-gray-100 text-sm">
            {batch.invalidRows.map((r) => (
              <li key={r.line} className="flex justify-between gap-2 py-1">
                <span>
                  {t('admin.credits.line', { n: faN(r.line) })} ·{' '}
                  {t(`admin.credits.reason${r.reason}` as MessageKey)}
                </span>
                <span className="truncate font-mono text-xs text-gray-500" dir="ltr">
                  {r.raw}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <Modal
        open={reversing}
        title={t('admin.credits.reverseBatch')}
        closeLabel={t('common.close')}
        onClose={() => {
          setReversing(false);
        }}
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm">{t('admin.credits.reverseBatchIntro')}</p>
          <Input
            label={t('admin.credits.reasonText')}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
            }}
          />
          <Button
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={() =>
              void act(async () => {
                const r = await call(
                  adminCreditEndpoints.reverseBatch,
                  { reasonText: reason.trim() },
                  params,
                );
                setReversing(false);
                setResult(
                  t('admin.credits.reverseBatchResult', {
                    reversed: faN(r.reversed),
                    notReturned: faN(r.notReturned),
                  }),
                );
              })
            }
            data-testid="batch-reverse-confirm"
          >
            {t('admin.credits.confirm')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
