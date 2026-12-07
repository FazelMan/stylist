'use client';
import { buyerEndpoints } from '@stylist/contracts';
import { useEffect, useState } from 'react';
import { ensureSession, hasSignedInHint, authedCall } from './api';

/**
 * Whether this browser has a signed-in account (M2.6 buyer account). Visitors who never signed in
 * make no request at all; null while checking.
 */
export function useSignedIn(): boolean | null {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    // Visitors who never signed in on this browser make no request at all.
    const check = hasSignedInHint() ? ensureSession() : Promise.reject(new Error('no session'));
    check
      .then(() => {
        if (live) setSignedIn(true);
      })
      .catch(() => {
        if (live) setSignedIn(false);
      });
    return () => {
      live = false;
    };
  }, []);
  return signedIn;
}

// The wishlist ids of this page view: one request, shared by every heart on the page.
let wishIds: Promise<Set<string>> | null = null;
const listeners = new Set<() => void>();

export function wishlistIds(): Promise<Set<string>> {
  wishIds ??= authedCall(buyerEndpoints.wishlistIds)
    .then((r) => new Set(r.productIds))
    .catch(() => new Set<string>());
  return wishIds;
}

export async function setWished(shopSlug: string, productId: string, on: boolean): Promise<void> {
  if (on) await authedCall(buyerEndpoints.wishlistAdd, { shopSlug, productId });
  else await authedCall(buyerEndpoints.wishlistRemove, undefined, { params: { productId } });
  const ids = await wishlistIds();
  if (on) ids.add(productId);
  else ids.delete(productId);
  for (const l of listeners) l();
}

export function onWishlistChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
