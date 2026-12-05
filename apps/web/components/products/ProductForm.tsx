'use client';
import { type AgeGroup, type Gender, normalizeSize, toAsciiDigits } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, Input, Select, toFaDigits } from '@stylist/ui';
import { type SubmitEvent, useId, useState } from 'react';
import { useCategories } from '../../lib/catalog';
import { CategorySelect } from './CategorySelect';

export interface ProductFormValues {
  title: string;
  description: string | null;
  categoryId: string;
  gender: Gender;
  ageGroup: AgeGroup;
  modelHeightCm: number | null;
  modelWearsSize: string | null;
}

const GENDERS: Gender[] = ['FEMALE', 'MALE', 'UNISEX'];
const AGE_GROUPS: AgeGroup[] = ['ADULT', 'TEEN', 'KIDS'];

interface Props {
  initial?: Partial<ProductFormValues>;
  submitLabel: string;
  disabled?: boolean;
  onSubmit: (values: ProductFormValues) => Promise<void>;
}

/** Basic product information (task 1); used by «محصول جدید» and the info tab. */
export function ProductForm({ initial, submitLabel, disabled, onSubmit }: Props) {
  const categories = useCategories();
  const descId = useId();
  const [title, setTitle] = useState(initial?.title ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? '');
  const [gender, setGender] = useState<Gender>(initial?.gender ?? 'FEMALE');
  const [ageGroup, setAgeGroup] = useState<AgeGroup>(initial?.ageGroup ?? 'ADULT');
  const [height, setHeight] = useState(
    initial?.modelHeightCm ? toFaDigits(initial.modelHeightCm) : '',
  );
  const [wears, setWears] = useState(initial?.modelWearsSize ?? '');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(e: SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (title.trim().length < 2) next.title = t('errors.VALIDATION_FAILED');
    if (!categoryId) next.categoryId = t('products.fields.categoryPlaceholder');
    const heightNum = height.trim() ? Number(toAsciiDigits(height.trim())) : null;
    if (
      heightNum !== null &&
      (!Number.isInteger(heightNum) || heightNum < 100 || heightNum > 220)
    ) {
      next.height = t('errors.VALIDATION_FAILED');
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      await onSubmit({
        title: title.trim(),
        description: description.trim() || null,
        categoryId,
        gender,
        ageGroup,
        modelHeightCm: heightNum,
        modelWearsSize: wears.trim() ? normalizeSize(wears) : null,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
      <Input
        label={t('products.fields.title')}
        value={title}
        maxLength={120}
        disabled={disabled}
        error={errors.title}
        onChange={(e) => {
          setTitle(e.target.value);
        }}
      />
      {categories ? (
        <CategorySelect
          categories={categories}
          value={categoryId}
          label={t('products.fields.category')}
          disabled={disabled}
          error={errors.categoryId}
          onChange={setCategoryId}
        />
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Select
          label={t('products.fields.gender')}
          value={gender}
          disabled={disabled}
          options={GENDERS.map((g) => ({ value: g, label: t(`products.gender.${g}`) }))}
          onChange={(e) => {
            setGender(e.target.value as Gender);
          }}
        />
        <Select
          label={t('products.fields.ageGroup')}
          value={ageGroup}
          disabled={disabled}
          options={AGE_GROUPS.map((g) => ({ value: g, label: t(`products.ageGroup.${g}`) }))}
          onChange={(e) => {
            setAgeGroup(e.target.value as AgeGroup);
          }}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={descId} className="text-sm font-medium text-gray-800">
          {t('products.fields.description')}
        </label>
        <textarea
          id={descId}
          value={description}
          maxLength={4000}
          rows={4}
          disabled={disabled}
          onChange={(e) => {
            setDescription(e.target.value);
          }}
          className="rounded-lg border border-gray-300 p-3 text-base outline-none focus:ring-2 focus:ring-brand-500"
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Input
          label={t('products.fields.modelHeightCm')}
          hint={t('products.fields.optional')}
          inputMode="numeric"
          value={height}
          disabled={disabled}
          error={errors.height}
          onChange={(e) => {
            setHeight(e.target.value);
          }}
        />
        <Input
          label={t('products.fields.modelWearsSize')}
          hint={t('products.fields.optional')}
          value={wears}
          maxLength={12}
          dir="ltr"
          disabled={disabled}
          onChange={(e) => {
            setWears(e.target.value);
          }}
        />
      </div>
      {disabled ? null : (
        <Button type="submit" loading={busy}>
          {submitLabel}
        </Button>
      )}
    </form>
  );
}
