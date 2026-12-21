'use client';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { t } from '@stylist/i18n';
import { Button, toFaDigits } from '@stylist/ui';
import type { TryonJobView } from '@stylist/contracts';

type Preview = Pick<TryonJobView, 'id' | 'resultUrl' | 'colorName' | 'size'>;
type State = { items: Preview[]; toggle: (value: Preview) => void; clear: () => void };
const CompareContext = createContext<State | null>(null);

/** Ephemeral, component-local previews. Never persist signed URLs in the saved outfit album. */
export function CompareFits({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Preview[]>([]);
  function toggle({ id, resultUrl, colorName, size }: Preview) {
    setItems((rows) =>
      rows.some((v) => v.id === id)
        ? rows.filter((v) => v.id !== id)
        : [{ id, resultUrl, colorName, size }, ...rows].slice(0, 3),
    );
  }
  return (
    <CompareContext.Provider
      value={{
        items,
        toggle,
        clear: () => {
          setItems([]);
        },
      }}
    >
      {children}
    </CompareContext.Provider>
  );
}
export function PreviewToggle({ job }: { job: TryonJobView }) {
  const state = useContext(CompareContext);
  if (!state || !job.resultUrl) return null;
  const active = state.items.some((x) => x.id === job.id);
  return (
    <Button
      variant="secondary"
      aria-pressed={active}
      onClick={() => {
        state.toggle(job);
      }}
    >
      {t(active ? 'fitting.removePreview' : 'fitting.addPreview')}
    </Button>
  );
}
export function useClearPreviews() {
  return useContext(CompareContext)?.clear;
}
export function PreviewStrip() {
  const state = useContext(CompareContext);
  if (!state?.items.length) return null;
  return (
    <section className="space-y-2 rounded-2xl bg-white p-3">
      <h2 className="font-bold">{t('fitting.compareMine')}</h2>
      <p className="text-xs">{t('fitting.comparePrivate')}</p>
      <div className="flex gap-2 overflow-auto">
        {state.items.map((item, i) => (
          <figure className="min-w-[46%] flex-1 sm:min-w-[30%]" key={item.id}>
            {/* eslint-disable-next-line @next/next/no-img-element -- private temporary URL */}
            <img
              className="aspect-[3/4] w-full rounded-lg object-contain"
              src={item.resultUrl ?? ''}
              referrerPolicy="no-referrer"
              alt={t('fitting.lookNo', { n: toFaDigits(i + 1) })}
            />
            <figcaption className="text-xs leading-6">
              {t('tryon.aiBadge')}
              <br />
              {[item.colorName, item.size].filter(Boolean).join(' · ')}
            </figcaption>
            <button
              className="min-h-11 text-xs text-brand-700"
              onClick={() => {
                state.toggle(item);
              }}
            >
              {t('fitting.removePreview')}
            </button>
          </figure>
        ))}
      </div>
    </section>
  );
}
