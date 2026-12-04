'use client';
import { type ChannelView, shopEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Skeleton, useToast } from '@stylist/ui';
import { useEffect, useState } from 'react';
import { ChannelsEditor } from '../../../../components/ChannelsEditor';
import { authedCall, messageOf } from '../../../../lib/api';
import { useShop } from '../../../../lib/dashboard-context';

export default function ChannelsSettingsPage() {
  const shop = useShop();
  const toast = useToast();
  const [channels, setChannels] = useState<ChannelView[] | null>(null);

  useEffect(() => {
    authedCall(shopEndpoints.channels, undefined, { params: { shopId: shop.id } })
      .then((res) => {
        setChannels(res.channels);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
  }, [shop.id, toast]);

  return (
    <section className="flex flex-col gap-4 rounded-xl bg-white p-4 shadow-sm sm:p-6">
      <h1 className="text-xl font-bold">{t('channels.title')}</h1>
      {channels ? (
        <ChannelsEditor shopId={shop.id} initial={channels} canEdit={shop.role !== 'VIEWER'} />
      ) : (
        <Skeleton className="h-32 w-full" />
      )}
    </section>
  );
}
