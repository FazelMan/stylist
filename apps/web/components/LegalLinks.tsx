import { t } from '@stylist/i18n';
import Link from 'next/link';

export const LEGAL_DOCS = ['terms', 'privacy', 'seller'] as const;
export type LegalDoc = (typeof LEGAL_DOCS)[number];

/** Links to the legal pages (M1.12 task 6); `only` picks some, `current` leaves one out. */
export function LegalLinks({
  current,
  only = LEGAL_DOCS,
  className = 'flex flex-wrap gap-4 text-sm',
}: {
  current?: LegalDoc;
  only?: readonly LegalDoc[];
  className?: string;
}) {
  return (
    <nav className={className} aria-label={t('legal.links.nav')} data-testid="legal-links">
      {only
        .filter((d) => d !== current)
        .map((d) => (
          <Link key={d} href={`/legal/${d}`} className="text-brand-700 underline">
            {t(`legal.links.${d}`)}
          </Link>
        ))}
    </nav>
  );
}
