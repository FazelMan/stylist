'use client';
import { ApiError, REPORT_REASONS, reportEndpoints } from '@stylist/contracts';
import type { MessageKey } from '@stylist/i18n';
import { Button, Input, Modal, Select } from '@stylist/ui';
import { useState } from 'react';
import { useTl } from './MarketContext';

/** "Report abuse" on a storefront product (Q146): reason code and optional text, no login. */
export function ReportLink({ shopSlug, productId }: { shopSlug: string; productId: string }) {
  const tl = useTl();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number]>('COUNTERFEIT');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const body = reportEndpoints.create.request.parse({
        shopSlug,
        targetType: 'PRODUCT',
        targetId: productId,
        reason,
        ...(details.trim() ? { details: details.trim() } : {}),
      });
      const res = await fetch(reportEndpoints.create.path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const parsed = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new ApiError(
          'REPORT_FAILED',
          parsed?.error?.message ?? tl('errors.INTERNAL_ERROR'),
          res.status,
        );
      }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : tl('errors.INTERNAL_ERROR'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="self-start text-xs text-gray-500 underline"
        onClick={() => {
          setOpen(true);
        }}
        data-testid="report-link"
      >
        {tl('report.link')}
      </button>
      <Modal
        open={open}
        title={tl('report.title')}
        closeLabel={tl('common.close')}
        onClose={() => {
          setOpen(false);
        }}
      >
        {done ? (
          <p className="text-sm text-green-700" role="status" data-testid="report-done">
            {tl('report.done')}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <Select
              label={tl('report.reason')}
              value={reason}
              onChange={(e) => {
                const r = REPORT_REASONS.find((x) => x === e.target.value);
                if (r) setReason(r);
              }}
              options={REPORT_REASONS.map((r) => ({
                value: r,
                label: tl(`admin.reports.reason${r}` as MessageKey),
              }))}
              data-testid="report-reason"
            />
            <Input
              label={tl('report.details')}
              hint={tl('report.detailsHint')}
              value={details}
              maxLength={500}
              onChange={(e) => {
                setDetails(e.target.value);
              }}
            />
            {error ? (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            ) : null}
            <Button loading={busy} onClick={() => void send()} data-testid="report-send">
              {tl('report.send')}
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}
