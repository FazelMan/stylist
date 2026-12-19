'use client';
import { buyerEndpoints } from '@stylist/contracts';
import Link from 'next/link';
import { t } from '@stylist/i18n';
import { Button, formatJalali, useToast } from '@stylist/ui';
import { useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

/** The size profile on the account (M2.6): shown only when the buyer chose to save it; deletable. */
export function SizeProfileSection() {
  const toast = useToast();
  const [fitting, setFitting] = useState(false);
  const [height, setHeight] = useState<number>();
  const [consentAt, setConsentAt] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    authedCall(buyerEndpoints.sizeProfile)
      .then((r) => {
        setFitting(r.privateFitting === true);
        setHeight(r.profile?.heightCm);
        setConsentAt(r.profile ? r.consentAt : null);
      })
      .catch(() => {
        setConsentAt(null);
      });
  }, []);

  async function remove() {
    setBusy(true);
    try {
      await authedCall(buyerEndpoints.sizeProfileDelete);
      setConsentAt(null);
      toast.show(t('buyer.sizeDeleted'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (consentAt === undefined) return null;
  return (
    <section
      className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
      data-testid="size-profile-section"
    >
      <h2 className="text-lg font-semibold">{t('buyer.sizeProfile')}</h2>
      {fitting && (
        <Link
          href="/admin/private-beta"
          className="rounded-2xl bg-[#f6f1eb] px-4 py-3 text-sm text-[#542536]"
        >
          اتاق پروی خصوصی · عکس من و استایل‌های ذخیره‌شده ←
        </Link>
      )}
      {consentAt && height && (
        <p className="text-sm">قد · {height.toLocaleString('fa-IR')} سانتی‌متر</p>
      )}
      {consentAt ? (
        <>
          <p className="text-sm">
            {t('buyer.sizeOnAccount', { date: formatJalali(new Date(consentAt)) })}
          </p>
          <Button
            variant="secondary"
            className="self-start"
            loading={busy}
            onClick={() => void remove()}
            data-testid="size-profile-delete"
          >
            {t('buyer.sizeDelete')}
          </Button>
        </>
      ) : (
        <p className="text-sm text-gray-700">{t('buyer.sizeNone')}</p>
      )}
    </section>
  );
}
