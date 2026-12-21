// Test entry point (@stylist/api/testing): boots the real API for packages/test-critical.
// Never imported by main.ts; it only wires the same app with test settings.
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { RequestMethod } from '@nestjs/common';
import { ADMIN_SESSION_COOKIE } from '@stylist/contracts';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { MetadataScanner, ModulesContainer } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { OpsScheduler } from './modules/admin/ops.scheduler';
import { RadarService } from './modules/radar';
import { FeedbackService } from './modules/feedback';
import { type MemoryPrivateStorage, PRIVATE_STORAGE } from './modules/media';
import { SHOPPER_STORAGE } from './modules/tryon';
import { createApp } from './app.factory';
import { loadEnv } from './config/env';
import { PrismaService, type TenantTx } from './infra/prisma.service';
import { REDIS, type RedisLike } from './infra/redis.service';
import { SettingsService } from './infra/settings.service';
import { FEATURES_KEY } from './infra/features.service';
import { FEATURE_KEYS } from '@stylist/contracts';
import { totp } from './modules/admin/totp';
import {
  ADMIN_PRE_SESSION_KEY,
  AdminAuthService,
  PLATFORM_ROLE_KEY,
  type PlatformRoleName,
} from './modules/admin';
import { TokenService, UsersService } from './modules/auth';
import { ProvenanceService } from './modules/catalog';
import { CreditsService } from './modules/credits';
import { type CreateAiJob, JobsDoneListener, JobsService } from './modules/jobs';
import { SHOP_ROLE_KEY, ShopRoleGuard } from './modules/shops';
import { seal } from './common/secret-box';
import { WooSyncService } from './modules/integrations/woocommerce';
import { SearchIndexer } from './modules/search';
import { TrendsService } from './modules/trends';
import { MarketsService } from './modules/markets';
import { TrainingService } from './modules/training';
import { AgentService } from './modules/agent';
import { ClosetService } from './modules/closet';
import { OpenSearchClient } from './modules/search/opensearch.client';
import { VISUAL_STORAGE } from './modules/search/visual-search.service';
import { z } from 'zod';

export {
  type FakeWoo,
  type FakeWooProduct,
  type FakeWooVariation,
  startFakeWoo,
} from './testing-woo';
export { signWooRequest } from './modules/integrations/woocommerce';

export interface RouteInfo {
  method: string;
  /** Full path with Nest parameters, e.g. /v1/shops/:shopId/members/:userId */
  path: string;
  /** Minimum role from @ShopRole, or null when the route has none. */
  shopRole: string | null;
  /** true when ShopRoleGuard is among the route's guards. */
  shopRoleGuard: boolean;
  /** Minimum platform role of an admin route (PlatformRoleGuard), or null. */
  platformRole: string | null;
  /** true for the admin routes that work before the console session (status, enroll, login). */
  adminPreSession: boolean;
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
  /** M3.6: the trend index (aggregate a day, build a report). */
  trends: TrendsService;
  markets: MarketsService;
  /** M4.1: consented training data (the CLI path). */
  training: TrainingService;
  /** M4.2: the buyer closet (operator metric and switch). */
  closet: ClosetService;
  /** M4.4: the shopping agent (operator metric and switch). */
  agent: AgentService;
  /** Gives a wallet credits through an admin grant (tests that create AI jobs need a balance). */
  fund(owner: { shopId: string } | { userId: string }, amount: number): Promise<void>;
  /** Sets a user's platform role (the CLI path; no HTTP route changes roles). */
  setPlatformRole(userId: string, role: PlatformRoleName): Promise<void>;
  /** Enrolls TOTP for a user and returns the raw secret (as the CLI prints it once). */
  enrollTotp(userId: string): Promise<Buffer>;
  /**
   * Console login with a TOTP code (enrolls first when needed); returns the `Cookie` header value
   * of the admin session. The code is freed again so a test may reuse the same 30-second code.
   */
  adminLogin(userId: string): Promise<string>;
  /** A TOTP code for an enrolled user that has not been used yet (HTTP login, step-up). */
  totpCode(userId: string): Promise<string>;
  /** Ends a step-up window (a login opens one for SUPER_ADMIN). */
  dropStepUp(userId: string): Promise<void>;
  /** The app's Redis (tests that age a session). */
  redis: RedisLike;
  /** The app's settings (tests that change a setting drop the cache). */
  settings: SettingsService;
  /** Runs the finished-job handlers for one job, as the jobs_done listener would. */
  jobFinished(jobId: string): Promise<void>;
  /** M1.13 scheduled operations (retention, alerts), run on demand. */
  ops: OpsScheduler;
  /** ADR 0047: the market radar (tests wait for its background runs). */
  radar: RadarService;
  /** The app's FeedbackService (the only writer of `feedback`). */
  feedback: FeedbackService;
  /** In-memory buckets (STORAGE_DRIVER=memory): shop-private and shopper-private. */
  storage: {
    private: MemoryPrivateStorage;
    shopper: MemoryPrivateStorage;
    visual: MemoryPrivateStorage;
  };
  /** JobsService.cancel (the DELETE /v1/jobs/:id path without HTTP). */
  cancelJob(shopId: string, jobId: string): Promise<unknown>;
  /** M1.9: the hourly sweep that releases try-on results never delivered (Q5). */
  releaseUndeliveredTryons(now?: Date): Promise<number>;
  /**
   * M1.10: an ACTIVE WooCommerce connection with these keys and a known shared secret, as the
   * wc-auth callback and handshake would leave it. Returns the connection id and secret.
   */
  wooConnect(
    shopId: string,
    site: { url: string; key: string; secret: string; currency?: string },
  ): Promise<{ connectionId: string; secret: string }>;
  /** Waits for background WooCommerce syncs. */
  wooIdle(): Promise<void>;
  /** Public search (M2.1): index readiness, outbox drain plus refresh, and the query bodies sent. */
  search: {
    ensureIndex(): Promise<string>;
    sync(): Promise<void>;
    /** Every `_search` body the app sent to OpenSearch since the last clear. */
    bodies: unknown[];
    /** Mappings of the live index. */
    mapping(): Promise<unknown>;
  };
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
        const platformRole: unknown = Reflect.getMetadata(PLATFORM_ROLE_KEY, handler);
        routes.push({
          method: method ?? 'UNKNOWN',
          path: joinPath(base, path),
          shopRole: typeof shopRole === 'string' ? shopRole : null,
          shopRoleGuard: guards.includes(ShopRoleGuard),
          platformRole: typeof platformRole === 'string' ? platformRole : null,
          adminPreSession: Reflect.getMetadata(ADMIN_PRE_SESSION_KEY, handler) === true,
        });
      }
    }
  }
  return routes;
}

export async function startTestApi(options: {
  databaseUrl: string;
  redisUrl: string;
  /** Extra environment (e.g. ADMIN_IP_ALLOWLIST). */
  env?: Record<string, string>;
}): Promise<TestApi> {
  const env = loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: options.databaseUrl,
    REDIS_URL: options.redisUrl,
    JWT_SECRET: 'critical-jwt-secret-0123456789abcdef012345',
    OTP_HMAC_SECRET: 'critical-otp-secret-0123456789abcdef012345',
    COOKIE_SECURE: 'false',
    STORAGE_DRIVER: 'memory',
    // Shared test databases hold failures of other tests; the AI-down tests set their own value.
    AI_UNAVAILABLE_MIN_FAILURES: '100000',
    TOTP_ENC_KEY: 'critical-totp-key-0123456789abcdef0123456',
    CREDITS_SCHEDULER: 'false',
    OPS_SCHEDULER: 'false',
    WOO_SCHEDULER: 'false',
    WOO_ALLOW_HTTP: 'true',
    WOO_ENC_KEY: 'test-woo-key-0123456789abcdef0123456789ab',
    SEARCH_INDEXER: 'false',
    FEED_SCHEDULER: 'false',
    RADAR_SCHEDULER: 'false',
    WEBHOOK_DISPATCHER: 'false',
    INTEGRATIONS_ALLOW_PRIVATE: 'true',
    ...options.env,
  });
  const app = await createApp(env);
  await enableAllFeatures(app);
  const os = app.get(OpenSearchClient);
  const searchBodies: unknown[] = [];
  const request = os.request.bind(os);
  os.request = (method, path, schema, body, opts) => {
    if (path.endsWith('/_search')) searchBodies.push(body);
    return request(method, path, schema, body, opts);
  };
  const indexer = app.get(SearchIndexer);
  await app.listen(0, '127.0.0.1');
  const baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  const admin = app.get(AdminAuthService);
  const redis = app.get<RedisLike>(REDIS);
  const secrets = new Map<string, Buffer>();
  const enrollTotp = async (userId: string) => {
    const { secret } = await admin.enroll(userId, userId);
    secrets.set(userId, secret);
    return secret;
  };
  const freeCodes = async (userId: string) => {
    const step = Math.floor(Date.now() / 30_000);
    await redis.del(...[-1, 0, 1].map((d) => `totp-used:${userId}:${step + d}`));
  };
  return {
    baseUrl,
    login: async (phone) => {
      const user = await app.get(UsersService).findOrCreateByPhone(phone);
      const token = await app.get(TokenService).sign({ sub: user.id, role: user.platformRole });
      return { userId: user.id, token };
    },
    routes: () => listRoutes(app),
    search: {
      ensureIndex: () => indexer.ensureIndex(),
      sync: async () => {
        while ((await indexer.drain()) > 0) {
          // drain the whole outbox
        }
        await indexer.refresh();
      },
      bodies: searchBodies,
      mapping: async () => os.request('GET', `/${os.alias}/_mapping`, z.unknown()),
    },
    withProvenance: (shopId, fn) =>
      app.get(PrismaService).forShop(shopId, (tx) => fn(app.get(ProvenanceService), tx)),
    createAiJob: (shopId, req) =>
      app
        .get(PrismaService)
        .forShop(shopId, (tx) => app.get(JobsService).createAiJob(tx, shopId, req)),
    credits: app.get(CreditsService),
    trends: app.get(TrendsService),
    markets: app.get(MarketsService),
    training: app.get(TrainingService),
    closet: app.get(ClosetService),
    agent: app.get(AgentService),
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
    enrollTotp,
    adminLogin: async (userId) => {
      const secret = secrets.get(userId) ?? (await enrollTotp(userId));
      await freeCodes(userId);
      const { token } = await admin.login(userId, totp(secret), {});
      await freeCodes(userId);
      return `${ADMIN_SESSION_COOKIE}=${token}`;
    },
    totpCode: async (userId) => {
      const secret = secrets.get(userId) ?? (await enrollTotp(userId));
      await freeCodes(userId);
      return totp(secret);
    },
    dropStepUp: async (userId) => {
      await redis.del(`stepup:${userId}`);
    },
    redis,
    settings: app.get(SettingsService),
    jobFinished: (jobId) => app.get(JobsDoneListener).handle(jobId),
    cancelJob: (shopId, jobId) => app.get(JobsService).cancel(shopId, jobId),
    releaseUndeliveredTryons: (now) => app.get(JobsService).releaseUndeliveredTryons(now),
    wooConnect: async (shopId, site) => {
      const key = env.WOO_ENC_KEY ?? '';
      const secret = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '');
      const data = {
        siteUrl: site.url,
        consumerKeyEnc: seal(site.key, key),
        consumerSecretEnc: seal(site.secret, key),
        webhookSecretEnc: seal(secret, key),
        status: 'ACTIVE' as const,
        currency: site.currency ?? 'IRT',
        healthFailures: 0,
        lastError: null,
      };
      const row = await app.get(PrismaService).forShop(shopId, (tx) =>
        tx.wooConnection.upsert({
          where: { shopId },
          create: { shopId, ...data },
          update: data,
          select: { id: true },
        }),
      );
      return { connectionId: row.id, secret };
    },
    wooIdle: () => app.get(WooSyncService).idle(),
    ops: app.get(OpsScheduler),
    radar: app.get(RadarService),
    feedback: app.get(FeedbackService),
    storage: {
      private: app.get<MemoryPrivateStorage>(PRIVATE_STORAGE, { strict: false }),
      shopper: app.get<MemoryPrivateStorage>(SHOPPER_STORAGE, { strict: false }),
      /** Visual-search photos (M2.2): same bucket as `shopper`, own provider. */
      visual: app.get<MemoryPrivateStorage>(VISUAL_STORAGE, { strict: false }),
    },
    close: () => app.close(),
  };
}

/** Ranking parts of the public search, for the critical «no paid ranking» test (M2.1). */
export {
  FILTER_FIELDS,
  RANKING_FIELDS,
  RANKING_SCRIPT,
  TEXT_FIELDS,
  buildKnnBody,
  buildSearchBody,
  fieldsOf,
} from './modules/search/ranking';
export { indexBody } from './modules/search/analysis';
/** Organic ranking of shops and «با چی ست کنم؟», for the critical neutrality test (M2.9). */
export { shopScore } from './modules/search/shop-score';
export { buildOutfits, type OutfitProduct } from '@stylist/contracts';
export { RETURNS_AB_MIN_ORDERS, returnsAbVerdict } from '@stylist/contracts';
/** The stylist's pure core, for the critical constraint property test (M3.1). */
export {
  OUTFIT_KINDS,
  SLOT_SIZE_GROUP,
  type PlanOptions,
  type SlotCandidates,
  type StylistCandidate,
  type FreshVariant,
  planOutfits,
  validateOutfit,
} from '@stylist/contracts';
export { CURRENCIES, type Currency, MARKETS, convertMoney, marketAllows } from '@stylist/contracts';

// Let integration tests isolate the credential store without real network or disk access.
export { ApinexRegistry } from './infra/apinex-registry';
export { AiAccountsService } from './infra/ai-accounts/ai-accounts.service';
export type { Fetcher as ProviderFetcher } from './infra/ai-accounts/provider-probe';

/**
 * ADR 0074: tests of other rules run with every feature switched on globally, as before the
 * switches existed. Only the `global` part is merged, atomically, so shop and user switches that a
 * concurrent test file sets stay intact. The feature tests themselves use shop and user switches.
 */
export async function enableAllFeatures(app: NestExpressApplication): Promise<void> {
  const global = JSON.stringify(Object.fromEntries(FEATURE_KEYS.map((k) => [k, true])));
  await app.get(PrismaService).client.$executeRaw`
    INSERT INTO settings (key, value) VALUES (${FEATURES_KEY}, jsonb_build_object('global', ${global}::jsonb))
    ON CONFLICT (key) DO UPDATE SET value = jsonb_set(settings.value, '{global}', ${global}::jsonb)`;
  app.get(SettingsService).invalidate(FEATURES_KEY);
}
