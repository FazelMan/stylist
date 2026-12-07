'use client';
import { type AdminUserRow, adminDirectoryEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Select, formatPhoneFa } from '@stylist/ui';
import Link from 'next/link';
import { type SubmitEvent, useCallback, useEffect, useState } from 'react';
import { Section } from '../../../components/admin/CreditsNav';
import { messageOf } from '../../../lib/api';
import { toLatinDigits, useAdmin } from '../../../lib/admin';

/** User search (docs/07 §5.2). */
export default function UsersPage() {
  const { call } = useAdmin();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [items, setItems] = useState<AdminUserRow[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = useCallback(
    (after?: string) => {
      const query: Record<string, string> = {};
      if (q.trim()) query.q = toLatinDigits(q.trim());
      if (role) query.role = role;
      if (after) query.cursor = after;
      return call(adminDirectoryEndpoints.users, undefined, { query }).then(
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
    [call, q, role],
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
    <Section title={t('admin.users.title')}>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <Input
          label={t('admin.users.search')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
          }}
          data-testid="user-search"
        />
        <Select
          label={t('admin.users.role')}
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
          }}
          options={[
            { value: '', label: t('admin.credits.any') },
            { value: 'USER', label: t('admin.roleUSER') },
            { value: 'SUPPORT', label: t('admin.roleSUPPORT') },
            { value: 'SUPER_ADMIN', label: t('admin.roleSUPER_ADMIN') },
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
      <ul className="flex flex-col divide-y divide-gray-100" data-testid="user-results">
        {(items ?? []).map((u) => (
          <li key={u.id}>
            <Link
              href={`/admin/users/${u.id}`}
              className="flex justify-between gap-2 py-2 hover:bg-gray-50"
            >
              <span className="min-w-0">
                <span className="block truncate font-medium" dir="auto">
                  {u.name ?? formatPhoneFa(u.phone)}
                </span>
                <span className="block text-xs text-gray-500">{formatPhoneFa(u.phone)}</span>
              </span>
              <span className="shrink-0 text-sm">{t(`admin.role${u.platformRole}`)}</span>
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
