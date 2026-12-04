'use client';
import { checkSlug, shopEndpoints } from '@stylist/contracts';
import { errorMessage, t } from '@stylist/i18n';
import { Input } from '@stylist/ui';
import { useEffect, useState } from 'react';
import { authedCall } from '../lib/api';

export type SlugStatus =
  | { kind: 'empty' | 'unchanged' | 'checking' | 'ok' }
  | { kind: 'problem'; message: string; suggestions: string[] };

interface RemoteResult {
  slug: string;
  status: SlugStatus;
}

/**
 * Live availability of a slug (Decision Q50). `current` is the shop's own slug, which is fine to
 * keep while editing settings. The API checks again on save, so a failed check does not block.
 */
export function useSlugStatus(value: string, current?: string): SlugStatus {
  const slug = value.trim().toLowerCase();
  const local = slug && slug !== current ? checkSlug(slug) : null;
  const needsRemote = Boolean(slug) && slug !== current && local === null;
  const [remote, setRemote] = useState<RemoteResult | null>(null);

  useEffect(() => {
    if (!needsRemote) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      authedCall(shopEndpoints.slugAvailability, undefined, { query: { slug } })
        .then((res) => {
          if (cancelled) return;
          setRemote({
            slug,
            status: res.available
              ? { kind: 'ok' }
              : {
                  kind: 'problem',
                  message: errorMessage(res.reason ?? 'SHOP_SLUG_TAKEN'),
                  suggestions: res.suggestions,
                },
          });
        })
        .catch(() => {
          if (!cancelled) setRemote({ slug, status: { kind: 'ok' } });
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug, needsRemote]);

  if (!slug) return { kind: 'empty' };
  if (slug === current) return { kind: 'unchanged' };
  if (local) return { kind: 'problem', message: errorMessage(local), suggestions: [] };
  return remote?.slug === slug ? remote.status : { kind: 'checking' };
}

export const slugUsable = (s: SlugStatus) => s.kind === 'ok' || s.kind === 'unchanged';

export function SlugField({
  value,
  onChange,
  status,
}: {
  value: string;
  onChange: (slug: string) => void;
  status: SlugStatus;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Input
        label={t('shop.slug')}
        name="slug"
        dir="ltr"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        onChange={(e) => {
          onChange(e.target.value.toLowerCase());
        }}
        error={status.kind === 'problem' ? status.message : undefined}
        hint={
          status.kind === 'checking'
            ? t('shop.slugChecking')
            : status.kind === 'ok'
              ? t('shop.slugAvailable')
              : t('shop.slugHint', { slug: value || '…' })
        }
      />
      {status.kind === 'problem' && status.suggestions.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-gray-600">{t('shop.slugSuggestions')}</span>
          {status.suggestions.map((s) => (
            <button
              key={s}
              type="button"
              dir="ltr"
              className="rounded-full border border-gray-300 px-3 py-1 hover:bg-gray-100"
              onClick={() => {
                onChange(s);
              }}
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
