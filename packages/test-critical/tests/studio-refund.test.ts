// Critical test — CLAUDE.md rule 5 and the M1.7 ب reject rule: a refund after a reject goes only
// through CreditsService with a REFUND ledger row, once per job even under concurrent calls, never
// for a job that was not charged, and the ledger arithmetic stays exact.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { ledgerTotals } from './helpers/credits.js';

let api: TestApi;
let db: PrismaClient;
let n = 0;

const input = {
  refs: [{ mediaId: 'media-1', role: 'GARMENT' }],
  structured: { category: 'women.tops.shirts' },
};

async function shopWith(credits: number): Promise<string> {
  n += 1;
  const shopId = (await db.shop.create({ data: { slug: `refund-${n}`, name: `refund ${n}` } }))
    .id;
  await api.fund({ shopId }, credits);
  return shopId;
}

async function finished(shopId: string, status: 'SUCCEEDED' | 'FAILED'): Promise<string> {
  const { id } = await api.createAiJob(shopId, { type: 'STUDIO_PRODUCT_SHOT', input });
  await db.job.update({ where: { id }, data: { status, finishedAt: new Date() } });
  await api.jobFinished(id);
  return id;
}

const balance = async (shopId: string) =>
  (await db.creditAccount.findFirstOrThrow({ where: { shopId } })).balance;

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('studio reject refund', () => {
  it('50 % of a captured job comes back once, even with 8 concurrent calls', async () => {
    const shopId = await shopWith(40);
    const jobId = await finished(shopId, 'SUCCEEDED');
    const charged = await balance(shopId);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => api.credits.refundJob(jobId, 50)),
    );
    expect(results.filter((r) => r > 0)).toEqual([2]);
    expect(await balance(shopId)).toBe(charged + 2);
    const rows = await db.creditLedger.findMany({ where: { jobId, kind: 'REFUND' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.amount).toBe(2);
    const totals = await ledgerTotals(db, { shopId });
    const account = await db.creditAccount.findFirstOrThrow({ where: { shopId } });
    expect(totals).toEqual({
      balance: account.balance,
      reserved: account.reserved,
      lots: account.balance,
    });
  });

  it('a job that was not charged (failed → released) gives nothing back', async () => {
    const shopId = await shopWith(40);
    const jobId = await finished(shopId, 'FAILED');
    const before = await balance(shopId);
    expect(await api.credits.refundJob(jobId, 50)).toBe(0);
    expect(await balance(shopId)).toBe(before);
    expect(await db.creditLedger.count({ where: { jobId, kind: 'REFUND' } })).toBe(0);
  });

  it('a REFUND row is as immutable as every ledger row', async () => {
    const shopId = await shopWith(40);
    const jobId = await finished(shopId, 'SUCCEEDED');
    await api.credits.refundJob(jobId, 50);
    const row = await db.creditLedger.findFirstOrThrow({ where: { jobId, kind: 'REFUND' } });
    await expect(
      db.creditLedger.update({ where: { id: row.id }, data: { amount: 100 } }),
    ).rejects.toThrow();
    await expect(db.creditLedger.delete({ where: { id: row.id } })).rejects.toThrow();
  });
});
