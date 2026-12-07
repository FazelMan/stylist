import { t } from '@stylist/i18n';
import { formatToman, toFaDigits } from '@stylist/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LegalLinks } from '../../../components/LegalLinks';
import { SiteHeader } from '../../../components/discovery/SiteHeader';
import { getCluster, siteUrlOf } from '../../../lib/discovery';

export const revalidate = 60;

interface Props {
  params: Promise<{ clusterId: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { clusterId } = await params;
  const res = await getCluster(clusterId);
  if (!res.ok) return { title: t('discovery.notFoundTitle'), robots: { index: false } };
  return {
    title: res.data.title,
    alternates: { canonical: siteUrlOf(`/p/${clusterId}`) },
  };
}

/** One product sold by several shops (M2.1 task 7): offers cheapest first; orders stay in each shop. */
export default async function ClusterPage({ params }: Props) {
  const { clusterId } = await params;
  const res = await getCluster(clusterId);
  if (!res.ok) notFound();
  const c = res.data;
  const cover = c.offers.find((o) => o.image)?.image ?? null;
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-4 pb-10">
      <SiteHeader />
      <main className="flex flex-col gap-4 px-4">
        <nav className="text-xs text-gray-500">
          <Link href={`/c/${encodeURIComponent(c.categoryId)}`}>{c.categoryName}</Link>
        </nav>
        <div className="flex flex-col gap-4 md:flex-row">
          {cover ? (
            // eslint-disable-next-line @next/next/no-img-element -- WebP srcset from public-media
            <img
              src={cover.w1200}
              srcSet={`${cover.w400} 400w, ${cover.w1200} 1200w`}
              sizes="(min-width: 768px) 40vw, 100vw"
              alt={c.title}
              width={cover.width}
              height={cover.height}
              className="aspect-[3/4] w-full rounded-xl bg-gray-100 object-cover md:w-2/5"
            />
          ) : null}
          <div className="flex flex-1 flex-col gap-3">
            <h1 className="text-xl font-bold" dir="auto">
              {c.title}
            </h1>
            {c.offers[0] ? (
              <nav className="flex gap-3 text-sm">
                <Link
                  href={`/similar/${encodeURIComponent(c.offers[0].productId)}`}
                  className="text-brand-700 hover:underline"
                >
                  {t('discovery.similarLink')}
                </Link>
                <Link
                  href={`/similar/${encodeURIComponent(c.offers[0].productId)}?mode=cheaper`}
                  className="text-brand-700 hover:underline"
                >
                  {t('discovery.cheaperLink')}
                </Link>
              </nav>
            ) : null}
            <h2 className="font-bold">{t('discovery.clusterTitle')}</h2>
            <p className="text-sm text-gray-600">{t('discovery.clusterNote')}</p>
            <ul className="flex flex-col gap-2" data-testid="cluster-offers">
              {c.offers.map((o) => (
                <li key={o.productId}>
                  <Link
                    href={`/s/${encodeURIComponent(o.shopSlug)}/p/${encodeURIComponent(o.productId)}`}
                    className="flex gap-3 rounded-xl bg-white p-2 shadow-sm"
                    data-testid="cluster-offer"
                  >
                    {o.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- public-media thumbnail
                      <img
                        src={o.image.w400}
                        alt=""
                        width={64}
                        height={85}
                        loading="lazy"
                        className="h-[85px] w-16 shrink-0 rounded-lg bg-gray-100 object-cover"
                      />
                    ) : null}
                    <span className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
                      <span className="font-medium" dir="auto">
                        {t('discovery.clusterOffer', { shop: o.shopName })}
                        {o.shopCity ? ` · ${o.shopCity}` : ''}
                      </span>
                      <span className="font-bold" data-testid="cluster-offer-price">
                        {o.priceVaries
                          ? t('discovery.from', { price: formatToman(BigInt(o.minPriceRial)) })
                          : formatToman(BigInt(o.minPriceRial))}
                      </span>
                      {o.sizes.length > 0 ? (
                        <span className="text-xs text-gray-600">
                          {t('discovery.offerSizes', { sizes: toFaDigits(o.sizes.join('، ')) })}
                        </span>
                      ) : null}
                      {o.colors.length > 0 ? (
                        <span className="text-xs text-gray-600">
                          {t('discovery.offerColors', { colors: o.colors.join('، ') })}
                        </span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </main>
      <footer className="px-4 pt-6">
        <LegalLinks only={['terms', 'privacy']} className="flex justify-center gap-4 text-xs" />
      </footer>
    </div>
  );
}
