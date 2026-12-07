'use client';
import { t } from '@stylist/i18n';
import { cn, useToast } from '@stylist/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { messageOf } from '../../lib/api';
import { onWishlistChange, setWished, useSignedIn, wishlistIds } from '../../lib/buyer';

/** «علاقه‌مندی» heart (M2.6): saved to the buyer account; visitors are sent to sign in. */
export function WishButton({ shopSlug, productId }: { shopSlug: string; productId: string }) {
  const toast = useToast();
  const signedIn = useSignedIn();
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    const load = () => {
      void wishlistIds().then((ids) => {
        if (live) setOn(ids.has(productId));
      });
    };
    load();
    const off = onWishlistChange(load);
    return () => {
      live = false;
      off();
    };
  }, [signedIn, productId]);

  if (signedIn === null) return null;
  if (!signedIn) {
    const next = typeof window === 'undefined' ? '/' : window.location.pathname;
    return (
      <Link
        href={`/login?next=${encodeURIComponent(next)}`}
        className="inline-flex min-h-11 items-center gap-1 text-sm text-gray-700 underline"
        data-testid="wish-login"
      >
        <span aria-hidden>♡</span> {t('buyer.wishLogin')}
      </Link>
    );
  }
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        setWished(shopSlug, productId, !on)
          .then(() => {
            setOn(!on);
          })
          .catch((err: unknown) => {
            toast.show(messageOf(err), 'error');
          })
          .finally(() => {
            setBusy(false);
          });
      }}
      className={cn(
        'inline-flex min-h-11 items-center gap-2 self-start rounded-full border px-4 text-sm',
        on ? 'border-rose-600 text-rose-700' : 'border-gray-300 text-gray-800',
      )}
      data-testid="wish-toggle"
    >
      <span aria-hidden>{on ? '♥' : '♡'}</span>
      {on ? t('buyer.wishRemove') : t('buyer.wishAdd')}
    </button>
  );
}
