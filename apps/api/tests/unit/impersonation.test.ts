import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ImpersonationService } from '../../src/modules/auth/impersonation.service';
import { TokenService } from '../../src/modules/auth/token.service';
import { testEnv } from '../helpers/env';
import { MemoryRedis } from '../helpers/memory-redis';

type Role = 'USER' | 'SUPPORT' | 'SUPER_ADMIN';

function setup() {
  const roles = new Map<string, Role>([
    ['admin', 'SUPER_ADMIN'],
    ['support', 'SUPPORT'],
    ['buyer', 'USER'],
  ]);
  const users = {
    platformRole: vi.fn((id: string) => Promise.resolve(roles.get(id) ?? null)),
    getById: vi.fn((id: string) =>
      Promise.resolve({ id, phone: '09120000000', name: 'مدیر', platformRole: roles.get(id) }),
    ),
  };
  const audit = { record: vi.fn().mockResolvedValue(undefined) };
  const redis = new MemoryRedis();
  const tokens = new TokenService(testEnv());
  const service = new ImpersonationService(tokens, users as never, redis, audit as never);
  return { roles, users, audit, redis, tokens, service };
}

const start = (s: ReturnType<typeof setup>, userId = 'buyer', now = new Date()) =>
  s.service.start(
    {
      adminId: 'admin',
      userId,
      shopId: null,
      reason: 'بررسی گزارش خطا',
      client: { ip: '1.2.3.4' },
    },
    now,
  );

describe('ImpersonationService (ADR 0081)', () => {
  let s: ReturnType<typeof setup>;
  beforeEach(() => {
    s = setup();
  });

  it('issues a 30-minute token for the user that names the real admin, and audits it', async () => {
    const t0 = new Date('2026-12-21T10:00:00Z');
    const out = await start(s, 'buyer', t0);
    expect(out.expiresAt).toBe('2026-12-21T10:30:00.000Z');
    const claims = await s.tokens.verify(out.accessToken, t0);
    expect(claims).toMatchObject({ sub: 'buyer', role: 'USER', imp: 'admin' });
    await expect(
      s.tokens.verify(out.accessToken, new Date(t0.getTime() + 1801_000)),
    ).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    expect(s.audit.record).toHaveBeenCalledTimes(1);
    expect(s.audit.record.mock.calls[0]?.[0]).toMatchObject({
      actorUserId: 'admin',
      action: 'IMPERSONATION_STARTED',
      targetId: 'buyer',
      meta: { reason: 'بررسی گزارش خطا', minutes: 30 },
    });
  });

  it('refuses staff targets, oneself and unknown users', async () => {
    await expect(start(s, 'support')).rejects.toMatchObject({
      code: 'IMPERSONATION_TARGET_FORBIDDEN',
    });
    await expect(start(s, 'admin')).rejects.toMatchObject({
      code: 'IMPERSONATION_TARGET_FORBIDDEN',
    });
    await expect(start(s, 'nobody')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(s.audit.record).not.toHaveBeenCalled();
  });

  it('allows reads, blocks every change and the user’s private data', async () => {
    const claims = await s.tokens.verify((await start(s)).accessToken);
    await expect(s.service.enforce(claims, 'GET', '/v1/me')).resolves.toBeDefined();
    await expect(s.service.enforce(claims, 'GET', '/v1/shops/x/products')).resolves.toBeDefined();
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      await expect(s.service.enforce(claims, method, '/v1/shops/x/products')).rejects.toMatchObject(
        { code: 'IMPERSONATION_READ_ONLY' },
      );
    }
    for (const path of ['/v1/me/tryon-history', '/v1/me/closet/abc', '/v1/me/family']) {
      await expect(s.service.enforce(claims, 'GET', path)).rejects.toMatchObject({
        code: 'IMPERSONATION_PRIVATE',
      });
    }
    // A look-alike path is not caught by the prefix.
    await expect(s.service.enforce(claims, 'GET', '/v1/me/closetx')).resolves.toBeDefined();
  });

  it('ending the session revokes the token at once and is audited once', async () => {
    const claims = await s.tokens.verify((await start(s)).accessToken);
    await expect(
      s.service.enforce(claims, 'POST', '/v1/auth/impersonation/end'),
    ).resolves.toBeDefined();
    await s.service.end(claims, {});
    await s.service.end(claims, {});
    await expect(s.service.enforce(claims, 'GET', '/v1/me')).rejects.toMatchObject({
      code: 'IMPERSONATION_EXPIRED',
    });
    const ended = s.audit.record.mock.calls.filter(
      ([e]) => (e as { action: string }).action === 'IMPERSONATION_ENDED',
    );
    expect(ended).toHaveLength(1);
  });

  it('dies with the Redis session and when the admin loses SUPER_ADMIN', async () => {
    const claims = await s.tokens.verify((await start(s)).accessToken);
    s.roles.set('admin', 'SUPPORT');
    await expect(s.service.enforce(claims, 'GET', '/v1/me')).rejects.toMatchObject({
      code: 'IMPERSONATION_EXPIRED',
    });
    s.roles.set('admin', 'SUPER_ADMIN');
    // The session key was dropped, so restoring the role does not revive it.
    await expect(s.service.enforce(claims, 'GET', '/v1/me')).rejects.toMatchObject({
      code: 'IMPERSONATION_EXPIRED',
    });

    const other = await s.tokens.verify((await start(s)).accessToken);
    s.redis.advance(1801);
    await expect(s.service.enforce(other, 'GET', '/v1/me')).rejects.toMatchObject({
      code: 'IMPERSONATION_EXPIRED',
    });
  });

  it('a token whose session belongs to someone else is not accepted', async () => {
    const claims = await s.tokens.verify((await start(s)).accessToken);
    await expect(
      s.service.enforce({ ...claims, sub: 'someone-else' }, 'GET', '/v1/me'),
    ).rejects.toMatchObject({ code: 'IMPERSONATION_EXPIRED' });
  });

  it('banner info names the admin; ordinary tokens get none', async () => {
    const claims = await s.tokens.verify((await start(s)).accessToken);
    await expect(s.service.info(claims)).resolves.toMatchObject({
      adminId: 'admin',
      adminName: 'مدیر',
      shopId: null,
    });
    await expect(s.service.info({ sub: 'buyer', role: 'USER' })).resolves.toBeUndefined();
  });
});

describe('TokenService impersonation claims', () => {
  it('never trusts half of the pair', async () => {
    const tokens = new TokenService(testEnv());
    const jwt = await tokens.sign({ sub: 'u', role: 'USER', imp: 'admin' });
    // `imp` without `sid` is dropped at signing, so the token is an ordinary one.
    await expect(tokens.verify(jwt)).resolves.toEqual({ sub: 'u', role: 'USER' });
  });
});
