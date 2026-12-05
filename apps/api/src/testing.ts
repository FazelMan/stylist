// Test entry point (@stylist/api/testing): boots the real API for packages/test-critical.
// Never imported by main.ts; it only wires the same app with test settings.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { MetadataScanner, ModulesContainer } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from './app.factory';
import { loadEnv } from './config/env';
import { PrismaService, type TenantTx } from './infra/prisma.service';
import { SettingsService } from './infra/settings.service';
import { AdminAuthService, type PlatformRoleName } from './modules/admin';
import { TokenService, UsersService } from './modules/auth';
import { ProvenanceService } from './modules/catalog';
import { CreditsService } from './modules/credits';
import { type CreateAiJob, JobsDoneListener, JobsService } from './modules/jobs';
import { SHOP_ROLE_KEY, ShopRoleGuard } from './modules/shops';

export interface RouteInfo {
  method: string;
  /** Full path with Nest parameters, e.g. /v1/shops/:shopId/members/:userId */
  path: string;
  /** Minimum role from @ShopRole, or null when the route has none. */
  shopRole: string | null;
  /** true when ShopRoleGuard is among the route's guards. */
  shopRoleGuard: boolean;
}

export interface TestApi {
  baseUrl: string;
  /** Creates (or finds) a user and returns an access token, without the OTP flow. */
  login(phone: string): Promise<{ userId: string; token: string }>;
  routes(): RouteInfo[];
  /** Runs `fn` in a shop-scoped transaction with the catalog's provenance service (AI write path). */
  withProvenance<T>(
    shopId: string,
    fn: (provenance: ProvenanceService, tx: TenantTx) => Promise<T>,
  ): Promise<T>;
  /** JobsService.createAiJob in a shop transaction (no public endpoint until M1.7, Q86). */
  createAiJob(shopId: string, req: CreateAiJob): Promise<{ id: string; created: boolean }>;
  /** The app's CreditsService instance (to spy on reservations). */
  credits: CreditsService;
  /** Gives a wallet credits through an admin grant (tests that create AI jobs need a balance). */
  fund(owner: { shopId: string } | { userId: string }, amount: number): Promise<void>;
  /** Sets a user's platform role (the CLI path; no HTTP route changes roles). */
  setPlatformRole(userId: string, role: PlatformRoleName): Promise<void>;
  /** Enrolls TOTP for a user and returns the raw secret (as the CLI prints it once). */
  enrollTotp(userId: string): Promise<Buffer>;
  /** The app's settings (tests that change a setting drop the cache). */
  settings: SettingsService;
  /** Runs the finished-job handlers for one job, as the jobs_done listener would. */
  jobFinished(jobId: string): Promise<void>;
  /** JobsService.cancel (the DELETE /v1/jobs/:id path without HTTP). */
  cancelJob(shopId: string, jobId: string): Promise<unknown>;
  close(): Promise<void>;
}

const joinPath = (...parts: unknown[]) =>
  `/${parts
    .flatMap((p): unknown[] => (Array.isArray(p) ? (p as unknown[]) : [p]))
    .filter((p): p is string => typeof p === 'string' && p.length > 0)
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/')}`;

/** Every HTTP route the app registered, read from the controllers' own metadata. */
export function listRoutes(app: NestExpressApplication): RouteInfo[] {
  const scanner = new MetadataScanner();
  const routes: RouteInfo[] = [];
  for (const mod of app.get(ModulesContainer).values()) {
    for (const wrapper of mod.controllers.values()) {
      const metatype = wrapper.metatype as (abstract new (...args: never[]) => unknown) | null;
      if (!metatype) continue;
      const proto = metatype.prototype as Record<string, unknown>;
      const base: unknown = Reflect.getMetadata(PATH_METADATA, metatype);
      for (const name of scanner.getAllMethodNames(proto)) {
        const handler = proto[name];
        if (typeof handler !== 'function') continue;
        const path: unknown = Reflect.getMetadata(PATH_METADATA, handler);
        if (path === undefined) continue;
        const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
        const guards = (Reflect.getMetadata(GUARDS_METADATA, handler) ?? []) as unknown[];
        const shopRole: unknown = Reflect.getMetadata(SHOP_ROLE_KEY, handler);
        routes.push({
          method: method ?? 'UNKNOWN',
          path: joinPath(base, path),
          shopRole: typeof shopRole === 'string' ? shopRole : null,
          shopRoleGuard: guards.includes(ShopRoleGuard),
        });
      }
    }
  }
  return routes;
}

export async function startTestApi(options: {
  databaseUrl: string;
  redisUrl: string;
}): Promise<TestApi> {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: options.databaseUrl,
    REDIS_URL: options.redisUrl,
    JWT_SECRET: 'critical-jwt-secret-0123456789abcdef012345',
    OTP_HMAC_SECRET: 'critical-otp-secret-0123456789abcdef012345',
    COOKIE_SECURE: 'false',
    STORAGE_DRIVER: 'memory',
    TOTP_ENC_KEY: 'critical-totp-key-0123456789abcdef0123456',
    CREDITS_SCHEDULER: 'false',
  });
  const app = await createApp(env);
  await app.listen(0, '127.0.0.1');
  const baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  return {
    baseUrl,
    login: async (phone) => {
      const user = await app.get(UsersService).findOrCreateByPhone(phone);
      const token = await app.get(TokenService).sign({ sub: user.id, role: user.platformRole });
      return { userId: user.id, token };
    },
    routes: () => listRoutes(app),
    withProvenance: (shopId, fn) =>
      app.get(PrismaService).forShop(shopId, (tx) => fn(app.get(ProvenanceService), tx)),
    createAiJob: (shopId, req) =>
      app
        .get(PrismaService)
        .forShop(shopId, (tx) => app.get(JobsService).createAiJob(tx, shopId, req)),
    credits: app.get(CreditsService),
    fund: async (owner, amount) => {
      await app.get(CreditsService).adminGrant({
        owner,
        direction: 'GRANT',
        amount,
        reasonCode: 'TEST',
        reasonText: 'test setup',
        idempotencyKey: `test-fund-${randomUUID()}`,
        actorUserId: 'test-setup',
      });
    },
    setPlatformRole: (userId, role) => app.get(AdminAuthService).setRole(userId, role, null),
    enrollTotp: async (userId) => (await app.get(AdminAuthService).enroll(userId, userId)).secret,
    settings: app.get(SettingsService),
    jobFinished: (jobId) => app.get(JobsDoneListener).handle(jobId),
    cancelJob: (shopId, jobId) => app.get(JobsService).cancel(shopId, jobId),
    close: () => app.close(),
  };
}
