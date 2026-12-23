'use client';
import { t } from '@stylist/i18n';
import {
  type ChangeEvent,
  type KeyboardEvent,
  type SelectHTMLAttributes,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cn } from './cn';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: readonly SelectOption[];
  error?: string | undefined;
}

/** From this many options on, the list gets a search box (owner request 2026-12-08). */
export const SELECT_SEARCH_THRESHOLD = 8;

/**
 * Lower-cases and unifies Arabic and Persian letters and digits, and drops ZWNJ, so «يك» finds
 * «یک» and «۱۲» finds «12».
 */
export function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[يى]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/‌/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function filterOptions(
  options: readonly SelectOption[],
  query: string,
): readonly SelectOption[] {
  const q = normalizeSearch(query);
  if (!q) return options;
  return options.filter((o) => normalizeSearch(o.label).includes(q));
}

export function Select(props: SelectProps) {
  return props.options.length > SELECT_SEARCH_THRESHOLD ? (
    <SearchableSelect {...props} />
  ) : (
    <NativeSelect {...props} />
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-gray-800">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function NativeSelect({ label, options, error, className, id, ...rest }: SelectProps) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <Field id={selectId} label={label} error={error}>
      <select
        id={selectId}
        aria-invalid={error ? true : undefined}
        className={cn(
          'h-11 rounded-lg border bg-white px-3 text-base focus:ring-2 focus:ring-brand-500',
          error ? 'border-red-500' : 'border-gray-300',
          className,
        )}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/**
 * A long list as a combobox with a search box. Same props as the native select: `onChange` gets
 * an event whose `target.value` is the chosen value, and `name` posts the value with a form.
 */
function SearchableSelect({
  label,
  options,
  error,
  className,
  id,
  value,
  defaultValue,
  onChange,
  name,
  disabled,
  required,
  ...rest
}: SelectProps) {
  const autoId = useId();
  const buttonId = id ?? autoId;
  const listId = `${buttonId}-list`;
  const [inner, setInner] = useState(String(defaultValue ?? options[0]?.value ?? ''));
  const current = value !== undefined ? String(value) : inner;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => filterOptions(options, query), [options, query]);
  const chosen = options.find((o) => o.value === current);
  const testId = (rest as Record<string, unknown>)['data-testid'];

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const onDown = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  function toggle(next: boolean) {
    setOpen(next);
    if (next) {
      setQuery('');
      setActive(
        Math.max(
          0,
          options.findIndex((o) => o.value === current),
        ),
      );
    }
  }

  function pick(v: string) {
    if (value === undefined) setInner(v);
    setOpen(false);
    if (v !== current && onChange) {
      const target = { value: v, name: name ?? '' } as HTMLSelectElement;
      onChange({ target, currentTarget: target } as ChangeEvent<HTMLSelectElement>);
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(shown.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const o = shown[active];
      if (o) pick(o.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  }

  return (
    <Field id={buttonId} label={label} error={error}>
      <div ref={box} className="relative">
        {name ? <input type="hidden" name={name} value={current} required={required} /> : null}
        <button
          type="button"
          id={buttonId}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-haspopup="listbox"
          aria-invalid={error ? true : undefined}
          disabled={disabled}
          data-testid={typeof testId === 'string' ? testId : undefined}
          data-value={current}
          onClick={() => {
            toggle(!open);
          }}
          className={cn(
            'flex h-11 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 text-start text-base focus:ring-2 focus:ring-brand-500 disabled:opacity-50',
            error ? 'border-red-500' : 'border-gray-300',
            className,
          )}
        >
          <span className="truncate">{chosen?.label ?? ''}</span>
          <span aria-hidden className="text-gray-500">
            ▾
          </span>
        </button>
        {open ? (
          <div className="absolute inset-x-0 top-12 z-30 rounded-lg border border-gray-200 bg-white p-2 shadow-lg">
            <input
              ref={search}
              type="search"
              value={query}
              aria-label={t('common.search')}
              placeholder={t('common.search')}
              aria-controls={listId}
              aria-activedescendant={shown[active] ? `${listId}-${String(active)}` : undefined}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKey}
              className="mb-2 h-10 w-full rounded-md border border-gray-300 px-3 text-base focus:ring-2 focus:ring-brand-500"
            />
            <ul id={listId} role="listbox" aria-label={label} className="max-h-64 overflow-y-auto">
              {shown.length === 0 ? (
                <li className="p-2 text-sm text-gray-500">{t('common.noResults')}</li>
              ) : (
                shown.map((o, i) => (
                  <li
                    key={o.value}
                    id={`${listId}-${String(i)}`}
                    role="option"
                    aria-selected={o.value === current}
                    data-value={o.value}
                    onMouseDown={(e) => {
                      e.preventDefault();
                    }}
                    onClick={() => {
                      pick(o.value);
                    }}
                    onMouseEnter={() => {
                      setActive(i);
                    }}
                    className={cn(
                      'cursor-pointer rounded-md px-3 py-2 text-base',
                      i === active && 'bg-brand-50',
                      o.value === current && 'font-bold text-brand-700',
                    )}
                  >
                    {o.label}
                  </li>
                ))
              )}
            </ul>
          </div>
        ) : null}
      </div>
    </Field>
  );
}
