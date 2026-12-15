'use client';
import { t } from '@stylist/i18n';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  House,
  Search,
  Sparkles,
  UserRound,
  PanelsTopLeft,
  ShoppingBag,
  Camera,
  LayoutGrid,
  Package,
  Store,
  Wallet,
  ListChecks,
  Users,
} from 'lucide-react';
function Wardrobe() {
  return (
    <svg
      width="23"
      height="23"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
    >
      <rect x="3" y="2.5" width="18" height="18" rx="3" />
      <path d="M12 3v17M9 10v2m6-2v2M6 21v1m12-1v1" />
    </svg>
  );
}
const buyer = [
  ['/', House, 'home'],
  ['/search', Search, 'explore'],
  ['/stylist', Sparkles, 'stylist'],
  ['/account/closet', Wardrobe, 'closet'],
  ['/account', UserRound, 'account'],
] as const;
const seller = [
  ['/dashboard', PanelsTopLeft, 'work'],
  ['/dashboard/products', Package, 'products'],
  ['/dashboard/studio', Camera, 'studio'],
  ['/dashboard/orders', ShoppingBag, 'orders'],
] as const;

const consoleLinks = [
  ['/admin/credits', Wallet, 'wallet'],
  ['/admin/shops', Store, 'stores'],
  ['/admin/users', Users, 'accounts'],
  ['/admin/jobs', ListChecks, 'tasks'],
] as const;
export function MobileNav({ more, admin = false }: { more?: () => void; admin?: boolean }) {
  const path = usePathname();
  if (
    !more &&
    !/^\/(?:$|(?:account|shops|visual|search|trends|stylist|similar|c|p|r)(?:\/|$))/.test(path)
  )
    return null;
  const links = admin ? consoleLinks : more ? seller : buyer;
  const current =
    links
      .filter(
        ([href]) =>
          path === href || (href !== '/' && href !== '/dashboard' && path.startsWith(href + '/')),
      )
      .sort((a, b) => b[0].length - a[0].length)[0]?.[0] ??
    (/^\/(c|visual|similar|p|r|shops|trends)(\/|$)/.test(path)
      ? '/search'
      : path.startsWith('/dashboard/photoshoot')
        ? '/dashboard/studio'
        : undefined);
  return (
    <nav className="mobile-tabs" aria-label={t('editorial.main')}>
      {links.map(([href, Icon, label]) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          aria-label={t(`editorial.${label}` as const)}
          title={t(`editorial.${label}` as const)}
          aria-current={current === href ? 'page' : undefined}
        >
          <Icon aria-hidden size={23} strokeWidth={1.85} />
        </Link>
      ))}
      {more && (
        <button
          type="button"
          onClick={more}
          aria-haspopup="dialog"
          aria-label={t('editorial.more')}
          title={t('editorial.more')}
          data-current={!current || undefined}
        >
          <LayoutGrid aria-hidden size={22} strokeWidth={1.85} />
        </button>
      )}
    </nav>
  );
}
