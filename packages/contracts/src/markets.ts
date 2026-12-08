import { z } from 'zod';

/**
 * M3.7 (ADR 0035): regional markets. A shop belongs to one market; the market fixes the storefront
 * language, direction, digits and the currency in which the shop's amounts are stored (BigInt in
 * the currency's base unit; for Iran that is the rial, so nothing changes there).
 */
export const MARKETS = ['IR', 'AF', 'TJ', 'IQ', 'TR'] as const;
export type Market = (typeof MARKETS)[number];
export const marketSchema = z.enum(MARKETS);

export const LOCALES = ['fa', 'fa-AF', 'tg', 'ar', 'tr'] as const;
export type Locale = (typeof LOCALES)[number];
export const localeSchema = z.enum(LOCALES);

export const CURRENCIES = ['IRR', 'AFN', 'TJS', 'IQD', 'TRY'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const currencySchema = z.enum(CURRENCIES);

export interface CurrencyInfo {
  /** Decimals of the base unit in the major unit: TRY is stored in kuruş (2), IRR in rial (0). */
  baseDecimals: number;
  /** Base units per displayed unit: the rial is shown as toman (10); others as the major unit. */
  displayDivisor: bigint;
  /** Decimals shown after the displayed unit. */
  displayDecimals: number;
}

export const CURRENCY_INFO: Record<Currency, CurrencyInfo> = {
  IRR: { baseDecimals: 0, displayDivisor: 10n, displayDecimals: 0 },
  AFN: { baseDecimals: 0, displayDivisor: 1n, displayDecimals: 0 },
  TJS: { baseDecimals: 2, displayDivisor: 100n, displayDecimals: 2 },
  IQD: { baseDecimals: 0, displayDivisor: 1n, displayDecimals: 0 },
  TRY: { baseDecimals: 2, displayDivisor: 100n, displayDecimals: 2 },
};

export interface LocaleInfo {
  dir: 'rtl' | 'ltr';
  /** Digits shown in the UI. */
  digits: 'persian' | 'arabic' | 'latin';
  group: string;
  decimal: string;
  /** Unit before («₺ ۱۰») or after («۱۰ تومان») the amount. */
  unitFirst: boolean;
  /** BCP 47 tag for `<html lang>` and Open Graph. */
  tag: string;
}

export const LOCALE_INFO: Record<Locale, LocaleInfo> = {
  fa: { dir: 'rtl', digits: 'persian', group: '٬', decimal: '٫', unitFirst: false, tag: 'fa-IR' },
  'fa-AF': {
    dir: 'rtl',
    digits: 'persian',
    group: '٬',
    decimal: '٫',
    unitFirst: false,
    tag: 'fa-AF',
  },
  tg: { dir: 'ltr', digits: 'latin', group: ' ', decimal: ',', unitFirst: false, tag: 'tg-TJ' },
  ar: { dir: 'rtl', digits: 'arabic', group: '٬', decimal: '٫', unitFirst: false, tag: 'ar-IQ' },
  tr: { dir: 'ltr', digits: 'latin', group: '.', decimal: ',', unitFirst: false, tag: 'tr-TR' },
};

export interface MarketInfo {
  locale: Locale;
  currency: Currency;
}

export const MARKET_INFO: Record<Market, MarketInfo> = {
  IR: { locale: 'fa', currency: 'IRR' },
  AF: { locale: 'fa-AF', currency: 'AFN' },
  TJ: { locale: 'tg', currency: 'TJS' },
  IQ: { locale: 'ar', currency: 'IQD' },
  TR: { locale: 'tr', currency: 'TRY' },
};

/**
 * Features that depend on a market's legal and payment review [تأیید شود]: until a market is
 * reviewed, its shops have the storefront and messenger ordering only.
 */
export const MARKET_FEATURES = [
  'CHECKOUT',
  'CONSUMER_TRYON',
  'BUYER_ACCOUNT',
  'FEEDS',
  'CREDIT_PURCHASE',
  'STYLIST',
] as const;
export type MarketFeature = (typeof MARKET_FEATURES)[number];

const MARKET_FEATURE_MATRIX: Record<Market, readonly MarketFeature[]> = {
  IR: MARKET_FEATURES,
  AF: [],
  TJ: [],
  IQ: [],
  TR: [],
};

export function marketAllows(market: Market, feature: MarketFeature): boolean {
  return MARKET_FEATURE_MATRIX[market].includes(feature);
}

// ---------- platform configuration (operator, CLI, audited) ----------

/** A rate: rial per one major unit of the currency, as a decimal string (no float on money). */
export const RATE_PATTERN = /^\d{1,12}(\.\d{1,6})?$/;

export const marketsConfigSchema = z.object({
  /** Markets a shop may be moved to (IR always). A market is enabled after its review. */
  enabled: z.array(marketSchema).max(MARKETS.length),
  /** Display rates; a currency without a rate is never shown converted. */
  rates: z.partialRecord(
    currencySchema,
    z.object({ rialPerUnit: z.string().regex(RATE_PATTERN), at: z.string() }),
  ),
});
export type MarketsConfig = z.infer<typeof marketsConfigSchema>;
export const MARKETS_CONFIG_DEFAULT: MarketsConfig = { enabled: ['IR'], rates: {} };
/** Platform setting key of the markets configuration. */
export const MARKETS_CONFIG_KEY = 'markets.config';

// ---------- money (pure; shared by the API, the web and the tests) ----------

const DIGITS: Record<LocaleInfo['digits'], string> = {
  persian: '۰۱۲۳۴۵۶۷۸۹',
  arabic: '٠١٢٣٤٥٦٧٨٩',
  latin: '0123456789',
};

function localDigits(s: string, digits: LocaleInfo['digits']): string {
  const set = DIGITS[digits];
  return s.replace(/\d/g, (d) => set[Number(d)] ?? d);
}

/**
 * An amount in a currency's base unit, formatted for a locale: digits, grouping, decimals and the
 * unit label (from the locale's i18n file). The rial is shown as toman; rounding is toward zero.
 */
export function formatMoney(amount: bigint, currency: Currency, locale: Locale, unit: string) {
  const info = CURRENCY_INFO[currency];
  const loc = LOCALE_INFO[locale];
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const whole = abs / info.displayDivisor;
  const group = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u0000');
  let body = localDigits(group, loc.digits).replaceAll('\u0000', loc.group);
  if (info.displayDecimals > 0) {
    const scale = 10n ** BigInt(info.displayDecimals);
    const frac = ((abs % info.displayDivisor) * scale) / info.displayDivisor;
    body +=
      loc.decimal + localDigits(frac.toString().padStart(info.displayDecimals, '0'), loc.digits);
  }
  const signed = `${negative ? '−' : ''}${body}`;
  return (loc.unitFirst ? `${unit} ${signed}` : `${signed} ${unit}`).trim();
}

const RATE_SCALE = 1_000_000n;

/** A rate string («25000.5») as rial per major unit × 10⁶. */
export function rateScaled(rate: string): bigint {
  if (!RATE_PATTERN.test(rate)) throw new Error('invalid rate');
  const [w = '0', f = ''] = rate.split('.');
  return BigInt(w) * RATE_SCALE + BigInt(f.padEnd(6, '0'));
}

/**
 * Converts an amount between two currencies' base units through the rial, in BigInt (rounded half
 * up). For display only: an order is always in the shop's own currency. Null without a rate.
 */
export function convertMoney(
  amount: bigint,
  from: Currency,
  to: Currency,
  rates: MarketsConfig['rates'],
): bigint | null {
  if (from === to) return amount;
  const rate = (c: Currency): bigint | null => {
    if (c === 'IRR') return RATE_SCALE;
    const r = rates[c];
    return r ? rateScaled(r.rialPerUnit) : null;
  };
  const rf = rate(from);
  const rt = rate(to);
  if (rf === null || rt === null || rt === 0n) return null;
  const num = amount * rf * 10n ** BigInt(CURRENCY_INFO[to].baseDecimals);
  const den = rt * 10n ** BigInt(CURRENCY_INFO[from].baseDecimals);
  const q = num / den;
  return (num % den) * 2n >= den ? q + 1n : q;
}

/** Currencies a storefront may show prices in: its own, and enabled markets' with a rate. */
export function displayCurrencies(own: Currency, config: MarketsConfig): Currency[] {
  const out: Currency[] = [own];
  for (const m of config.enabled) {
    const c = MARKET_INFO[m].currency;
    if (!out.includes(c) && convertMoney(1n, own, c, config.rates) !== null) out.push(c);
  }
  return out;
}

/**
 * A price typed in the displayed unit of a currency (toman, lira…), Persian, Arabic or Latin
 * digits, with up to the currency's display decimals («1.499,90», «1499.9», «۲۵۰٬۰۰۰»), as the
 * base unit (rial, kuruş…). Null when it is not a number. No float.
 */
export function parseDisplayAmount(input: string, currency: Currency): bigint | null {
  const info = CURRENCY_INFO[currency];
  const ascii = input
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\s_'\u00a0\u202f٬،]/g, '');
  let whole = ascii;
  let frac = '';
  if (info.displayDecimals > 0) {
    // The last «.» or «,» followed by 1–2 digits is the decimal mark; the others group thousands.
    const m = /^(.*?)[.,٫](\d{1,2})$/.exec(ascii);
    if (m) {
      whole = m[1] ?? '';
      frac = m[2] ?? '';
    }
  }
  whole = whole.replace(/[.,]/g, '');
  if (!/^\d{1,14}$/.test(whole)) return null;
  const scale = 10n ** BigInt(info.displayDecimals);
  const fracUnits = info.displayDecimals > 0 ? BigInt(frac.padEnd(info.displayDecimals, '0')) : 0n;
  return ((BigInt(whole) * scale + fracUnits) * info.displayDivisor) / scale;
}

/** A base-unit amount as a plain input value in the displayed unit («149990» kuruş → «1499.90»). */
export function displayAmountInput(amount: bigint, currency: Currency): string {
  const info = CURRENCY_INFO[currency];
  const whole = amount / info.displayDivisor;
  if (info.displayDecimals === 0) return whole.toString();
  const scale = 10n ** BigInt(info.displayDecimals);
  const frac = ((amount % info.displayDivisor) * scale) / info.displayDivisor;
  return `${whole.toString()}.${frac.toString().padStart(info.displayDecimals, '0')}`;
}
