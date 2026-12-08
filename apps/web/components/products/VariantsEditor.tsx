'use client';
import {
  type ProductView,
  catalogEndpoints,
  normalizeSize,
  type Currency,
  MARKET_INFO,
  displayAmountInput,
  parseDisplayAmount,
  rialToToman,
  sizeSchema,
  sortSizes,
  toAsciiDigits,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, toFaDigits, useToast } from '@stylist/ui';
import { useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';
import { useShop } from '../../lib/dashboard-context';

interface Row {
  colorName: string;
  colorHex: string | null;
  size: string;
  price: string;
  stock: string;
  isAvailable: boolean;
  sku: string | null;
}

const QUICK_SIZES = [
  ['XS', 'S', 'M', 'L', 'XL', '2XL'],
  ['36', '38', '40', '42', '44', '46'],
  ['FREE'],
];

const sameColor = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function rowsOf(product: ProductView, currency: Currency): Row[] {
  return product.variants.map((v) => ({
    colorName: v.colorName,
    colorHex: v.colorHex,
    size: v.size,
    // M3.7: prices are typed in the displayed unit of the shop's currency (toman for Iran).
    price:
      currency === 'IRR'
        ? toFaDigits(rialToToman(v.priceRial).toString())
        : displayAmountInput(BigInt(v.priceRial), currency),
    stock: v.stock === null ? '' : toFaDigits(v.stock),
    isAvailable: v.isAvailable,
    sku: v.sku,
  }));
}

const inputClass =
  'h-10 w-full min-w-0 rounded-lg border border-gray-300 px-2 text-base outline-none focus:ring-2 focus:ring-brand-500';

/** Color × size matrix with bulk creation (task 2); prices in toman, sent as rial. */
export function VariantsEditor({
  product,
  shopId,
  readOnly,
  onSaved,
}: {
  product: ProductView;
  shopId: string;
  readOnly: boolean;
  onSaved: (p: ProductView) => void;
}) {
  const toast = useToast();
  const { currency } = MARKET_INFO[useShop().market];
  const priceLabel =
    currency === 'IRR'
      ? t('variants.price')
      : t('variants.priceIn', { currency: t(`market.currency.${currency}`) });
  const [rows, setRows] = useState<Row[]>(() => rowsOf(product, currency));
  const [colors, setColors] = useState<string[]>(() => [
    ...new Set(product.variants.map((v) => v.colorName)),
  ]);
  const [sizes, setSizes] = useState<string[]>(() =>
    sortSizes([...new Set(product.variants.map((v) => v.size))]),
  );
  const [colorDraft, setColorDraft] = useState('');
  const [sizeDraft, setSizeDraft] = useState('');
  const [defaultPrice, setDefaultPrice] = useState('');
  const [busy, setBusy] = useState(false);

  function addColor() {
    const c = colorDraft.trim().slice(0, 30);
    if (c) setColors((prev) => (prev.some((x) => sameColor(x, c)) ? prev : [...prev, c]));
    setColorDraft('');
  }
  function addSize(raw: string) {
    const parsed = sizeSchema.safeParse(raw);
    if (parsed.success) {
      const size = parsed.data;
      setSizes((prev) => (prev.includes(size) ? prev : sortSizes([...prev, size])));
    }
    setSizeDraft('');
  }
  function build() {
    const next = [...rows];
    for (const c of colors) {
      for (const s of sizes) {
        if (!next.some((r) => sameColor(r.colorName, c) && r.size === s)) {
          next.push({
            colorName: c,
            colorHex: null,
            size: s,
            price: defaultPrice,
            stock: '',
            isAvailable: true,
            sku: null,
          });
        }
      }
    }
    setRows(next);
  }
  const update = (i: number, patch: Partial<Row>) => {
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  };

  async function save() {
    const variants = [];
    for (const r of rows) {
      const base = parseDisplayAmount(r.price, currency);
      // At least 100 toman in Iran (1,000 rial); 1,000 base units elsewhere.
      if (base === null || base < 1000n) {
        toast.show(
          currency === 'IRR'
            ? t('variants.priceRequired')
            : t('variants.priceRequiredIn', { currency: t(`market.currency.${currency}`) }),
          'error',
        );
        return;
      }
      const stock = r.stock.trim() ? Number(toAsciiDigits(r.stock.trim())) : null;
      variants.push({
        colorName: r.colorName,
        colorHex: r.colorHex,
        size: r.size,
        priceRial: base.toString(),
        stock: stock !== null && Number.isInteger(stock) && stock >= 0 ? stock : null,
        isAvailable: r.isAvailable,
        sku: r.sku,
      });
    }
    setBusy(true);
    try {
      const saved = await authedCall(
        catalogEndpoints.putVariants,
        { variants },
        { params: { shopId, productId: product.id } },
      );
      setRows(rowsOf(saved, currency));
      onSaved(saved);
      toast.show(t('variants.saved'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  const groups = [...new Set(rows.map((r) => r.colorName))];

  return (
    <div className="flex flex-col gap-4">
      {readOnly ? null : (
        <section className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm">
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Input
                label={t('variants.colors')}
                placeholder={t('variants.colorPlaceholder')}
                value={colorDraft}
                onChange={(e) => {
                  setColorDraft(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addColor();
                  }
                }}
              />
            </div>
            <Button variant="secondary" onClick={addColor}>
              {t('variants.addColor')}
            </Button>
          </div>
          <ul className="flex flex-wrap gap-2" aria-label={t('variants.colors')}>
            {colors.map((c) => (
              <li
                key={c}
                className="flex items-center gap-1 rounded-full bg-gray-100 px-3 py-1 text-sm"
              >
                {c}
                <button
                  type="button"
                  className="text-gray-500"
                  aria-label={t('variants.removeColor', { color: c })}
                  onClick={() => {
                    setColors(colors.filter((x) => x !== c));
                  }}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          <div className="flex items-end gap-2">
            <div className="min-w-0 flex-1">
              <Input
                label={t('variants.sizes')}
                placeholder={t('variants.sizePlaceholder')}
                value={sizeDraft}
                dir="ltr"
                onChange={(e) => {
                  setSizeDraft(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addSize(sizeDraft);
                  }
                }}
              />
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                addSize(sizeDraft);
              }}
            >
              {t('variants.addSize')}
            </Button>
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-sm text-gray-500">{t('variants.quickSizes')}</p>
            {QUICK_SIZES.map((group) => (
              <div key={group.join()} className="flex flex-wrap gap-1">
                {group.map((s) => {
                  const on = sizes.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        setSizes((prev) =>
                          prev.includes(s) ? prev.filter((x) => x !== s) : sortSizes([...prev, s]),
                        );
                      }}
                      className="h-9 min-w-11 rounded-lg border border-gray-300 px-2 text-sm aria-pressed:border-brand-600 aria-pressed:bg-brand-50 aria-pressed:text-brand-700"
                    >
                      {toFaDigits(s)}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <Input
            label={currency === 'IRR' ? t('variants.defaultPrice') : priceLabel}
            inputMode="numeric"
            value={defaultPrice}
            onChange={(e) => {
              setDefaultPrice(e.target.value);
            }}
          />
          <p className="text-sm text-gray-500">{t('variants.buildHint')}</p>
          <Button
            variant="secondary"
            disabled={colors.length === 0 || sizes.length === 0}
            onClick={build}
          >
            {t('variants.build')}
          </Button>
        </section>
      )}

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500">
          {t('variants.empty')}
        </p>
      ) : (
        <p className="text-sm text-gray-600" data-testid="variant-count">
          {t('variants.count', { count: toFaDigits(rows.length) })}
        </p>
      )}

      {groups.map((color) => (
        <section
          key={color}
          className="flex flex-col gap-2 rounded-xl bg-white p-3 shadow-sm"
          data-testid="variant-group"
        >
          <h3 className="font-medium">{color}</h3>
          <div className="grid grid-cols-[3rem_1fr_4.5rem_auto_auto] items-center gap-2 text-xs text-gray-500">
            <span>{t('variants.size')}</span>
            <span>{priceLabel}</span>
            <span>{t('variants.stock')}</span>
            <span>{t('variants.available')}</span>
            <span className="sr-only">{t('variants.remove')}</span>
          </div>
          {rows.map((r, i) =>
            r.colorName !== color ? null : (
              <div
                key={`${r.colorName}/${r.size}`}
                className="grid grid-cols-[3rem_1fr_4.5rem_auto_auto] items-center gap-2"
                data-testid="variant-row"
              >
                <span className="font-medium" dir="ltr">
                  {toFaDigits(normalizeSize(r.size))}
                </span>
                <input
                  className={inputClass}
                  inputMode="numeric"
                  aria-label={`${priceLabel} ${color} ${r.size}`}
                  value={r.price}
                  disabled={readOnly}
                  onChange={(e) => {
                    update(i, { price: e.target.value });
                  }}
                />
                <input
                  className={inputClass}
                  inputMode="numeric"
                  placeholder="—"
                  title={t('variants.stockHint')}
                  aria-label={`${t('variants.stock')} ${color} ${r.size}`}
                  value={r.stock}
                  disabled={readOnly}
                  onChange={(e) => {
                    update(i, { stock: e.target.value });
                  }}
                />
                <input
                  type="checkbox"
                  className="size-5 accent-brand-600"
                  aria-label={`${t('variants.available')} ${color} ${r.size}`}
                  checked={r.isAvailable}
                  disabled={readOnly}
                  onChange={(e) => {
                    update(i, { isAvailable: e.target.checked });
                  }}
                />
                <button
                  type="button"
                  className="size-8 rounded-lg text-gray-500 hover:bg-gray-100 disabled:opacity-40"
                  aria-label={`${t('variants.remove')} ${color} ${r.size}`}
                  disabled={readOnly}
                  onClick={() => {
                    setRows(rows.filter((_, j) => j !== i));
                  }}
                >
                  ×
                </button>
              </div>
            ),
          )}
        </section>
      ))}

      {readOnly ? null : (
        <Button loading={busy} onClick={() => void save()}>
          {t('common.save')}
        </Button>
      )}
    </div>
  );
}
