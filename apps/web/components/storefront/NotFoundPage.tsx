import { t } from '@stylist/i18n';

/** Task 6: Persian 404. */
export function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 p-6 text-center">
      <p className="text-5xl font-bold text-gray-300" aria-hidden>
        ۴۰۴
      </p>
      <h1 className="text-xl font-bold">{t('storefront.notFoundTitle')}</h1>
      <p className="text-gray-700">{t('storefront.notFoundBody')}</p>
    </main>
  );
}
