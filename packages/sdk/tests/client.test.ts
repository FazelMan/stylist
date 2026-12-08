import { platformApiEndpoints } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import { SDK_ROUTES, StylistApiError, StylistClient } from '../src/index';

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeFetch(status: number, payload: unknown, seen: Seen[]): typeof fetch {
  return ((url: string, init: RequestInit) => {
    seen.push({
      url,
      method: String(init.method),
      headers: init.headers as Record<string, string>,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    });
    return Promise.resolve(new Response(JSON.stringify(payload), { status }));
  }) as unknown as typeof fetch;
}

const live = `sk_live_${'abcdef'.repeat(4)}`;

describe('@stylist/sdk', () => {
  it('routes stay equal to the contracts (one source of truth)', () => {
    for (const [name, ep] of Object.entries(platformApiEndpoints)) {
      expect(SDK_ROUTES[name as keyof typeof SDK_ROUTES]).toEqual([ep.method, ep.path]);
    }
    expect(Object.keys(SDK_ROUTES).sort()).toEqual(Object.keys(platformApiEndpoints).sort());
  });

  it('sends the key, fills the path and gives create calls an idempotency key', async () => {
    const seen: Seen[] = [];
    const sdk = new StylistClient({
      apiKey: live,
      baseUrl: 'https://api.example.ir/',
      fetch: fakeFetch(200, { id: 'j1', status: 'QUEUED' }, seen),
      newIdempotencyKey: () => 'idem-1',
    });
    await sdk.createTryon({ endUserRef: 'user-42', productId: 'p1', photoId: 'ph1' });
    await sdk.tryon('j 1', 'user-42');
    expect(seen[0]).toMatchObject({
      url: 'https://api.example.ir/v2/tryon/jobs',
      method: 'POST',
      headers: { authorization: `Bearer ${live}`, 'idempotency-key': 'idem-1' },
    });
    expect(seen[1]?.url).toBe('https://api.example.ir/v2/tryon/jobs/j%201');
    expect(seen[1]?.body).toEqual({ endUserRef: 'user-42' });
  });

  it('puts search filters in the query and leaves out unset ones', async () => {
    const seen: Seen[] = [];
    const sdk = new StylistClient({
      apiKey: live,
      baseUrl: 'https://x.ir',
      fetch: fakeFetch(200, {}, seen),
    });
    await sdk.search({ q: 'مانتو کتان', color: undefined, size: 'L' });
    const url = new URL(seen[0]?.url ?? '');
    expect(url.pathname).toBe('/v2/search');
    expect(url.searchParams.get('q')).toBe('مانتو کتان');
    expect(url.searchParams.has('color')).toBe(false);
    expect(seen[0]?.method).toBe('GET');
  });

  it('turns the error envelope into a typed error with the fixed code', async () => {
    const sdk = new StylistClient({
      apiKey: `sk_test_${'abcdef'.repeat(4)}`,
      baseUrl: 'https://x.ir',
      fetch: fakeFetch(
        402,
        { error: { code: 'CREDITS_INSUFFICIENT', message: 'اعتبار کافی نیست', requestId: 'r1' } },
        [],
      ),
    });
    expect(sdk.sandbox).toBe(true);
    const err = await sdk.me().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StylistApiError);
    expect(err).toMatchObject({ code: 'CREDITS_INSUFFICIENT', status: 402, requestId: 'r1' });
  });

  it('refuses a value that is not a Stylist key', () => {
    expect(() => new StylistClient({ apiKey: 'abc', baseUrl: 'https://x.ir' })).toThrow();
  });

  it('waits for a try-on until it ends', async () => {
    let n = 0;
    const fetchImpl = (() => {
      n += 1;
      const status = n < 3 ? 'RUNNING' : 'SUCCEEDED';
      return Promise.resolve(new Response(JSON.stringify({ id: 'j', status })));
    }) as unknown as typeof fetch;
    const sdk = new StylistClient({ apiKey: live, baseUrl: 'https://x.ir', fetch: fetchImpl });
    const view = await sdk.waitForTryon('j', 'u', { intervalMs: 1 });
    expect(view.status).toBe('SUCCEEDED');
    expect(n).toBe(3);
  });
});
