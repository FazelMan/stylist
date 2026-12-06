'use client';
import { type AdminReport, adminOpsEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Modal, Select, formatJalali } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Section } from '../../../components/admin/CreditsNav';
import { messageOf } from '../../../lib/api';
import { useAdmin } from '../../../lib/admin';

type Action = 'REMOVE_MEDIA' | 'SUSPEND_SHOP' | 'DISMISS';
const label = (key: string) => t(`admin.reports.${key}` as MessageKey);

/** Abuse reports and their actions: remove an image, suspend the shop, dismiss (Q146). */
export default function ReportsPage() {
  const { call, canChange } = useAdmin();
  const [status, setStatus] = useState('OPEN');
  const [items, setItems] = useState<AdminReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ report: AdminReport; action: Action } | null>(null);
  const [note, setNote] = useState('');
  const [mediaId, setMediaId] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      call(adminOpsEndpoints.reports, undefined, { query: status ? { status } : {} }).then(
        (page) => {
          setError(null);
          setItems(page.items);
        },
        (err: unknown) => {
          setError(messageOf(err));
        },
      ),
    [call, status],
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function resolve() {
    if (!open) return;
    setBusy(true);
    setActionError(null);
    try {
      await call(
        adminOpsEndpoints.resolveReport,
        {
          action: open.action,
          note,
          ...(open.action === 'REMOVE_MEDIA' && open.report.targetType !== 'MEDIA'
            ? { mediaId }
            : {}),
        },
        { params: { reportId: open.report.id } },
      );
      setOpen(null);
      await load();
    } catch (err) {
      setActionError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  function start(report: AdminReport, action: Action) {
    setNote('');
    setMediaId('');
    setActionError(null);
    setOpen({ report, action });
  }

  return (
    <Section title={label('title')} testId="reports-page">
      <Select
        label={t('admin.jobs.status')}
        value={status}
        onChange={(e) => {
          setStatus(e.target.value);
        }}
        options={[
          { value: '', label: t('admin.credits.any') },
          ...['OPEN', 'RESOLVED', 'DISMISSED'].map((s) => ({
            value: s,
            label: label(`status${s}`),
          })),
        ]}
      />
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {items && items.length === 0 ? (
        <p className="text-sm text-gray-500">{label('empty')}</p>
      ) : null}
      <ul className="flex flex-col divide-y divide-gray-100 text-sm" data-testid="reports-list">
        {(items ?? []).map((r) => (
          <li key={r.id} className="flex flex-col gap-1 py-2" data-testid="report-row">
            <div className="flex justify-between gap-2">
              <span className="font-medium">
                {label(`reason${r.reason}`)} · {label(`target${r.targetType}`)}
              </span>
              <span className="shrink-0 text-gray-500" data-testid="report-status">
                {label(`status${r.status}`)}
              </span>
            </div>
            {r.shopId ? (
              <Link href={`/admin/shops/${r.shopId}`} className="text-brand-700" dir="auto">
                {r.shopName ?? r.shopId}
              </Link>
            ) : null}
            <span className="text-xs text-gray-500" dir="ltr">
              {r.targetId}
            </span>
            {r.details ? (
              <p className="text-gray-700" dir="auto">
                {r.details}
              </p>
            ) : null}
            <span className="text-xs text-gray-500">
              {formatJalali(new Date(r.createdAt), true)}
              {r.action ? ` · ${label(`action${r.action}`)}` : ''}
            </span>
            {canChange && r.status === 'OPEN' ? (
              <div className="flex flex-wrap gap-2">
                {r.targetType !== 'SHOP' ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      start(r, 'REMOVE_MEDIA');
                    }}
                  >
                    {label('actionREMOVE_MEDIA')}
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  onClick={() => {
                    start(r, 'SUSPEND_SHOP');
                  }}
                  data-testid="report-suspend"
                >
                  {label('actionSUSPEND_SHOP')}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    start(r, 'DISMISS');
                  }}
                  data-testid="report-dismiss"
                >
                  {label('actionDISMISS')}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <Modal
        open={open !== null}
        title={open ? label(`action${open.action}`) : ''}
        closeLabel={t('common.close')}
        onClose={() => {
          setOpen(null);
        }}
      >
        <div className="flex flex-col gap-3">
          {open?.action === 'REMOVE_MEDIA' && open.report.targetType !== 'MEDIA' ? (
            <Input
              label={label('mediaId')}
              value={mediaId}
              dir="ltr"
              onChange={(e) => {
                setMediaId(e.target.value);
              }}
            />
          ) : null}
          <Input
            label={label('note')}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
            data-testid="report-note"
          />
          {actionError ? (
            <p role="alert" className="text-sm text-red-700">
              {actionError}
            </p>
          ) : null}
          <Button
            loading={busy}
            disabled={note.trim().length < 3}
            onClick={() => void resolve()}
            data-testid="report-confirm"
          >
            {label('confirm')}
          </Button>
        </div>
      </Modal>
    </Section>
  );
}
