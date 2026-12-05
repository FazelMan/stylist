// M1.11 part 1: shops and users in the central console (search, detail, suspend, SUPPORT role).
import type {
  AdminShopDetail,
  AdminShopRow,
  AdminUserDetail,
  AdminUserRow,
} from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let sup: { userId: string; token: string; cookie: string };
let support: { userId: string; token: string; cookie: string };
let phone = 9_700_000;
const http = () => request(t.app.getHttpServer());
const nextPhone = () => `+98912${(phone += 1)}`;
const as = (who: { token: string; cookie: string }) => ({
  authorization: `Bearer ${who.token}`,
  cookie: who.cookie,
});

beforeAll(async () => {
  t = await startApp();
  db = createPrismaClient(inject('databaseUrl'));
  sup = await t.admin(nextPhone(), 'SUPER_ADMIN');
  support = await t.admin(nextPhone(), 'SUPPORT');
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

describe('shops', () => {
  it('search, detail with members, products and wallet; suspend shows on the storefront and is undone', async () => {
    const owner = await t.login(nextPhone());
    const created = await http()
      .post('/v1/shops')
      .set({ authorization: `Bearer ${owner.token}` })
      .send({ name: 'گالری نسیم', slug: 'adm-dir-shop' })
      .expect(201);
    const shopId = (created.body as { id: string }).id;
    await db.shop.update({ where: { id: shopId }, data: { status: 'ACTIVE' } });

    const list = (
      await http().get('/v1/admin/shops').query({ q: 'نسیم' }).set(as(support)).expect(200)
    ).body as { items: AdminShopRow[] };
    expect(list.items.map((s) => s.id)).toEqual([shopId]);
    const detail = (await http().get(`/v1/admin/shops/${shopId}`).set(as(support)).expect(200))
      .body as AdminShopDetail;
    expect(detail).toMatchObject({
      slug: 'adm-dir-shop',
      status: 'ACTIVE',
      products: { DRAFT: 0, ACTIVE: 0, ARCHIVED: 0 },
      wallet: { balance: 30, frozen: false },
    });
    expect(detail.members).toEqual([
      expect.objectContaining({ userId: owner.userId, role: 'OWNER' }),
    ]);

    await http()
      .post(`/v1/admin/shops/${shopId}/suspend`)
      .set(as(support))
      .send({ reason: 'گزارش تخلف' })
      .expect(403);
    const suspended = await http()
      .post(`/v1/admin/shops/${shopId}/suspend`)
      .set(as(sup))
      .send({ reason: 'گزارش تخلف' })
      .expect(200);
    expect((suspended.body as AdminShopRow).status).toBe('SUSPENDED');
    const store = await http().get('/v1/public/shops/adm-dir-shop').expect(200);
    expect(store.body).toMatchObject({ status: 'SUSPENDED' });
    // The seller cannot publish their way out of a suspension.
    await http()
      .post(`/v1/shops/${shopId}/publish`)
      .set({ authorization: `Bearer ${owner.token}` })
      .expect((r) => {
        expect([404, 409]).toContain(r.status);
      });
    const back = await http()
      .post(`/v1/admin/shops/${shopId}/unsuspend`)
      .set(as(sup))
      .send({ reason: 'رفع شد' })
      .expect(200);
    expect((back.body as AdminShopRow).status).toBe('ACTIVE');
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: 'SHOP_SUSPENDED', targetId: shopId },
    });
    expect(audit.meta).toMatchObject({
      before: 'ACTIVE',
      after: 'SUSPENDED',
      reason: 'گزارش تخلف',
    });
  });
});

describe('users', () => {
  it('search by phone and role, detail with shops and wallet, and give or take SUPPORT', async () => {
    const p = nextPhone();
    const u = await t.login(p);
    const rows = (
      await http()
        .get('/v1/admin/users')
        .query({ q: p.slice(-7) })
        .set(as(support))
        .expect(200)
    ).body as { items: AdminUserRow[] };
    expect(rows.items.map((r) => r.id)).toEqual([u.userId]);
    const detail = (await http().get(`/v1/admin/users/${u.userId}`).set(as(support)).expect(200))
      .body as AdminUserDetail;
    expect(detail).toMatchObject({
      phone: p,
      platformRole: 'USER',
      totpEnrolled: false,
      shops: [],
    });

    const given = await http()
      .put(`/v1/admin/users/${u.userId}/role`)
      .set(as(sup))
      .send({ role: 'SUPPORT' })
      .expect(200);
    expect((given.body as AdminUserRow).platformRole).toBe('SUPPORT');
    const supports = (
      await http()
        .get('/v1/admin/users')
        .query({ role: 'SUPPORT', q: p.slice(-7) })
        .set(as(support))
        .expect(200)
    ).body as { items: AdminUserRow[] };
    expect(supports.items).toHaveLength(1);
    await http()
      .put(`/v1/admin/users/${u.userId}/role`)
      .set(as(sup))
      .send({ role: 'USER' })
      .expect(200);
    const audit = await db.auditLog.findMany({
      where: { action: 'ADMIN_ROLE_CHANGED', targetId: u.userId, actorUserId: sup.userId },
    });
    expect(audit).toHaveLength(2);
  });
});
