// Critical test — docs/07 §1.5 and §7 item 8: for every wallet (shop and user), the ledger sum
// equals balance and reserved, and the lots add up to balance, after random sequences of
// operations, some of them run concurrently. Property-based (fast-check, decision Q125).
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { ledgerTotals } from './helpers/credits.js';

let api: TestApi;
let db: PrismaClient;
let adminId: string;
let seq = 0;

const DAY = 86_400_000;
const input = {
  refs: [{ mediaId: 'media-1', role: 'GARMENT' }],
  structured: { category: 'women.tops.shirts' },
};

type Op =
  | { op: 'grant'; amount: number; expiresInDays: number | null }
  | { op: 'deduct'; amount: number }
  | {
      op: 'job';
      type:
        | 'STUDIO_DRESS'
        | 'STUDIO_PRODUCT_SHOT'
        // M2.5 (ADR 0024): the new studio tools follow the same reserve → capture → release.
        | 'STUDIO_GARMENT_EXTRACT'
        | 'STUDIO_RESTYLE'
        | 'STUDIO_RACK';
    }
  | { op: 'finish'; pick: number; outcome: 'SUCCEEDED' | 'FAILED' | 'NEEDS_REVIEW' | 'CANCEL' }
  | { op: 'reverse'; pick: number }
  | { op: 'expire'; days: number };

const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({
    op: fc.constant('grant' as const),
    amount: fc.integer({ min: 1, max: 30 }),
    expiresInDays: fc.option(fc.integer({ min: 1, max: 20 }), { nil: null }),
  }),
  fc.record({ op: fc.constant('deduct' as const), amount: fc.integer({ min: 1, max: 15 }) }),
  fc.record({
    op: fc.constant('job' as const),
    type: fc.constantFrom(
      'STUDIO_DRESS' as const,
      'STUDIO_PRODUCT_SHOT' as const,
      'STUDIO_GARMENT_EXTRACT' as const,
      'STUDIO_RESTYLE' as const,
      'STUDIO_RACK' as const,
    ),
  }),
  fc.record({
    op: fc.constant('finish' as const),
    pick: fc.nat(),
    outcome: fc.constantFrom(
      'SUCCEEDED' as const,
      'FAILED' as const,
      'NEEDS_REVIEW' as const,
      'CANCEL' as const,
    ),
  }),
  fc.record({ op: fc.constant('reverse' as const), pick: fc.nat() }),
  fc.record({ op: fc.constant('expire' as const), days: fc.integer({ min: 0, max: 25 }) }),
);

/** Errors a valid sequence may produce (refusals are part of the model, not failures). */
const EXPECTED = new Set([
  'CREDITS_INSUFFICIENT',
  'CREDITS_DEDUCT_EXCEEDS',
  'GRANT_ALREADY_REVERSED',
  'JOB_NOT_CANCELABLE',
]);

async function apply(
  shopId: string,
  userId: string,
  state: { jobs: string[]; grants: string[] },
  op: Op,
): Promise<void> {
  seq += 1;
  const key = `prop-${seq}`;
  try {
    switch (op.op) {
      case 'grant': {
        const g = await api.credits.adminGrant({
          owner: seq % 2 ? { shopId } : { userId },
          direction: 'GRANT',
          amount: op.amount,
          reasonCode: 'TEST',
          reasonText: 'property',
          idempotencyKey: key,
          actorUserId: adminId,
          ...(op.expiresInDays ? { expiresAt: new Date(Date.now() + op.expiresInDays * DAY) } : {}),
        });
        state.grants.push(g.grantId);
        break;
      }
      case 'deduct':
        await api.credits.adminGrant({
          owner: seq % 2 ? { shopId } : { userId },
          direction: 'DEDUCT',
          amount: op.amount,
          reasonCode: 'CORRECTION',
          reasonText: 'property',
          idempotencyKey: key,
          actorUserId: adminId,
        });
        break;
      case 'job':
        state.jobs.push((await api.createAiJob(shopId, { type: op.type, input })).id);
        break;
      case 'finish': {
        const jobId = state.jobs[op.pick % Math.max(1, state.jobs.length)];
        if (!jobId) break;
        if (op.outcome === 'CANCEL') {
          await api.cancelJob(shopId, jobId);
        } else {
          await db.job.updateMany({
            where: { id: jobId, status: 'QUEUED' },
            data: { status: op.outcome, finishedAt: new Date() },
          });
          await api.jobFinished(jobId);
        }
        break;
      }
      case 'reverse': {
        const grantId = state.grants[op.pick % Math.max(1, state.grants.length)];
        if (grantId) await api.credits.reverseGrant(grantId, 'property reverse', adminId);
        break;
      }
      case 'expire':
        await api.credits.expireLots(new Date(Date.now() + op.days * DAY));
        break;
    }
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (!code || !EXPECTED.has(code)) throw err;
  }
}

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  adminId = (await api.login('+989120000910')).userId;
});

afterAll(async () => {
  await db.job.updateMany({ where: { status: 'QUEUED' }, data: { status: 'CANCELED' } });
  await db.$disconnect();
  await api.close();
});

describe('ledger invariant (docs/07 §7 item 8)', () => {
  it('ledger = balance and reserved, lots = balance, after random concurrent operations', async () => {
    let run = 0;
    await fc.assert(
      fc.asyncProperty(
        // Steps of 1–4 operations; the operations of one step run at the same time.
        fc.array(fc.array(opArb, { minLength: 1, maxLength: 4 }), { minLength: 3, maxLength: 12 }),
        async (steps) => {
          run += 1;
          const shopId = (
            await db.shop.create({ data: { slug: `prop-${run}`, name: `prop ${run}` } })
          ).id;
          const { userId } = await api.login(`+98912100${String(run).padStart(4, '0')}`);
          const state = { jobs: [] as string[], grants: [] as string[] };
          for (const step of steps) {
            await Promise.all(step.map((op) => apply(shopId, userId, state, op)));
          }
          for (const owner of [{ shopId }, { userId }]) {
            if (!(await db.creditAccount.findFirst({ where: owner }))) continue;
            const totals = await ledgerTotals(db, owner);
            expect(totals.lots).toBe(totals.balance);
            expect(totals.balance).toBeGreaterThanOrEqual(totals.reserved);
            expect(totals.reserved).toBeGreaterThanOrEqual(0);
          }
          expect(await api.credits.reconcile()).toEqual([]);
        },
      ),
      { numRuns: 20, seed: 20261205 },
    );
  });
});
