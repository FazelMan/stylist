'use client';
import { VISUAL_FEEDBACK_REASONS, visualEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { useState } from 'react';
import { api } from '../../lib/api';

type Reason = (typeof VISUAL_FEEDBACK_REASONS)[number];

/** «Was this helpful?» with coded reasons (CLAUDE.md rule 11); ids and codes only. */
export function VisualFeedback({
  mode,
  searchId,
  productId,
}: {
  mode: 'photo' | 'similar' | 'cheaper';
  searchId?: string;
  productId?: string;
}) {
  const [state, setState] = useState<'ask' | 'why' | 'done'>('ask');
  const [reasons, setReasons] = useState<Reason[]>([]);
  const shown = VISUAL_FEEDBACK_REASONS.filter((r) =>
    mode === 'cheaper' ? r !== 'GARMENT_MISSED' : r !== 'NOT_CHEAPER',
  );

  async function send(helpful: boolean, codes: Reason[]) {
    setState('done');
    try {
      await api.call(visualEndpoints.feedback, {
        mode,
        helpful,
        reasons: codes,
        ...(searchId ? { searchId } : {}),
        ...(productId ? { productId } : {}),
      });
    } catch {
      // Feedback never blocks the page.
    }
  }

  if (state === 'done') {
    return (
      <p className="px-4 text-sm text-gray-600" role="status">
        {t('discovery.feedbackThanks')}
      </p>
    );
  }
  return (
    <section
      className="mx-4 flex flex-col gap-2 rounded-xl bg-gray-50 p-3"
      data-testid="visual-feedback"
    >
      <p className="text-sm font-medium">{t('discovery.feedbackAsk')}</p>
      {state === 'ask' ? (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void send(true, [])}
            className="rounded-lg border border-gray-300 bg-white px-4 py-1.5 text-sm"
          >
            {t('discovery.feedbackYes')}
          </button>
          <button
            type="button"
            onClick={() => {
              setState('why');
            }}
            className="rounded-lg border border-gray-300 bg-white px-4 py-1.5 text-sm"
          >
            {t('discovery.feedbackNo')}
          </button>
        </div>
      ) : (
        <>
          <p className="text-xs text-gray-600">{t('discovery.feedbackWhy')}</p>
          <div className="flex flex-wrap gap-2">
            {shown.map((r) => {
              const on = reasons.includes(r);
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    setReasons(on ? reasons.filter((x) => x !== r) : [...reasons, r]);
                  }}
                  className={`rounded-full border px-3 py-1 text-xs ${
                    on ? 'border-brand-600 bg-brand-50 text-brand-700' : 'border-gray-200 bg-white'
                  }`}
                >
                  {t(`feedbackReasons.${r}` as MessageKey)}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => void send(false, reasons)}
            className="self-start rounded-lg bg-brand-600 px-4 py-1.5 text-sm text-white"
          >
            {t('discovery.feedbackSend')}
          </button>
        </>
      )}
    </section>
  );
}
