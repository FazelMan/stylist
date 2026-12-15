'use client';
import { t } from '@stylist/i18n';
import { Button } from '@stylist/ui';
import { ArrowRight, RefreshCw } from 'lucide-react';
import Link from 'next/link';

export function DetailFailure({ message, back }: { message: string; back: string }) {
  return (
    <section className="mx-auto flex w-full max-w-xl flex-col gap-5 rounded-xl border border-gray-200 bg-white p-5">
      <p role="alert" className="text-sm leading-7 text-red-800">
        {message}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link href={back}>
            <ArrowRight size={17} aria-hidden />
            {t('common.back')}
          </Link>
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            window.location.reload();
          }}
        >
          <RefreshCw size={16} aria-hidden />
          {t('common.retry')}
        </Button>
      </div>
    </section>
  );
}
