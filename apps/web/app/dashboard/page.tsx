'use client';
import { Button } from '@stylist/ui';
import { Plus, ArrowUpLeft } from 'lucide-react';
import { t } from '@stylist/i18n';
import Link from 'next/link';
import { NpsCard } from '../../components/feedback/NpsCard';
import { useDashboard } from '../../lib/dashboard-context';

export default function DashboardPage() {
  const { shop } = useDashboard();
  if (!shop) return null;
  const readOnly = shop.role === 'VIEWER';
  return (
    <div className="flex flex-col gap-4" data-testid="shop-card">
      <div className="seller-cover">
        <p>{t('editorial.manage')}</p>
        <h1>{shop.name}</h1>
        {readOnly && <p className="mb-4 text-sm">{t('editorial.viewOnly')}</p>}
        {!readOnly && shop.status === 'DRAFT' && (
          <p className="mb-4 leading-7">{t('editorial.setup')}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href={readOnly ? '/dashboard/products' : '/dashboard/products/new'}>
              {!readOnly && <Plus size={17} aria-hidden />}
              {t(readOnly ? 'editorial.readProducts' : 'editorial.add')}
            </Link>
          </Button>
          {shop.status === 'ACTIVE' && (
            <Button asChild variant="secondary">
              <Link href={`/s/${shop.slug}`}>
                {t('editorial.open')}
                <ArrowUpLeft aria-hidden size={16} />
              </Link>
            </Button>
          )}
        </div>
      </div>
      <section className="flex flex-col gap-4 rounded-xl bg-white p-4 shadow-sm">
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
            <h2 className="truncate text-xl font-bold">{t('editorial.ready')}</h2>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-gray-500">{t('dashboard.storefrontAddress')}</dt>
          <dd dir="ltr" className="text-end font-mono wrap-anywhere">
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
      <NpsCard shopId={shop.id} compact={shop.status !== 'ACTIVE'} />
    </div>
  );
}
