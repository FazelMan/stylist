import { t } from '@stylist/i18n';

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
    </form>
  );
}
