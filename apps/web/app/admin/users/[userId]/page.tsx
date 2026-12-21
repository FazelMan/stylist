'use client';
import { DetailFailure } from '../../../../components/DetailFailure';
import { adminDirectoryEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Skeleton, formatJalali, formatPhoneFa } from '@stylist/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { Section } from '../../../../components/admin/CreditsNav';
import { ImpersonateButton } from '../../../../components/admin/ImpersonateButton';
import { messageOf } from '../../../../lib/api';
import { faN, useAdmin, useAdminData } from '../../../../lib/admin';

/** One user: shops, wallet, SUPPORT role (docs/07 §5.2, §6). SUPER_ADMIN is set only by the CLI. */
export default function UserPage() {
  const { userId } = useParams<{ userId: string }>();
  const { call, canChange } = useAdmin();
  const fetcher = useCallback(
    () => call(adminDirectoryEndpoints.user, undefined, { params: { userId } }),
    [call, userId],
  );
  const { data: user, error: loadError, reload } = useAdminData(fetcher);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user) {
    return loadError ? (
      <DetailFailure message={loadError} back="/admin/users" />
    ) : (
      <Skeleton className="h-40" />
    );
  }

  async function setRole(role: 'USER' | 'SUPPORT') {
    setBusy(true);
    setError(null);
    try {
      await call(adminDirectoryEndpoints.setRole, { role }, { params: { userId } });
      await reload();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Section title={user.name ?? formatPhoneFa(user.phone)} testId="user-detail">
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-gray-500">{t('auth.phoneLabel')}</dt>
          <dd>{formatPhoneFa(user.phone)}</dd>
          <dt className="text-gray-500">{t('admin.users.role')}</dt>
          <dd data-testid="user-role">{t(`admin.role${user.platformRole}`)}</dd>
          <dt className="text-gray-500">{t('admin.users.totp')}</dt>
          <dd>{user.totpEnrolled ? t('admin.users.totpOn') : t('admin.users.totpOff')}</dd>
          <dt className="text-gray-500">{t('admin.credits.createdFrom')}</dt>
          <dd>{formatJalali(new Date(user.createdAt))}</dd>
        </dl>
        {user.platformRole === 'SUPER_ADMIN' ? (
          <p className="text-sm text-gray-500" data-testid="user-super-locked">
            {t('admin.users.superLocked')}
          </p>
        ) : canChange ? (
          <div className="flex flex-wrap gap-2">
            {user.platformRole === 'USER' ? (
              <ImpersonateButton userId={user.id} label={user.name ?? formatPhoneFa(user.phone)} />
            ) : null}
            <Button
              variant="secondary"
              loading={busy}
              onClick={() => void setRole(user.platformRole === 'SUPPORT' ? 'USER' : 'SUPPORT')}
              data-testid="user-toggle-support"
            >
              {user.platformRole === 'SUPPORT'
                ? t('admin.users.removeSupport')
                : t('admin.users.makeSupport')}
            </Button>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
      </Section>

      <Section title={t('admin.users.shops')}>
        {user.shops.length === 0 ? (
          <p className="text-sm text-gray-500">{t('admin.users.noShops')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-gray-100 text-sm">
            {user.shops.map((s) => (
              <li key={s.shopId}>
                <Link
                  href={`/admin/shops/${s.shopId}`}
                  className="flex justify-between gap-2 py-2 hover:bg-gray-50"
                >
                  <span dir="auto">{s.name}</span>
                  <span className="text-gray-500">{t(`roles.${s.role}` as MessageKey)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('admin.users.wallet')}>
        {user.wallet ? (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span>
              {t('admin.credits.balance')}: {faN(user.wallet.balance)}
              {user.wallet.frozen ? ` · ${t('admin.credits.frozen')}` : ''}
            </span>
            <Link
              href={`/admin/credits/accounts/${user.wallet.accountId}`}
              className="text-brand-700"
            >
              {t('admin.users.openWallet')}
            </Link>
          </div>
        ) : (
          <p className="text-sm text-gray-500">{t('admin.users.noWallet')}</p>
        )}
      </Section>
    </div>
  );
}
