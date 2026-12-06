import fa from './fa.json';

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
