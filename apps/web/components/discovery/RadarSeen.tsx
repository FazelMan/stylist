'use client';
import type { SearchHit } from '@stylist/contracts';
import { useEffect } from 'react';

/**
 * ADR 0052: reports once which radar items this page of a logged search showed (ids and
 * positions only), for the brand report of the console. The server counts one report per search.
 */
export function RadarSeen({ logId, items }: { logId: string | null; items: SearchHit[] }) {
  const seen = items
    .map((hit, i) => ({ id: hit.productId, position: i + 1, external: hit.kind === 'EXTERNAL' }))
    .filter((s) => s.external)
    .map(({ id, position }) => ({ id, position }));
  const key = logId && seen.length > 0 ? JSON.stringify({ logId, items: seen }) : null;
  useEffect(() => {
    if (!key) return;
    try {
      void fetch('/v1/public/radar/seen', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: key,
        keepalive: true,
      }).catch(() => undefined);
    } catch {
      // counting never gets in the shopper's way
    }
  }, [key]);
  return null;
}
