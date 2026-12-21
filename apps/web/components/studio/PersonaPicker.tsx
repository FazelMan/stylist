'use client';
import Image from 'next/image';
import { HEAD_COVER_HAIR, type PersonaView } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Modal, cn, normalizeSearch, toFaDigits } from '@stylist/ui';
import { useId, useMemo, useState } from 'react';

function Thumb({ p, className }: { p: PersonaView; className?: string }) {
  return p.imageUrl ? (
    <Image
      unoptimized
      width={400}
      height={600}
      src={p.imageUrl}
      alt=""
      loading="lazy"
      className={cn('aspect-[2/3] rounded-lg object-cover', className)}
    />
  ) : (
    <div
      className={cn(
        'flex aspect-[2/3] items-center justify-center rounded bg-gray-100 p-1 text-center text-[10px] text-gray-500',
        className,
      )}
    >
      {t('studio.personaNoPhoto')}
    </div>
  );
}

const FILTERS = [
  'ALL',
  'FEMALE',
  'MALE',
  'BANDANA',
  'COVERED',
  'LOOSE_SHAWL',
  'UNCOVERED',
] as const;
type Filter = (typeof FILTERS)[number];

/** Gender and hijab filters; a model without a description shows under «همه» and its gender. */
function matches(p: PersonaView, f: Filter): boolean {
  if (f === 'ALL') return true;
  if (f === 'FEMALE' || f === 'MALE') return p.gender === f;
  const hair = p.description?.hair;
  if (p.gender !== 'FEMALE' || !hair) return false;
  if (f === 'UNCOVERED') return !(HEAD_COVER_HAIR as readonly string[]).includes(hair);
  return hair === f;
}

const meta = (p: PersonaView) =>
  `${p.public ? t('studio.personaPublic') : t('studio.personaOwn')}${
    p.heightCm ? ` · ${toFaDigits(String(p.heightCm))}` : ''
  }`;

/** The picker's value for «مدل خودکار»: no model is sent and the API builds one (ADR 0063). */
export const AUTO_PERSONA = 'AUTO';

/**
 * Model picker of the studio (owner request 2026-12-08): the chosen model with its photo, and a
 * dialog with every ready model's photo, searchable by name or height.
 */
export function PersonaPicker({
  label,
  personas,
  value,
  onChange,
  testId,
  allowAuto = false,
}: {
  label: string;
  personas: readonly PersonaView[];
  value: string;
  onChange: (id: string) => void;
  testId?: string;
  /** Offer «مدل خودکار»: a fictional model fitted to the product (DRESS). */
  allowAuto?: boolean;
}) {
  const auto = allowAuto && value === AUTO_PERSONA;
  const labelId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');
  const chosen = personas.find((p) => p.id === value) ?? null;
  const shown = useMemo(() => {
    const q = normalizeSearch(query);
    return personas.filter(
      (p) =>
        matches(p, filter) &&
        (!q || normalizeSearch(`${p.name} ${p.heightCm ? String(p.heightCm) : ''}`).includes(q)),
    );
  }, [personas, query, filter]);

  return (
    <div className="flex flex-col gap-1">
      <span id={labelId} className="text-sm font-medium text-gray-800">
        {label}
      </span>
      <button
        type="button"
        aria-labelledby={labelId}
        aria-haspopup="dialog"
        data-testid={testId}
        data-value={value}
        onClick={() => {
          setQuery('');
          setOpen(true);
        }}
        className="flex items-center gap-3 rounded-lg border border-gray-300 bg-white p-2 text-start hover:border-brand-500 focus:ring-2 focus:ring-brand-500"
      >
        {chosen ? <Thumb p={chosen} className="w-12 shrink-0" /> : null}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">
            {chosen ? chosen.name : auto ? t('studio.personaAuto') : t('studio.personaNone')}
          </span>
          {chosen ? <span className="text-xs text-gray-600">{meta(chosen)}</span> : null}
          {auto ? (
            <span className="text-xs text-gray-600">{t('studio.personaAutoHint')}</span>
          ) : null}
        </span>
        <span className="text-sm text-brand-700">{t('studio.personaChange')}</span>
      </button>
      <Modal
        open={open}
        size="lg"
        title={t('studio.personaPick')}
        closeLabel={t('common.close')}
        onClose={() => {
          setOpen(false);
        }}
      >
        <div className="flex flex-col gap-3">
          <input
            type="search"
            value={query}
            aria-label={t('studio.personaSearch')}
            placeholder={t('studio.personaSearch')}
            onChange={(e) => {
              setQuery(e.target.value);
            }}
            className="h-10 w-full rounded-md border border-gray-300 px-3 text-base focus:ring-2 focus:ring-brand-500"
          />
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('studio.personaPick')}>
            {FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => {
                  setFilter(f);
                }}
                data-testid={`persona-filter-${f}`}
                className="rounded-full border border-gray-200 px-3 py-1 text-sm aria-pressed:border-brand-600 aria-pressed:bg-brand-50 aria-pressed:text-brand-700"
              >
                {t(`studio.personaFilter.${f}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-gray-600">{t('studio.personaPickHint')}</p>
          {allowAuto ? (
            <button
              type="button"
              aria-pressed={auto}
              data-testid="persona-option-auto"
              onClick={() => {
                onChange(AUTO_PERSONA);
                setOpen(false);
              }}
              className={cn(
                'flex flex-col gap-1 rounded-lg border p-3 text-start text-sm hover:border-brand-500',
                auto ? 'border-brand-600 ring-2 ring-brand-500' : 'border-gray-200',
              )}
            >
              <span className="font-medium">{t('studio.personaAuto')}</span>
              <span className="text-xs text-gray-600">{t('studio.personaAutoHint')}</span>
            </button>
          ) : null}
          {shown.length === 0 ? (
            <p className="text-sm text-gray-500">{t('common.noResults')}</p>
          ) : (
            <ul role="listbox" aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {shown.map((p) => (
                <li key={p.id} role="option" aria-selected={p.id === value}>
                  <button
                    type="button"
                    data-testid={`persona-option-${p.id}`}
                    onClick={() => {
                      onChange(p.id);
                      setOpen(false);
                    }}
                    className={cn(
                      'flex w-full flex-col gap-1 rounded-lg border p-2 text-start text-sm hover:border-brand-500',
                      p.id === value ? 'border-brand-600 ring-2 ring-brand-500' : 'border-gray-200',
                    )}
                  >
                    <Thumb p={p} className="w-full" />
                    <span className="truncate font-medium">{p.name}</span>
                    <span className="text-xs text-gray-600">{meta(p)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Modal>
    </div>
  );
}
