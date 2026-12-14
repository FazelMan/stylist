import { radarGoQuery } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { formatToman, toFaDigits } from '@stylist/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LegalLinks } from '../../../components/LegalLinks';
import { SiteHeader } from '../../../components/discovery/SiteHeader';
import { type SearchParams, getRadarItem } from '../../../lib/discovery';

export const revalidate = 60;

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const res = await getRadarItem(id);
  // ADR 0057: the brand's own page is the original; ours is not offered to search engines.
  if (!res.ok) return { title: t('discovery.notFoundTitle'), robots: { index: false } };
  return {
    title: `${res.data.title} · ${res.data.brand.name}`,
    robots: { index: false, follow: false },
  };
}

/** Rendered on the server per request: the clock is read at render time on purpose. */
const expired = (at: string) => Date.parse(at) <= Date.now();

/** When the price was read, in whole hours (never shown as current). */
function readAgo(at: string): string {
  const hours = Math.floor((Date.now() - Date.parse(at)) / 3_600_000);
  return hours < 1 ? t('radarItem.recent') : t('radarItem.hoursAgo', { hours: toFaDigits(hours) });
}

/**
 * ADR 0057: the page of a brand that is not on the platform (market radar). The same details as a
 * shop's product page (photo, price and discount, colours, sizes, stock, category); the only
 * difference is the purchase: «خرید از سایت {برند}» opens the brand's own page through our
 * counting link. No buy, cart, try-on or agent order here.
 */
export default async function RadarItemPage({ params, searchParams }: Props) {
  const { id } = await params;
  const res = await getRadarItem(id);
  if (!res.ok) notFound();
  const item = res.data;
  // A cached answer may outlive the price: past its expiry it is not shown at all.
  if (expired(item.expiresAt)) notFound();
  // ADR 0052: a search that led here names itself on the counting link (ids only, no text).
  const ctx = radarGoQuery.safeParse(await searchParams);
  const go =
    ctx.success && ctx.data.l
      ? `${item.goUrl}?l=${encodeURIComponent(ctx.data.l)}${ctx.data.p ? `&p=${String(ctx.data.p)}` : ''}`
      : item.goUrl;
  const price = BigInt(item.priceRial);
  const regular = item.regularRial ? BigInt(item.regularRial) : null;
  const percent = regular ? Number(((regular - price) * 100n) / regular) : 0;
  const leaf = item.categories.at(-1);
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 pb-10">
      <SiteHeader />
      <main className="flex flex-col gap-4 px-4" data-testid="radar-item">
        {item.categories.length > 0 ? (
          <nav className="flex gap-1 text-xs text-gray-500">
            {item.categories.map((c, i) => (
              <span key={c.id}>
                {i > 0 ? '› ' : ''}
                <Link href={`/c/${encodeURIComponent(c.id)}`}>{c.nameFa}</Link>
              </span>
            ))}
          </nav>
        ) : null}
        <div className="flex flex-col gap-4 md:flex-row">
          {item.image ? (
            // eslint-disable-next-line @next/next/no-img-element -- our public-media WebP (ADR 0051)
            <img
              src={item.image.w400}
              alt={item.title}
              width={item.image.width}
              height={item.image.height}
              className="aspect-[3/4] w-full rounded-xl bg-gray-100 object-cover md:w-2/5"
            />
          ) : (
            <span className="flex aspect-[3/4] w-full items-center justify-center rounded-xl bg-gray-100 text-gray-500 md:w-2/5">
              {item.brand.name}
            </span>
          )}
          <div className="flex flex-1 flex-col gap-3">
            <h1 className="text-xl font-bold" dir="auto">
              {item.title}
            </h1>
            <p className="flex items-center gap-2 text-sm text-gray-600">
              <span dir="auto">{t('radarItem.brand', { brand: item.brand.name })}</span>
              <span
                className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600"
                data-testid="radar-item-badge"
              >
                {t('discovery.externalBadge')}
              </span>
            </p>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-lg font-bold" data-testid="radar-item-price">
                {formatToman(price)}
              </span>
              {regular ? (
                <>
                  <s className="text-sm text-gray-400">{formatToman(regular)}</s>
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                    {t('radarItem.discount', { percent: toFaDigits(percent) })}
                  </span>
                </>
              ) : null}
            </div>
            <p className="text-xs text-gray-500" data-testid="radar-item-price-at">
              {t('radarItem.priceAt', { brand: item.brand.name, when: readAgo(item.priceAt) })}
            </p>
            {item.colors.length > 0 ? (
              <div className="flex flex-col gap-1">
                <h2 className="text-sm font-bold">{t('radarItem.colors')}</h2>
                <ul className="flex flex-wrap gap-2" data-testid="radar-item-colors">
                  {item.colors.map((c) => (
                    <li key={c} className="rounded-full border border-gray-200 px-3 py-1 text-sm">
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {item.sizes.length > 0 ? (
              <div className="flex flex-col gap-1">
                <h2 className="text-sm font-bold">{t('radarItem.sizes')}</h2>
                <ul className="flex flex-wrap gap-2" data-testid="radar-item-sizes">
                  {item.sizes.map((s) => (
                    <li
                      key={s}
                      className="min-w-10 rounded-lg border border-gray-200 px-3 py-1 text-center text-sm"
                    >
                      {toFaDigits(s.toUpperCase())}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="text-sm text-gray-700">
              {item.inStock ? t('radarItem.inStock') : t('radarItem.stockUnknown')}
            </p>
            <a
              href={go}
              target="_blank"
              rel="noopener nofollow"
              className="rounded-xl bg-brand-600 px-4 py-3 text-center font-bold text-white hover:bg-brand-700"
              data-testid="radar-item-buy"
            >
              {t('radarItem.buy', { brand: item.brand.name })} ↗
              <span className="sr-only">{t('discovery.externalNewTab')}</span>
            </a>
            <p className="text-xs leading-5 text-gray-500">
              {t('radarItem.note', { brand: item.brand.name })}
            </p>
            {leaf ? (
              <Link
                href={`/c/${encodeURIComponent(leaf.id)}`}
                className="text-sm text-brand-700 hover:underline"
              >
                {leaf.nameFa}
              </Link>
            ) : null}
          </div>
        </div>
      </main>
      <footer className="px-4 pt-6">
        <LegalLinks only={['terms', 'privacy']} className="flex justify-center gap-4 text-xs" />
      </footer>
    </div>
  );
}
