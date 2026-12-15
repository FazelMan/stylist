import { t } from '@stylist/i18n';
import Link from 'next/link';
import { Asterisk } from 'lucide-react';

export function Brand() {
  return (
    <Link href="/" className="brand-sign">
      <Asterisk aria-hidden size={29} strokeWidth={2.2} />
      {t('common.appName')}
    </Link>
  );
}
