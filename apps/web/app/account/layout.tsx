import { t } from '@stylist/i18n';
import Link from 'next/link';
import { Search, Shirt } from 'lucide-react';
import type { ReactNode } from 'react';
import { Brand } from '../../components/Brand';

export default function AccountLayout({ children }: { children: ReactNode }) {
  return (
    <div className="account-edition">
      <header className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <Brand />
        <nav
          className="flex items-center gap-4 text-sm text-brand-700"
          aria-label={t('editorial.tools')}
        >
          <Link
            href="/search"
            aria-label={t('editorial.explore')}
            className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2"
          >
            <Search size={19} aria-hidden />
            <span className="hidden sm:inline">{t('editorial.explore')}</span>
          </Link>
          <Link href="/stylist" className="flex min-h-11 items-center gap-2">
            <Shirt size={19} aria-hidden />
            {t('editorial.stylist')}
          </Link>
        </nav>
      </header>
      {children}
    </div>
  );
}
