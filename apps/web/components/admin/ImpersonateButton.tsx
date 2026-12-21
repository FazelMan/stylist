'use client';
import { IMPERSONATION_MINUTES, adminDirectoryEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Modal } from '@stylist/ui';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { messageOf, startImpersonation } from '../../lib/api';
import { faN, useAdmin } from '../../lib/admin';

/**
 * ADR 0081: "sign in as" a user or a shop's owner, like GitLab's impersonation. SUPER_ADMIN with
 * step-up only (the console `call` asks for it); a reason is required and audited. The session
 * is read-only and opens in this tab; the banner brings the admin back.
 */
export function ImpersonateButton(
  props: { label: string } & ({ shopId: string } | { userId: string }),
) {
  const { call } = useAdmin();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isShop = 'shopId' in props;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res =
        'shopId' in props
          ? await call(
              adminDirectoryEndpoints.impersonateShop,
              { reason: reason.trim() },
              { params: { shopId: props.shopId } },
            )
          : await call(
              adminDirectoryEndpoints.impersonateUser,
              { reason: reason.trim() },
              { params: { userId: props.userId } },
            );
      startImpersonation(res, props.label, pathname);
      router.push(isShop ? '/dashboard' : '/account');
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setOpen(true);
        }}
        data-testid="impersonate"
      >
        {isShop ? t('admin.impersonate.buttonShop') : t('admin.impersonate.button')}
      </Button>
      <Modal
        open={open}
        title={t('admin.impersonate.title', { name: props.label })}
        closeLabel={t('common.close')}
        onClose={() => {
          setOpen(false);
        }}
      >
        <div className="flex flex-col gap-3">
          <p className="text-sm">{t('admin.impersonate.intro')}</p>
          <p className="text-xs text-gray-500">
            {t('admin.impersonate.limits', { minutes: faN(IMPERSONATION_MINUTES) })}
          </p>
          <Input
            label={t('admin.impersonate.reason')}
            value={reason}
            maxLength={300}
            onChange={(e) => {
              setReason(e.target.value);
            }}
            data-testid="impersonate-reason"
          />
          {error ? (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          ) : null}
          <Button
            loading={busy}
            disabled={reason.trim().length < 5}
            onClick={() => void submit()}
            data-testid="impersonate-confirm"
          >
            {t('admin.impersonate.start')}
          </Button>
        </div>
      </Modal>
    </>
  );
}
