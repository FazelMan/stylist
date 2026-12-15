'use client';
import type { CreditSummary } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { formatJalali, toFaDigits } from '@stylist/ui';
import Link from 'next/link';

/**
 * Wallet in the header of every panel page (docs/07 §4): available credits, reserved and the
 * nearest expiry, linking to the credits page. Warns under `lowBalanceAt`.
 */
export function CreditBadge({ wallet, href }: { wallet: CreditSummary | null; href: string }) {
  if (!wallet) {
    return <span className="h-9 w-24 animate-pulse rounded-lg bg-gray-100" aria-hidden />;
  }
  const low = wallet.available < wallet.lowBalanceAt;
  return (
    <Link
      href={href}
      data-testid="credit-badge"
      className={
        low || wallet.frozen
          ? 'flex max-w-36 flex-col rounded-lg border border-amber-300 bg-amber-50 px-3 py-1 text-xs text-amber-900 sm:max-w-56'
          : 'flex max-w-36 flex-col rounded-lg border border-gray-200 bg-white px-3 py-1 text-xs text-gray-700 hover:bg-gray-50 sm:max-w-56'
      }
    >
      <span className="text-sm font-bold" data-testid="credit-available">
        {t('credits.headerAvailable', { n: toFaDigits(wallet.available) })}
      </span>
      {wallet.reserved > 0 ? (
        <span>{t('credits.headerReserved', { n: toFaDigits(wallet.reserved) })}</span>
      ) : null}
      {wallet.nextExpiry ? (
        <span>
          {t('credits.headerExpiry', {
            n: toFaDigits(wallet.nextExpiry.amount),
            date: formatJalali(new Date(wallet.nextExpiry.expiresAt)),
          })}
        </span>
      ) : null}
      {wallet.frozen ? (
        <span role="status">{t('credits.frozen')}</span>
      ) : low ? (
        <span role="status" data-testid="credit-low">
          <span className="sm:hidden">{t('editorial.balanceHint')}</span>
          <span className="hidden sm:inline">{t('credits.lowBalance')}</span>
        </span>
      ) : null}
    </Link>
  );
}
