import type { StorefrontSort } from '@stylist/contracts';

/* Shared by the server page and the client filters, so it must not be in a 'use client' file. */
export interface FilterState {
  category?: string | undefined;
  color?: string | undefined;
  size?: string | undefined;
  /** Rial digit strings, as in the URL and the API. */
  min?: string | undefined;
  max?: string | undefined;
  sort: StorefrontSort;
}

/** URL query of a filter state; empty values and the default sort are left out. */
export function filterQuery(state: FilterState): string {
  const q = new URLSearchParams();
  for (const key of ['category', 'color', 'size', 'min', 'max'] as const) {
    const v = state[key];
    if (v) q.set(key, v);
  }
  if (state.sort !== 'newest') q.set('sort', state.sort);
  const s = q.toString();
  return s ? `?${s}` : '';
}
