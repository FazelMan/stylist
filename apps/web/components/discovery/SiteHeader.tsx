import { t } from '@stylist/i18n';
import Link from 'next/link';
import { SearchBox } from './SearchBox';

/** Header of the discovery pages: site name, search box and the sellers' link. */
export function SiteHeader({ q = '' }: { q?: string }) {
  return (
    <header className="flex flex-col gap-3 border-b border-gray-100 bg-white px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <Link href="/" className="text-lg font-bold text-brand-700">
          {t('discovery.siteName')}
        </Link>
        <span className="flex items-center gap-4">
          <Link
            href="/stylist"
            className="text-sm font-medium text-brand-700 hover:text-brand-800"
            data-testid="stylist-link"
          >
            {t('stylist.navLink')}
          </Link>
          <Link href="/dashboard" className="text-sm text-gray-600 hover:text-gray-900">
            {t('discovery.sellerLink')}
          </Link>
        </span>
      </div>
      <SearchBox q={q} />
    </header>
  );
}
