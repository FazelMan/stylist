import type { PublicProduct } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import type { Locale } from '@stylist/contracts';
import { toFaDigits as faDigits } from '@stylist/ui';
import { digitsFor, tlFor } from '../../lib/market';
import { SizeChartView } from '../SizeChartView';

function label(key: MessageKey, fallback: string): string {
  try {
    return t(key);
  } catch {
    return fallback;
  }
}

/** Display text of one attribute value (enum, list of enums, material list or free tags). */
export function attributeText(key: string, value: unknown): string {
  const one = (v: string) => label(`attributes.values.${key}.${v}` as MessageKey, v);
  if (typeof value === 'string') return one(value);
  if (Array.isArray(value)) {
    return value
      .map((v: unknown) => {
        if (typeof v === 'string') return one(v);
        if (v && typeof v === 'object' && 'name' in v) {
          const m = v as { name: string; pct: number | null };
          return m.pct ? `${m.name} ${faDigits(m.pct)}٪` : m.name;
        }
        return '';
      })
      .filter(Boolean)
      .join('، ');
  }
  return '';
}

/** Size table with real garment measurements (task 1) and the verified-size badge (docs/02 §4). */
export function SizeTable({ product, locale = 'fa' }: { product: PublicProduct; locale?: Locale }) {
  const tl = tlFor(locale);
  const toFaDigits = digitsFor(locale);
  const keys = product.measurementKeys.filter((k) => product.measurements.some((m) => m.key === k));
  const value = (size: string, key: string) =>
    product.measurements.find((m) => m.size === size && m.key === key)?.valueCm;
  return (
    <section className="flex flex-col gap-2" aria-labelledby="size-table-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="size-table-title" className="font-bold">
          {tl('storefront.sizeTable')}
        </h2>
        {product.sizeVerified ? (
          <span
            className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-medium text-green-800"
            title={tl('storefront.sizeVerifiedHint')}
            data-testid="size-verified"
          >
            ✓ {tl('storefront.sizeVerified')}
          </span>
        ) : null}
      </div>
      {keys.length === 0 ? (
        product.sizeChart ? null : (
          <p className="text-sm text-gray-600">{tl('storefront.noSizeTable')}</p>
        )
      ) : (
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full min-w-max text-sm" data-testid="size-table">
            <thead className="bg-gray-50">
              <tr>
                <th scope="col" className="p-2 text-start font-medium">
                  {tl('storefront.size')}
                </th>
                {keys.map((k) => (
                  <th key={k} scope="col" className="p-2 text-start font-medium">
                    {label(`measurements.keys.${k}.label` as MessageKey, k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {product.sizes.map((s) => (
                <tr key={s} className="border-t border-gray-100">
                  <th scope="row" className="p-2 text-start font-medium">
                    {toFaDigits(s)}
                  </th>
                  {keys.map((k) => {
                    const v = value(s, k);
                    return (
                      <td key={k} className="p-2">
                        {v === undefined ? '—' : toFaDigits(v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {product.sizeChart ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-sm font-bold">{tl('storefront.brandChart')}</h3>
          <p className="text-xs text-gray-600">{tl('storefront.brandChartHint')}</p>
          <SizeChartView chart={product.sizeChart} tl={tl} digits={toFaDigits} />
        </div>
      ) : null}
    </section>
  );
}

/** Model height and size, verified attributes, description. */
export function ProductFacts({
  product,
  locale = 'fa',
}: {
  product: PublicProduct;
  locale?: Locale;
}) {
  const tl = tlFor(locale);
  const toFaDigits = digitsFor(locale);
  const model = [
    product.modelHeightCm
      ? tl('storefront.modelHeight', { height: toFaDigits(product.modelHeightCm) })
      : null,
    product.modelWearsSize
      ? tl('storefront.modelSize', { size: toFaDigits(product.modelWearsSize) })
      : null,
  ].filter(Boolean);
  const attributes = product.attributes
    .map((a) => ({
      key: a.key,
      label: label(`attributes.keys.${a.key}` as MessageKey, a.key),
      text: attributeText(a.key, a.value),
    }))
    .filter((a) => a.text);
  return (
    <>
      {model.length > 0 ? (
        <p className="text-sm text-gray-700" data-testid="model-info">
          {model.join('، ')}
        </p>
      ) : null}
      {attributes.length > 0 ? (
        <section className="flex flex-col gap-2" aria-labelledby="attributes-title">
          <h2 id="attributes-title" className="font-bold">
            {tl('storefront.attributes')}
          </h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            {attributes.map((a) => (
              <div key={a.key} className="flex flex-col">
                <dt className="text-gray-600">{a.label}</dt>
                <dd>{a.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
      {product.description ? (
        <section className="flex flex-col gap-2" aria-labelledby="description-title">
          <h2 id="description-title" className="font-bold">
            {tl('storefront.description')}
          </h2>
          <p className="text-sm leading-7 whitespace-pre-line text-gray-800">
            {product.description}
          </p>
        </section>
      ) : null}
    </>
  );
}
