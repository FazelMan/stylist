import { t } from '@stylist/i18n';
import { formatJalali, toFaDigits } from '@stylist/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Rating } from '../../../../components/directory/Rating';
import { ShopHeader } from '../../../../components/storefront/ShopHeader';
import { getShop, getShopProfile, siteUrl } from '../../../../lib/storefront';

export const revalidate = 60;

interface Props {
  params: Promise<{ shopSlug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { shopSlug } = await params;
  const profile = await getShopProfile(shopSlug);
  if (!profile) return { title: t('storefront.notFoundTitle'), robots: { index: false } };
  return {
    title: `${t('directory.profile')} — ${profile.name}`,
    description: profile.bio ?? profile.name,
    alternates: { canonical: siteUrl(`/s/${profile.slug}/about`) },
  };
}

/** Public shop profile with rating (M2.6, ADR 0025). */
export default async function ShopAboutPage({ params }: Props) {
  const { shopSlug } = await params;
  const [shop, profile] = await Promise.all([getShop(shopSlug), getShopProfile(shopSlug)]);
  if (!shop || !profile) notFound();
  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 pb-10">
      <ShopHeader shop={shop} compact />
      <main className="flex flex-col gap-3 px-4" data-testid="shop-profile">
        <h1 className="text-xl font-bold">{t('directory.profile')}</h1>
        {profile.bio ? <p className="text-sm text-gray-800">{profile.bio}</p> : null}
        <ul className="flex flex-col gap-1 text-sm text-gray-700">
          {profile.city ? <li>{profile.city}</li> : null}
          <li>{t('directory.products', { n: toFaDigits(profile.productCount) })}</li>
          <li>
            {t('directory.memberSince', { date: formatJalali(new Date(profile.memberSince)) })}
          </li>
          {profile.checkoutEnabled ? <li>{t('directory.checkoutOn')}</li> : null}
          <li>
            <Rating rating={profile.rating} />
          </li>
        </ul>
        <Link
          href={`/s/${shop.slug}`}
          className="inline-flex h-12 items-center justify-center self-start rounded-lg bg-gray-900 px-4 text-sm font-medium text-white"
        >
          {t('directory.visit')}
        </Link>
      </main>
    </div>
  );
}
