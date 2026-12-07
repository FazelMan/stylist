'use client';
import { t } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { useCart } from '../../lib/cart';

/** The cart button in the storefront header (M2.6), when the shop takes orders on the site. */
export function CartLink({ slug }: { slug: string }) {
  const { lines } = useCart(slug);
  const count = lines.reduce((n, l) => n + l.quantity, 0);
  return (
    <Link
      href={`/s/${slug}/cart`}
      className="shrink-0 rounded-full border border-gray-300 px-3 py-1.5 text-sm text-gray-800 hover:bg-gray-50"
      data-testid="cart-link"
    >
      {count > 0 ? t('orders.cartCount', { n: toFaDigits(count) }) : t('orders.cart')}
    </Link>
  );
}
