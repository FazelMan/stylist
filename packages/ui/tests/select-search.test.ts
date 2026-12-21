import { describe, expect, it } from 'vitest';
import { SELECT_SEARCH_THRESHOLD, filterOptions, normalizeSearch } from '../src/Select';
import { checkListShown } from '../src/CheckList';

const options = [
  { value: 'a', label: 'مانتو کتان' },
  { value: 'b', label: 'كت يقه‌دار' },
  { value: 'c', label: 'سایز ۴۲' },
  { value: 'd', label: 'Hoodie' },
];

describe('searchable Select (owner request 2026-12-08)', () => {
  it('searches from more than eight options on', () => {
    expect(SELECT_SEARCH_THRESHOLD).toBe(8);
  });

  it('unifies Arabic and Persian letters, digits, ZWNJ and case', () => {
    expect(normalizeSearch('  كت يقه‌دار ')).toBe('کت یقه دار');
    expect(normalizeSearch('۴۲')).toBe('42');
    expect(normalizeSearch('HOODIE')).toBe('hoodie');
  });

  it('filters by label and keeps all options for an empty query', () => {
    expect(filterOptions(options, '')).toBe(options);
    expect(filterOptions(options, 'کت').map((o) => o.value)).toEqual(['a', 'b']);
    expect(filterOptions(options, 'یقه دار').map((o) => o.value)).toEqual(['b']);
    expect(filterOptions(options, '42').map((o) => o.value)).toEqual(['c']);
    expect(filterOptions(options, 'hood').map((o) => o.value)).toEqual(['d']);
    expect(filterOptions(options, 'xyz')).toEqual([]);
  });
});

describe('searchable checkbox list (owner request 2026-12-21)', () => {
  it('keeps the chosen ones on top, whatever the search', () => {
    expect(checkListShown(options, ['d'], 'کت').map((o) => o.value)).toEqual(['d', 'a', 'b']);
    expect(checkListShown(options, [], '').map((o) => o.value)).toEqual(['a', 'b', 'c', 'd']);
    expect(checkListShown(options, ['c'], 'xyz').map((o) => o.value)).toEqual(['c']);
  });
});
