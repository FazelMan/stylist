'use client';
import {
  type AdminOverview,
  type CreditFlow,
  adminCreditEndpoints,
  ledgerKindSchema,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Select, Skeleton } from '@stylist/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { CreditsNav, Section } from '../../../components/admin/CreditsNav';
import { currentAccessToken, ensureSession, messageOf } from '../../../lib/api';
import { faN, useAdmin } from '../../../lib/admin';

const FLOW_ROWS: (keyof CreditFlow)[] = [
  'manualGranted',
  'manualDeducted',
  'purchased',
  'planMonthly',
  'autoGranted',
  'consumed',
  'expired',
  'reversed',
  'refunded',
];

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Overview of all wallets (docs/07 §5.1 item 1) and the ledger CSV export (item 10). */
export default function CreditsOverviewPage() {
  const { call } = useAdmin();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    call(adminCreditEndpoints.overview)
      .then(setData)
      .catch((err: unknown) => {
        setError(messageOf(err));
      });
  }, [call]);

  return (
    <div className="flex flex-col gap-4">
      <CreditsNav />
      {error ? (
        <p role="alert" className="text-red-700">
          {error}
        </p>
      ) : null}
      {!data ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <>
          <section className="grid grid-cols-1 gap-2 sm:grid-cols-3" data-testid="admin-liability">
            <Stat label={t('admin.credits.liability')} value={faN(data.liability.balance)} />
            <Stat label={t('admin.credits.reservedAll')} value={faN(data.liability.reserved)} />
            <Stat label={t('admin.credits.wallets')} value={faN(data.liability.wallets)} />
          </section>
          <Section title={t('admin.credits.overview')}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-sm">
                <thead>
                  <tr className="text-gray-500">
                    <th className="p-2 text-start font-normal" />
                    <th className="p-2 text-start font-normal">{t('admin.credits.day')}</th>
                    <th className="p-2 text-start font-normal">{t('admin.credits.week')}</th>
                    <th className="p-2 text-start font-normal">{t('admin.credits.month')}</th>
                  </tr>
                </thead>
                <tbody>
                  {FLOW_ROWS.map((k) => (
                    <tr key={k} className="border-t border-gray-100">
                      <th className="p-2 text-start font-medium">
                        {t(`admin.credits.${k}` as MessageKey)}
                      </th>
                      <td className="p-2">{faN(data.windows.day[k])}</td>
                      <td className="p-2">{faN(data.windows.week[k])}</td>
                      <td className="p-2">{faN(data.windows.month[k])}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm">
              <span className="font-medium">{t('admin.credits.providerCost')}: </span>
              <span dir="ltr">${data.providerCost.usd}</span>
              <span className="text-gray-500">
                {' — '}
                {t('admin.credits.providerCostNote', {
                  traces: faN(data.providerCost.traces),
                  credits: faN(data.providerCost.creditsCaptured),
                })}
              </span>
            </p>
          </Section>
          <Section title={t('admin.credits.topWallets')}>
            {data.topWallets.length === 0 ? (
              <p className="text-sm text-gray-500">{t('admin.credits.noResults')}</p>
            ) : (
              <ol className="flex flex-col divide-y divide-gray-100 text-sm">
                {data.topWallets.map((w) => (
                  <li key={w.accountId} className="flex justify-between gap-2 py-2">
                    <Link
                      href={`/admin/credits/accounts/${w.accountId}`}
                      className="text-brand-700 hover:underline"
                    >
                      {w.label}
                    </Link>
                    <span>{faN(w.consumed)}</span>
                  </li>
                ))}
              </ol>
            )}
          </Section>
          <ExportForm />
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="text-xl font-bold">{value}</p>
    </div>
  );
}

/** Downloads the ledger CSV with the bearer token (an <a href> cannot send it). */
function ExportForm() {
  const now = new Date();
  const [from, setFrom] = useState(isoDay(new Date(now.getTime() - 30 * 86_400_000)));
  const [to, setTo] = useState(isoDay(new Date(now.getTime() + 86_400_000)));
  const [kind, setKind] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      await ensureSession();
      const q = new URLSearchParams({
        from: new Date(`${from}T00:00:00+03:30`).toISOString(),
        to: new Date(`${to}T00:00:00+03:30`).toISOString(),
        ...(kind ? { kind } : {}),
      });
      const res = await fetch(`/v1/admin/credits/export?${q.toString()}`, {
        headers: { authorization: `Bearer ${currentAccessToken() ?? ''}` },
        credentials: 'include',
      });
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `credit-ledger-${from}-${to}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={t('admin.credits.export')}>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Input
          type="date"
          label={t('admin.credits.from')}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
          }}
          dir="ltr"
        />
        <Input
          type="date"
          label={t('admin.credits.to')}
          value={to}
          onChange={(e) => {
            setTo(e.target.value);
          }}
          dir="ltr"
        />
        <Select
          label={t('admin.credits.kind')}
          value={kind}
          onChange={(e) => {
            setKind(e.target.value);
          }}
          options={[
            { value: '', label: t('admin.credits.allKinds') },
            ...ledgerKindSchema.options.map((k) => ({
              value: k,
              label: t(`credits.kinds.${k}` as MessageKey),
            })),
          ]}
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      <Button
        variant="secondary"
        loading={busy}
        onClick={() => void download()}
        data-testid="export-csv"
      >
        {t('admin.credits.download')}
      </Button>
    </Section>
  );
}
