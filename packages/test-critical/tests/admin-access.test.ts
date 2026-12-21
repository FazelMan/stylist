// Critical test — docs/07 §6, M1.11, ADR 0083: every /v1/admin route (read from the running API)
// refuses USER, needs a console session (except status, enroll and login), refuses every change
// from SUPPORT, ends the session after one idle month, and honours the IP allowlist. Only the
// owner's phone (FEATURE_ADMIN_PHONES_SHA256) is asked for TOTP, and only at login.
import { createHash, createHmac } from 'node:crypto';
import { type TestApi, startTestApi } from '@stylist/api/testing';
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

/** ADR 0083: the owner's phone, the only console login that asks for TOTP. */
const OWNER_PHONE = '+989120000963';
let api: TestApi;
let db: PrismaClient;
let user: { token: string; userId: string };
let support: { token: string; userId: string };
let superAdmin: { token: string; userId: string };
let supportCookie: string;
let superCookie: string;

function totp(key: Buffer, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const offset = (h[h.length - 1] ?? 0) & 0xf;
  return String((h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

function base32Decode(s: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of s) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

async function call(
  method: string,
  path: string,
  token: string | null,
  opts: { cookie?: string; body?: unknown; base?: string } = {},
) {
  const headers: Record<string, string> = { 'idempotency-key': `k-${Math.random()}` };
  if (token) headers.authorization = `Bearer ${token}`;
  if (opts.cookie) headers.cookie = opts.cookie;
  const body = opts.body ?? (method === 'GET' ? undefined : {});
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${opts.base ?? api.baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: unknown;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed as Record<string, unknown>, headers: res.headers };
}

const adminRoutes = () =>
  api
    .routes()
    .filter((r) => r.path.startsWith('/v1/admin/'))
    .map((r) => ({ ...r, url: r.path.replace(/:[A-Za-z]+/g, 'x') }));
const errorCode = (body: Record<string, unknown>) =>
  (body.error as { code?: string } | undefined)?.code;

beforeAll(async () => {
  api = await startTestApi({
    databaseUrl: inject('databaseUrl'),
    redisUrl: inject('redisUrl'),
    env: { FEATURE_ADMIN_PHONES_SHA256: createHash('sha256').update(OWNER_PHONE).digest('hex') },
  });
  db = createPrismaClient(inject('databaseUrl'));
  user = await api.login('+989120000960');
  support = await api.login('+989120000961');
  superAdmin = await api.login('+989120000962');
  await api.setPlatformRole(support.userId, 'SUPPORT');
  await api.setPlatformRole(superAdmin.userId, 'SUPER_ADMIN');
  supportCookie = await api.adminLogin(support.userId);
  superCookie = await api.adminLogin(superAdmin.userId);
});

afterAll(async () => {
  await db.$disconnect();
  await api.close();
});

describe('console access (docs/07 §6)', () => {
  it('every admin route carries a platform role', () => {
    const routes = adminRoutes();
    expect(routes.length).toBeGreaterThanOrEqual(15);
    for (const r of routes)
      expect({ r: r.path, role: r.platformRole }).not.toEqual({ r: r.path, role: null });
  });

  it('USER gets 403 on every admin route, with or without a cookie; no login gets 401', async () => {
    for (const r of adminRoutes()) {
      const res = await call(r.method, r.url, user.token, { cookie: superCookie });
      expect(res.status, `USER ${r.method} ${r.path}`).toBe(403);
      const anon = await call(r.method, r.url, null);
      expect(anon.status, `anonymous ${r.method} ${r.path}`).toBe(401);
    }
  });

  it('without a console session every route except status, enroll and login is refused', async () => {
    for (const r of adminRoutes()) {
      if (r.adminPreSession) continue;
      // SUPPORT on a SUPER_ADMIN route is refused by role first (403), so check what each may use.
      const who = r.platformRole === 'SUPPORT' ? [support, superAdmin] : [superAdmin];
      for (const w of who) {
        const res = await call(r.method, r.url, w.token);
        expect(res.status, `${r.method} ${r.path}`).toBe(401);
        expect(errorCode(res.body)).toBe('ADMIN_SESSION_REQUIRED');
      }
    }
  });

  it('a session cookie only works with the bearer of the user who opened it', async () => {
    const res = await call('GET', '/v1/admin/auth/me', support.token, { cookie: superCookie });
    expect(res.status).toBe(401);
    const own = await call('GET', '/v1/admin/auth/me', support.token, { cookie: supportCookie });
    expect(own.status).toBe(200);
    expect(own.body).toMatchObject({ role: 'SUPPORT', stepUpUntil: null });
  });

  it('SUPPORT gets 403 on every POST, PUT, PATCH and DELETE except its own session routes', async () => {
    const own = new Set(['/v1/admin/auth/enroll', '/v1/admin/auth/login', '/v1/admin/auth/logout']);
    const changes = adminRoutes().filter((r) => r.method !== 'GET' && !own.has(r.path));
    expect(changes.length).toBeGreaterThanOrEqual(8);
    for (const r of changes) {
      const res = await call(r.method, r.url, support.token, { cookie: supportCookie });
      expect(res.status, `SUPPORT ${r.method} ${r.path}`).toBe(403);
    }
  });

  it('the session lasts one idle month and is renewed by each request', async () => {
    const cookie = await api.adminLogin(support.userId);
    const token = cookie.split('=')[1] ?? '';
    const key = `admin-session:${createHash('sha256').update(token).digest('hex')}`;
    const month = 30 * 24 * 3600;
    expect(await api.redis.ttl(key)).toBeGreaterThan(month - 100);
    // Age the session as if almost a month passed: a request renews it to the full month.
    await api.redis.set(key, support.userId, 'EX', 60);
    expect((await call('GET', '/v1/admin/auth/me', support.token, { cookie })).status).toBe(200);
    expect(await api.redis.ttl(key)).toBeGreaterThan(month - 100);
    // A month idle: Redis drops the key and the next request is refused.
    await api.redis.del(key);
    const res = await call('GET', '/v1/admin/auth/me', support.token, { cookie });
    expect(res.status).toBe(401);
  });

  it('logout ends the session and clears the cookie; login and logout are audited', async () => {
    const cookie = await api.adminLogin(support.userId);
    const out = await call('POST', '/v1/admin/auth/logout', support.token, { cookie });
    expect(out.status).toBe(200);
    expect(out.headers.get('set-cookie') ?? '').toMatch(/stylist_admin=;/);
    expect((await call('GET', '/v1/admin/auth/me', support.token, { cookie })).status).toBe(401);
    expect(
      await db.auditLog.count({ where: { action: 'ADMIN_LOGIN', actorUserId: support.userId } }),
    ).toBeGreaterThanOrEqual(2);
    expect(
      await db.auditLog.count({ where: { action: 'ADMIN_LOGOUT', actorUserId: support.userId } }),
    ).toBe(1);
  });

  it('only the owner is asked for TOTP: anyone else enters without a code', async () => {
    const other = await api.login('+989120000964');
    await api.setPlatformRole(other.userId, 'SUPER_ADMIN');
    const status = await call('GET', '/v1/admin/auth/status', other.token);
    expect(status.body).toEqual({ role: 'SUPER_ADMIN', enrolled: false, totpRequired: false });
    const login = await call('POST', '/v1/admin/auth/login', other.token, { body: {} });
    expect(login.status).toBe(200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    expect(login.headers.get('set-cookie') ?? '').toMatch(/Max-Age=2592000/);
    const me = await call('GET', '/v1/admin/auth/me', other.token, { cookie });
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ role: 'SUPER_ADMIN', stepUpUntil: null });
  });

  it('first owner login sets up TOTP: the secret works once confirmed; a wrong code is refused', async () => {
    const fresh = await api.login(OWNER_PHONE);
    await api.setPlatformRole(fresh.userId, 'SUPPORT');
    const status = await call('GET', '/v1/admin/auth/status', fresh.token);
    expect(status.body).toEqual({ role: 'SUPPORT', enrolled: false, totpRequired: true });
    const noCode = await call('POST', '/v1/admin/auth/login', fresh.token, { body: {} });
    expect(noCode.status).toBe(400);
    const noSecret = await call('POST', '/v1/admin/auth/login', fresh.token, {
      body: { code: '123456' },
    });
    expect(errorCode(noSecret.body)).toBe('TOTP_NOT_ENROLLED');
    const enroll = await call('POST', '/v1/admin/auth/enroll', fresh.token);
    expect(enroll.status).toBe(200);
    const secret = base32Decode(enroll.body.secret as string);
    expect(enroll.body.uri).toMatch(/^otpauth:\/\/totp\//);
    const wrong = await call('POST', '/v1/admin/auth/login', fresh.token, {
      body: { code: '000000' },
    });
    expect(wrong.status).toBe(400);
    const ok = await call('POST', '/v1/admin/auth/login', fresh.token, {
      body: { code: totp(secret) },
    });
    expect(ok.status).toBe(200);
    const setCookie = ok.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).toMatch(/Path=\/v1\/admin/);
    // The same code never works twice, and a second enrollment is refused.
    const replay = await call('POST', '/v1/admin/auth/login', fresh.token, {
      body: { code: totp(secret) },
    });
    expect(replay.status).toBe(400);
    const again = await call('POST', '/v1/admin/auth/enroll', fresh.token);
    expect(errorCode(again.body)).toBe('TOTP_ALREADY_ENROLLED');
    expect((await call('GET', '/v1/admin/auth/status', fresh.token)).body).toEqual({
      role: 'SUPPORT',
      enrolled: true,
      totpRequired: true,
    });
  });

  it('no step-up (ADR 0083): a SUPER_ADMIN change passes on the console session alone', async () => {
    await api.dropStepUp(superAdmin.userId);
    const res = await call('GET', '/v1/admin/auth/me', superAdmin.token, { cookie: superCookie });
    expect(res.body).toMatchObject({ role: 'SUPER_ADMIN', stepUpUntil: null });
    // An invalid change reaches validation: the guard asked for nothing more than the session.
    const change = await call('POST', '/v1/admin/credits/grants', superAdmin.token, {
      cookie: superCookie,
      body: {},
    });
    expect(change.status).toBe(400);
    expect(errorCode(change.body)).toBe('VALIDATION_FAILED');
  });
});

describe('IP allowlist (ADMIN_IP_ALLOWLIST)', () => {
  it('a client outside the list gets 403 on every admin route, even with a session', async () => {
    const restricted = await startTestApi({
      databaseUrl: inject('databaseUrl'),
      redisUrl: inject('redisUrl'),
      env: { ADMIN_IP_ALLOWLIST: '10.20.30.40' },
    });
    try {
      for (const r of adminRoutes()) {
        const res = await call(r.method, r.url, superAdmin.token, {
          cookie: superCookie,
          base: restricted.baseUrl,
        });
        expect(res.status, `${r.method} ${r.path}`).toBe(403);
        expect(errorCode(res.body)).toBe('ADMIN_IP_FORBIDDEN');
      }
      // Other routes are not affected.
      const me = await call('GET', '/v1/me', superAdmin.token, { base: restricted.baseUrl });
      expect(me.status).toBe(200);
    } finally {
      await restricted.close();
    }
  });

  it('a client on the list passes the IP check', async () => {
    const open = await startTestApi({
      databaseUrl: inject('databaseUrl'),
      redisUrl: inject('redisUrl'),
      env: { ADMIN_IP_ALLOWLIST: '127.0.0.1' },
    });
    try {
      const res = await call('GET', '/v1/admin/auth/me', superAdmin.token, {
        cookie: superCookie,
        base: open.baseUrl,
      });
      expect(res.status).toBe(200);
    } finally {
      await open.close();
    }
  });
});
