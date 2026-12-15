'use client';
import { t, type MessageKey } from '@stylist/i18n';
import { Modal, normalizeSearch } from '@stylist/ui';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { ArrowLeft, Search, type LucideIcon } from 'lucide-react';
import { MobileNav } from './MobileNav';

type Entry = { href: string; label: MessageKey; icon: LucideIcon; group: MessageKey };

export function WorkspaceNav({
  items,
  admin = false,
}: {
  items: readonly Entry[];
  admin?: boolean;
}) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const current = items
    .filter(({ href }) => path === href || (href !== '/dashboard' && path.startsWith(href + '/')))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const destinations: readonly Entry[] = [
    ...items,
    { href: '/search', label: 'editorial.publicSearch', icon: Search, group: 'editorial.market' },
  ];
  const matches = destinations.filter(({ label, group }) =>
    normalizeSearch(t(label) + ' ' + t(group)).includes(normalizeSearch(query.trim())),
  );
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const render = (entries: readonly Entry[], sheet = false) =>
    entries.map(({ href, label, icon: Icon, group }, index) => (
      <div className="workspace-entry" key={href}>
        {entries[index - 1]?.group !== group && <p>{t(group)}</p>}
        <Link
          href={href}
          prefetch={false}
          aria-current={current?.href === href ? 'page' : undefined}
          onClick={sheet ? close : undefined}
        >
          <Icon size={18} strokeWidth={1.7} aria-hidden />
          <span>{t(label)}</span>
          {sheet && <ArrowLeft size={15} aria-hidden className="ms-auto" />}
        </Link>
      </div>
    ));
  return (
    <>
      <nav
        className="workspace-nav print:hidden"
        aria-label={t(admin ? 'admin.title' : 'dashboard.settings')}
      >
        {render(destinations)}
      </nav>
      <MobileNav
        admin={admin}
        more={() => {
          setOpen(true);
        }}
      />
      <Modal
        open={open}
        title={t('editorial.moreLinks')}
        closeLabel={t('common.close')}
        onClose={close}
      >
        <div className="workspace-directory">
          <label className="flex items-center gap-2 rounded-xl border border-gray-300 bg-gray-50 px-3">
            <Search size={18} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
              }}
              className="h-12 w-full"
              aria-label={t('editorial.findPage')}
              placeholder={t('editorial.findPage')}
            />
          </label>
          {matches.length ? (
            render(matches, true)
          ) : (
            <p role="status" className="py-6 text-center">
              {t('common.noResults')}
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}
