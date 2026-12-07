'use client';
import { type AdminJobRow, adminOpsEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Select, formatJalali } from '@stylist/ui';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Section } from '../../../components/admin/CreditsNav';
import { messageOf } from '../../../lib/api';
import { faN, jobStatusLabel, useAdmin } from '../../../lib/admin';

const POLL_MS = 5_000;
const STATUSES = ['QUEUED', 'RUNNING', 'NEEDS_REVIEW', 'SUCCEEDED', 'FAILED', 'CANCELED'] as const;
const TYPES = [
  'STUDIO_DRESS',
  'STUDIO_PRODUCT_SHOT',
  'STUDIO_GARMENT_EXTRACT',
  'STUDIO_RESTYLE',
  'STUDIO_RACK',
  'STUDIO_MODEL_CREATE',
  'CONSUMER_TRYON',
  'ENRICH_ATTRIBUTES',
  'PHOTOSHOOT_SHOT',
  'IDENTITY_PACK_CREATE',
  'MEDIA_PROCESS',
] as const;
const PROVIDERS = ['openrouter', 'apinex', 'local'] as const;

/** Live job queue (M1.11 §5): polls every 5 seconds; filters by status, type and provider. */
export default function JobsPage() {
  const { call } = useAdmin();
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [provider, setProvider] = useState('');
  const [items, setItems] = useState<AdminJobRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    const query: Record<string, string> = {};
    if (status) query.status = status;
    if (type) query.type = type;
    if (provider) query.provider = provider;
    return call(adminOpsEndpoints.jobs, undefined, { query }).then(
      (page) => {
        setError(null);
        setItems(page.items);
      },
      (err: unknown) => {
        setError(messageOf(err));
      },
    );
  }, [call, status, type, provider]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [load]);

  const any = { value: '', label: t('admin.credits.any') };
  return (
    <Section title={t('admin.jobs.title')} testId="jobs-page">
      <p className="text-xs text-gray-500">{t('admin.jobs.live')}</p>
      <div className="flex flex-wrap items-end gap-2">
        <Select
          label={t('admin.jobs.status')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
          }}
          options={[any, ...STATUSES.map((s) => ({ value: s, label: jobStatusLabel(s) }))]}
          data-testid="jobs-status"
        />
        <Select
          label={t('admin.jobs.type')}
          value={type}
          onChange={(e) => {
            setType(e.target.value);
          }}
          options={[any, ...TYPES.map((s) => ({ value: s, label: s }))]}
        />
        <Select
          label={t('admin.jobs.provider')}
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value);
          }}
          options={[any, ...PROVIDERS.map((s) => ({ value: s, label: s }))]}
        />
        <Button variant="secondary" onClick={() => void load()}>
          {t('admin.credits.search')}
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {items && items.length === 0 ? (
        <p className="text-sm text-gray-500">{t('admin.jobs.empty')}</p>
      ) : null}
      <ul className="flex flex-col divide-y divide-gray-100 text-sm" data-testid="jobs-list">
        {(items ?? []).map((j) => (
          <li key={j.id}>
            <Link
              href={`/admin/jobs/${j.id}`}
              className="flex justify-between gap-2 py-2 hover:bg-gray-50"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium" dir="ltr">
                  {j.type}
                </span>
                <span className="block truncate text-xs text-gray-500" dir="auto">
                  {j.shopName}
                  {j.provider ? ` · ${j.provider}` : ''}
                </span>
              </span>
              <span className="shrink-0 text-end">
                <span className="block" data-testid="job-status">
                  {jobStatusLabel(j.status)}
                </span>
                <span className="block text-xs text-gray-500">
                  {faN(j.costCredits)} · {formatJalali(new Date(j.createdAt), true)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
