'use client';
import { type AdminAccountRow, adminCreditEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Select } from '@stylist/ui';
import Link from 'next/link';
import { type SubmitEvent, useCallback, useEffect, useState } from 'react';
import { CreditsNav, Section } from '../../../../components/admin/CreditsNav';
import { messageOf } from '../../../../lib/api';
import { faN, useAdmin } from '../../../../lib/admin';

/** Wallet search by phone, shop name or slug, or id; filters (docs/07 §5.1 item 2). */
export default function AccountsPage() {
  const { call } = useAdmin();
  const [q, setQ] = useState('');
  const [ownerType, setOwnerType] = useState('');
  const [frozen, setFrozen] = useState(false);
  const [low, setLow] = useState(false);
  const [items, setItems] = useState<AdminAccountRow[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = useCallback(
    (after?: string) => {
      const query: Record<string, string> = {};
      if (q.trim()) query.q = q.trim();
      if (ownerType) query.ownerType = ownerType;
      if (frozen) query.frozen = 'true';
      if (low) query.lowBalance = 'true';
      if (after) query.cursor = after;
      return call(adminCreditEndpoints.accounts, undefined, { query }).then(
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
    [call, q, ownerType, frozen, low],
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
    <div className="flex flex-col gap-4">
      <CreditsNav />
      <Section title={t('admin.credits.accounts')}>
        <form onSubmit={submit} className="flex flex-col gap-2">
          <Input
            label={t('admin.credits.search')}
            placeholder={t('admin.credits.searchPlaceholder')}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
            }}
            data-testid="account-search"
          />
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <Select
              label={t('admin.credits.ownerType')}
              value={ownerType}
              onChange={(e) => {
                setOwnerType(e.target.value);
              }}
              options={[
                { value: '', label: t('admin.credits.any') },
                { value: 'SHOP', label: t('admin.credits.shop') },
                { value: 'USER', label: t('admin.credits.user') },
              ]}
            />
            <label className="flex h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={frozen}
                onChange={(e) => {
                  setFrozen(e.target.checked);
                }}
              />
              {t('admin.credits.frozenOnly')}
            </label>
            <label className="flex h-11 items-center gap-2">
              <input
                type="checkbox"
                checked={low}
                onChange={(e) => {
                  setLow(e.target.checked);
                }}
              />
              {t('admin.credits.lowOnly')}
            </label>
            <Button type="submit">{t('admin.credits.search')}</Button>
          </div>
        </form>
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        {items && items.length === 0 ? (
          <p className="text-sm text-gray-500">{t('admin.credits.noResults')}</p>
        ) : null}
        <ul className="flex flex-col divide-y divide-gray-100" data-testid="account-results">
          {(items ?? []).map((a) => (
            <li key={a.accountId}>
              <Link
                href={`/admin/credits/accounts/${a.accountId}`}
                className="flex items-center justify-between gap-2 py-2 hover:bg-gray-50"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium" dir="auto">
                    {a.label}
                  </span>
                  <span className="block text-xs text-gray-500">
                    {a.ownerType === 'SHOP' ? t('admin.credits.shop') : t('admin.credits.user')}
                    {a.sublabel ? ` · ${a.sublabel}` : ''}
                    {a.frozen ? ` · ${t('admin.credits.frozen')}` : ''}
                  </span>
                </span>
                <span className="shrink-0 text-sm">
                  {faN(a.balance - a.reserved)} / {faN(a.balance)}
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
    </div>
  );
}
