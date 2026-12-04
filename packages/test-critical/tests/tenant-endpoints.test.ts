// Critical test — docs/05 §2.3 and docs/04 (Tenant): a member of shop A has no path to shop B's
// data through any seller endpoint. The endpoint list is read from the running API's own routes,
// so a new route is covered (or fails the guard check) without editing this file.
import { type RouteInfo, type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Routes that are deliberately not scoped to one shop. Anything else must be a seller route
 * (`:shopId` + @ShopRole); adding a route here is a reviewed decision.
 */
const NOT_SHOP_SCOPED = new Set([
  'GET /v1/health',
  'POST /v1/auth/otp/request',
  'POST /v1/auth/otp/verify',
  'POST /v1/auth/refresh',
  'POST /v1/auth/logout',
  'GET /v1/me',
  'GET /v1/dev/sms-outbox',
  'POST /v1/shops',
  'GET /v1/shops/mine',
  'GET /v1/shops/slug-availability',
]);

let api: TestApi;
let db: PrismaClient;
let attacker: { token: string; userId: string };
let shopA: string;
let victim: { shopId: string; ownerId: string; editorId: string };

async function call(
  method: string,
  path: string,
  token: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const headers: Record<string, string> = { authorization: `Bearer ${token}` };
  let payload: FormData | string | undefined;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${api.baseUrl}${path}`, { method, headers, body: payload });
  const text = await res.text();
  return { status: res.status, json: text ? (JSON.parse(text) as unknown) : null };
}

/** A body that would succeed if the guard let it through, so a leak would show as a change. */
function bodyFor(route: RouteInfo): unknown {
  switch (`${route.method} ${route.path}`) {
    case 'PATCH /v1/shops/:shopId':
      return { name: 'hacked', slug: 'hacked-slug', brandColor: '#000000' };
    case 'POST /v1/shops/:shopId/members':
      return { phone: '09350000999', role: 'EDITOR' };
    case 'PUT /v1/shops/:shopId/channels':
      return { channels: [{ type: 'TELEGRAM', value: '@attacker' }] };
    case 'POST /v1/shops/:shopId/logo': {
      const form = new FormData();
      form.append('file', new Blob([PNG], { type: 'image/png' }), 'x.png');
      return form;
    }
    default:
      return route.method === 'GET' || route.method === 'DELETE' ? undefined : {};
  }
}

async function snapshot(shopId: string) {
  return {
    shop: await db.shop.findUniqueOrThrow({ where: { id: shopId } }),
    channels: await db.messengerChannel.findMany({
      where: { shopId },
      orderBy: { position: 'asc' },
    }),
    members: await db.shopMember.findMany({ where: { shopId }, orderBy: { userId: 'asc' } }),
    audit: await db.auditLog.count({ where: { shopId } }),
  };
}

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));

  attacker = await api.login('+989350000001');
  const owner = await api.login('+989350000002');
  const editor = await api.login('+989350000003');

  const a = await call('POST', '/v1/shops', attacker.token, {
    name: 'فروشگاه الف',
    slug: 'iso-shop-a',
  });
  expect(a).toMatchObject({ status: 201 });
  shopA = (a.json as { id: string }).id;
  const b = await call('POST', '/v1/shops', owner.token, { name: 'فروشگاه ب', slug: 'iso-shop-b' });
  expect(b).toMatchObject({ status: 201 });
  const shopB = (b.json as { id: string }).id;
  const invited = await call('POST', `/v1/shops/${shopB}/members`, owner.token, {
    phone: '09350000003',
    role: 'EDITOR',
  });
  expect(invited).toMatchObject({ status: 201 });
  const channels = await call('PUT', `/v1/shops/${shopB}/channels`, owner.token, {
    channels: [{ type: 'WHATSAPP', value: '09121234567' }],
  });
  expect(channels.status).toBe(200);
  victim = { shopId: shopB, ownerId: owner.userId, editorId: editor.userId };
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('Tenant isolation over HTTP (all seller endpoints)', () => {
  it('every route is either a seller route with @ShopRole or an explicitly listed exception', () => {
    const routes = api.routes();
    expect(routes.length).toBeGreaterThan(NOT_SHOP_SCOPED.size);
    for (const r of routes) {
      const key = `${r.method} ${r.path}`;
      if (NOT_SHOP_SCOPED.has(key)) {
        expect({ key, shopRole: r.shopRole }).toEqual({ key, shopRole: null });
        continue;
      }
      expect({ key, scoped: r.path.startsWith('/v1/shops/:shopId') }).toEqual({
        key,
        scoped: true,
      });
      expect({ key, shopRole: r.shopRole !== null, guard: r.shopRoleGuard }).toEqual({
        key,
        shopRole: true,
        guard: true,
      });
    }
  });

  it('covers at least the M1.2 seller endpoints', () => {
    const keys = api.routes().map((r) => `${r.method} ${r.path}`);
    for (const expected of [
      'GET /v1/shops/:shopId',
      'PATCH /v1/shops/:shopId',
      'POST /v1/shops/:shopId/logo',
      'DELETE /v1/shops/:shopId/logo',
      'GET /v1/shops/:shopId/members',
      'POST /v1/shops/:shopId/members',
      'DELETE /v1/shops/:shopId/members/:userId',
      'GET /v1/shops/:shopId/channels',
      'PUT /v1/shops/:shopId/channels',
    ]) {
      expect(keys).toContain(expected);
    }
  });

  it('a member of shop A gets 404 SHOP_NOT_FOUND on every seller route of shop B, and B is unchanged', async () => {
    const before = await snapshot(victim.shopId);
    const seller = api.routes().filter((r) => r.path.startsWith('/v1/shops/:shopId'));
    expect(seller.length).toBeGreaterThan(0);
    for (const route of seller) {
      const path = route.path.replace(/:(\w+)/g, (_, name: string) =>
        name === 'shopId' ? victim.shopId : name === 'userId' ? victim.editorId : 'x',
      );
      const res = await call(route.method, path, attacker.token, bodyFor(route));
      expect({
        route: `${route.method} ${route.path}`,
        status: res.status,
        json: res.json,
      }).toEqual({
        route: `${route.method} ${route.path}`,
        status: 404,
        json: { error: expect.objectContaining({ code: 'SHOP_NOT_FOUND' }) as unknown },
      });
    }
    expect(await snapshot(victim.shopId)).toEqual(before);
  });

  it('shop A’s own routes still work for its owner (the 404s above are isolation, not breakage)', async () => {
    const res = await call('GET', `/v1/shops/${shopA}`, attacker.token);
    expect(res.status).toBe(200);
    const channels = await call('PUT', `/v1/shops/${shopA}/channels`, attacker.token, {
      channels: [{ type: 'TELEGRAM', value: '@shop_a_tg' }],
    });
    expect(channels.status).toBe(200);
  });

  it('GET /v1/shops/mine never lists another shop', async () => {
    const res = await call('GET', '/v1/shops/mine', attacker.token);
    const ids = (res.json as { shops: { id: string }[] }).shops.map((s) => s.id);
    expect(ids).toEqual([shopA]);
  });
});
