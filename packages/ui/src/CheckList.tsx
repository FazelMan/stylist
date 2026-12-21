'use client';
import { t } from '@stylist/i18n';
import { useMemo, useState } from 'react';
import { SELECT_SEARCH_THRESHOLD, type SelectOption, filterOptions } from './Select';

export interface CheckListProps {
  options: readonly SelectOption[];
  value: readonly string[];
  onChange: (next: string[]) => void;
  /** At most this many may be chosen; the rest are disabled once it is reached. */
  max?: number;
  testId?: string;
}

/** What a search shows: the chosen options first (always), then the matches. */
export function checkListShown(
  options: readonly SelectOption[],
  value: readonly string[],
  query: string,
): SelectOption[] {
  const found = filterOptions(options, query);
  const chosen = options.filter((o) => value.includes(o.value));
  return [...chosen, ...found.filter((o) => !value.includes(o.value))];
}

/**
 * A list of checkboxes; from SELECT_SEARCH_THRESHOLD options on it gets a search box, like every
 * long dropdown (owner request 2026-12-08, again 2026-12-21). The chosen ones stay on top so a
 * search never hides what is already picked.
 */
export function CheckList({ options, value, onChange, max, testId }: CheckListProps) {
  const [query, setQuery] = useState('');
  const searchable = options.length > SELECT_SEARCH_THRESHOLD;
  const shown = useMemo(() => checkListShown(options, value, query), [options, query, value]);
  const full = max !== undefined && value.length >= max;
  return (
    <div className="flex flex-col gap-2">
      {searchable ? (
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          aria-label={t('common.search')}
          placeholder={t('common.search')}
          className="h-11 rounded-lg border border-gray-300 px-3 text-base focus:ring-2 focus:ring-brand-500"
          data-testid={testId ? `${testId}-search` : undefined}
        />
      ) : null}
      <div className="flex max-h-64 flex-col gap-1 overflow-y-auto">
        {shown.map((o) => {
          const on = value.includes(o.value);
          return (
            <label key={o.value} className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={on}
                disabled={!on && full}
                onChange={(e) => {
                  onChange(
                    e.target.checked ? [...value, o.value] : value.filter((x) => x !== o.value),
                  );
                }}
                data-testid={testId}
              />
              {o.label}
            </label>
          );
        })}
        {shown.length === 0 ? (
          <p className="text-sm text-gray-500">{t('common.noResults')}</p>
        ) : null}
      </div>
    </div>
  );
}
