'use client';
import { t } from '@stylist/i18n';
import Link from 'next/link';
import { NpsCard } from '../../components/feedback/NpsCard';
import { useDashboard } from '../../lib/dashboard-context';

export default function DashboardPage() {
  const { shop } = useDashboard();
  if (!shop) return null;
  return (
    <div className="flex flex-col gap-4">
      <NpsCard shopId={shop.id} />
      <section
        className="flex flex-col gap-4 rounded-xl bg-white p-4 shadow-sm"
        data-testid="shop-card"
      >
        <div className="flex items-center gap-4">
          <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-200">
            {shop.logoUrl ? (
              // Self-hosted public image (docs/04 §2).
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={shop.logoUrl}
                alt={t('shop.logoAlt')}
                className="size-full object-contain"
              />
            ) : (
              <span
                className="flex size-full items-center justify-center text-2xl font-bold text-white"
                style={{ backgroundColor: shop.brandColor ?? '#6B7280' }}
              >
                {shop.name.slice(0, 1)}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm text-gray-500">{t('dashboard.yourShop')}</p>
            <h1 className="truncate text-xl font-bold">{shop.name}</h1>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-gray-500">{t('dashboard.storefrontAddress')}</dt>
          <dd dir="ltr" className="text-end font-mono">
            /s/{shop.slug}
          </dd>
          <dt className="text-gray-500">{t('dashboard.status')}</dt>
          <dd>{t(`shop.status.${shop.status}`)}</dd>
          <dt className="text-gray-500">{t('dashboard.yourRole')}</dt>
          <dd>{t(`roles.${shop.role}`)}</dd>
        </dl>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link className="text-brand-700 underline" href="/dashboard/settings/channels">
            {t('dashboard.settingsChannels')}
          </Link>
          <Link className="text-brand-700 underline" href="/dashboard/settings/members">
            {t('dashboard.settingsMembers')}
          </Link>
        </div>
      </section>
    </div>
  );
}
