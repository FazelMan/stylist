'use client';
import type { CategoryView } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { useId } from 'react';

interface Props {
  categories: readonly CategoryView[];
  value: string;
  onChange: (id: string) => void;
  label: string;
  /** Allows choosing a parent (filters); the product form picks leaves only. */
  allowParents?: boolean;
  emptyLabel?: string;
  disabled?: boolean;
  error?: string | undefined;
}

/** Taxonomy picker: parents as groups, leaves as options (docs/02 §2). */
export function CategorySelect({
  categories,
  value,
  onChange,
  label,
  allowParents = false,
  emptyLabel,
  disabled,
  error,
}: Props) {
  const id = useId();
  const parents = categories.filter((c) => c.parentId === null);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-gray-800">
        {label}
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        onChange={(e) => {
          onChange(e.target.value);
        }}
        className="h-11 rounded-lg border border-gray-300 bg-white px-3 text-base focus:ring-2 focus:ring-brand-500"
      >
        <option value="">{emptyLabel ?? t('products.fields.categoryPlaceholder')}</option>
        {parents.map((p) => {
          const children = categories.filter((c) => c.parentId === p.id);
          return (
            <optgroup key={p.id} label={p.nameFa}>
              {allowParents || children.length === 0 ? (
                <option value={p.id}>{p.nameFa}</option>
              ) : null}
              {children.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameFa}
                </option>
              ))}
            </optgroup>
          );
        })}
      </select>
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}
