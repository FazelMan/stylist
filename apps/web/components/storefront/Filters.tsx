'use client';
import {
  type PublicShop,
  STOREFRONT_SORTS,
  type StorefrontSort,
  parseToman,
  rialToToman,
  tomanToRial,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Modal, Select, toFaDigits } from '@stylist/ui';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { type FilterState, filterQuery } from './filter-query';

export type { FilterState };

const toToman = (rial: string | undefined) =>
  rial ? toFaDigits(rialToToman(rial).toString()) : '';
function toRial(toman: string): string | undefined {
  const v = parseToman(toman);
  return v === null ? undefined : tomanToRial(v).toString();
}

/**
 * Category chips, sort and a filter sheet (color, available size, price range). The state lives in
 * the URL, so a filtered list can be shared and the server renders it.
 */
export function Filters({ shop, state }: { shop: PublicShop; state: FilterState }) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(state);
  const [minText, setMinText] = useState(toToman(state.min));
  const [maxText, setMaxText] = useState(toToman(state.max));

  const go = (next: FilterState) => {
    router.push(`${pathname}${filterQuery(next)}`, { scroll: false });
  };
  const active = [state.color, state.size, state.min, state.max].filter(Boolean).length;

  return (
    <div className="flex flex-col gap-3 px-4">
      {shop.categories.length > 1 ? (
        <nav aria-label={t('storefront.categories')} className="-mx-4 overflow-x-auto px-4">
          <ul className="flex gap-2 whitespace-nowrap">
            {[{ id: undefined, nameFa: t('storefront.allProducts') }, ...shop.categories].map(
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
            setMinText(toToman(state.min));
            setMaxText(toToman(state.max));
            setOpen(true);
          }}
        >
          {t('storefront.filter')}
          {active > 0 ? ` (${toFaDigits(active)})` : ''}
        </Button>
        <div className="min-w-0 flex-1">
          <Select
            label={t('storefront.sort')}
            value={state.sort}
            onChange={(e) => {
              go({ ...state, sort: e.target.value as StorefrontSort });
            }}
            options={STOREFRONT_SORTS.map((s) => ({ value: s, label: t(`storefront.sorts.${s}`) }))}
          />
        </div>
      </div>
      <Modal
        open={open}
        title={t('storefront.filterTitle')}
        closeLabel={t('storefront.close')}
        onClose={() => {
          setOpen(false);
        }}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setOpen(false);
            go({ ...draft, min: toRial(minText), max: toRial(maxText) });
          }}
        >
          <Select
            label={t('storefront.color')}
            value={draft.color ?? ''}
            onChange={(e) => {
              setDraft({ ...draft, color: e.target.value || undefined });
            }}
            options={[
              { value: '', label: t('storefront.anyColor') },
              ...shop.colors.map((c) => ({ value: c, label: c })),
            ]}
          />
          <Select
            label={t('storefront.size')}
            value={draft.size ?? ''}
            onChange={(e) => {
              setDraft({ ...draft, size: e.target.value || undefined });
            }}
            options={[
              { value: '', label: t('storefront.anySize') },
              ...shop.sizes.map((s) => ({ value: s, label: toFaDigits(s) })),
            ]}
          />
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-medium text-gray-800">
              {t('storefront.priceRange')}
            </legend>
            <div className="flex gap-2">
              <input
                inputMode="numeric"
                aria-label={`${t('storefront.priceRange')} ${t('storefront.minPrice')}`}
                placeholder={t('storefront.minPrice')}
                value={minText}
                onChange={(e) => {
                  setMinText(e.target.value);
                }}
                className="h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3 text-base"
              />
              <input
                inputMode="numeric"
                aria-label={`${t('storefront.priceRange')} ${t('storefront.maxPrice')}`}
                placeholder={t('storefront.maxPrice')}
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
              {t('storefront.apply')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setOpen(false);
                go({ sort: state.sort, category: state.category });
              }}
            >
              {t('storefront.clear')}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
