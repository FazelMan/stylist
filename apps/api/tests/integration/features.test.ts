// ADR 0074: feature switches per platform, shop and user. Only shop and user switches are changed
// here, so the global values that the other test files rely on stay as they are.
import { createHash } from 'node:crypto';
import type { AdminFeaturesView, ShopFeatures } from '@stylist/contracts';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { type TestApp, startApp } from './app';

let t: TestApp;
let db: PrismaClient;
let phone = 9_740_000;
const nextPhone = () => `+98912${String((phone += 1))}`;
const as = (who: { token: string; cookie: string }) => ({
  authorization: `Bearer ${who.token}`,
  cookie: who.cookie,
});
const allowedPhone = nextPhone();
let allowed: { userId: string; token: string; cookie: string };
let otherSuper: { userId: string; token: string; cookie: string };
let support: { userId: string; token: string; cookie: string };
let owner: { userId: string; token: string };
let shopId: string;

beforeAll(async () => {
  t = await startApp({
    FEATURE_ADMIN_PHONES_SHA256: createHash('sha256').update(allowedPhone).digest('hex'),
  });
  db = createPrismaClient(inject('databaseUrl'));
  allowed = await t.admin(allowedPhone, 'SUPER_ADMIN');
  otherSuper = await t.admin(nextPhone(), 'SUPER_ADMIN');
  support = await t.admin(nextPhone(), 'SUPPORT');
  owner = await t.login(nextPhone());
  const shop = await request(t.app.getHttpServer())
    .post('/v1/shops')
    .set('authorization', `Bearer ${owner.token}`)
    .send({ name: 'فروشگاه کلید', slug: 'feature-switch-shop' })
    .expect(201);
  shopId = (shop.body as { id: string }).id;
});
afterAll(async () => {
  await t.app.close();
  await db.$disconnect();
});

const http = () => request(t.app.getHttpServer());
const change = (who: { token: string; cookie: string }, body: object) =>
  http().put('/v1/admin/features').set(as(who)).send(body);
const shopSwitch = (feature: string, enabled: boolean | null) => ({
  feature,
  target: { kind: 'SHOP', id: shopId },
  enabled,
});

describe('feature switches (ADR 0074)', () => {
  it('support reads the registry with readiness and details, but cannot edit', async () => {
    const view = (await http().get('/v1/admin/features').set(as(support)).expect(200))
      .body as AdminFeaturesView;
    const dress = view.features.find((f) => f.key === 'studio.dress');
    expect(dress).toMatchObject({ readiness: 'BETA', defaultOn: false, enforced: true });
    expect(dress?.missing.length).toBeGreaterThan(0);
    expect(view.features.find((f) => f.key === 'tryon')).toMatchObject({
      readiness: 'NOT_READY',
      defaultOn: false,
    });
    expect(view.shops.some((s) => s.id === shopId)).toBe(true);
    expect(view.canEdit).toBe(false);
    await change(support, shopSwitch('studio.dress', true)).expect(403);
  });

  it('only the designated super admin may change a switch', async () => {
    const other = await change(otherSuper, shopSwitch('studio.dress', false)).expect(403);
    expect((other.body as { error: { code: string } }).error.code).toBe('FEATURE_ADMIN_ONLY');
    const view = (await change(allowed, shopSwitch('studio.dress', false)).expect(200))
      .body as AdminFeaturesView;
    expect(view.canEdit).toBe(true);
    expect(view.shops.find((s) => s.id === shopId)?.switches).toEqual({ 'studio.dress': false });
    const audit = await db.auditLog.findFirst({
      where: { actorUserId: allowed.userId, action: 'SETTINGS_CHANGED', shopId },
      orderBy: { createdAt: 'desc' },
    });
    expect(audit?.meta).toMatchObject({ feature: 'studio.dress', target: 'SHOP', after: false });
  });

  it('a switched-off shop is refused before any job or credit', async () => {
    const before = await db.job.count({ where: { shopId } });
    const res = await http()
      .post(`/v1/shops/${shopId}/studio/jobs`)
      .set('authorization', `Bearer ${owner.token}`)
      .send({
        tool: 'DRESS',
        productId: 'cmissingproduct000000000',
        personaId: 'public-persona-f3',
      })
      .expect(403);
    expect((res.body as { error: { code: string } }).error.code).toBe('FEATURE_DISABLED');
    expect(await db.job.count({ where: { shopId } })).toBe(before);
    const mine = (
      await http()
        .get(`/v1/shops/${shopId}/features`)
        .set('authorization', `Bearer ${owner.token}`)
        .expect(200)
    ).body as ShopFeatures;
    expect(mine.features['studio.dress']).toBe(false);
    expect(mine.features).not.toHaveProperty('publicSearch');
  });

  it('removing the shop switch returns to the global value; bad targets are refused', async () => {
    const view = (await change(allowed, shopSwitch('studio.dress', null)).expect(200))
      .body as AdminFeaturesView;
    expect(view.shops.find((s) => s.id === shopId)?.switches).toEqual({});
    // publicSearch has no shop switch; an unknown shop is not stored.
    await change(allowed, shopSwitch('publicSearch', false)).expect(400);
    await change(allowed, {
      feature: 'studio.dress',
      target: { kind: 'SHOP', id: 'no-such-shop' },
      enabled: true,
    }).expect(404);
    await change(allowed, { feature: 'tryon', target: { kind: 'GLOBAL' }, enabled: null }).expect(
      400,
    );
  });

  it('a user switch lists the user and turns try-on off for that buyer', async () => {
    const view = (
      await change(allowed, {
        feature: 'tryon',
        target: { kind: 'USER', id: owner.userId },
        enabled: false,
      }).expect(200)
    ).body as AdminFeaturesView;
    expect(view.users.find((u) => u.id === owner.userId)?.switches).toEqual({ tryon: false });
    await change(allowed, {
      feature: 'studio.dress',
      target: { kind: 'USER', id: owner.userId },
      enabled: true,
    }).expect(400);
  });
});
