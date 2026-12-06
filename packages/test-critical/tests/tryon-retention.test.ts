// Critical test — CLAUDE.md rule 7, docs/04, docs/06 §4, M1.13 task 4 (Q161): a shopper try-on
// result is deleted 30 days after it finished, or after one year with the shopper's explicit
// consent; an expired shopper photo is deleted from its bucket. The text trace stays.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let shopId: string;
const DAY = 86_400_000;
const now = new Date();
const ago = (days: number) => new Date(now.getTime() - days * DAY);

async function tryon(finishedDaysAgo: number) {
  const job = await db.job.create({
    data: {
      shopId,
      type: 'CONSUMER_TRYON',
      status: 'SUCCEEDED',
      input: {},
      costCredits: 4,
      finishedAt: ago(finishedDaysAgo),
    },
  });
  const key = `shops/${shopId}/jobs/${job.id}/out-0.webp`;
  api.storage.private.objects.set(key, Buffer.from('result'));
  await db.job.update({
    where: { id: job.id },
    data: { outputKeys: [key], qc: { outputs: [{ key }] } },
  });
  await db.generationTrace.create({
    data: {
      shopId,
      jobId: job.id,
      attempt: 1,
      adapter: 'fake',
      providerModel: 'm',
      routerConfigVersion: 'r',
      qcConfigVersion: 'q',
      workerVersion: 'w',
      inputHashes: ['h'],
      structuredInput: {},
      qcResults: [{ check: 'face', score: 0.9, threshold: 0.6, verdict: 'PASS' }],
      finalVerdict: 'PASS',
      queueMs: 1,
      runMs: 1,
      outputKey: key,
    },
  });
  return { id: job.id, key };
}

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  shopId = (await db.shop.create({ data: { slug: `ret-${Date.now()}`, name: 'ret' } })).id;
});
afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('try-on result retention (Q161)', () => {
  it('deletes without consent after 30 days, keeps with consent up to a year', async () => {
    const fresh = await tryon(10);
    const old = await tryon(31);
    const consented = await tryon(200);
    const consentedTooOld = await tryon(366);
    for (const job of [consented, consentedTooOld]) {
      await api.feedback.record({
        actor: 'SHOPPER',
        target: 'TRYON_RESULT',
        shopId,
        jobId: job.id,
        rating: 4,
        retainConsent: true,
      });
    }
    await api.ops.retention(now);

    const stored = (k: string) => api.storage.private.objects.has(k);
    expect(stored(fresh.key)).toBe(true);
    expect(stored(consented.key)).toBe(true);
    expect(stored(old.key)).toBe(false);
    expect(stored(consentedTooOld.key)).toBe(false);

    for (const job of [old, consentedTooOld]) {
      const row = await db.job.findUniqueOrThrow({ where: { id: job.id } });
      expect(row.outputKeys).toEqual([]);
      expect(JSON.stringify(row.qc)).not.toContain(job.key);
      const trace = await db.generationTrace.findFirstOrThrow({ where: { jobId: job.id } });
      // The text trace and QC scores stay; the file key goes.
      expect(trace.outputKey).toBeNull();
      expect(trace.qcResults).toEqual([
        { check: 'face', score: 0.9, threshold: 0.6, verdict: 'PASS' },
      ]);
      const audit = await db.auditLog.findFirstOrThrow({
        where: { action: 'TRYON_OUTPUT_PURGED', targetId: job.id },
      });
      expect(JSON.stringify(audit)).not.toContain(job.key);
    }
    expect((await db.job.findUniqueOrThrow({ where: { id: consented.id } })).outputKeys).toEqual([
      consented.key,
    ]);
  });

  it('deletes an expired shopper photo from its own bucket', async () => {
    const session = await db.shopperSession.create({ data: { ipHash: 'h'.repeat(64) } });
    const make = (expiresAt: Date, key: string) =>
      db.shopperPhoto.create({
        data: { sessionId: session.id, shopId, storageKey: key, consentAt: ago(40), expiresAt },
      });
    const expired = await make(ago(1), `photos/${shopId}/expired.jpg`);
    const live = await make(new Date(now.getTime() + DAY), `photos/${shopId}/live.jpg`);
    api.storage.shopper.objects.set(expired.storageKey, Buffer.from('x'));
    api.storage.shopper.objects.set(live.storageKey, Buffer.from('y'));

    await api.ops.retention(now);

    expect(api.storage.shopper.objects.has(expired.storageKey)).toBe(false);
    expect(api.storage.shopper.objects.has(live.storageKey)).toBe(true);
    expect(
      (await db.shopperPhoto.findUniqueOrThrow({ where: { id: expired.id } })).deletedAt,
    ).not.toBeNull();
    expect(
      (await db.shopperPhoto.findUniqueOrThrow({ where: { id: live.id } })).deletedAt,
    ).toBeNull();
  });
});
