// M3.7 (ADR 0035): every storefront language translates the storefront namespaces completely, with
// the same placeholders as Persian; everything else falls back to Persian.
import { describe, expect, it } from 'vitest';
import {
  I18N_LOCALES,
  STOREFRONT_EXTRA_KEYS,
  STOREFRONT_NAMESPACES,
  catalogOf,
  fa,
  hasTranslation,
  translate,
} from '../src';

function leaves(node: unknown, prefix = ''): string[] {
  if (typeof node === 'string') return [prefix];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) =>
    leaves(v, prefix ? `${prefix}.${k}` : k),
  );
}
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('storefront languages', () => {
  const all = leaves(fa);
  const keys = [
    ...STOREFRONT_NAMESPACES.flatMap((ns) => leaves(fa[ns], ns)),
    ...all.filter((k) => STOREFRONT_EXTRA_KEYS.some((p) => k === p || k.startsWith(p))),
  ];

  for (const locale of I18N_LOCALES.filter((l) => l !== 'fa')) {
    it(`${locale}: every storefront key is translated with the same placeholders`, () => {
      const missing = keys.filter((k) => !hasTranslation(locale, k));
      expect(missing).toEqual([]);
      for (const k of keys) {
        expect(placeholders(translate(locale, k as never)), k).toEqual(
          placeholders(translate('fa', k as never)),
        );
      }
    });
    it(`${locale}: carries no key Persian does not have`, () => {
      const own = leaves(catalogOf(locale));
      const known = new Set(all);
      expect(own.filter((k) => !known.has(k))).toEqual([]);
    });
  }

  it('falls back to Persian outside the storefront namespaces, and fills placeholders', () => {
    expect(translate('tr', 'storefront.priceFrom', { price: '10 TL' })).toBe(
      '10 TL başlayan fiyatlarla',
    );
    expect(translate('tr', 'dashboard.trends')).toBe(translate('fa', 'dashboard.trends'));
    expect(translate('ar', 'storefront.order', { messenger: 'واتساب' })).toBe('اطلب عبر واتساب');
  });
});
