'use client';
import { type MessageKey, t } from '@stylist/i18n';
import Link from 'next/link';
import { useState } from 'react';
import {
  ApiKeysSection,
  WebhooksSection,
  WidgetSection,
} from '../../../components/integrations/DeveloperSections';
import { FeedInSection, FeedOutSection } from '../../../components/integrations/FeedSections';

const TABS = ['feedIn', 'feedOut', 'apiKeys', 'webhooks', 'widget'] as const;
type Tab = (typeof TABS)[number];

/** M2.7 (ADR 0026): every way to connect the shop to other systems, in one page. */
export default function IntegrationsPage() {
  const [tab, setTab] = useState<Tab>('feedIn');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{t('integrations.title')}</h1>
        <Link
          href="/dashboard/integrations/woocommerce"
          className="text-sm text-brand-600 underline"
        >
          {t('dashboard.integrations')}
        </Link>
      </div>
      <p className="text-sm text-gray-600">{t('integrations.intro')}</p>
      <div role="tablist" className="flex flex-wrap gap-1 border-b border-gray-200">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => {
              setTab(k);
            }}
            className={`rounded-t px-3 py-2 text-sm ${
              tab === k ? 'border-b-2 border-brand-600 font-bold text-brand-700' : 'text-gray-600'
            }`}
            data-testid={`tab-${k}`}
          >
            {t(`integrations.tabs.${k}` as MessageKey)}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'feedIn' ? <FeedInSection /> : null}
        {tab === 'feedOut' ? <FeedOutSection /> : null}
        {tab === 'apiKeys' ? <ApiKeysSection /> : null}
        {tab === 'webhooks' ? <WebhooksSection /> : null}
        {tab === 'widget' ? <WidgetSection /> : null}
      </div>
    </div>
  );
}
