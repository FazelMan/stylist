'use client';
import { type CreditSummary, creditEndpoints, creditsChangedEvent } from '@stylist/contracts';
import { useCallback, useEffect, useState } from 'react';
import { authedCall, currentAccessToken, ensureSession } from './api';

/** Poll interval while the SSE stream is down (Q121). */
const POLL_MS = 30_000;
/** Wait before opening the stream again after it dropped; doubles up to a minute. */
const RECONNECT_MS = 5_000;
const RECONNECT_MAX_MS = 60_000;

export type WalletOwner = { shopId: string } | 'me';

function loadSummary(owner: WalletOwner): Promise<CreditSummary> {
  return owner === 'me'
    ? authedCall(creditEndpoints.mySummary)
    : authedCall(creditEndpoints.shopSummary, undefined, { params: { shopId: owner.shopId } });
}

/**
 * Reads `credits.changed` events from GET /v1/credits/stream with fetch (EventSource cannot send
 * the bearer token, Q91). Resolves when the stream ends; rejects when it cannot be opened.
 */
async function readStream(onChange: (accountId: string) => void, signal: AbortSignal) {
  await ensureSession();
  const token = currentAccessToken();
  const res = await fetch(creditEndpoints.stream.path, {
    headers: {
      accept: 'text/event-stream',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`stream ${String(res.status)}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    let end = buffer.indexOf('\n\n');
    while (end >= 0) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      end = buffer.indexOf('\n\n');
      const data = block
        .split('\n')
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trim())
        .join('\n');
      if (!data) continue;
      const parsed = creditsChangedEvent.safeParse(JSON.parse(data));
      if (parsed.success) onChange(parsed.data.accountId);
    }
  }
}

/**
 * The wallet summary, kept current: refetched on every `credits.changed` event for this wallet,
 * and every 30 seconds while the stream is down. `null` until the first load.
 */
export function useWallet(owner: WalletOwner | null): {
  wallet: CreditSummary | null;
  reload: () => Promise<void>;
} {
  const key = owner === null ? null : owner === 'me' ? 'me' : owner.shopId;
  const [wallet, setWallet] = useState<CreditSummary | null>(null);

  const reload = useCallback(async () => {
    if (key === null) return;
    setWallet(await loadSummary(key === 'me' ? 'me' : { shopId: key }));
  }, [key]);

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    let accountId: string | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let delay = RECONNECT_MS;
    const refresh = () => {
      loadSummary(key === 'me' ? 'me' : { shopId: key })
        .then((w) => {
          if (controller.signal.aborted) return;
          accountId = w.accountId;
          setWallet(w);
        })
        .catch(() => undefined);
    };
    const startPolling = () => {
      poll ??= setInterval(refresh, POLL_MS);
    };
    const connect = () => {
      readStream((id) => {
        delay = RECONNECT_MS;
        if (poll) {
          clearInterval(poll);
          poll = null;
        }
        if (accountId === null || id === accountId) refresh();
      }, controller.signal)
        .catch(() => undefined)
        .finally(() => {
          if (controller.signal.aborted) return;
          startPolling();
          retry = setTimeout(connect, delay);
          delay = Math.min(delay * 2, RECONNECT_MAX_MS);
        });
    };
    refresh();
    connect();
    return () => {
      controller.abort();
      if (poll) clearInterval(poll);
      if (retry) clearTimeout(retry);
    };
  }, [key]);

  return { wallet, reload };
}
