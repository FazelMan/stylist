'use client';
import { t } from '@stylist/i18n';
import { useState } from 'react';
import { SEARCH_IDEAS, useIdea } from '../../lib/ideas';

/** The search field of SearchBox, with a changing idea as its placeholder. */
export function SearchInput({ q }: { q: string }) {
  const [value, setValue] = useState(q);
  const idea = useIdea(SEARCH_IDEAS, value === '');
  return (
    <input
      id="discovery-q"
      name="q"
      type="search"
      value={value}
      onChange={(e) => {
        setValue(e.target.value);
      }}
      placeholder={t('discovery.ideaPrefix', { idea })}
      maxLength={200}
      enterKeyHint="search"
      className="h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3 text-base focus:border-brand-600 focus:outline-none"
      data-testid="discovery-q"
    />
  );
}
