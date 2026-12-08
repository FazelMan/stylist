// M3.7 (ADR 0035): pure helpers of the storefront's market (server and client components alike).
import {
  type Currency,
  LOCALE_INFO,
  type Locale,
  MARKET_INFO,
  type Market,
  type PublicShop,
  formatMoney,
} from '@stylist/contracts';
import { type MessageKey, translate } from '@stylist/i18n';
import { toFaDigits } from '@stylist/ui';

export type Tl = (key: MessageKey, params?: Record<string, string | number>) => string;

/** The translator of a storefront language (Persian fallback for anything not translated). */
export function tlFor(locale: Locale = 'fa'): Tl {
  return (key, params) => translate(locale, key, params);
}

/** An amount of a currency's base unit, formatted in the storefront's language. */
export function moneyText(amount: bigint, currency: Currency, locale: Locale): string {
  return formatMoney(amount, currency, locale, translate(locale, `market.currency.${currency}`));
}

/** An amount of a shop's own currency in the shop's language (seller panel, social posts). */
export function shopMoney(amount: bigint, market: Market = 'IR'): string {
  const info = MARKET_INFO[market];
  return moneyText(amount, info.currency, info.locale);
}

/** Digits of the storefront language (Persian, Arabic-Indic or Latin). */
export function digitsFor(locale: Locale = 'fa'): (v: string | number | bigint) => string {
  const kind = LOCALE_INFO[locale].digits;
  if (kind === 'persian') return toFaDigits;
  if (kind === 'latin') return (v) => String(v);
  return (v) => String(v).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)] ?? d);
}

/** The storefront market a page passes to `MarketProvider`. */
export interface MarketValue {
  market: Market;
  locale: Locale;
  currency: Currency;
  display: PublicShop['display'];
}

export function marketOf(
  shop: Pick<PublicShop, 'market' | 'locale' | 'currency' | 'display'>,
): MarketValue {
  return {
    market: shop.market,
    locale: shop.locale,
    currency: shop.currency,
    display: shop.display,
  };
}
