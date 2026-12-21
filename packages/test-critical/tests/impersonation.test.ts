// Critical test — ADR 0081: a SUPER_ADMIN (with step-up) may sign in as a user or a shop's owner.
// The session is read-only, hides the user's private data (CLAUDE.md rule 7), never reaches the
// console, ends at once on exit, refuses staff targets, and is audited under the real admin.
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let api: TestApi;
let db: PrismaClient;
let admin: { token: string; userId: string };
let cookie: string;
let owner: { token: string; userId: string };
let shopId: string;

interface Res {
  status: number;
  body: Record<string, unknown>;
}

async function call(
  method: string,
  path: string,
  opts: { token: string; body?: unknown; cookie?: string },
): Promise<Res> {
  const headers: Record<string, string> = { authorization: `Bearer ${opts.token}` };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${api.baseUrl}${path}`, {
    method,
    headers,
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : {}) as Record<string, unknown> };
}

const errorCode = (r: Res) => (r.body.error as { code?: string } | undefined)?.code;
const reason = { reason: 'بررسی تیکت پشتیبانی' };

async function impersonateShop(): Promise<{ accessToken: string; userId: string }> {
  const res = await call('POST', `/v1/admin/shops/${shopId}/impersonate`, {
    token: admin.token,
    cookie,
    body: reason,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body as { accessToken: string; userId: string };
}

beforeAll(async () => {
  api = await startTestApi({ databaseUrl: inject('databaseUrl'), redisUrl: inject('redisUrl') });
  db = createPrismaClient(inject('databaseUrl'));
  admin = await api.login('+989120008801');
  await api.setPlatformRole(admin.userId, 'SUPER_ADMIN');
  cookie = await api.adminLogin(admin.userId);
  owner = await api.login('+989120008802');
  const shop = await db.shop.create({
    data: { slug: `imp-shop-${Date.now().toString(36)}`, name: 'فروشگاه آزمون' },
  });
  shopId = shop.id;
  await db.shopMember.create({ data: { shopId, userId: owner.userId, role: 'OWNER' } });
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('impersonation (ADR 0081)', () => {
  it('only SUPER_ADMIN may start it', async () => {
    const support = await api.login('+989120008803');
    await api.setPlatformRole(support.userId, 'SUPPORT');
    const supportCookie = await api.adminLogin(support.userId);
    const bySupport = await call('POST', `/v1/admin/shops/${shopId}/impersonate`, {
      token: support.token,
      cookie: supportCookie,
      body: reason,
    });
    expect(bySupport.status).toBe(403);
    expect(errorCode(bySupport)).toBe('PLATFORM_FORBIDDEN');

    const byOwner = await call('POST', `/v1/admin/users/${admin.userId}/impersonate`, {
      token: owner.token,
      body: reason,
    });
    expect(byOwner.status).toBe(403);

    // ADR 0083: no step-up; the console session of a SUPER_ADMIN is enough.
    await api.dropStepUp(admin.userId);
    const noStepUp = await call('POST', `/v1/admin/shops/${shopId}/impersonate`, {
      token: admin.token,
      cookie,
      body: reason,
    });
    expect(noStepUp.status).toBe(200);
    cookie = await api.adminLogin(admin.userId);
  });

  it('refuses staff targets and needs a reason', async () => {
    const support = await api.login('+989120008804');
    await api.setPlatformRole(support.userId, 'SUPPORT');
    const staff = await call('POST', `/v1/admin/users/${support.userId}/impersonate`, {
      token: admin.token,
      cookie,
      body: reason,
    });
    expect(errorCode(staff)).toBe('IMPERSONATION_TARGET_FORBIDDEN');
    const self = await call('POST', `/v1/admin/users/${admin.userId}/impersonate`, {
      token: admin.token,
      cookie,
      body: reason,
    });
    expect(errorCode(self)).toBe('IMPERSONATION_TARGET_FORBIDDEN');
    const empty = await call('POST', `/v1/admin/users/${owner.userId}/impersonate`, {
      token: admin.token,
      cookie,
      body: { reason: '' },
    });
    expect(empty.status).toBe(400);
  });

  it('sees what the owner sees, changes nothing, and never reaches private data or the console', async () => {
    const imp = await impersonateShop();
    expect(imp.userId).toBe(owner.userId);
    const token = imp.accessToken;

    const me = await call('GET', '/v1/me', { token });
    expect(me.status).toBe(200);
    expect(me.body.id).toBe(owner.userId);
    expect(me.body.impersonation).toMatchObject({ adminId: admin.userId, shopId });

    const shop = await call('GET', `/v1/shops/${shopId}`, { token });
    expect(shop.status).toBe(200);

    const rename = await call('PATCH', `/v1/shops/${shopId}`, { token, body: { name: 'تغییر' } });
    expect(rename.status).toBe(403);
    expect(errorCode(rename)).toBe('IMPERSONATION_READ_ONLY');
    expect((await db.shop.findUniqueOrThrow({ where: { id: shopId } })).name).toBe('فروشگاه آزمون');

    const history = await call('GET', '/v1/me/tryon-history', { token });
    expect(history.status).toBe(403);
    expect(errorCode(history)).toBe('IMPERSONATION_PRIVATE');

    // The token names the owner (role USER), so the console refuses it, even with the cookie.
    const consoleRes = await call('GET', '/v1/admin/shops', { token, cookie });
    expect(consoleRes.status).toBe(403);
  });

  it('exit ends the token at once; start and end are audited under the real admin', async () => {
    const since = new Date();
    await new Promise((r) => setTimeout(r, 5));
    const { accessToken: token } = await impersonateShop();
    expect((await call('POST', '/v1/auth/impersonation/end', { token })).status).toBe(204);
    const after = await call('GET', '/v1/me', { token });
    expect(after.status).toBe(401);
    expect(errorCode(after)).toBe('IMPERSONATION_EXPIRED');

    const rows = await db.auditLog.findMany({
      where: {
        action: { in: ['IMPERSONATION_STARTED', 'IMPERSONATION_ENDED'] },
        createdAt: { gt: since },
      },
      select: { action: true, actorUserId: true, targetId: true, shopId: true },
      orderBy: { createdAt: 'asc' },
    });
    expect(rows).toEqual([
      {
        action: 'IMPERSONATION_STARTED',
        actorUserId: admin.userId,
        targetId: owner.userId,
        shopId,
      },
      { action: 'IMPERSONATION_ENDED', actorUserId: admin.userId, targetId: owner.userId, shopId },
    ]);
  });

  it('dies when the admin loses SUPER_ADMIN', async () => {
    const { accessToken: token } = await impersonateShop();
    await api.setPlatformRole(admin.userId, 'SUPPORT');
    const res = await call('GET', '/v1/me', { token });
    expect(errorCode(res)).toBe('IMPERSONATION_EXPIRED');
    await api.setPlatformRole(admin.userId, 'SUPER_ADMIN');
  });
});
