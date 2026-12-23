'use client';
import { VOICE_FEEDBACK_REASONS, type VoiceLanguage, voiceEndpoints } from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { useState } from 'react';
import { api } from '../../lib/api';

/**
 * Above the results of a spoken search (ADR 0086): what was heard, as an estimate the shopper can
 * correct, and feedback with coded reasons (CLAUDE.md rule 11). The text is never sent back.
 */
export function VoiceHeard({ q, language }: { q: string; language: VoiceLanguage }) {
  const [state, setState] = useState<'ask' | 'why' | 'done'>('ask');

  async function send(helpful: boolean, reasons: (typeof VOICE_FEEDBACK_REASONS)[number][]) {
    setState('done');
    try {
      await api.call(voiceEndpoints.feedback, { language, helpful, reasons });
    } catch {
      // Feedback never blocks the page.
    }
  }

  const chip = 'rounded-full border border-gray-300 bg-white px-3 py-1 text-xs';
  return (
    <section
      className="mx-4 flex flex-col gap-2 rounded-xl bg-gray-50 p-3"
      data-testid="voice-heard"
    >
      <p className="text-sm" dir="auto">
        {t('discovery.voiceHeard', { q })}
      </p>
      {state === 'done' ? (
        <p className="text-xs text-gray-600" role="status">
          {t('discovery.feedbackThanks')}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-600">
            {t(state === 'ask' ? 'discovery.voiceAsk' : 'discovery.feedbackWhy')}
          </span>
          {state === 'ask' ? (
            <>
              <button type="button" className={chip} onClick={() => void send(true, [])}>
                {t('discovery.feedbackYes')}
              </button>
              <button
                type="button"
                className={chip}
                onClick={() => {
                  setState('why');
                }}
              >
                {t('discovery.feedbackNo')}
              </button>
            </>
          ) : (
            VOICE_FEEDBACK_REASONS.map((r) => (
              <button key={r} type="button" className={chip} onClick={() => void send(false, [r])}>
                {t(`feedbackReasons.${r}` as MessageKey)}
              </button>
            ))
          )}
        </div>
      )}
    </section>
  );
}
