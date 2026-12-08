import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  API_KEY_PREFIX,
  API_TEST_KEY_PREFIX,
  type ApiKeyMode,
  type ApiKeyView,
  type ApiProduct,
  type ApiScope,
  type createApiKeyBody,
} from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import type { z } from 'zod';
import { DomainError } from '../../../common/domain-error';
import { ENV, type Env } from '../../../config/env';
import { PrismaService } from '../../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../../infra/redis.service';
import { AuditService } from '../../audit';
import type { ShopAccess } from '../../shops';

/** The caller of a /v1/api route: one key of one shop. */
export interface ApiCaller {
  keyId: string;
  shopId: string;
  name: string;
  scopes: ApiScope[];
  /** The OWNER who made the key: the user of jobs it creates. */
  userId: string;
  /** M3.5 (ADR 0033): TEST = the sandbox (nothing generated, nothing charged). */
  mode: ApiKeyMode;
}

const hashKey = (raw: string) => createHash('sha256').update(raw).digest('hex');
/** At most one lastUsedAt write per key in this many seconds. */
const TOUCH_SECONDS = 60;

function view(k: Prisma.ApiKeyGetPayload<object>): ApiKeyView {
  return {
    id: k.id,
    name: k.name,
    prefix: k.prefix,
    scopes: k.scopes as ApiScope[],
    mode: k.mode === 'TEST' ? 'TEST' : 'LIVE',
    lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
    revokedAt: k.revokedAt?.toISOString() ?? null,
    createdAt: k.createdAt.toISOString(),
  };
}

/**
 * Seller API keys (M2.7, ADR 0026): `sk_live_` + 32 random bytes, shown once; only the SHA-256 is
 * stored. Made and revoked by the OWNER only, both audited. Each key has scopes and a per-minute
 * rate limit [پیکربندی].
 */
@Injectable()
export class ApiKeysService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(shopId: string): Promise<ApiKeyView[]> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.apiKey.findMany({ where: { shopId }, orderBy: { createdAt: 'desc' } }),
    );
    return rows.map(view);
  }

  async create(
    access: ShopAccess,
    body: z.output<typeof createApiKeyBody>,
  ): Promise<{ key: ApiKeyView; secret: string }> {
    const prefix = body.mode === 'TEST' ? API_TEST_KEY_PREFIX : API_KEY_PREFIX;
    const secret = `${prefix}${randomBytes(32).toString('base64url')}`;
    const row = await this.prisma.forShop(access.shopId, async (tx) => {
      const created = await tx.apiKey.create({
        data: {
          shopId: access.shopId,
          name: body.name,
          prefix: secret.slice(0, prefix.length + 6),
          mode: body.mode,
          hash: hashKey(secret),
          scopes: body.scopes,
          createdByUserId: access.userId,
        },
      });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId: access.shopId,
          action: 'API_KEY_CREATED',
          targetType: 'ApiKey',
          targetId: created.id,
          meta: { scopes: body.scopes, mode: body.mode },
        },
        tx,
      );
      return created;
    });
    return { key: view(row), secret };
  }

  async revoke(access: ShopAccess, keyId: string): Promise<ApiKeyView> {
    const row = await this.prisma.forShop(access.shopId, async (tx) => {
      const k = await tx.apiKey.findFirst({ where: { id: keyId, shopId: access.shopId } });
      if (!k) throw new DomainError('API_KEY_NOT_FOUND');
      if (k.revokedAt) return k;
      const updated = await tx.apiKey.update({
        where: { id: keyId, shopId: access.shopId },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId: access.shopId,
          action: 'API_KEY_REVOKED',
          targetType: 'ApiKey',
          targetId: keyId,
          meta: {},
        },
        tx,
      );
      return updated;
    });
    return view(row);
  }

  /** The key behind a bearer token, or API_KEY_INVALID; counts it against its rate limit. */
  async authenticate(raw: string): Promise<ApiCaller> {
    const known = raw.startsWith(API_KEY_PREFIX) || raw.startsWith(API_TEST_KEY_PREFIX);
    if (!known || raw.length > 100) throw new DomainError('API_KEY_INVALID');
    const k = await this.prisma
      .unscoped('an API key names its shop; the shop is not known before the read')
      .apiKey.findUnique({ where: { hash: hashKey(raw) } });
    if (!k || k.revokedAt) throw new DomainError('API_KEY_INVALID');
    const minute = Math.floor(Date.now() / 60_000);
    const rl = `apikey:rl:${k.id}:${String(minute)}`;
    const used = await this.redis.incr(rl);
    if (used === 1) await this.redis.expire(rl, 70);
    if (used > this.env.API_KEY_RATE_LIMIT) {
      throw new DomainError('API_RATE_LIMITED', {
        retryAfterSeconds: 60 - (Math.floor(Date.now() / 1000) % 60),
      });
    }
    const touch = `apikey:touch:${k.id}`;
    if ((await this.redis.set(touch, '1', 'EX', TOUCH_SECONDS, 'NX')) !== null) {
      await this.prisma.forShop(k.shopId, (tx) =>
        tx.apiKey.update({
          where: { id: k.id, shopId: k.shopId },
          data: { lastUsedAt: new Date() },
        }),
      );
    }
    return {
      keyId: k.id,
      shopId: k.shopId,
      name: k.name,
      scopes: k.scopes as ApiScope[],
      userId: k.createdByUserId,
      mode: k.mode === 'TEST' ? 'TEST' : 'LIVE',
    };
  }

  /** M3.5: one call of a /v2 product, counted per key and Tehran day (usage-based billing). */
  async meter(caller: ApiCaller, product: ApiProduct): Promise<void> {
    const day = new Date(`${tehranDate(new Date())}T00:00:00.000Z`);
    await this.prisma.forShop(caller.shopId, (tx) =>
      tx.apiUsage.upsert({
        where: { keyId_day_product: { keyId: caller.keyId, day, product }, shopId: caller.shopId },
        create: { shopId: caller.shopId, keyId: caller.keyId, day, product, calls: 1 },
        update: { calls: { increment: 1 } },
      }),
    );
  }

  /** M3.5: calls per product and key mode between two Tehran days (inclusive). */
  async usage(
    shopId: string,
    from: string,
    to: string,
  ): Promise<{ product: ApiProduct; mode: ApiKeyMode; calls: number }[]> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.apiUsage.findMany({
        where: {
          shopId,
          day: { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T00:00:00.000Z`) },
        },
        select: { product: true, calls: true, key: { select: { mode: true } } },
      }),
    );
    const sums = new Map<string, number>();
    for (const r of rows) {
      const k = `${r.product}|${r.key.mode}`;
      sums.set(k, (sums.get(k) ?? 0) + r.calls);
    }
    return [...sums].map(([k, calls]) => {
      const [product, mode] = k.split('|') as [ApiProduct, ApiKeyMode];
      return { product, mode, calls };
    });
  }
}

/** The calendar day in Tehran (UTC+3:30, no DST since 2022) as YYYY-MM-DD. */
export function tehranDate(at: Date): string {
  return new Date(at.getTime() + 3.5 * 3_600_000).toISOString().slice(0, 10);
}
