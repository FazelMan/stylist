/* eslint-disable @typescript-eslint/unbound-method -- guard checks handler metadata without invoking the handler */
import { createHash } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ADMIN_SESSION_COOKIE } from '@stylist/contracts';
import { describe, it, expect, vi } from 'vitest';
import type { Request, Response } from 'express';
import { AdminAuthService, BETA_DEVICE_SECONDS } from '../../src/modules/admin/admin-auth.service';
import { AdminAuthController } from '../../src/modules/admin/admin.controller';
import { PlatformRoleGuard } from '../../src/modules/admin/admin.guards';
import { PrivateBetaController } from '../../src/modules/admin/private-beta.controller';
import { AdminCreditsController } from '../../src/modules/admin/admin-credits.controller';
import { encryptSecret, newTotpSecret, totp } from '../../src/modules/admin/totp';
import type { UsersService } from '../../src/modules/auth';
import type { AuditService } from '../../src/modules/audit';
import { MemoryRedis } from '../helpers/memory-redis';
import { testEnv } from '../helpers/env';

const OWNER_PHONE = '+989120000001';

function setup() {
  const env = testEnv({
    PRIVATE_BETA_OWNER_SHA256: createHash('sha256').update('owner').digest('hex'),
    // ADR 0083: the owner's phone is the only one asked for TOTP at console login.
    FEATURE_ADMIN_PHONES_SHA256: createHash('sha256').update(OWNER_PHONE).digest('hex'),
    // A short console session, so the trusted fitting browser is seen to outlive it.
    ADMIN_SESSION_IDLE_SECONDS: '1800',
  });
  const secret = newTotpSecret();
  const users = {
    platformRole: () => Promise.resolve('SUPER_ADMIN'),
    totpSecretEnc: () => Promise.resolve(encryptSecret(secret, String(env.TOTP_ENC_KEY))),
    getById: (id: string) => Promise.resolve({ id, name: null, platformRole: 'SUPER_ADMIN' }),
    adminGet: (id: string) =>
      Promise.resolve({ id, phone: id === 'owner' ? OWNER_PHONE : '+989120000002' }),
  } as unknown as UsersService;
  const redis = new MemoryRedis();
  const service = new AdminAuthService(
    users,
    redis,
    { record: vi.fn() } as unknown as AuditService,
    env,
  );
  const controller = new AdminAuthController(service, users, env);
  const guard = new PlatformRoleGuard(new Reflector(), service, env);
  const check = (handler: unknown, token: string, sub = 'owner') =>
    guard.canActivate({
      getHandler: () => handler,
      switchToHttp: () => ({
        getRequest: () => ({ auth: { sub }, cookies: { [ADMIN_SESSION_COOKIE]: token } }),
      }),
    } as ExecutionContext);
  return { service, redis, controller, check, code: totp(secret), env };
}
describe('trusted private fitting browser', () => {
  it('allows only the fitting flow after the normal console expires, up to 30 days absolute', async () => {
    const { service, redis, check, code, env } = setup();
    const { token } = await service.login('owner', code, {}, true);
    expect(redis.keys().join()).not.toContain(token);
    await expect(service.login('owner', code, {}, true)).rejects.toMatchObject({
      code: 'TOTP_INVALID',
    });
    const beta = PrivateBetaController.prototype;
    redis.advance(env.ADMIN_STEP_UP_TTL_SECONDS + 1);
    await expect(check(beta.prepare, token)).resolves.toBe(true);
    // ADR 0083: no step-up; a change works for as long as the console session lives.
    await expect(check(AdminCreditsController.prototype.grant, token)).resolves.toBe(true);
    redis.advance(env.ADMIN_SESSION_IDLE_SECONDS + 1);
    await expect(check(beta.upload, token)).resolves.toBe(true);
    await expect(check(beta.keep, token)).resolves.toBe(true);
    await expect(check(beta.forget, token)).rejects.toMatchObject({
      code: 'ADMIN_SESSION_REQUIRED',
    });
    await expect(check(beta.clear, token)).rejects.toMatchObject({
      code: 'ADMIN_SESSION_REQUIRED',
    });
    await expect(check(AdminCreditsController.prototype.grant, token)).rejects.toMatchObject({
      code: 'ADMIN_SESSION_REQUIRED',
    });
    await expect(check(beta.upload, token, 'different')).rejects.toMatchObject({
      code: 'ADMIN_SESSION_REQUIRED',
    });
    await expect(check(beta.upload, 'wrong')).rejects.toMatchObject({
      code: 'ADMIN_SESSION_REQUIRED',
    });
    redis.advance(BETA_DEVICE_SECONDS - redis.nowMs / 1000 - 1);
    expect((await service.status('owner', token)).betaDevice?.userId).toBe('owner');
    await expect(check(beta.gallery, token)).resolves.toBe(true);
    redis.advance(1);
    await expect(check(beta.gallery, token)).rejects.toMatchObject({
      code: 'ADMIN_SESSION_REQUIRED',
    });
  });
  it('requires opt-in and an eligible owner with an existing valid factor', async () => {
    const { service, code } = setup();
    await expect(service.login('other', code, {}, true)).rejects.toMatchObject({
      code: 'PLATFORM_FORBIDDEN',
    });
    const { token } = await service.login('owner', code, {});
    expect(await service.betaUntil(token, 'owner')).toBeUndefined();
    expect((await service.status('other')).canRememberBeta).toBeUndefined();
  });
  it('revokes on logout and limits cookie persistence', async () => {
    const { controller, service, code } = setup();
    const cookie = vi.fn();
    await controller.login(
      { sub: 'owner', role: 'SUPER_ADMIN' },
      { code, rememberBeta: true },
      { get: () => undefined } as unknown as Request,
      { cookie } as unknown as Response,
    );
    expect(cookie).toHaveBeenCalledWith(
      ADMIN_SESSION_COOKIE,
      expect.any(String),
      expect.objectContaining({
        httpOnly: true,
        sameSite: 'strict',
        secure: true,
        path: '/v1/admin',
        maxAge: 2592000000,
      }),
    );
    const token = String(cookie.mock.calls[0]?.[1]);
    expect(await service.betaUntil(token, 'owner')).toBeDefined();
    await service.logout(token, 'owner', {});
    expect(await service.betaUntil(token, 'owner')).toBeUndefined();
  });
});

import { AuthController } from '../../src/modules/auth/auth.controller';
it('password entry opens only the private fitting room for its owner', async () => {
  const { env, service, redis, check } = setup();
  const cookie = vi.fn();
  const passwords = {
    login: vi.fn().mockResolvedValue({ id: 'owner', platformRole: 'SUPER_ADMIN' }),
  };
  const controller = new AuthController(
    env,
    {} as never,
    passwords as never,
    { issue: vi.fn().mockResolvedValue({ token: 'refresh', expiresAt: new Date() }) } as never,
    { sign: vi.fn().mockResolvedValue('token') } as never,
    redis,
    {} as never,
    {} as never,
  );
  const login = () =>
    controller.passwordLogin(
      { phone: '09120000000', password: 'unit-credential' },
      {} as unknown as Request,
      { cookie } as unknown as Response,
    );
  await login();
  const token = String(cookie.mock.calls.find((c) => c[0] === ADMIN_SESSION_COOKIE)?.[1]);
  expect(token.startsWith('fit.')).toBe(true);
  expect(await service.touchSession(token, 'owner')).toBe(false);
  expect(await service.hasStepUp('owner')).toBe(false);
  await expect(check(PrivateBetaController.prototype.prepare, token)).resolves.toBe(true);
  for (const handler of [
    AdminCreditsController.prototype.grant,
    AdminAuthController.prototype.me,
    PrivateBetaController.prototype.forget,
  ])
    await expect(check(handler, token)).rejects.toMatchObject({ code: 'ADMIN_SESSION_REQUIRED' });
  await login();
  expect(await service.betaUntil(token, 'owner')).toBeUndefined();
  cookie.mockClear();
  passwords.login.mockResolvedValue({ id: 'other', platformRole: 'SUPER_ADMIN' });
  await login();
  expect(cookie.mock.calls.some((c) => c[0] === ADMIN_SESSION_COOKIE)).toBe(false);
});

describe('two-factor only at the owner console login (ADR 0083)', () => {
  it('asks the owner for a TOTP code and nobody else', async () => {
    const { service, code } = setup();
    expect((await service.status('owner')).totpRequired).toBe(true);
    expect((await service.status('other')).totpRequired).toBe(false);
    await expect(service.login('owner', undefined, {})).rejects.toMatchObject({
      code: 'TOTP_INVALID',
    });
    await expect(service.login('owner', '000000', {})).rejects.toMatchObject({
      code: 'TOTP_INVALID',
    });
    await expect(service.login('owner', code, {})).resolves.toHaveProperty('token');
    // Anyone else enters without a code (a code sent anyway is ignored).
    await expect(service.login('other', undefined, {})).resolves.toHaveProperty('token');
  });

  it('never asks again after login: a change passes without a step-up', async () => {
    const { service, check } = setup();
    const { token } = await service.login('other', undefined, {}, false);
    await expect(check(AdminCreditsController.prototype.grant, token, 'other')).resolves.toBe(true);
    expect((await service.me('other')).stepUpUntil).toBeNull();
  });

  it('a console login lasts one month by default, and its cookie too', async () => {
    const env = testEnv();
    expect(env.ADMIN_SESSION_IDLE_SECONDS).toBe(30 * 24 * 3600);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(30);
    const { controller } = setup();
    const cookie = vi.fn();
    await controller.login(
      { sub: 'other', role: 'SUPER_ADMIN' },
      {},
      { get: () => undefined } as unknown as Request,
      { cookie } as unknown as Response,
    );
    expect(cookie).toHaveBeenCalledWith(
      ADMIN_SESSION_COOKIE,
      expect.any(String),
      expect.objectContaining({ maxAge: 1800 * 1000 }),
    );
  });
});
