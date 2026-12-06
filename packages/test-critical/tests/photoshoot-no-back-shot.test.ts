// Critical test — docs/08 §1.1 and M1.7 الف: a back shot is never made up. A collection that asks
// for BACK_FULL of a product with no back photo creates no back-shot job and reserves no credit
// for it; preflight says why. Real API, real Postgres.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type ShootShop, shootShop } from './helpers/photoshoot.js';

let api: TestApi;
let db: PrismaClient;
let s: ShootShop;

const available = async () => {
  const a = await db.creditAccount.findFirstOrThrow({ where: { shopId: s.shopId } });
  return a.balance - a.reserved;
};

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  s = await shootShop(api, db, '+989350000901', 'crit-no-back');
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('no back photo → no back shot', () => {
  it('preflight drops BACK_FULL with NO_BACK_PHOTO', async () => {
    const res = await s.call('POST', `/v1/shops/${s.shopId}/photoshoot/preflight`, {
      productIds: [s.productId],
      shotTypes: ['FRONT_FULL', 'BACK_FULL'],
      identityPackId: s.packId,
    });
    expect(res.status).toBe(200);
    const body = res.json as {
      issues: { code: string; shotType: string | null; severity: string }[];
      runnable: { shotType: string }[];
      costCredits: number;
    };
    expect(body.issues).toContainEqual(
      expect.objectContaining({ code: 'NO_BACK_PHOTO', shotType: 'BACK_FULL', severity: 'ERROR' }),
    );
    expect(body.runnable.map((r) => r.shotType)).toEqual(['FRONT_FULL']);
    expect(body.costCredits).toBe(10);
  });

  it('the batch makes only the front job and reserves only its credit', async () => {
    const before = await available();
    const res = await s.call(
      'POST',
      `/v1/shops/${s.shopId}/photoshoot/batches`,
      {
        productIds: [s.productId],
        shotTypes: ['FRONT_FULL', 'BACK_FULL'],
        identityPackId: s.packId,
      },
      { 'Idempotency-Key': 'crit-no-back-1' },
    );
    expect(res.status).toBe(201);
    const batchId = (res.json as { id: string }).id;
    const jobs = await db.job.findMany({ where: { photoshootBatchId: batchId } });
    expect(jobs.map((j) => (j.input as { shotType: string }).shotType)).toEqual(['FRONT_FULL']);
    expect(await available()).toBe(before - 10);
    const reservations = await db.creditLedger.findMany({
      where: { jobId: { in: jobs.map((j) => j.id) }, kind: 'RESERVE' },
    });
    expect(reservations).toHaveLength(1);
  });

  it('only BACK_FULL asked → nothing to run, nothing reserved', async () => {
    const before = await available();
    const res = await s.call(
      'POST',
      `/v1/shops/${s.shopId}/photoshoot/batches`,
      { productIds: [s.productId], shotTypes: ['BACK_FULL'], identityPackId: s.packId },
      { 'Idempotency-Key': 'crit-no-back-2' },
    );
    expect(res.status).toBe(409);
    expect(res.json).toMatchObject({ error: { code: 'PHOTOSHOOT_NOTHING_TO_RUN' } });
    expect(await available()).toBe(before);
    const backJobs = await db.job.findMany({
      where: { shopId: s.shopId, type: 'PHOTOSHOOT_SHOT' },
    });
    expect(
      backJobs.filter((j) => (j.input as { shotType: string }).shotType === 'BACK_FULL'),
    ).toEqual([]);
  });
});
