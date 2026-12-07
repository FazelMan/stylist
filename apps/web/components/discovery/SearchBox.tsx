import { t } from '@stylist/i18n';
import Link from 'next/link';

/** Plain GET form to /search (works without JavaScript). */
export function SearchBox({ q = '' }: { q?: string }) {
  return (
    <form action="/search" method="get" role="search" className="flex gap-2">
      <label htmlFor="discovery-q" className="sr-only">
        {t('discovery.searchLabel')}
      </label>
      <input
        id="discovery-q"
        name="q"
        type="search"
        defaultValue={q}
        placeholder={t('discovery.searchPlaceholder')}
        maxLength={200}
        enterKeyHint="search"
        className="h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3 text-base focus:border-brand-600 focus:outline-none"
      />
      <button
        type="submit"
        className="h-11 shrink-0 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700"
      >
        {t('discovery.searchButton')}
      </button>
      <Link
        href="/visual"
        aria-label={t('discovery.visualButton')}
        title={t('discovery.visualButton')}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50"
        data-testid="visual-link"
      >
        <svg
          viewBox="0 0 24 24"
          width="20"
          height="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden
        >
          <path d="M4 8h3l2-3h6l2 3h3v11H4z" strokeLinejoin="round" />
          <circle cx="12" cy="13" r="3.5" />
        </svg>
      </Link>
    </form>
  );
}
