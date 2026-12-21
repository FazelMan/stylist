// docs/07 §6: one admin may make at most ADMIN_MUTATION_LIMIT_PER_MINUTE changes per minute
// (default 60). The audit suite raises the cap to run all its routes; this suite keeps the default.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let sup: { userId: string; token: string };
let cookie: string;

beforeAll(async () => {
  api = await startTestApi({
    databaseUrl: inject('databaseUrl'),
    redisUrl: inject('redisUrl'),
    env: { OPENSEARCH_URL: inject('opensearchUrl'), OPENSEARCH_INDEX_PREFIX: 'crit-mlimit' },
  });
  sup = await api.login('+989120009760');
  await api.setPlatformRole(sup.userId, 'SUPER_ADMIN');
  cookie = await api.adminLogin(sup.userId);
});

afterAll(async () => {
  await api.close();
});

const change = () =>
  fetch(`${api.baseUrl}/v1/admin/pricing/credit`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${sup.token}`,
      cookie,
      'content-type': 'application/json',
      'idempotency-key': `mlimit-${Math.random()}`,
    },
    body: JSON.stringify({ rialPerCredit: '25000' }),
  });

describe('admin change cap (docs/07 §6)', () => {
  it('the 61st change of one admin within a minute is refused', async () => {
    // Start right after a minute boundary so all 61 calls share one window.
    const ms = Date.now() % 60_000;
    if (ms > 30_000) await new Promise((r) => setTimeout(r, 60_000 - ms + 50));
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) statuses.push((await change()).status);
    expect(statuses.slice(0, 60).every((s) => s === 200)).toBe(true);
    expect(statuses[60]).toBe(429);
  }, 90_000);
});
