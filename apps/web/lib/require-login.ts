'use client';
import { authEndpoints } from '@stylist/contracts';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { authedCall } from './api';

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
      .catch(() => {
        if (live) router.replace(`/login?next=${encodeURIComponent(next)}`);
      });
    return () => {
      live = false;
    };
  }, [router, next]);
  return ok;
}
