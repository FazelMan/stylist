'use client';
import { DetailFailure } from '../../../../components/DetailFailure';
import { type AdminShopDetail, SLA_TIERS, adminDirectoryEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { Button, Input, Modal, Skeleton, formatPhoneFa } from '@stylist/ui';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { Section } from '../../../../components/admin/CreditsNav';
import { ImpersonateButton } from '../../../../components/admin/ImpersonateButton';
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
      <DetailFailure message={loadError} back="/admin/shops" />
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
          <div className="flex flex-wrap gap-2">
            {shop.members.some((m) => m.role === 'OWNER') ? (
              <ImpersonateButton shopId={shop.id} label={shop.name} />
            ) : null}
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

      <WhiteLabelSection
        shop={shop}
        canChange={canChange}
        onSaved={() => {
          void reload();
        }}
      />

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

/** M3.5 (ADR 0033): White Label and SLA tier; SUPER_ADMIN only, with a reason (audited). */
function WhiteLabelSection({
  shop,
  canChange,
  onSaved,
}: {
  shop: AdminShopDetail;
  canChange: boolean;
  onSaved: () => void;
}) {
  const { call } = useAdmin();
  const [on, setOn] = useState(shop.whiteLabel);
  const [terms, setTerms] = useState(shop.whiteLabelTermsUrl ?? '');
  const [privacy, setPrivacy] = useState(shop.whiteLabelPrivacyUrl ?? '');
  const [sla, setSla] = useState(shop.slaTier);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      await call(
        adminDirectoryEndpoints.whiteLabel,
        {
          whiteLabel: on,
          termsUrl: terms.trim() || null,
          privacyUrl: privacy.trim() || null,
          slaTier: sla,
          reason: reason.trim(),
        },
        { params: { shopId: shop.id } },
      );
      setReason('');
      setMessage({ ok: true, text: t('admin.shops.whiteLabel.saved') });
      onSaved();
    } catch (err) {
      setMessage({ ok: false, text: messageOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={t('admin.shops.whiteLabel.title')} testId="shop-white-label">
      <p className="text-sm text-gray-600">{t('admin.shops.whiteLabel.help')}</p>
      <p className="text-sm">
        {t('admin.shops.whiteLabel.state')}:{' '}
        {shop.whiteLabel ? t('admin.shops.whiteLabel.on') : t('admin.shops.whiteLabel.off')} ·{' '}
        {t('admin.shops.whiteLabel.sla')}:{' '}
        {t(`admin.shops.whiteLabel.slaTiers.${shop.slaTier}` as MessageKey)}
      </p>
      {canChange ? (
        <div className="flex flex-col gap-2">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-5"
              checked={on}
              onChange={(e) => {
                setOn(e.target.checked);
              }}
              data-testid="white-label-on"
            />
            {t('admin.shops.whiteLabel.enabled')}
          </label>
          <Input
            dir="ltr"
            label={t('admin.shops.whiteLabel.termsUrl')}
            value={terms}
            onChange={(e) => {
              setTerms(e.target.value);
            }}
            data-testid="white-label-terms"
          />
          <Input
            dir="ltr"
            label={t('admin.shops.whiteLabel.privacyUrl')}
            value={privacy}
            onChange={(e) => {
              setPrivacy(e.target.value);
            }}
            data-testid="white-label-privacy"
          />
          <label className="flex flex-col gap-1 text-sm">
            {t('admin.shops.whiteLabel.sla')}
            <select
              className="min-h-11 rounded border border-gray-300 px-2"
              value={sla}
              onChange={(e) => {
                setSla(e.target.value as (typeof SLA_TIERS)[number]);
              }}
              data-testid="white-label-sla"
            >
              {SLA_TIERS.map((tier) => (
                <option key={tier} value={tier}>
                  {t(`admin.shops.whiteLabel.slaTiers.${tier}` as MessageKey)}
                </option>
              ))}
            </select>
          </label>
          <Input
            label={t('admin.shops.reason')}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
            }}
            data-testid="white-label-reason"
          />
          {message ? (
            <p
              role={message.ok ? 'status' : 'alert'}
              className={message.ok ? 'text-sm text-green-700' : 'text-sm text-red-700'}
            >
              {message.text}
            </p>
          ) : null}
          <div>
            <Button
              loading={busy}
              disabled={reason.trim().length < 3}
              onClick={() => void save()}
              data-testid="white-label-save"
            >
              {t('admin.shops.whiteLabel.save')}
            </Button>
          </div>
        </div>
      ) : null}
    </Section>
  );
}
