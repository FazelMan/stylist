'use client';
import { adminCreditEndpoints, grantReasonSchema } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Select, formatJalali } from '@stylist/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ChangeEvent, type SubmitEvent, useCallback, useState } from 'react';
import { CreditsNav, Section } from '../../../../components/admin/CreditsNav';
import { messageOf } from '../../../../lib/api';
import { faN, parseAmount, tehranDay, useAdmin, useAdminData } from '../../../../lib/admin';

type Reason = (typeof grantReasonSchema.options)[number];

/** Batch grants: list and a new batch from CSV or a filter (docs/07 §5.1 item 5). */
export default function BatchesPage() {
  const { call, canChange } = useAdmin();
  const fetcher = useCallback(() => call(adminCreditEndpoints.batches), [call]);
  const { data, error } = useAdminData(fetcher);

  return (
    <div className="flex flex-col gap-4">
      <CreditsNav />
      {canChange ? <NewBatch /> : null}
      <Section title={t('admin.credits.batches')} testId="batch-list">
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {data && data.items.length === 0 ? (
          <p className="text-sm text-gray-500">{t('admin.credits.batchesEmpty')}</p>
        ) : null}
        <ul className="flex flex-col divide-y divide-gray-100 text-sm">
          {(data?.items ?? []).map((b) => (
            <li key={b.id}>
              <Link
                href={`/admin/credits/batches/${b.id}`}
                className="flex justify-between gap-2 py-2 hover:bg-gray-50"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium" dir="auto">
                    {b.name}
                  </span>
                  <span className="block text-xs text-gray-500">
                    {formatJalali(new Date(b.createdAt))} ·{' '}
                    {t(`admin.credits.source${b.source}` as MessageKey)} ·{' '}
                    {t('admin.credits.recipientsCount', { n: faN(b.recipients) })}
                  </span>
                </span>
                <span className="shrink-0">
                  {t(`admin.credits.status${b.status}` as MessageKey)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function NewBatch() {
  const { call } = useAdmin();
  const router = useRouter();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'CSV' | 'FILTER'>('CSV');
  const [csv, setCsv] = useState('');
  const [target, setTarget] = useState<'SHOPS' | 'USERS'>('SHOPS');
  const [planCode, setPlanCode] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [activeDays, setActiveDays] = useState('');
  const [amountText, setAmountText] = useState('');
  const [reasonCode, setReasonCode] = useState<Reason>('PROMO');
  const [reasonText, setReasonText] = useState('');
  const [note, setNote] = useState('');
  const [expires, setExpires] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function readFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) setCsv(await file.text());
  }

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const common = {
      name: name.trim(),
      reasonCode,
      reasonText: reasonText.trim(),
      ...(note.trim() ? { recipientNote: note.trim() } : {}),
      ...(expires ? { expiresAt: tehranDay(expires, true) } : {}),
    };
    let body;
    if (mode === 'CSV') {
      body = { ...common, csv };
    } else {
      const amount = parseAmount(amountText);
      const days = parseAmount(activeDays);
      if (amount === null) {
        setError(t('errors.VALIDATION_FAILED'));
        return;
      }
      body = {
        ...common,
        amount,
        filter: {
          target,
          ...(planCode.trim() ? { planCode: planCode.trim() } : {}),
          ...(createdFrom ? { createdFrom: tehranDay(createdFrom) } : {}),
          ...(createdTo ? { createdTo: tehranDay(createdTo, true) } : {}),
          ...(days !== null ? { activeDays: days } : {}),
        },
      };
    }
    setBusy(true);
    try {
      const batch = await call(adminCreditEndpoints.createBatch, body);
      router.push(`/admin/credits/batches/${batch.id}`);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={t('admin.credits.batchNew')}>
      <form
        onSubmit={(e) => void submit(e)}
        className="flex flex-col gap-3"
        data-testid="batch-form"
      >
        <Input
          label={t('admin.credits.batchName')}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
          data-testid="batch-name"
        />
        <Select
          label={t('admin.credits.batchMode')}
          value={mode}
          onChange={(e) => {
            setMode(e.target.value === 'FILTER' ? 'FILTER' : 'CSV');
          }}
          options={[
            { value: 'CSV', label: t('admin.credits.modeCsv') },
            { value: 'FILTER', label: t('admin.credits.modeFilter') },
          ]}
          data-testid="batch-mode"
        />
        {mode === 'CSV' ? (
          <>
            <label className="flex flex-col gap-1 text-sm">
              <span>{t('admin.credits.csvHelp')}</span>
              <textarea
                value={csv}
                onChange={(e) => {
                  setCsv(e.target.value);
                }}
                rows={6}
                dir="ltr"
                className="rounded-lg border border-gray-300 p-2 font-mono text-sm"
                data-testid="batch-csv"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>{t('admin.credits.csvFile')}</span>
              <input
                type="file"
                accept=".csv,text/csv,text/plain"
                onChange={(e) => void readFile(e)}
              />
            </label>
          </>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label={t('admin.credits.target')}
              value={target}
              onChange={(e) => {
                setTarget(e.target.value === 'USERS' ? 'USERS' : 'SHOPS');
              }}
              options={[
                { value: 'SHOPS', label: t('admin.credits.targetSHOPS') },
                { value: 'USERS', label: t('admin.credits.targetUSERS') },
              ]}
            />
            <Input
              label={t('admin.credits.defaultAmount')}
              value={amountText}
              onChange={(e) => {
                setAmountText(e.target.value);
              }}
              inputMode="numeric"
              dir="ltr"
            />
            {target === 'SHOPS' ? (
              <Input
                label={t('admin.credits.plan')}
                placeholder={t('admin.credits.anyPlan')}
                value={planCode}
                onChange={(e) => {
                  setPlanCode(e.target.value);
                }}
                dir="ltr"
              />
            ) : null}
            <Input
              label={t('admin.credits.activeDays')}
              value={activeDays}
              onChange={(e) => {
                setActiveDays(e.target.value);
              }}
              inputMode="numeric"
              dir="ltr"
            />
            <Input
              type="date"
              label={t('admin.credits.createdFrom')}
              value={createdFrom}
              onChange={(e) => {
                setCreatedFrom(e.target.value);
              }}
              dir="ltr"
            />
            <Input
              type="date"
              label={t('admin.credits.createdTo')}
              value={createdTo}
              onChange={(e) => {
                setCreatedTo(e.target.value);
              }}
              dir="ltr"
            />
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label={t('admin.credits.reasonCode')}
            value={reasonCode}
            onChange={(e) => {
              setReasonCode(grantReasonSchema.parse(e.target.value));
            }}
            options={grantReasonSchema.options.map((r) => ({
              value: r,
              label: t(`grantReasons.${r}` as MessageKey),
            }))}
          />
          <Input
            type="date"
            label={t('admin.credits.expiresAt')}
            value={expires}
            onChange={(e) => {
              setExpires(e.target.value);
            }}
            dir="ltr"
          />
        </div>
        <Input
          label={t('admin.credits.reasonText')}
          value={reasonText}
          onChange={(e) => {
            setReasonText(e.target.value);
          }}
          data-testid="batch-reason"
        />
        <Input
          label={t('admin.credits.recipientNote')}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <Button type="submit" loading={busy} data-testid="batch-create">
          {t('admin.credits.create')}
        </Button>
      </form>
    </Section>
  );
}
