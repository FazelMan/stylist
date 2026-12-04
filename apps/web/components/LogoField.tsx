'use client';
import { type ShopView, shopEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, useToast } from '@stylist/ui';
import { useRef, useState } from 'react';
import { authedCall, messageOf } from '../lib/api';

/** Logo upload and removal (Decision Q51: PNG, JPEG or WebP, at most 2 MB). */
export function LogoField({
  shop,
  onChange,
  disabled = false,
}: {
  shop: ShopView;
  onChange: (shop: ShopView) => void;
  disabled?: boolean;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    const form = new FormData();
    form.append('file', file);
    setBusy(true);
    try {
      onChange(
        await authedCall(shopEndpoints.uploadLogo, undefined, {
          params: { shopId: shop.id },
          formData: form,
        }),
      );
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  async function remove() {
    setBusy(true);
    try {
      onChange(
        await authedCall(shopEndpoints.deleteLogo, undefined, { params: { shopId: shop.id } }),
      );
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex items-center gap-4">
      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-white">
        {shop.logoUrl ? (
          // A small self-hosted image (docs/04 §2); next/image would add nothing here.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={shop.logoUrl} alt={t('shop.logoAlt')} className="size-full object-contain" />
        ) : (
          <span className="text-2xl font-bold text-gray-400">{shop.name.slice(0, 1)}</span>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium text-gray-800">{t('shop.logo')}</p>
        <div className="flex flex-wrap gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            aria-label={t('shop.logoUpload')}
            disabled={disabled || busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <Button
            variant="secondary"
            loading={busy}
            disabled={disabled}
            onClick={() => input.current?.click()}
          >
            {t('shop.logoUpload')}
          </Button>
          {shop.logoUrl ? (
            <Button variant="ghost" disabled={disabled || busy} onClick={() => void remove()}>
              {t('shop.logoRemove')}
            </Button>
          ) : null}
        </div>
        <p className="text-xs text-gray-500">{t('shop.logoHint')}</p>
      </div>
    </div>
  );
}
