'use client';
import { t } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ensureSession, hasSignedInHint } from '../../lib/api';
import { useWallet } from '../../lib/credits';

/**
 * The shopper's own credits in the storefront header, once signed in (docs/07 §4). Visitors who
 * never signed in on this browser make no request at all.
 */
export function ShopperWallet() {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    if (!hasSignedInHint()) return;
    let cancelled = false;
    ensureSession()
      .then(() => {
        if (!cancelled) setSignedIn(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const { wallet } = useWallet(signedIn ? 'me' : null);
  if (!wallet) return null;
  return (
    <Link
      href="/account/credits"
      data-testid="shopper-wallet"
      className="shrink-0 rounded-full border border-gray-300 px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50"
    >
      {t('credits.headerAvailable', { n: toFaDigits(wallet.available) })}
    </Link>
  );
}
