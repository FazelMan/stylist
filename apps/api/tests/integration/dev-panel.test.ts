// Dev panel (ADR 0023): development only, one allow-listed phone switches its own roles.
import type { DevState } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

const TESTER = '+989350000901';
const OTHER = '+989350000902';
let t: TestApp;
let off: TestApp;
let db: PrismaClient;
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

beforeAll(async () => {
  t = await startApp({ DEV_PANEL_PHONES: '09350000901' });
  off = await startApp({ DEV_PANEL_PHONES: '' });
  db = createPrismaClient(inject('databaseUrl'));
});
afterAll(async () => {
  await t.app.close();
  await off.app.close();
  await db.$disconnect();
});

describe('dev panel', () => {
  it('switches the tester’s own platform and shop roles, with audit entries', async () => {
    const http = () => request(t.app.getHttpServer());
    const me = await t.login(TESTER);
    expect(
      (await http().get('/v1/dev/panel/config').expect(200)).body as { phones: string[] },
    ).toEqual({ phones: [TESTER] });

    const start = (await http().get('/v1/dev/panel').set(bearer(me.token)).expect(200))
      .body as DevState;
    expect(start).toMatchObject({ phone: TESTER, platformRole: 'USER' });
    expect(start.shop.slug).toBe('dev-panel');

    const owner = (
      await http()
        .post('/v1/dev/panel/shop-role')
        .set(bearer(me.token))
        .send({ role: 'OWNER' })
        .expect(200)
    ).body as DevState;
    expect(owner.shop.myRole).toBe('OWNER');
    // As owner the normal shop API works.
    await http().get(`/v1/shops/${owner.shop.id}`).set(bearer(me.token)).expect(200);

    const viewer = (
      await http()
        .post('/v1/dev/panel/shop-role')
        .set(bearer(me.token))
        .send({ role: 'VIEWER' })
        .expect(200)
    ).body as DevState;
    expect(viewer.shop.myRole).toBe('VIEWER');
    const none = (
      await http()
        .post('/v1/dev/panel/shop-role')
        .set(bearer(me.token))
        .send({ role: 'NONE' })
        .expect(200)
    ).body as DevState;
    expect(none.shop.myRole).toBe('NONE');
    // A non-member does not even see the shop.
    await http().get(`/v1/shops/${owner.shop.id}`).set(bearer(me.token)).expect(404);

    const admin = (
      await http()
        .post('/v1/dev/panel/platform-role')
        .set(bearer(me.token))
        .send({ role: 'SUPER_ADMIN' })
        .expect(200)
    ).body as DevState;
    expect(admin.platformRole).toBe('SUPER_ADMIN');
    const code = (await http().post('/v1/dev/panel/totp').set(bearer(me.token)).expect(200))
      .body as { code: string; secondsLeft: number };
    expect(code.code).toMatch(/^\d{6}$/);
    // The code really opens the console.
    await http()
      .post('/v1/admin/auth/login')
      .set(bearer(me.token))
      .send({ code: code.code })
      .expect((r) => {
        expect([200, 201]).toContain(r.status);
      });
    await http()
      .post('/v1/dev/panel/platform-role')
      .set(bearer(me.token))
      .send({ role: 'USER' })
      .expect(200);

    const audit = await db.auditLog.findMany({
      where: { targetId: me.userId, action: { in: ['DEV_PANEL_SHOP_ROLE', 'ADMIN_ROLE_CHANGED'] } },
    });
    expect(audit.length).toBeGreaterThanOrEqual(5);
  });

  it('refuses any other phone and anyone not logged in', async () => {
    const http = () => request(t.app.getHttpServer());
    const other = await t.login(OTHER);
    await http().get('/v1/dev/panel').expect(401);
    const res = await http().get('/v1/dev/panel').set(bearer(other.token)).expect(403);
    expect((res.body as { error: { code: string } }).error.code).toBe('DEV_PANEL_FORBIDDEN');
    await http()
      .post('/v1/dev/panel/platform-role')
      .set(bearer(other.token))
      .send({ role: 'SUPER_ADMIN' })
      .expect(403);
    expect((await db.user.findUniqueOrThrow({ where: { phone: OTHER } })).platformRole).toBe(
      'USER',
    );
  });

  it('no routes at all without DEV_PANEL_PHONES', async () => {
    const me = await off.login(TESTER);
    await request(off.app.getHttpServer()).get('/v1/dev/panel/config').expect(404);
    await request(off.app.getHttpServer()).get('/v1/dev/panel').set(bearer(me.token)).expect(404);
  });
});
