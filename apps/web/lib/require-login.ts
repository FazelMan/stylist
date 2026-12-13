'use client';
import { ApiError, authEndpoints } from '@stylist/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { authedCall, hasSignedInHint } from './api';

/** Account pages: signed in, or off to /login with `next` back here. */
export function useRequireLogin(next: string): boolean {
  const router = useRouter();
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let live = true;
    authedCall(authEndpoints.me)
      .then(() => {
        if (live) setOk(true);
      })
      .catch((err: unknown) => {
        if (!live) return;
        // No network on a device that has signed in (M4.6): the page shows its offline copy.
        if (!(err instanceof ApiError) && hasSignedInHint()) setOk(true);
        else router.replace(`/login?next=${encodeURIComponent(next)}`);
      });
    return () => {
      live = false;
    };
  }, [router, next]);
  return ok;
}
