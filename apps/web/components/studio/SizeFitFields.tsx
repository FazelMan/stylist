'use client';
import {
  type GarmentKind,
  MODEL_BODY_SIZES,
  type ModelBodySize,
  type PersonaView,
  type ProductView,
  modelBodySize,
  modelFit,
  sortSizes,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Select, toFaDigits } from '@stylist/ui';

const label = (key: string) => t(key as never);

/** The model a DRESS job shows the product on: the chosen persona or the automatic one. */
export interface FitModel {
  gender: 'FEMALE' | 'MALE';
  heightCm: number | null;
  bodyShape: NonNullable<PersonaView['description']>['bodyShape'] | null;
}

/** The automatic model of a product (mirror of the API's autoGender and autoPersona, ADR 0063). */
export function autoFitModel(product: ProductView | null): FitModel {
  const gender =
    product?.gender === 'MALE' ||
    (product?.gender !== 'FEMALE' &&
      (product?.title.includes('مردانه') ?? false) &&
      !(product?.title.includes('زنانه') ?? false))
      ? 'MALE'
      : 'FEMALE';
  const h = product?.modelHeightCm ?? null;
  return {
    gender,
    heightCm: h !== null && h >= 150 && h <= 200 ? h : gender === 'MALE' ? 180 : 168,
    bodyShape: null,
  };
}

export function personaFitModel(p: PersonaView): FitModel {
  return {
    gender: p.gender,
    heightCm: p.heightCm ?? p.description?.heightCm ?? null,
    bodyShape: p.description?.bodyShape ?? null,
  };
}

/**
 * ADR 0079 «پوشاندن بر اساس سایز تن مدل»: which product size the model wears and the model's own
 * body size, with the same estimate the API sends to the worker (always marked as an estimate).
 */
export function SizeFitFields({
  product,
  garmentKind,
  model,
  size,
  modelSize,
  onChange,
}: {
  product: ProductView;
  garmentKind: GarmentKind | null;
  model: FitModel;
  size: string;
  modelSize: ModelBodySize | '';
  onChange: (v: { size: string; modelSize: ModelBodySize | '' }) => void;
}) {
  const sizes = sortSizes([...new Set(product.variants.map((v) => v.size))]);
  if (sizes.length === 0) return null;
  const fit = modelFit({
    product: { ...product, sizes },
    garmentKind,
    size: size || null,
    modelWearsSize: product.modelWearsSize,
    model: { ...model, bodySize: modelSize || null },
  });
  const ownSize = modelBodySize(model.gender, model.bodyShape);
  const fa = (n: number) => toFaDigits(String(n));
  const lines: string[] = [];
  if (fit.wornSize) {
    lines.push(t('studio.fit.summary', { model: fit.modelSize, size: fit.wornSize }));
  }
  if (fit.bestSize) lines.push(t('studio.fit.best', { size: fit.bestSize }));
  if (fit.step !== null) {
    lines.push(
      fit.step > 0
        ? t('studio.fit.larger', { steps: fa(fit.step) })
        : fit.step < 0
          ? t('studio.fit.smaller', { steps: fa(-fit.step) })
          : t('studio.fit.same'),
    );
  }
  for (const e of fit.ease) {
    const key = label(`studio.fit.keys.${e.key}`);
    const word = label(`studio.fit.labels.${e.label}`);
    lines.push(
      e.diffCm < 0
        ? t('studio.fit.easeTight', { key, label: word, cm: fa(-e.diffCm) })
        : t('studio.fit.ease', { key, label: word, cm: fa(e.diffCm) }),
    );
  }
  if (fit.hem) lines.push(t('studio.fit.hem', { where: label(`studio.fit.hems.${fit.hem}`) }));
  if (fit.sleeve) {
    lines.push(t('studio.fit.sleeve', { where: label(`studio.fit.sleeves.${fit.sleeve}`) }));
  }
  const measured = fit.ease.length > 0 || fit.hem !== null || fit.sleeve !== null;

  return (
    <fieldset className="flex flex-col gap-2 rounded-lg border border-gray-200 p-3">
      <legend className="px-1 text-sm font-medium">{t('studio.fit.title')}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t('studio.fit.size')}
          value={size}
          options={[
            {
              value: '',
              label: `${t('studio.fit.sizeAuto')}${fit.wornSize ? ` (${fit.wornSize})` : ''}`,
            },
            ...sizes.map((s) => ({ value: s, label: s })),
          ]}
          onChange={(e) => {
            onChange({ size: e.target.value, modelSize });
          }}
          data-testid="studio-fit-size"
        />
        <Select
          label={t('studio.fit.modelSize')}
          value={modelSize}
          options={[
            { value: '', label: t('studio.fit.modelSizeAuto', { size: ownSize }) },
            ...MODEL_BODY_SIZES.map((s) => ({ value: s, label: s })),
          ]}
          onChange={(e) => {
            onChange({ size, modelSize: e.target.value as ModelBodySize | '' });
          }}
          data-testid="studio-fit-model-size"
        />
      </div>
      <ul className="flex flex-col gap-0.5 text-xs text-gray-700" data-testid="studio-fit-preview">
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
        {measured ? null : <li>{t('studio.fit.noMeasurements')}</li>}
      </ul>
      <p className="text-xs text-gray-500">{t('studio.fit.estimate')}</p>
    </fieldset>
  );
}
