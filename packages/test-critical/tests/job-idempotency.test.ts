// Critical test — CLAUDE.md coding rules (Idempotency-Key on every endpoint that creates an AI
// job) and rule 5 (credits): two concurrent job creations with one idempotency key give one job
// and one credit reservation, against the real database (unique index + ON CONFLICT).
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let shopId: string;
let otherShopId: string;

const input = {
  refs: [{ mediaId: 'media-1', role: 'GARMENT' }],
  structured: { category: 'women.tops.shirts' },
};

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  shopId = (await db.shop.create({ data: { slug: 'idem-jobs', name: 'idem' } })).id;
  otherShopId = (await db.shop.create({ data: { slug: 'idem-jobs-2', name: 'idem 2' } })).id;
  await api.fund({ shopId }, 100);
  await api.fund({ shopId: otherShopId }, 100);
});

afterAll(async () => {
  await db.job.updateMany({
    where: { shopId: { in: [shopId, otherShopId] } },
    data: { status: 'CANCELED' },
  });
  await db.$disconnect();
  await api.close();
});

describe('AI job idempotency', () => {
  it('concurrent creations with one key → one job and one reservation', async () => {
    const reserve = vi.spyOn(api.credits, 'reserve');
    const req = { type: 'STUDIO_DRESS' as const, input, idempotencyKey: 'same-key-1' };
    const results = await Promise.all(
      Array.from({ length: 8 }, () => api.createAiJob(shopId, req)),
    );
    const ids = new Set(results.map((r) => r.id));
    expect(ids.size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await db.job.count({ where: { shopId, idempotencyKey: 'same-key-1' } })).toBe(1);
    // The effect that matters: one committed RESERVE row. (A spy also counts a call inside a
    // transaction that was rolled back under load, which the ledger never sees.)
    expect(reserve).toHaveBeenCalled();
    expect(await db.creditLedger.count({ where: { jobId: [...ids][0], kind: 'RESERVE' } })).toBe(1);
    // The wallet holds exactly one reservation of the job's cost (STUDIO_DRESS = 7).
    expect((await db.creditAccount.findFirstOrThrow({ where: { shopId } })).reserved).toBe(7);
    reserve.mockRestore();
  });

  it('the same key in another shop is a separate job; a new key is a new job', async () => {
    const req = { type: 'STUDIO_DRESS' as const, input, idempotencyKey: 'same-key-2' };
    const a = await api.createAiJob(shopId, req);
    const b = await api.createAiJob(otherShopId, req);
    const c = await api.createAiJob(shopId, { ...req, idempotencyKey: 'same-key-3' });
    expect(new Set([a.id, b.id, c.id]).size).toBe(3);
  });
});
