'use client';
import {
  type PublicShop,
  STOREFRONT_SORTS,
  type StorefrontSort,
  CURRENCY_INFO,
  type Currency,
  toAsciiDigits,
} from '@stylist/contracts';
import { Button, Modal, Select } from '@stylist/ui';
import { digitsFor } from '../../lib/market';
import { useMarket, useTl } from './MarketContext';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { type FilterState, filterQuery } from './filter-query';

export type { FilterState };

/**
 * M3.7: the price range is typed in whole displayed units of the shop's currency (toman for Iran,
 * lira, dinar…) and sent in the currency's base unit (rial, kuruş…).
 */
function toBase(text: string, currency: Currency): string | undefined {
  const s = toAsciiDigits(text).replace(/[\s,.،٬_']/g, '');
  if (!/^\d{1,14}$/.test(s)) return undefined;
  return (BigInt(s) * CURRENCY_INFO[currency].displayDivisor).toString();
}

/**
 * Category chips, sort and a filter sheet (color, available size, price range). The state lives in
 * the URL, so a filtered list can be shared and the server renders it.
 */
export function Filters({ shop, state }: { shop: PublicShop; state: FilterState }) {
  const router = useRouter();
  const pathname = usePathname();
  const tl = useTl();
  const { locale, currency } = useMarket();
  const digits = digitsFor(locale);
  const toDisplay = (base: string | undefined) =>
    base ? digits((BigInt(base) / CURRENCY_INFO[currency].displayDivisor).toString()) : '';
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(state);
  const [minText, setMinText] = useState(toDisplay(state.min));
  const [maxText, setMaxText] = useState(toDisplay(state.max));

  const go = (next: FilterState) => {
    router.push(`${pathname}${filterQuery(next)}`, { scroll: false });
  };
  const active = [state.color, state.size, state.min, state.max].filter(Boolean).length;

  return (
    <div className="flex flex-col gap-3 px-4">
      {shop.categories.length > 1 ? (
        <nav aria-label={tl('storefront.categories')} className="-mx-4 overflow-x-auto px-4">
          <ul className="flex gap-2 whitespace-nowrap">
            {[{ id: undefined, nameFa: tl('storefront.allProducts') }, ...shop.categories].map(
              (c) => {
                const selected = state.category === c.id;
                return (
                  <li key={c.id ?? 'all'}>
                    <Link
                      href={`${pathname}${filterQuery({ ...state, category: c.id })}`}
                      aria-current={selected ? 'page' : undefined}
                      scroll={false}
                      className={
                        selected
                          ? 'inline-block rounded-full bg-gray-900 px-3 py-1.5 text-sm text-white'
                          : 'inline-block rounded-full border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-800'
                      }
                    >
                      {c.nameFa}
                    </Link>
                  </li>
                );
              },
            )}
          </ul>
        </nav>
      ) : null}
      <div className="flex items-end gap-2">
        <Button
          variant="secondary"
          className="shrink-0"
          onClick={() => {
            setDraft(state);
            setMinText(toDisplay(state.min));
            setMaxText(toDisplay(state.max));
            setOpen(true);
          }}
        >
          {tl('storefront.filter')}
          {active > 0 ? ` (${digits(active)})` : ''}
        </Button>
        <div className="min-w-0 flex-1">
          <Select
            label={tl('storefront.sort')}
            value={state.sort}
            onChange={(e) => {
              go({ ...state, sort: e.target.value as StorefrontSort });
            }}
            options={STOREFRONT_SORTS.map((s) => ({
              value: s,
              label: tl(`storefront.sorts.${s}`),
            }))}
          />
        </div>
      </div>
      <Modal
        open={open}
        title={tl('storefront.filterTitle')}
        closeLabel={tl('storefront.close')}
        onClose={() => {
          setOpen(false);
        }}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setOpen(false);
            go({ ...draft, min: toBase(minText, currency), max: toBase(maxText, currency) });
          }}
        >
          <Select
            label={tl('storefront.color')}
            value={draft.color ?? ''}
            onChange={(e) => {
              setDraft({ ...draft, color: e.target.value || undefined });
            }}
            options={[
              { value: '', label: tl('storefront.anyColor') },
              ...shop.colors.map((c) => ({ value: c, label: c })),
            ]}
          />
          <Select
            label={tl('storefront.size')}
            value={draft.size ?? ''}
            onChange={(e) => {
              setDraft({ ...draft, size: e.target.value || undefined });
            }}
            options={[
              { value: '', label: tl('storefront.anySize') },
              ...shop.sizes.map((s) => ({ value: s, label: digits(s) })),
            ]}
          />
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium text-gray-800">
              {tl('storefront.priceRange')}
            </legend>
            <div className="flex gap-2">
              <input
                inputMode="numeric"
                aria-label={`${tl('storefront.priceRange')} ${tl('storefront.minPrice')}`}
                placeholder={tl('storefront.minPrice')}
                value={minText}
                onChange={(e) => {
                  setMinText(e.target.value);
                }}
                className="h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3 text-base"
              />
              <input
                inputMode="numeric"
                aria-label={`${tl('storefront.priceRange')} ${tl('storefront.maxPrice')}`}
                placeholder={tl('storefront.maxPrice')}
                value={maxText}
                onChange={(e) => {
                  setMaxText(e.target.value);
                }}
                className="h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3 text-base"
              />
            </div>
          </fieldset>
          <div className="flex gap-2">
            <Button type="submit" className="flex-1">
              {tl('storefront.apply')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setOpen(false);
                go({ sort: state.sort, category: state.category });
              }}
            >
              {tl('storefront.clear')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
