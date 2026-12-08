'use client';
import {
  type Currency,
  LOCALE_INFO,
  convertMoney,
} from '@stylist/contracts';
import { type MessageKey, translate } from '@stylist/i18n';
import { formatJalali } from '@stylist/ui';
import { type MarketValue, moneyText } from '../../lib/market';

export type { MarketValue };
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
} from 'react';

/**
 * M3.7 (ADR 0035): the storefront's market — its language, its currency, and the currencies a
 * visitor may also see prices in (always «≈», with the rate's date; an order is in the shop's own
 * currency). Without a provider everything is Persian and toman, as before.
 */

const IRAN: MarketValue = {
  market: 'IR',
  locale: 'fa',
  currency: 'IRR',
  display: { currencies: ['IRR'], rates: {} },
};
const MarketCtx = createContext<MarketValue>(IRAN);

export function MarketProvider({ value, children }: { value: MarketValue; children: ReactNode }) {
  return <MarketCtx.Provider value={value}>{children}</MarketCtx.Provider>;
}

export function useMarket(): MarketValue {
  return useContext(MarketCtx);
}

/** The storefront's translator (Persian fallback for anything not translated yet). */
export function useTl(): (key: MessageKey, params?: Record<string, string | number>) => string {
  const { locale } = useMarket();
  return useCallback((key, params) => translate(locale, key, params), [locale]);
}

// ---------- the visitor's display currency (this browser only) ----------

const KEY = 'stylist.displayCurrency';
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function readChoice(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function chooseDisplayCurrency(c: Currency): void {
  try {
    window.localStorage.setItem(KEY, c);
  } catch {
    // private mode: the choice lasts this page only
  }
  for (const fn of listeners) fn();
}

/** The chosen display currency, if the storefront offers it; else the shop's own. */
export function useDisplayCurrency(): Currency {
  const { currency, display } = useMarket();
  const chosen = useSyncExternalStore(subscribe, readChoice, () => null);
  return display.currencies.find((c) => c === chosen) ?? currency;
}

/** The shop's price, and «≈» the same in the visitor's chosen currency when it differs. */
export function Price({ amount, className }: { amount: bigint; className?: string }) {
  const { locale, currency, display } = useMarket();
  const shown = useDisplayCurrency();
  const own = moneyText(amount, currency, locale);
  const converted =
    shown === currency ? null : convertMoney(amount, currency, shown, display.rates);
  return (
    <span className={className}>
      <span>{own}</span>
      {converted === null ? null : (
        <span className="ms-2 text-sm font-normal text-gray-600" data-testid="price-approx">
          {translate(locale, 'market.approx', { price: moneyText(converted, shown, locale) })}
        </span>
      )}
    </span>
  );
}

/** The display currency picker; shown only when the storefront offers more than its own. */
export function CurrencySwitch() {
  const { locale, currency, display } = useMarket();
  const shown = useDisplayCurrency();
  const rateDate = useMemo(() => {
    const r = shown === 'IRR' ? display.rates[currency] : display.rates[shown];
    if (!r) return '';
    const at = new Date(r.at);
    return locale === 'fa' || locale === 'fa-AF'
      ? formatJalali(at)
      : new Intl.DateTimeFormat(LOCALE_INFO[locale].tag, { dateStyle: 'medium' }).format(at);
  }, [shown, currency, display.rates, locale]);
  if (display.currencies.length < 2) return null;
  const label = (c: Currency) => translate(locale, `market.currency.${c}`);
  return (
    <div className="flex flex-col gap-1 px-4 text-sm" dir={LOCALE_INFO[locale].dir}>
      <label className="flex items-center gap-2">
        <span>{translate(locale, 'market.displayIn')}</span>
        <select
          className="h-11 rounded-md border border-gray-300 bg-white px-2"
          value={shown}
          onChange={(e) => {
            chooseDisplayCurrency(e.target.value as Currency);
          }}
          data-testid="display-currency"
        >
          {display.currencies.map((c) => (
            <option key={c} value={c}>
              {label(c)}
            </option>
          ))}
        </select>
      </label>
      {shown === currency ? null : (
        <p className="text-gray-600" data-testid="approx-note">
          {translate(locale, 'market.approxNote', {
            currency: label(shown),
            date: rateDate,
            own: label(currency),
          })}
        </p>
      )}
    </div>
  );
}
