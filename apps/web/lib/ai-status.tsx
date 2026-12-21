'use client';
import { type AiStatus, type AiStatusStudioType, aiStatusEndpoint } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { useEffect, useState } from 'react';
import { api } from './api';

const POLL_MS = 30_000;

/**
 * M1.12 «AI در دسترس نیست»: polls GET /v1/public/ai-status. Until the first answer the AI is
 * taken as available (the API refuses a job anyway with AI_UNAVAILABLE).
 */
export function useAiStatus(type?: AiStatusStudioType): AiStatus {
  const [status, setStatus] = useState<AiStatus>({ available: true, reason: null });
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const s = await api.call(aiStatusEndpoint, undefined, type ? { query: { type } } : {});
        if (!cancelled) setStatus(s);
      } catch {
        // A failed status call says nothing about the providers; keep the last answer.
      }
    };
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [type]);
  return status;
}

export function AiUnavailableBanner({ status }: { status: AiStatus }) {
  if (status.available) return null;
  return (
    <p
      role="status"
      className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
      data-testid="ai-unavailable"
    >
      {t('common.aiUnavailable')}
    </p>
  );
}
