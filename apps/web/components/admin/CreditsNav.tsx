'use client';
import { t } from '@stylist/i18n';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const ITEMS = [
  { href: '/admin/credits', label: 'admin.credits.overview' },
  { href: '/admin/credits/accounts', label: 'admin.credits.accounts' },
  { href: '/admin/credits/grant', label: 'admin.credits.grant' },
  { href: '/admin/credits/batches', label: 'admin.credits.batches' },
  { href: '/admin/credits/auto-grants', label: 'admin.credits.autoGrants' },
  { href: '/admin/credits/pricing', label: 'admin.credits.pricing' },
] as const;

/** Sections of the credits console (docs/07 §5.1). */
export function CreditsNav() {
  const pathname = usePathname();
  return (
    <nav className="-mx-1 flex gap-1 overflow-x-auto pb-1 text-sm" aria-label={t('admin.navCredits')}>
      {ITEMS.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={
            pathname === i.href || (i.href !== '/admin/credits' && pathname.startsWith(`${i.href}/`))
              ? 'page'
              : undefined
          }
          className="shrink-0 rounded-full border border-gray-200 px-3 py-1 text-gray-700 hover:bg-gray-50 aria-[current=page]:border-brand-600 aria-[current=page]:text-brand-700"
        >
          {t(i.label)}
        </Link>
      ))}
    </nav>
  );
}

export function Section({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm" data-testid={testId}>
      <h2 className="font-bold">{title}</h2>
      {children}
    </section>
  );
}
