// M1.11 part 1: central credits console API (docs/07 §5.1–5.2): overview, wallet search, wallet
// page, grants with a notification, pricing (no effect on reserved jobs), auto-grants, batches
// from a CSV or a filter with the background runner and the batch reversal, and the CSV export.
import type {
  AdminAccountRow,
  AdminBatch,
  AdminGrantRow,
  AdminOverview,
  AutoGrants,
  NotificationList,
  Pricing,
} from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PrismaService } from '../../src/infra/prisma.service';
import { SettingsService } from '../../src/infra/settings.service';
import { AdminBatchService } from '../../src/modules/admin/admin-batch.service';
import { FakeSmsProvider } from '../../src/modules/auth';
import { CreditsService } from '../../src/modules/credits';
import { JobsService } from '../../src/modules/jobs';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let sup: { userId: string; token: string; cookie: string };
let supportUser: { userId: string; token: string; cookie: string };
let phone = 9_600_000;
const http = () => request(t.app.getHttpServer());
const nextPhone = () => `+98912${(phone += 1)}`;
const as = (who: { token: string; cookie: string }) => ({
  authorization: `Bearer ${who.token}`,
  cookie: who.cookie,
});
let keyN = 0;
const idem = () => ({ 'idempotency-key': `adm-${Date.now()}-${(keyN += 1)}` });

async function seller(slug: string, name = `فروشگاه ${slug}`) {
  const p = nextPhone();
  const owner = await t.login(p);
  const res = await http()
    .post('/v1/shops')
    .set({ authorization: `Bearer ${owner.token}` })
    .send({ name, slug })
    .expect(201);
  return { ...owner, phone: p, shopId: (res.body as { id: string }).id };
}

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
  sup = await t.admin(nextPhone(), 'SUPER_ADMIN');
  supportUser = await t.admin(nextPhone(), 'SUPPORT');
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

describe('wallet search and page', () => {
  it('finds a shop wallet by name, slug and owner phone (Persian digits); filters work', async () => {
    const s = await seller('adm-search-shop', 'بوتیک آسمان');
    const credits = t.app.get(CreditsService);
    const account = await credits.accountFor({ shopId: s.shopId });
    const find = async (query: string) =>
      (
        (
          await http()
            .get('/v1/admin/credits/accounts')
            .query({ q: query })
            .set(as(supportUser))
            .expect(200)
        ).body as { items: AdminAccountRow[] }
      ).items.map((i) => i.accountId);
    expect(await find('آسمان')).toContain(account);
    expect(await find('adm-search')).toContain(account);
    // The owner's phone finds the owner's user wallet, typed in Persian digits.
    const userAccount = await credits.accountFor({ userId: s.userId });
    const local = `0${s.phone.slice(3)}`.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] ?? d);
    expect(await find(local)).toContain(userAccount);
    expect(await find(account)).toEqual([account]);

    await credits.freeze(account, 'test freeze', sup.userId);
    const frozen = (
      await http()
        .get('/v1/admin/credits/accounts')
        .query({ q: 'adm-search', frozen: 'true', ownerType: 'SHOP' })
        .set(as(supportUser))
        .expect(200)
    ).body as { items: AdminAccountRow[] };
    expect(frozen.items).toHaveLength(1);
    expect(frozen.items[0]).toMatchObject({ label: 'بوتیک آسمان', sublabel: 'adm-search-shop' });
    await credits.unfreeze(account, sup.userId);
  });

  it('the wallet page shows the owner, usage, the ledger by kind and grants with what is left', async () => {
    const s = await seller('adm-page');
    const account = await t.app.get(CreditsService).accountFor({ shopId: s.shopId });
    const grant = await http()
      .post('/v1/admin/credits/grants')
      .set({ ...as(sup), ...idem() })
      .send({
        shopId: s.shopId,
        direction: 'GRANT',
        amount: 12,
        reasonCode: 'PROMO',
        reasonText: 'page test',
      })
      .expect(201);
    const page = await http()
      .get(`/v1/admin/credits/accounts/${account}`)
      .set(as(supportUser))
      .expect(200);
    expect(page.body).toMatchObject({
      label: `فروشگاه adm-page`,
      sublabel: 'adm-page',
      balance: 42,
    });
    const ledger = await http()
      .get(`/v1/admin/credits/accounts/${account}/ledger`)
      .query({ kind: 'ADMIN_GRANT' })
      .set(as(supportUser))
      .expect(200);
    expect((ledger.body as { items: { kind: string }[] }).items.map((i) => i.kind)).toEqual([
      'ADMIN_GRANT',
    ]);
    const grants = (
      await http()
        .get(`/v1/admin/credits/accounts/${account}/grants`)
        .set(as(supportUser))
        .expect(200)
    ).body as { items: AdminGrantRow[] };
    expect(grants.items[0]).toMatchObject({
      id: (grant.body as { grantId: string }).grantId,
      amount: 12,
      remaining: 12,
      reversedAt: null,
    });
    const usage = await http()
      .get(`/v1/admin/credits/accounts/${account}/usage`)
      .set(as(supportUser))
      .expect(200);
    expect(usage.body).toMatchObject({ providerCostUsd: '0', running: [] });
  });
});

describe('grants with a notification', () => {
  it('a grant to a user without a wallet creates it and notifies in-app and by SMS', async () => {
    const p = nextPhone();
    const u = await t.login(p);
    await http()
      .post('/v1/admin/credits/grants')
      .set({ ...as(sup), ...idem() })
      .send({
        userId: u.userId,
        direction: 'GRANT',
        amount: 1500,
        reasonCode: 'COMPENSATION',
        reasonText: 'internal only',
        recipientNote: 'جبران تأخیر',
        notify: true,
        notifySms: true,
      })
      .expect(201);
    const credits = t.app.get(CreditsService);
    expect((await credits.summary(await credits.accountFor({ userId: u.userId }))).balance).toBe(
      1500,
    );
    const list = (
      await http()
        .get('/v1/me/notifications')
        .set({ authorization: `Bearer ${u.token}` })
        .expect(200)
    ).body as NotificationList;
    expect(list.items[0]).toMatchObject({
      kind: 'CREDITS_GRANTED',
      titleFa: '۱٬۵۰۰ اعتبار به کیف شما اضافه شد',
      bodyFa: 'جبران تأخیر',
      link: '/account/credits',
    });
    expect(JSON.stringify(list)).not.toContain('internal only');
    expect(t.app.get(FakeSmsProvider).noticesFor(p)[0]?.text).toBe(
      '۱٬۵۰۰ اعتبار به کیف شما اضافه شد',
    );
  });
});

describe('overview', () => {
  it('counts manual grants and consumption, lists top wallets and the provider cost', async () => {
    const before = (await http().get('/v1/admin/credits/overview').set(as(supportUser)).expect(200))
      .body as AdminOverview;
    const s = await seller('adm-overview');
    await http()
      .post('/v1/admin/credits/grants')
      .set({ ...as(sup), ...idem() })
      .send({
        shopId: s.shopId,
        direction: 'GRANT',
        amount: 7,
        reasonCode: 'PROMO',
        reasonText: 'overview',
      })
      .expect(201);
    const after = (await http().get('/v1/admin/credits/overview').set(as(supportUser)).expect(200))
      .body as AdminOverview;
    expect(after.windows.day.manualGranted - before.windows.day.manualGranted).toBe(7);
    expect(after.windows.day.autoGranted - before.windows.day.autoGranted).toBe(30);
    expect(after.liability.balance - before.liability.balance).toBe(37);
    expect(after.providerCost).toMatchObject({ usd: expect.any(String) as string });
    await http()
      .get('/v1/admin/credits/overview')
      .query({ from: '2026-13-01', to: 'x' })
      .set(as(supportUser))
      .expect(400);
  });
});

describe('pricing and auto-grants', () => {
  it('a price change applies to new jobs only, and is audited with before and after', async () => {
    const s = await seller('adm-pricing');
    const input = {
      refs: [{ mediaId: 'm-price', role: 'GARMENT' }],
      structured: { category: 'women.tops.shirts', lengthClass: 'HIP', fit: 'REGULAR' },
    };
    const create = () =>
      t.app
        .get(PrismaService)
        .forShop(s.shopId, (tx) =>
          t.app.get(JobsService).createAiJob(tx, s.shopId, { type: 'STUDIO_DRESS', input }),
        );
    const first = await create();
    const pricing = (await http().get('/v1/admin/credits/pricing').set(as(supportUser)).expect(200))
      .body as Pricing;
    expect(pricing.costs.STUDIO_DRESS).toBe(7);
    await http()
      .put('/v1/admin/credits/pricing')
      .set(as(supportUser))
      .send({ ...pricing, costs: { ...pricing.costs, STUDIO_DRESS: 9 } })
      .expect(403);
    try {
      const saved = await http()
        .put('/v1/admin/credits/pricing')
        .set(as(sup))
        .send({ ...pricing, costs: { ...pricing.costs, STUDIO_DRESS: 9 } })
        .expect(200);
      expect((saved.body as Pricing).costs.STUDIO_DRESS).toBe(9);
      const second = await create();
      const jobs = await db.job.findMany({ where: { id: { in: [first.id, second.id] } } });
      expect(jobs.find((j) => j.id === first.id)?.costCredits).toBe(7);
      expect(jobs.find((j) => j.id === second.id)?.costCredits).toBe(9);
      const credits = t.app.get(CreditsService);
      expect((await credits.summary(await credits.accountFor({ shopId: s.shopId }))).reserved).toBe(
        16,
      );
      const audit = await db.auditLog.findFirstOrThrow({
        where: { action: 'CREDITS_PRICING_CHANGED', actorUserId: sup.userId },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit.meta).toMatchObject({
        before: { costs: { STUDIO_DRESS: 7 } },
        after: { costs: { STUDIO_DRESS: 9 } },
      });
    } finally {
      await http().put('/v1/admin/credits/pricing').set(as(sup)).send(pricing).expect(200);
      t.app.get(SettingsService).invalidate();
    }
  });

  it('auto-grant rules are listed and edited (welcome credit for new users, Q142)', async () => {
    const list = (
      await http().get('/v1/admin/credits/auto-grants').set(as(supportUser)).expect(200)
    ).body as AutoGrants;
    expect(list.rules.map((r) => r.id)).toEqual(['auto-shop-created', 'auto-user-created']);
    expect(list.plans.map((p) => p.code)).toContain('STARTER');
    try {
      await http()
        .put('/v1/admin/credits/auto-grants/auto-user-created')
        .set(as(sup))
        .send({ amount: 5, expiresInDays: 30, active: true })
        .expect(200);
      const u = await t.login(nextPhone());
      const credits = t.app.get(CreditsService);
      const s = await credits.summary(await credits.accountFor({ userId: u.userId }));
      expect(s.balance).toBe(5);
      expect(s.nextExpiry?.amount).toBe(5);
    } finally {
      await http()
        .put('/v1/admin/credits/auto-grants/auto-user-created')
        .set(as(sup))
        .send({ amount: 0, expiresInDays: null, active: false })
        .expect(200);
    }
    expect(
      await db.auditLog.count({
        where: { action: 'CREDITS_AUTO_GRANT_CHANGED', targetId: 'auto-user-created' },
      }),
    ).toBeGreaterThanOrEqual(2);
  });
});

describe('batches', () => {
  it('CSV: Persian digits, bad rows shown, background run, reverse returns only the unused part', async () => {
    const a = await seller('adm-batch-a');
    const userPhone = nextPhone();
    const u = await t.login(userPhone);
    const local = `0${userPhone.slice(3)}`.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)] ?? d);
    const csv = [
      'phone_or_slug,amount',
      `${local},۲۰`,
      'adm-batch-a,10',
      'no-such-shop,5',
      '+98912,abc',
      'adm-batch-a,3',
    ].join('\n');
    const created = await http()
      .post('/v1/admin/credits/batches')
      .set(as(sup))
      .send({ name: 'جشنواره', csv, reasonCode: 'PROMO', reasonText: 'csv batch' })
      .expect(201);
    const batch = created.body as AdminBatch;
    expect(batch).toMatchObject({ status: 'DRAFT', source: 'CSV', recipients: 2 });
    expect(batch.invalidRows.map((r) => [r.line, r.reason])).toEqual([
      [4, 'NOT_FOUND'],
      [5, 'FORMAT'],
      [6, 'DUPLICATE'],
    ]);
    const preview = await http()
      .post(`/v1/admin/credits/batches/${batch.id}/preview`)
      .set(as(sup))
      .expect(200);
    expect(preview.body).toMatchObject({ count: 2, total: 30 });
    const run = await http()
      .post(`/v1/admin/credits/batches/${batch.id}/execute`)
      .set(as(sup))
      .expect(202);
    expect((run.body as AdminBatch).status).toBe('RUNNING');
    await t.app.get(AdminBatchService).settled(batch.id);
    const done = (
      await http().get(`/v1/admin/credits/batches/${batch.id}`).set(as(supportUser)).expect(200)
    ).body as AdminBatch;
    expect(done).toMatchObject({ status: 'DONE', doneCount: 2 });

    // The user spends 8 of the 20, then the batch is reversed: 12 come back from the user.
    const credits = t.app.get(CreditsService);
    const userAccount = await credits.accountFor({ userId: u.userId });
    await t.app
      .get(PrismaService)
      .client.$transaction((tx) => credits.reserve(tx, userAccount, 8, 'job-batch-spend'));
    await credits.capture('job-batch-spend');
    const reversed = await http()
      .post(`/v1/admin/credits/batches/${batch.id}/reverse`)
      .set(as(sup))
      .send({ reasonText: 'wrong list' })
      .expect(200);
    expect(reversed.body).toEqual({ grants: 2, reversed: 22, notReturned: 8 });
    expect((await credits.summary(userAccount)).balance).toBe(0);
    expect((await credits.summary(await credits.accountFor({ shopId: a.shopId }))).balance).toBe(
      30,
    );
    const list = (await http().get('/v1/admin/credits/batches').set(as(supportUser)).expect(200))
      .body as {
      items: AdminBatch[];
    };
    expect(list.items.find((b) => b.id === batch.id)?.status).toBe('REVERSED');
    await http()
      .post(`/v1/admin/credits/batches/${batch.id}/reverse`)
      .set(as(sup))
      .send({ reasonText: 'again' })
      .expect(409);
  });

  it('a filter picks users who signed up in a window', async () => {
    const from = new Date(Date.now() - 1000).toISOString();
    const u1 = await t.login(nextPhone());
    const u2 = await t.login(nextPhone());
    const created = await http()
      .post('/v1/admin/credits/batches')
      .set(as(sup))
      .send({
        name: 'کاربران تازه',
        filter: { target: 'USERS', createdFrom: from },
        amount: 4,
        reasonCode: 'PROMO',
        reasonText: 'filter batch',
      })
      .expect(201);
    const batch = created.body as AdminBatch;
    expect(batch.source).toBe('FILTER');
    const stored = await db.grantBatch.findUniqueOrThrow({ where: { id: batch.id } });
    const ids = (stored.selector as { recipients: { userId?: string }[] }).recipients.map(
      (r) => r.userId,
    );
    expect(ids).toEqual(expect.arrayContaining([u1.userId, u2.userId]));
  });
});

describe('export', () => {
  it('streams the ledger as CSV with a BOM, filters by kind, and is audited', async () => {
    const s = await seller('adm-export');
    await http()
      .post('/v1/admin/credits/grants')
      .set({ ...as(sup), ...idem() })
      .send({
        shopId: s.shopId,
        direction: 'GRANT',
        amount: 3,
        reasonCode: 'PROMO',
        reasonText: 'export',
        recipientNote: '=cmd|calc',
      })
      .expect(201);
    const res = await http()
      .get('/v1/admin/credits/export')
      .query({ kind: 'ADMIN_GRANT' })
      .set(as(supportUser))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => {
          chunks.push(c);
        });
        r.on('end', () => {
          cb(null, Buffer.concat(chunks).toString('utf8'));
        });
      })
      .expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    const text = res.body as string;
    expect(text.charCodeAt(0)).toBe(0xfeff);
    const lines = text.slice(1).trim().split('\r\n');
    expect(lines[0]).toBe(
      'createdAt,id,accountId,ownerType,shopId,userId,kind,amount,balanceAfter,reservedAfter,jobId,paymentId,grantId,batchId,actorUserId,noteFa',
    );
    const rows = lines.slice(1);
    expect(rows.every((l) => l.includes(',ADMIN_GRANT,'))).toBe(true);
    const mine = rows.find((l) => l.includes(s.shopId));
    expect(mine).toContain(",'=cmd|calc");
    expect(
      await db.auditLog.count({
        where: { action: 'CREDITS_EXPORTED', actorUserId: supportUser.userId },
      }),
    ).toBe(1);
  });
});
