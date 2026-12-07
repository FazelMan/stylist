// Critical test — M1.7 ب: at most `studio.maxConcurrentJobsPerShop` (3) studio jobs wait or run per
// shop, even when many requests arrive at once; refused requests reserve no credit and the ledger
// stays exact (CLAUDE.md rule 5).
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { ledgerTotals } from './helpers/credits.js';

let api: TestApi;
let db: PrismaClient;

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

const description = {
  gender: 'FEMALE',
  ageBand: '26_35',
  heightCm: 168,
  bodyShape: 'AVERAGE',
  skinTone: 'MEDIUM',
  hair: 'COVERED',
};

describe('studio concurrency cap', () => {
  it('8 simultaneous requests: 3 jobs are made, 5 are refused with no reservation', async () => {
    const owner = await api.login('+989385550901');
    const auth = { Authorization: `Bearer ${owner.token}`, 'Content-Type': 'application/json' };
    const shop = await fetch(`${api.baseUrl}/v1/shops`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ name: 'فروشگاه همزمانی', slug: 'studio-cap-critical' }),
    });
    expect(shop.status).toBe(201);
    const shopId = ((await shop.json()) as { id: string }).id;
    await api.fund({ shopId }, 100);
    const before = await db.creditAccount.findFirstOrThrow({ where: { shopId } });

    const statuses = await Promise.all(
      Array.from({ length: 8 }, async (_, i) => {
        const res = await fetch(`${api.baseUrl}/v1/shops/${shopId}/studio/jobs`, {
          method: 'POST',
          headers: { ...auth, 'Idempotency-Key': `cap-${String(i)}` },
          body: JSON.stringify({
            tool: 'MODEL_CREATE',
            name: `مدل ${String(i)}`,
            description,
            text: null,
          }),
        });
        return res.status;
      }),
    );
    expect(statuses.filter((s) => s === 201)).toHaveLength(3);
    expect(statuses.filter((s) => s === 429)).toHaveLength(5);

    const jobs = await db.job.findMany({ where: { shopId, type: 'STUDIO_MODEL_CREATE' } });
    expect(jobs).toHaveLength(3);
    const cost = jobs[0]?.costCredits ?? 0;
    expect(cost).toBeGreaterThan(0);
    const after = await db.creditAccount.findFirstOrThrow({ where: { shopId } });
    expect(after.reserved).toBe(before.reserved + 3 * cost);
    expect(after.balance).toBe(before.balance);
    expect(await db.modelPersona.count({ where: { shopId } })).toBe(3);
    const totals = await ledgerTotals(db, { shopId });
    expect(totals.lots).toBe(after.balance);
  });
});
