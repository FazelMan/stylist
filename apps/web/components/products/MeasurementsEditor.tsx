'use client';
import {
  type CategoryView,
  type MeasurementKey,
  DEFAULT_MEASUREMENT_RANGES,
  type ProductView,
  catalogEndpoints,
  isInRange,
  measurementWarnings,
  sortSizes,
  toAsciiDigits,
} from '@stylist/contracts';
import { t, type MessageKey } from '@stylist/i18n';
import { Button, toFaDigits, useToast } from '@stylist/ui';
import { useMemo, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

const cellKey = (size: string, key: string) => `${size}\u0000${key}`;
const keyLabel = (key: string) => t(`measurements.keys.${key}.label` as MessageKey);

/** Parses a typed measurement (Persian digits, «٫» or «/» as decimal point); null when empty. */
function parseCm(text: string): number | null | 'invalid' {
  const s = toAsciiDigits(text.trim()).replace(/[٫/,]/g, '.');
  if (!s) return null;
  if (!/^\d{1,3}(\.\d)?$/.test(s)) return 'invalid';
  return Number(s);
}

/** Size × measurementKeys table with a guide image per key (task 3, Decision Q64/Q65). */
export function MeasurementsEditor({
  product,
  category,
  shopId,
  readOnly,
  onSaved,
}: {
  product: ProductView;
  category: CategoryView;
  shopId: string;
  readOnly: boolean;
  onSaved: (p: ProductView) => void;
}) {
  const toast = useToast();
  const sizes = useMemo(
    () => sortSizes([...new Set(product.variants.map((v) => v.size))]),
    [product.variants],
  );
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      product.measurements.map((m) => [cellKey(m.size, m.key), toFaDigits(m.valueCm)]),
    ),
  );
  const [measured, setMeasured] = useState(
    product.measurements.length > 0 &&
      product.measurements.every((m) => m.source === 'MERCHANT_MEASURED'),
  );
  const [busy, setBusy] = useState(false);
  const keys = category.measurementKeys;

  const parsed = keys.flatMap((key) =>
    sizes.map((size) => ({ size, key, value: parseCm(values[cellKey(size, key)] ?? '') })),
  );
  const cellError = (size: string, key: string): string | undefined => {
    const v = parseCm(values[cellKey(size, key)] ?? '');
    if (v === 'invalid') return t('measurements.invalid');
    if (v !== null && !isInRange(DEFAULT_MEASUREMENT_RANGES, key, v)) {
      const r = DEFAULT_MEASUREMENT_RANGES[key];
      return t('measurements.rangeError', {
        min: toFaDigits(r?.min ?? 0),
        max: toFaDigits(r?.max ?? 0),
      });
    }
    return undefined;
  };
  const cells = parsed.flatMap((c) =>
    typeof c.value === 'number' ? [{ size: c.size, key: c.key, valueCm: c.value }] : [],
  );
  const warnings = measurementWarnings(cells);
  const hasErrors = parsed.some((c) => cellError(c.size, c.key) !== undefined);

  async function save() {
    setBusy(true);
    try {
      const saved = await authedCall(
        catalogEndpoints.putMeasurements,
        { measured, values: cells as { size: string; key: MeasurementKey; valueCm: number }[] },
        { params: { shopId, productId: product.id } },
      );
      onSaved(saved);
      toast.show(t('measurements.saved'), 'success');
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (keys.length === 0) return <p className="text-sm text-gray-500">{t('measurements.noKeys')}</p>;
  if (sizes.length === 0) {
    return <p className="text-sm text-gray-500">{t('measurements.noVariants')}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-gray-600">{t('measurements.intro')}</p>
      {product.hiddenMeasurementKeys.length > 0 ? (
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
          {t('measurements.hiddenWarning', {
            keys: product.hiddenMeasurementKeys.map(keyLabel).join('، '),
          })}
        </p>
      ) : null}
      {keys.map((key) => (
        <section
          key={key}
          className="flex flex-col gap-3 rounded-xl bg-white p-3 shadow-sm"
          data-testid="measurement-key"
        >
          <div className="flex items-start gap-3">
            {/* Self-hosted guide image (Decision Q65). */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/measure/${key}.svg`}
              alt={t('measurements.guideAlt', { key: keyLabel(key) })}
              className="size-20 shrink-0 rounded-lg border border-gray-200"
            />
            <div className="min-w-0">
              <h3 className="font-medium">{keyLabel(key)}</h3>
              <p className="text-sm text-gray-500">
                {t(`measurements.keys.${key}.hint` as MessageKey)}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {sizes.map((size) => {
              const error = cellError(size, key);
              return (
                <label key={size} className="flex min-w-0 flex-col gap-1 text-sm">
                  <span className="text-gray-600" dir="ltr">
                    {toFaDigits(size)}
                  </span>
                  <input
                    inputMode="decimal"
                    aria-label={`${keyLabel(key)} ${size}`}
                    aria-invalid={error ? true : undefined}
                    title={error}
                    value={values[cellKey(size, key)] ?? ''}
                    disabled={readOnly}
                    onChange={(e) => {
                      setValues({ ...values, [cellKey(size, key)]: e.target.value });
                    }}
                    className="h-10 w-full min-w-0 rounded-lg border border-gray-300 px-2 text-base outline-none focus:ring-2 focus:ring-brand-500 aria-invalid:border-red-500"
                  />
                  {error ? (
                    <span role="alert" className="text-xs text-red-600">
                      {error}
                    </span>
                  ) : null}
                </label>
              );
            })}
          </div>
        </section>
      ))}
      {warnings.length > 0 ? (
        <ul
          role="status"
          className="flex flex-col gap-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-800"
        >
          {warnings.map((w) => (
            <li key={`${w.key}/${w.largerSize}`}>
              {t('measurements.orderWarning', {
                key: keyLabel(w.key),
                larger: toFaDigits(w.largerSize),
                smaller: toFaDigits(w.smallerSize),
              })}
            </li>
          ))}
        </ul>
      ) : null}
      {readOnly ? null : (
        <>
          <label className="flex items-start gap-2 rounded-lg bg-white p-3 text-sm shadow-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-5 accent-brand-600"
              checked={measured}
              onChange={(e) => {
                setMeasured(e.target.checked);
              }}
            />
            <span>
              <span className="font-medium">{t('measurements.measured')}</span>
              <span className="block text-gray-500">{t('measurements.measuredHint')}</span>
            </span>
          </label>
          <Button loading={busy} disabled={hasErrors} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </>
      )}
    </div>
  );
}
