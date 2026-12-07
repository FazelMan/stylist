import { fa, t } from '@stylist/i18n';
import Link from 'next/link';

// M1.12 task 7: the seller's guide in the panel — measuring a garment and taking a good photo.
// The measuring part reuses the strings and drawings of the measurements editor.

export default function HelpPage() {
  return (
    <div className="flex max-w-3xl flex-col gap-6 leading-8" data-testid="help-page">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-bold">{t('help.title')}</h1>
        <p className="text-gray-700">{t('help.intro')}</p>
      </header>

      <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm" id="measure">
        <h2 className="text-lg font-semibold">{t('help.measureTitle')}</h2>
        <p>{t('help.measureIntro')}</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {Object.entries(fa.measurements.keys).map(([key, m]) => (
            <li key={key} className="flex items-start gap-3" data-testid="help-measure">
              {/* eslint-disable-next-line @next/next/no-img-element -- local SVG drawing */}
              <img
                src={`/measure/${key}.svg`}
                alt={t('measurements.guideAlt', { key: m.label })}
                width={64}
                height={64}
                className="size-16 shrink-0 rounded border bg-white"
              />
              <div>
                <p className="font-medium">{m.label}</p>
                <p className="text-sm text-gray-700">{m.hint}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-sm text-gray-600">{t('help.measureWhy')}</p>
      </section>

      <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm" id="photo">
        <h2 className="text-lg font-semibold">{t('help.photoTitle')}</h2>
        <ul className="list-disc ps-5">
          {Object.entries(fa.help.photoTips).map(([key, tip]) => (
            <li key={key} data-testid="help-photo-tip">
              {tip}
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2 text-sm">
        <h2 className="font-semibold">{t('help.moreTitle')}</h2>
        <p>{t('help.legal')}</p>
        <div className="flex gap-4">
          <Link href="/legal/seller" className="text-brand-700 underline">
            {t('legal.links.seller')}
          </Link>
          <Link href="/legal/privacy" className="text-brand-700 underline">
            {t('legal.links.privacy')}
          </Link>
        </div>
      </section>
    </div>
  );
}
