'use client';
import { feedbackEndpoints } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, toFaDigits } from '@stylist/ui';
import { useEffect, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

const SCORES = Array.from({ length: 11 }, (_, i) => i);

/**
 * Monthly seller NPS (M1.13 task 5, Q157): shown when the API says it is due for this member,
 * at most once per Jalali month; "later" hides it for 7 days.
 */
export function NpsCard({ shopId, compact = false }: { shopId: string; compact?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [due, setDue] = useState(false);
  const [score, setScore] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    authedCall(feedbackEndpoints.npsStatus, undefined, { params: { shopId } }).then(
      (s) => {
        if (live) setDue(s.due);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [shopId]);

  if (done) {
    return (
      <p
        className="rounded-xl bg-white p-4 text-sm text-green-700 shadow-sm"
        data-testid="nps-thanks"
      >
        {t('nps.thanks')}
      </p>
    );
  }
  if (!due) return null;
  if (compact && !expanded)
    return (
      <Button
        variant="ghost"
        data-testid="nps-expand"
        onClick={() => {
          setExpanded(true);
        }}
      >
        {t('editorial.feedback')}
      </Button>
    );

  async function submit() {
    if (score === null) return;
    setBusy(true);
    setError(null);
    try {
      await authedCall(
        feedbackEndpoints.npsSubmit,
        { score, ...(comment.trim() ? { comment: comment.trim() } : {}) },
        { params: { shopId } },
      );
      setDone(true);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function later() {
    setDue(false);
    await authedCall(feedbackEndpoints.npsLater, undefined, { params: { shopId } }).catch(
      () => undefined,
    );
  }

  return (
    <section
      className="flex flex-col gap-3 rounded-xl bg-white p-4 shadow-sm"
      aria-labelledby="nps-title"
      data-testid="nps-card"
    >
      <h2 id="nps-title" className="font-bold">
        {t('nps.title')}
      </h2>
      <div className="flex flex-col gap-1">
        <div className="grid grid-cols-11 gap-1" role="radiogroup" aria-labelledby="nps-title">
          {SCORES.map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={score === n}
              aria-label={t('nps.score', { score: toFaDigits(n) })}
              onClick={() => {
                setScore(n);
              }}
              className={`h-10 rounded border text-sm ${
                score === n
                  ? 'border-brand-700 bg-brand-700 text-white'
                  : 'border-gray-300 bg-white text-gray-800'
              }`}
              data-testid={`nps-score-${String(n)}`}
            >
              {toFaDigits(n)}
            </button>
          ))}
        </div>
        <div className="flex justify-between text-xs text-gray-500">
          <span>{t('nps.low')}</span>
          <span>{t('nps.high')}</span>
        </div>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span>{t('nps.comment')}</span>
        <textarea
          value={comment}
          maxLength={500}
          rows={2}
          dir="auto"
          onChange={(e) => {
            setComment(e.target.value);
          }}
          className="rounded border border-gray-300 p-2"
          data-testid="nps-comment"
        />
        <span className="text-xs text-gray-500">{t('nps.commentHint')}</span>
      </label>
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button
          disabled={score === null}
          loading={busy}
          onClick={() => void submit()}
          data-testid="nps-submit"
        >
          {t('nps.submit')}
        </Button>
        <Button variant="secondary" onClick={() => void later()} data-testid="nps-later">
          {t('nps.later')}
        </Button>
      </div>
    </section>
  );
}
