'use client';
import { adminDirectoryEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Modal, Skeleton, formatPhoneFa } from '@stylist/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { Section } from '../../../../components/admin/CreditsNav';
import { messageOf } from '../../../../lib/api';
import { faN, useAdmin, useAdminData } from '../../../../lib/admin';

/** One shop: members, products, wallet, suspend (docs/07 §5.2). */
export default function ShopPage() {
  const { shopId } = useParams<{ shopId: string }>();
  const { call, canChange } = useAdmin();
  const fetcher = useCallback(
    () => call(adminDirectoryEndpoints.shop, undefined, { params: { shopId } }),
    [call, shopId],
  );
  const { data: shop, error: loadError, reload } = useAdminData(fetcher);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!shop) {
    return loadError ? (
      <p role="alert" className="text-sm text-red-700">
        {loadError}
      </p>
    ) : (
      <Skeleton className="h-40" />
    );
  }
  const suspended = shop.status === 'SUSPENDED';

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await call(
        suspended ? adminDirectoryEndpoints.unsuspend : adminDirectoryEndpoints.suspend,
        { reason: reason.trim() },
        { params: { shopId } },
      );
      setAsking(false);
      setReason('');
      await reload();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Section title={shop.name} testId="shop-detail">
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-gray-500">{t('admin.shops.status')}</dt>
          <dd data-testid="shop-status">{t(`admin.shops.status${shop.status}`)}</dd>
          <dt className="text-gray-500">{t('admin.shops.storefront')}</dt>
          <dd>
            <a
              href={`/s/${shop.slug}`}
              target="_blank"
              rel="noreferrer"
              className="text-brand-700"
              dir="ltr"
            >
              {shop.slug}
            </a>
          </dd>
        </dl>
        <p className="text-sm">
          {t('admin.shops.products', {
            active: faN(shop.products.ACTIVE),
            draft: faN(shop.products.DRAFT),
            archived: faN(shop.products.ARCHIVED),
          })}
        </p>
        {canChange ? (
          <div>
            <Button
              variant="secondary"
              onClick={() => {
                setAsking(true);
              }}
              data-testid={suspended ? 'shop-unsuspend' : 'shop-suspend'}
            >
              {suspended ? t('admin.shops.unsuspend') : t('admin.shops.suspend')}
            </Button>
          </div>
        ) : null}
      </Section>

      <Section title={t('admin.shops.members')}>
        {shop.members.length === 0 ? (
          <p className="text-sm text-gray-500">{t('admin.shops.noMembers')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-gray-100 text-sm">
            {shop.members.map((m) => (
              <li key={m.userId}>
                <Link
                  href={`/admin/users/${m.userId}`}
                  className="flex justify-between gap-2 py-2 hover:bg-gray-50"
                >
                  <span dir="auto">{m.name ?? formatPhoneFa(m.phone)}</span>
                  <span className="text-gray-500">{t(`roles.${m.role}` as MessageKey)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={t('admin.shops.wallet')}>
        {shop.wallet ? (
          <div className="flex items-center justify-between gap-2 text-sm">
            <span>
              {t('admin.credits.balance')}: {faN(shop.wallet.balance)} ·{' '}
              {t('admin.credits.reservedAll')}: {faN(shop.wallet.reserved)}
              {shop.wallet.frozen ? ` · ${t('admin.credits.frozen')}` : ''}
            </span>
            <Link
              href={`/admin/credits/accounts/${shop.wallet.accountId}`}
              className="text-brand-700"
            >
              {t('admin.shops.openWallet')}
            </Link>
          </div>
        ) : (
          <p className="text-sm text-gray-500">{t('admin.shops.noWallet')}</p>
        )}
      </Section>

      <Modal
        open={asking}
        title={suspended ? t('admin.shops.unsuspend') : t('admin.shops.suspend')}
        closeLabel={t('common.close')}
        onClose={() => {
          setAsking(false);
        }}
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            {suspended ? t('admin.shops.unsuspendIntro') : t('admin.shops.suspendIntro')}
          </p>
          <Input
            label={t('admin.shops.reason')}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
            }}
            data-testid="shop-reason"
          />
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
          <Button
            loading={busy}
            disabled={reason.trim().length < 3}
            onClick={() => void submit()}
            data-testid="shop-confirm"
          >
            {t('admin.credits.confirm')}
          </Button>
        </div>
      </Modal>
    </div>
  );
}
