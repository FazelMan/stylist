'use client';
import { type WishlistItem, buyerEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Skeleton, formatToman, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../../lib/api';
import { useRequireLogin } from '../../../lib/require-login';

/** The buyer's wishlist across shops (M2.6). */
export default function WishlistPage() {
  const ok = useRequireLogin('/account/wishlist');
  const toast = useToast();
  const [items, setItems] = useState<WishlistItem[] | null>(null);

  useEffect(() => {
    if (!ok) return;
    authedCall(buyerEndpoints.wishlist)
      .then((r) => {
        setItems(r.items);
      })
      .catch((err: unknown) => {
        toast.show(messageOf(err), 'error');
      });
  }, [ok, toast]);

  async function remove(productId: string) {
    try {
      await authedCall(buyerEndpoints.wishlistRemove, undefined, { params: { productId } });
      setItems((items ?? []).filter((i) => i.productId !== productId));
    } catch (err) {
      toast.show(messageOf(err), 'error');
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <Link href="/account" className="text-sm underline">
        {t('buyer.account')}
      </Link>
      <h1 className="text-xl font-bold">{t('buyer.wishlist')}</h1>
      {items === null ? (
        <Skeleton className="h-40 w-full" />
      ) : items.length === 0 ? (
        <div className="account-empty">
          <p>{t('buyer.wishlistEmpty')}</p>
          <Link href="/search">{t('editorial.explore')}</Link>
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-testid="wishlist">
          {items.map((i) => (
            <li
              key={i.productId}
              className="flex flex-col gap-1 text-sm"
              data-testid="wishlist-item"
            >
              <Link href={`/s/${i.shop.slug}/p/${i.productId}`} className="flex flex-col gap-1">
                <div className="aspect-[3/4] overflow-hidden rounded-lg bg-gray-100">
                  {i.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- WebP from public-media
                    <img src={i.image.w400} alt={i.title} className="size-full object-cover" />
                  ) : null}
                </div>
                <span className="font-medium">{i.title}</span>
              </Link>
              <span className="text-gray-600">{i.shop.name}</span>
              <span>
                {i.available && i.minPriceRial
                  ? formatToman(BigInt(i.minPriceRial))
                  : t('buyer.unavailable')}
              </span>
              <Button
                variant="ghost"
                className="self-start"
                onClick={() => void remove(i.productId)}
              >
                {t('buyer.wishRemove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
