'use client';
import {
  ENRICH_LOW_CONFIDENCE,
  type ProductSuggestions,
  type SuggestionField,
  enrichmentEndpoints,
} from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { Button, toFaDigits, useToast } from '@stylist/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { authedCall, messageOf } from '../../lib/api';

const POLL_MS = 5_000;
const running = (s: ProductSuggestions | null) => s?.status === 'QUEUED' || s?.status === 'RUNNING';

/**
 * AI suggestions of one product (M1.8 tasks 2 and 3): analysis state, and the suggested title,
 * description and category, each applied only when the merchant clicks «اعمال». When a running
 * analysis finishes, `onChanged` reloads the product so the new attribute proposals show.
 */
export function AiSuggestions({
  shopId,
  productId,
  readOnly,
  onChanged,
}: {
  shopId: string;
  productId: string;
  readOnly: boolean;
  onChanged: () => Promise<void> | void;
}) {
  const toast = useToast();
  const [data, setData] = useState<ProductSuggestions | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Bumped by «تحلیل دوباره» to restart polling.
  const [nonce, setNonce] = useState(0);
  const wasRunning = useRef(false);
  const params = { shopId, productId };

  const load = useCallback(
    () => authedCall(enrichmentEndpoints.suggestions, undefined, { params: { shopId, productId } }),
    [shopId, productId],
  );

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      load()
        .then((next) => {
          if (cancelled) return;
          setData(next);
          if (wasRunning.current && !running(next)) void onChanged();
          wasRunning.current = running(next);
          if (running(next)) timer = setTimeout(tick, POLL_MS);
        })
        .catch(() => undefined);
    };
    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [load, onChanged, nonce]);

  async function decide(field: SuggestionField, accept: boolean) {
    if (!data?.jobId) return;
    setBusy(`${field}:${String(accept)}`);
    try {
      setData(
        await authedCall(
          enrichmentEndpoints.decide,
          { jobId: data.jobId, field, accept },
          { params },
        ),
      );
      toast.show(t(accept ? 'suggestions.applied' : 'suggestions.dismissed'), 'success');
      if (accept) await onChanged();
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(null);
    }
  }

  async function refresh() {
    setBusy('refresh');
    try {
      const next = await authedCall(enrichmentEndpoints.refresh, undefined, {
        params,
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      });
      wasRunning.current = running(next);
      setData(next);
      setNonce((n) => n + 1);
    } catch (err) {
      toast.show(messageOf(err), 'error');
    } finally {
      setBusy(null);
    }
  }

  if (!data) return null;
  const items: { field: SuggestionField; label: string; text: string; low: boolean }[] = [];
  if (data.title) {
    items.push({
      field: 'title',
      label: t('suggestions.titleLabel'),
      text: data.title,
      low: false,
    });
  }
  if (data.description) {
    items.push({
      field: 'description',
      label: t('suggestions.descriptionLabel'),
      text: data.description,
      low: false,
    });
  }
  if (data.category) {
    items.push({
      field: 'category',
      label: t('suggestions.categoryLabel'),
      text: data.category.name,
      low: data.category.confidence < ENRICH_LOW_CONFIDENCE,
    });
  }

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-violet-200 bg-violet-50 p-4"
      data-testid="ai-suggestions"
      aria-live="polite"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-violet-900">{t('suggestions.title')}</h2>
        <span className="text-xs text-violet-800">
          {t('suggestions.usage', {
            used: toFaDigits(data.usage.used),
            cap: toFaDigits(data.usage.cap),
          })}
        </span>
      </div>
      <p className="text-xs text-violet-900">{t('suggestions.intro')}</p>
      {data.status === 'RUNNING' ? (
        <p className="text-sm text-violet-900" data-testid="ai-analyzing">
          {t('suggestions.analyzing')}
        </p>
      ) : null}
      {data.status === 'QUEUED' ? (
        // An automatic job waits out its debounce (task 1); a click runs it now.
        <p className="text-sm text-violet-900" data-testid="ai-scheduled">
          {t('suggestions.scheduled')}
        </p>
      ) : null}
      {data.status === 'FAILED' ? (
        <p className="text-sm text-amber-800">{t('suggestions.failed')}</p>
      ) : null}
      {data.status === null ? (
        <p className="text-sm text-gray-600">{t('suggestions.none')}</p>
      ) : null}
      {items.map((item) => (
        <div
          key={item.field}
          className="flex flex-col gap-2 rounded-lg bg-white p-3"
          data-testid={`suggestion-${item.field}`}
        >
          <div className="flex items-center gap-2 text-xs text-gray-600">
            <span>{item.label}</span>
            {item.low ? (
              <span className="rounded bg-amber-100 px-1.5 text-amber-800">
                {t('suggestions.lowConfidence')}
              </span>
            ) : null}
          </div>
          <p className="whitespace-pre-line text-sm">{item.text}</p>
          {readOnly ? null : (
            <div className="flex gap-2">
              <Button
                loading={busy === `${item.field}:true`}
                onClick={() => void decide(item.field, true)}
              >
                {t('suggestions.apply')}
              </Button>
              <Button
                variant="ghost"
                loading={busy === `${item.field}:false`}
                onClick={() => void decide(item.field, false)}
              >
                {t('suggestions.dismiss')}
              </Button>
            </div>
          )}
        </div>
      ))}
      {data.status === 'SUCCEEDED' && items.length === 0 ? (
        <p className="text-sm text-gray-600">{t('suggestions.nothing')}</p>
      ) : null}
      {readOnly || data.status === 'RUNNING' ? null : (
        <div>
          <Button variant="secondary" loading={busy === 'refresh'} onClick={() => void refresh()}>
            {t('suggestions.refresh')}
          </Button>
        </div>
      )}
    </section>
  );
}
