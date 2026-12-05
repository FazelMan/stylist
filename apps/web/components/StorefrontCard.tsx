'use client';
import { type ShopView, shopEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, useToast } from '@stylist/ui';
import { useState } from 'react';
import { authedCall, messageOf } from '../lib/api';

/** Decision Q72: the owner publishes the storefront (DRAFT ↔ ACTIVE) and copies its link. */
export function StorefrontCard({
  shop,
  onChange,
}: {
  shop: ShopView;
  onChange: (shop: ShopView) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  // The dashboard renders on the client only (after the session is loaded).
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const path = `/s/${shop.slug}`;
  const canPublish = shop.role === 'OWNER' && shop.status !== 'SUSPENDED';

  async function toggle() {
    setBusy(true);
    try {
      const endpoint = shop.status === 'ACTIVE' ? shopEndpoints.unpublish : shopEndpoints.publish;
      const updated = await authedCall(endpoint, undefined, { params: { shopId: shop.id } });
      onChange(updated);
      toast.show(
        t(
          updated.status === 'ACTIVE' ? 'shop.storefront.published' : 'shop.storefront.unpublished',
        ),
        'success',
      );
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${origin}${path}`);
      toast.show(t('storefront.linkCopied'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  const status = {
    DRAFT: t('shop.storefront.draft'),
    ACTIVE: t('shop.storefront.active'),
    SUSPENDED: t('shop.storefront.suspended'),
  }[shop.status];

  return (
    <section
      className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm sm:p-6"
      data-testid="storefront-card"
    >
      <h2 className="text-lg font-bold">{t('shop.storefront.title')}</h2>
      <p className="text-sm text-gray-700" data-testid="storefront-status">
        {status}
      </p>
      {shop.status === 'DRAFT' ? (
        <p className="text-sm text-gray-600">{t('shop.storefront.needsChannel')}</p>
      ) : null}
      <p className="flex flex-col gap-1 text-sm">
        <span className="font-medium">{t('shop.storefront.link')}</span>
        <span dir="ltr" className="break-all text-start text-gray-800">
          {origin}
          {path}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        {canPublish ? (
          <Button
            variant={shop.status === 'ACTIVE' ? 'secondary' : 'primary'}
            loading={busy}
            onClick={() => void toggle()}
          >
            {shop.status === 'ACTIVE'
              ? t('shop.storefront.unpublish')
              : t('shop.storefront.publish')}
          </Button>
        ) : null}
        <Button variant="secondary" onClick={() => void copyLink()}>
          {t('shop.storefront.copyLink')}
        </Button>
        {shop.status === 'ACTIVE' ? (
          <a
            href={path}
            target="_blank"
            rel="noopener"
            className="inline-flex h-11 items-center rounded-lg px-4 text-sm font-medium text-brand-700 underline"
          >
            {t('shop.storefront.open')}
          </a>
        ) : null}
      </div>
    </section>
  );
}
