'use client';
import { shopEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, useToast } from '@stylist/ui';
import { type SubmitEvent, useState } from 'react';
import { LogoField } from '../../../../components/LogoField';
import { SlugField, slugUsable, useSlugStatus } from '../../../../components/SlugField';
import { StorefrontCard } from '../../../../components/StorefrontCard';
import { CheckoutSettings } from '../../../../components/settings/CheckoutSettings';
import { DomainSettings } from '../../../../components/settings/DomainSettings';
import { TryOnSettings } from '../../../../components/settings/TryOnSettings';
import { authedCall, messageOf } from '../../../../lib/api';
import { useShop } from '../../../../lib/dashboard-context';

export default function ShopSettingsPage() {
  const shop = useShop();
  const toast = useToast();
  const canEdit = shop.role === 'OWNER';
  const [name, setName] = useState(shop.name);
  const [slug, setSlug] = useState(shop.slug);
  const [bio, setBio] = useState(shop.bio ?? '');
  const [city, setCity] = useState(shop.city ?? '');
  // Without a saved color the picker shows a default, but it is sent only once the owner picks one.
  const [color, setColor] = useState<string | null>(shop.brandColor);
  const [aiBadge, setAiBadge] = useState(shop.showAiBadgeOnProductPhotos);
  const [busy, setBusy] = useState(false);
  const slugStatus = useSlugStatus(slug, shop.slug);

  async function save(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    try {
      const updated = await authedCall(
        shopEndpoints.update,
        {
          name,
          slug,
          bio: bio.trim() || null,
          city: city.trim() || null,
          ...(color ? { brandColor: color } : {}),
          showAiBadgeOnProductPhotos: aiBadge,
        },
        { params: { shopId: shop.id } },
      );
      shop.setShop(updated);
      toast.show(t('common.saved'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <StorefrontCard shop={shop} onChange={shop.setShop} />
      <section className="flex flex-col gap-5 rounded-xl bg-white p-4 shadow-sm sm:p-6">
        <h1 className="text-xl font-bold">{t('dashboard.settingsShop')}</h1>
        <LogoField shop={shop} onChange={shop.setShop} disabled={!canEdit} />
        <form onSubmit={(e) => void save(e)} className="flex flex-col gap-4" noValidate>
          <fieldset disabled={!canEdit} className="flex flex-col gap-4">
            <Input
              label={t('shop.name')}
              value={name}
              maxLength={60}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
            <SlugField value={slug} onChange={setSlug} status={slugStatus} />
            <label className="flex flex-col gap-1 text-sm font-medium text-gray-800">
              {t('shop.bio')}
              <textarea
                value={bio}
                maxLength={300}
                rows={3}
                onChange={(e) => {
                  setBio(e.target.value);
                }}
                className="rounded-lg border border-gray-300 p-3 text-base font-normal outline-none focus:ring-2 focus:ring-brand-500"
              />
            </label>
            <Input
              label={t('shop.city')}
              value={city}
              maxLength={40}
              onChange={(e) => {
                setCity(e.target.value);
              }}
            />
            <label className="flex items-center gap-3 text-sm font-medium text-gray-800">
              <input
                type="color"
                value={color ?? '#6D28D9'}
                aria-label={t('shop.brandColor')}
                onChange={(e) => {
                  setColor(e.target.value);
                }}
                className="h-11 w-16 cursor-pointer rounded-lg border border-gray-300"
              />
              {t('shop.brandColor')}
            </label>
            <label className="flex items-start gap-3 text-sm text-gray-800">
              <input
                type="checkbox"
                className="mt-0.5 size-4"
                checked={aiBadge}
                onChange={(e) => {
                  setAiBadge(e.target.checked);
                }}
              />
              {t('shop.aiBadge')}
            </label>
          </fieldset>
          {canEdit ? (
            <Button
              type="submit"
              loading={busy}
              disabled={name.trim().length < 2 || !slugUsable(slugStatus)}
            >
              {t('common.save')}
            </Button>
          ) : (
            <p className="text-sm text-gray-500">{t('common.readOnly')}</p>
          )}
        </form>
      </section>
      <TryOnSettings shop={shop} canEdit={canEdit} onChange={shop.setShop} />
      <CheckoutSettings shop={shop} canEdit={canEdit} onChange={shop.setShop} />
      {shop.role !== 'VIEWER' && <DomainSettings shop={shop} canEdit={canEdit} />}
    </div>
  );
}
