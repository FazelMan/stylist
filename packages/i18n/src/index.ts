import fa from './fa.json';
import faAF from './locales/fa-AF.json';
import ar from './locales/ar.json';
import tg from './locales/tg.json';
import tr from './locales/tr.json';

export { fa };
export type Messages = typeof fa;

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

/** Every translation key, e.g. "auth.sendCode". */
export type MessageKey = Leaves<Messages>;
export type ErrorCode = keyof Messages['errors'];

/** Looks up a Persian string and fills `{name}` placeholders. */
export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
  let node: unknown = fa;
  for (const part of key.split('.')) {
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node !== 'string') throw new Error(`Missing translation: ${key}`);
  return node.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}

export function isErrorCode(code: string): code is ErrorCode {
  return Object.hasOwn(fa.errors, code);
}

/** Persian message for a domain error code (CLAUDE.md: fixed codes + Persian message). */
export function errorMessage(code: string): string {
  return isErrorCode(code) ? fa.errors[code] : fa.errors.INTERNAL_ERROR;
}
export { productImageAlt } from './alt';

// ---------- M3.7 (ADR 0035): storefront languages of the regional markets ----------

/** Storefront languages; the same list as `LOCALES` in @stylist/contracts. */
export const I18N_LOCALES = ['fa', 'fa-AF', 'tg', 'ar', 'tr'] as const;
export type I18nLocale = (typeof I18N_LOCALES)[number];

/**
 * Namespaces every storefront language must translate completely (checked by a test). Anything
 * else falls back to Persian until it is translated professionally.
 */
export const STOREFRONT_NAMESPACES = ['common', 'storefront', 'report', 'market'] as const;
/** Single keys or key prefixes outside those namespaces that the storefront shows. */
export const STOREFRONT_EXTRA_KEYS = [
  'channels.types',
  'directory.profile',
  'admin.reports.reason',
  'errors.INTERNAL_ERROR',
] as const;

const CATALOGS: Record<Exclude<I18nLocale, 'fa'>, unknown> = {
  'fa-AF': faAF,
  tg,
  ar,
  tr,
};

/** The translated tree of a locale (Persian for `fa`); partial for the other locales. */
export function catalogOf(locale: I18nLocale): unknown {
  return locale === 'fa' ? fa : CATALOGS[locale];
}

function lookup(tree: unknown, key: string): string | null {
  let node: unknown = tree;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return null;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' ? node : null;
}

/** A string in a storefront language, falling back to Persian; `{name}` placeholders filled. */
export function translate(
  locale: I18nLocale,
  key: MessageKey,
  params: Record<string, string | number> = {},
): string {
  const text = lookup(catalogOf(locale), key) ?? lookup(fa, key);
  if (text === null) throw new Error(`Missing translation: ${key}`);
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(params[name] ?? `{${name}}`));
}

/** Whether a locale has its own string for a key (no Persian fallback). */
export function hasTranslation(locale: I18nLocale, key: string): boolean {
  return lookup(catalogOf(locale), key) !== null;
}
