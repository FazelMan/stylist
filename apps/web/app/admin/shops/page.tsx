'use client';
import { type AdminShopRow, adminDirectoryEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Select, formatJalali } from '@stylist/ui';
import Link from 'next/link';
import { type SubmitEvent, useCallback, useEffect, useState } from 'react';
import { Section } from '../../../components/admin/CreditsNav';
import { messageOf } from '../../../lib/api';
import { toLatinDigits, useAdmin } from '../../../lib/admin';

/** Shop search (docs/07 §5.2). */
export default function ShopsPage() {
  const { call } = useAdmin();
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [items, setItems] = useState<AdminShopRow[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = useCallback(
    (after?: string) => {
      const query: Record<string, string> = {};
      if (q.trim()) query.q = toLatinDigits(q.trim());
      if (status) query.status = status;
      if (after) query.cursor = after;
      return call(adminDirectoryEndpoints.shops, undefined, { query }).then(
        (page) => {
          setError(null);
          setItems((prev) => (after ? [...(prev ?? []), ...page.items] : page.items));
          setCursor(page.nextCursor);
        },
        (err: unknown) => {
          setError(messageOf(err));
        },
      );
    },
    [call, q, status],
  );

  useEffect(() => {
    void search();
    // Only the first load; later searches run on submit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    void search();
  }

  return (
    <Section title={t('admin.shops.title')}>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <Input
          label={t('admin.shops.search')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
          }}
          data-testid="shop-search"
        />
        <Select
          label={t('admin.shops.status')}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
          }}
          options={[
            { value: '', label: t('admin.credits.any') },
            { value: 'DRAFT', label: t('admin.shops.statusDRAFT') },
            { value: 'ACTIVE', label: t('admin.shops.statusACTIVE') },
            { value: 'SUSPENDED', label: t('admin.shops.statusSUSPENDED') },
          ]}
        />
        <Button type="submit">{t('admin.credits.search')}</Button>
      </form>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {items && items.length === 0 ? (
        <p className="text-sm text-gray-500">{t('admin.credits.noResults')}</p>
      ) : null}
      <ul className="flex flex-col divide-y divide-gray-100" data-testid="shop-results">
        {(items ?? []).map((s) => (
          <li key={s.id}>
            <Link
              href={`/admin/shops/${s.id}`}
              className="flex justify-between gap-2 py-2 hover:bg-gray-50"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium" dir="auto">
                  {s.name}
                </span>
                <span className="block text-xs text-gray-500" dir="ltr">
                  {s.slug}
                </span>
              </span>
              <span className="shrink-0 text-end text-sm">
                <span className="block">{t(`admin.shops.status${s.status}`)}</span>
                <span className="block text-xs text-gray-500">
                  {formatJalali(new Date(s.createdAt))}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {cursor ? (
        <Button variant="secondary" onClick={() => void search(cursor)}>
          {t('admin.credits.loadMore')}
        </Button>
      ) : null}
    </Section>
  );
}
