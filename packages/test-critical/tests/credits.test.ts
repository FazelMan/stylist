// Critical test — CLAUDE.md rule 5, docs/05 §2.1–2.2 and docs/07 §7 (items 2–7, 9, 10), against
// the real database: reservation on job creation, capture only on delivery, release on failure
// and cancel, concurrency, admin grant idempotency, deduct limits, reversal, lot order and expiry,
// the immutable ledger, resumable batches, the try-on payer policy and frozen wallets.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { ledgerTotals } from './helpers/credits.js';

let api: TestApi;
let db: PrismaClient;
let admin: { userId: string };
let n = 0;

const input = {
  refs: [{ mediaId: 'media-1', role: 'GARMENT' }],
  structured: { category: 'women.tops.shirts' },
};
const tryonInput = {
  refs: [
    { mediaId: 'person-1', role: 'PERSON' },
    { mediaId: 'media-1', role: 'GARMENT' },
  ],
  structured: { category: 'women.tops.shirts' },
};

async function newShop(): Promise<string> {
  n += 1;
  return (await db.shop.create({ data: { slug: `credits-${n}`, name: `credits ${n}` } })).id;
}

async function grant(
  owner: { shopId: string } | { userId: string },
  amount: number,
  extra: { expiresAt?: Date } = {},
) {
  n += 1;
  const r = await api.credits.adminGrant({
    owner,
    direction: 'GRANT',
    amount,
    reasonCode: 'TEST',
    reasonText: 'critical test',
    idempotencyKey: `grant-${n}`,
    actorUserId: admin.userId,
    ...extra,
  });
  if (!r.lotId) throw new Error('a GRANT always creates a lot');
  return { grantId: r.grantId, lotId: r.lotId };
}

async function wallet(owner: { shopId: string } | { userId: string }) {
  const account = await db.creditAccount.findFirstOrThrow({ where: owner });
  return { ...account, available: account.balance - account.reserved };
}

async function setPayer(policy: string, quota?: number) {
  await db.setting.upsert({
    where: { key: 'credits.tryonPayer' },
    create: { key: 'credits.tryonPayer', value: policy },
    update: { value: policy },
  });
  if (quota !== undefined) {
    await db.setting.upsert({
      where: { key: 'credits.tryonShopDailyQuota' },
      create: { key: 'credits.tryonShopDailyQuota', value: quota },
      update: { value: quota },
    });
  }
  api.settings.invalidate();
}

async function finish(jobId: string, status: 'SUCCEEDED' | 'NEEDS_REVIEW' | 'FAILED') {
  await db.job.update({ where: { id: jobId }, data: { status, finishedAt: new Date() } });
  await api.jobFinished(jobId);
}

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  admin = await api.login('+989120000901');
});

afterAll(async () => {
  await db.job.updateMany({ where: { status: 'QUEUED' }, data: { status: 'CANCELED' } });
  await db.$disconnect();
  await api.close();
});

beforeEach(async () => {
  await setPayer('SHOP');
});

describe('job cycle (docs/05 §2.1)', () => {
  it('reserves on creation, captures only on success, ledger = balance', async () => {
    const shopId = await newShop();
    await grant({ shopId }, 20);
    const job = await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input });
    expect(await wallet({ shopId })).toMatchObject({ balance: 20, reserved: 7, available: 13 });

    await finish(job.id, 'SUCCEEDED');
    expect(await wallet({ shopId })).toMatchObject({ balance: 13, reserved: 0 });
    // Handlers may run twice (listener catch-up): no double capture.
    await api.jobFinished(job.id);
    expect(await wallet({ shopId })).toMatchObject({ balance: 13, reserved: 0 });
    expect(await ledgerTotals(db, { shopId })).toEqual({ balance: 13, reserved: 0, lots: 13 });
  });

  it('a studio job that needs review is captured (decision Q4)', async () => {
    const shopId = await newShop();
    await grant({ shopId }, 10);
    const job = await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input });
    await finish(job.id, 'NEEDS_REVIEW');
    expect(await wallet({ shopId })).toMatchObject({ balance: 3, reserved: 0 });
  });

  it('failure and cancel release; nothing is charged', async () => {
    const shopId = await newShop();
    await grant({ shopId }, 14);
    const failed = await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input });
    const canceled = await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input });
    expect(await wallet({ shopId })).toMatchObject({ reserved: 14, available: 0 });
    await finish(failed.id, 'FAILED');
    await api.cancelJob(shopId, canceled.id);
    expect(await wallet({ shopId })).toMatchObject({ balance: 14, reserved: 0 });
    const kinds = await db.creditLedger.findMany({
      where: { jobId: { in: [failed.id, canceled.id] } },
      select: { kind: true },
    });
    expect(kinds.map((k) => k.kind).sort()).toEqual(['RELEASE', 'RELEASE', 'RESERVE', 'RESERVE']);
  });

  it('insufficient credits: CREDITS_INSUFFICIENT and no job', async () => {
    const shopId = await newShop();
    await grant({ shopId }, 6);
    await expect(api.createAiJob(shopId, { type: 'STUDIO_DRESS', input })).rejects.toMatchObject({
      code: 'CREDITS_INSUFFICIENT',
    });
    expect(await db.job.count({ where: { shopId } })).toBe(0);
  });

  it('two concurrent jobs with credit for one → exactly one is created', async () => {
    const shopId = await newShop();
    await grant({ shopId }, 10);
    const results = await Promise.allSettled([
      api.createAiJob(shopId, { type: 'STUDIO_DRESS', input }),
      api.createAiJob(shopId, { type: 'STUDIO_DRESS', input }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(await db.job.count({ where: { shopId } })).toBe(1);
    expect(await wallet({ shopId })).toMatchObject({ balance: 10, reserved: 7 });
  });

  it('the plan discount is applied at reservation (decision Q27)', async () => {
    const shopId = await newShop();
    await grant({ shopId }, 30);
    await db.plan.upsert({
      where: { code: 'PRO' },
      create: {
        code: 'PRO',
        nameFa: 'حرفه‌ای',
        priceRialMonthly: 29_900_000n,
        monthlyCredits: 400,
        discountPct: 10,
        features: {},
      },
      update: { discountPct: 10 },
    });
    const { id: accountId } = await wallet({ shopId });
    await db.subscription.create({
      data: {
        accountId,
        planCode: 'PRO',
        startsAt: new Date(Date.now() - 1000),
        endsAt: new Date(Date.now() + 86_400_000),
        status: 'ACTIVE',
      },
    }); // 10% off
    const job = await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input });
    const row = await db.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(row.costCredits).toBe(7); // ceil(7 × 0.9) = 7
    // Each AI type has its own input schema (M1.7 الف): an identity pack job, base cost 20.
    const pack = await api.createAiJob(shopId, {
      type: 'IDENTITY_PACK_CREATE',
      input: {
        packId: 'pack-1',
        description: {
          gender: 'FEMALE',
          ageBand: '26_35',
          heightCm: 170,
          bodyShape: 'AVERAGE',
          skinTone: 'MEDIUM',
          hair: 'LONG_WAVY',
        },
        text: null,
        count: 6,
      },
    });
    expect((await db.job.findUniqueOrThrow({ where: { id: pack.id } })).costCredits).toBe(18);
  });
});

describe('admin grants (docs/07 §7)', () => {
  it('2: the same Idempotency-Key twice → one lot and one ledger row', async () => {
    const shopId = await newShop();
    const req = {
      owner: { shopId },
      direction: 'GRANT' as const,
      amount: 50,
      reasonCode: 'PROMO' as const,
      reasonText: 'welcome promo',
      idempotencyKey: `idem-grant-${shopId}`,
      actorUserId: admin.userId,
    };
    const [a, b] = await Promise.all([api.credits.adminGrant(req), api.credits.adminGrant(req)]);
    expect(a.grantId).toBe(b.grantId);
    const account = await wallet({ shopId });
    expect(account.balance).toBe(50);
    expect(await db.creditLot.count({ where: { accountId: account.id } })).toBe(1);
    expect(await db.creditLedger.count({ where: { accountId: account.id } })).toBe(1);
  });

  it('grants to a user who has no wallet yet create it', async () => {
    const user = await api.login('+989120000902');
    await grant({ userId: user.userId }, 5);
    expect(await wallet({ userId: user.userId })).toMatchObject({ ownerType: 'USER', balance: 5 });
  });

  it('3: deduct above available is refused; it never breaks a running reservation', async () => {
    const shopId = await newShop();
    await grant({ shopId }, 10);
    await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input }); // reserves 7
    await expect(
      api.credits.adminGrant({
        owner: { shopId },
        direction: 'DEDUCT',
        amount: 4,
        reasonCode: 'CORRECTION',
        reasonText: 'too much',
        idempotencyKey: `deduct-${shopId}-1`,
        actorUserId: admin.userId,
      }),
    ).rejects.toMatchObject({ code: 'CREDITS_DEDUCT_EXCEEDS', details: { maxAllowed: 3 } });
    await api.credits.adminGrant({
      owner: { shopId },
      direction: 'DEDUCT',
      amount: 3,
      reasonCode: 'CORRECTION',
      reasonText: 'exactly available',
      idempotencyKey: `deduct-${shopId}-2`,
      actorUserId: admin.userId,
    });
    expect(await wallet({ shopId })).toMatchObject({ balance: 7, reserved: 7, available: 0 });
  });

  it('4: reversing a half-used grant returns only the unused part', async () => {
    const shopId = await newShop();
    const g = await grant({ shopId }, 10);
    const job = await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input });
    await finish(job.id, 'SUCCEEDED'); // 7 used from the grant's lot
    const result = await api.credits.reverseGrant(g.grantId, 'reverse test', admin.userId);
    expect(result).toEqual({ reversed: 3, notReturned: 7 });
    expect(await wallet({ shopId })).toMatchObject({ balance: 0, reserved: 0 });
    await expect(api.credits.reverseGrant(g.grantId, 'again', admin.userId)).rejects.toMatchObject({
      code: 'GRANT_ALREADY_REVERSED',
    });
  });

  it('5: lots are used soonest-expiring first; expiry keeps an active reservation', async () => {
    const shopId = await newShop();
    const day = 24 * 3600 * 1000;
    const late = await grant({ shopId }, 10, { expiresAt: new Date(Date.now() + 30 * day) });
    const never = await grant({ shopId }, 10);
    const soon = await grant({ shopId }, 5, { expiresAt: new Date(Date.now() + 2 * day) });

    const first = await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input });
    await finish(first.id, 'SUCCEEDED');
    const lots = async () =>
      new Map(
        (
          await db.creditLot.findMany({
            where: { id: { in: [late.lotId, never.lotId, soon.lotId] } },
          })
        ).map((l) => [l.id, l.remaining]),
      );
    // 7 = 5 from the soonest lot + 2 from the later one; the lot without expiry is untouched.
    expect(await lots()).toEqual(
      new Map([
        [soon.lotId, 0],
        [late.lotId, 8],
        [never.lotId, 10],
      ]),
    );

    // Reserve 14 (two jobs), then expire the 30-day lot: the reserved part stays covered.
    await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input });
    await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input });
    expect(await wallet({ shopId })).toMatchObject({ balance: 18, reserved: 14 });
    await api.credits.expireLots(new Date(Date.now() + 31 * day));
    const after = await wallet({ shopId });
    expect(after).toMatchObject({ balance: 14, reserved: 14 });
    expect(await ledgerTotals(db, { shopId })).toEqual({ balance: 14, reserved: 14, lots: 14 });
  });

  it('6: UPDATE, DELETE and TRUNCATE on credit_ledger fail in the database', async () => {
    const shopId = await newShop();
    await grant({ shopId }, 1);
    const row = await db.creditLedger.findFirstOrThrow({ where: { account: { shopId } } });
    await expect(
      db.$executeRaw`UPDATE credit_ledger SET amount = 999 WHERE id = ${row.id}`,
    ).rejects.toThrow(/credit_ledger is append-only/);
    await expect(db.$executeRaw`DELETE FROM credit_ledger WHERE id = ${row.id}`).rejects.toThrow(
      /credit_ledger is append-only/,
    );
    await expect(db.$executeRawUnsafe('TRUNCATE credit_ledger CASCADE')).rejects.toThrow(
      /credit_ledger is append-only/,
    );
    expect((await db.creditLedger.findUniqueOrThrow({ where: { id: row.id } })).amount).toBe(1);
  });

  it('7: a batch interrupted half-way and run again grants each recipient once', async () => {
    const shops = await Promise.all(Array.from({ length: 7 }, () => newShop()));
    const batch = await api.credits.createBatch({
      name: 'resume test',
      recipients: shops.map((shopId) => ({ owner: { shopId }, amount: 4 })),
      reasonCode: 'PROMO',
      reasonText: 'batch resume',
      actorUserId: admin.userId,
    });
    expect(await api.credits.previewBatch(batch.id)).toMatchObject({ count: 7, total: 28 });
    await expect(api.credits.executeBatch(batch.id, { failAfter: 3 })).rejects.toThrow();
    const done = await api.credits.executeBatch(batch.id);
    expect(done).toMatchObject({ status: 'DONE', doneCount: 7 });
    for (const shopId of shops) {
      const account = await wallet({ shopId });
      expect(account.balance).toBe(4);
      expect(await db.creditLot.count({ where: { accountId: account.id } })).toBe(1);
    }
  });

  it('10: a frozen wallet accepts no new reservation; running jobs still finish', async () => {
    const shopId = await newShop();
    await grant({ shopId }, 20);
    const running = await api.createAiJob(shopId, { type: 'STUDIO_DRESS', input });
    const account = await wallet({ shopId });
    await api.credits.freeze(account.id, 'abuse review', admin.userId);
    await expect(api.createAiJob(shopId, { type: 'STUDIO_DRESS', input })).rejects.toMatchObject({
      code: 'CREDITS_FROZEN',
    });
    await finish(running.id, 'SUCCEEDED');
    expect(await wallet({ shopId })).toMatchObject({ balance: 13, reserved: 0 });
    await api.credits.unfreeze(account.id, admin.userId);
    await expect(api.createAiJob(shopId, { type: 'STUDIO_DRESS', input })).resolves.toMatchObject({
      created: true,
    });
  });
});

describe('try-on payer policy (docs/07 §3, §7 item 9)', () => {
  it('SHOP (default): from the shop wallet, no login needed', async () => {
    const shopId = await newShop();
    await grant({ shopId }, 4);
    await api.createAiJob(shopId, {
      type: 'CONSUMER_TRYON',
      input: tryonInput,
      shopperSessionId: 's1',
    });
    expect(await wallet({ shopId })).toMatchObject({ reserved: 4 });
  });

  it('USER: refused without login; with login from the user wallet', async () => {
    await setPayer('USER');
    const shopId = await newShop();
    await grant({ shopId }, 40);
    await expect(
      api.createAiJob(shopId, {
        type: 'CONSUMER_TRYON',
        input: tryonInput,
        shopperSessionId: 's2',
      }),
    ).rejects.toMatchObject({ code: 'TRYON_LOGIN_REQUIRED' });
    const user = await api.login('+989120000903');
    await grant({ userId: user.userId }, 4);
    await api.createAiJob(shopId, {
      type: 'CONSUMER_TRYON',
      input: tryonInput,
      userId: user.userId,
    });
    expect(await wallet({ userId: user.userId })).toMatchObject({ reserved: 4 });
    expect(await wallet({ shopId })).toMatchObject({ reserved: 0 });
  });

  it('SHOP_THEN_USER: the daily quota from the shop, then from the user wallet', async () => {
    await setPayer('SHOP_THEN_USER', 2);
    const shopId = await newShop();
    await grant({ shopId }, 40);
    const user = await api.login('+989120000904');
    await grant({ userId: user.userId }, 8);
    for (let i = 0; i < 3; i += 1) {
      await api.createAiJob(shopId, {
        type: 'CONSUMER_TRYON',
        input: tryonInput,
        userId: user.userId,
      });
    }
    expect(await wallet({ shopId })).toMatchObject({ reserved: 8 });
    expect(await wallet({ userId: user.userId })).toMatchObject({ reserved: 4 });
    // Without login the quota counts per shopper session (decision Q129); past it, login is
    // required and the shop is never charged.
    for (let i = 0; i < 2; i += 1) {
      await api.createAiJob(shopId, {
        type: 'CONSUMER_TRYON',
        input: tryonInput,
        shopperSessionId: 's3',
      });
    }
    await expect(
      api.createAiJob(shopId, {
        type: 'CONSUMER_TRYON',
        input: tryonInput,
        shopperSessionId: 's3',
      }),
    ).rejects.toMatchObject({ code: 'TRYON_LOGIN_REQUIRED' });
    expect(await wallet({ shopId })).toMatchObject({ reserved: 16 });
  });
});

describe('auto grant (decision Q7, T4)', () => {
  it('SHOP_CREATED gives the welcome credit once', async () => {
    await db.autoGrantRule.deleteMany({ where: { trigger: 'SHOP_CREATED' } });
    await db.autoGrantRule.create({
      data: { trigger: 'SHOP_CREATED', ownerType: 'SHOP', amount: 30, updatedBy: admin.userId },
    });
    const owner = await api.login('+989120000905');
    const res = await fetch(`${api.baseUrl}/v1/shops`, {
      method: 'POST',
      headers: { authorization: `Bearer ${owner.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'welcome shop', slug: 'welcome-shop' }),
    });
    expect(res.status).toBe(201);
    const { id: shopId } = (await res.json()) as { id: string };
    expect(await wallet({ shopId })).toMatchObject({ balance: 30 });
    expect(
      await db.creditLedger.count({ where: { account: { shopId }, kind: 'AUTO_GRANT' } }),
    ).toBe(1);
  });
});
