import { randomBytes, randomInt } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { SyncRunView, WooConnectionView } from '@stylist/contracts';
import { t } from '@stylist/i18n';
import { DomainError } from '../../../common/domain-error';
import { open, seal } from '../../../common/secret-box';
import { ENV, type Env } from '../../../config/env';
import { PrismaService } from '../../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../../infra/redis.service';
import { AnalyticsService } from '../../analytics';
import { NotificationsService } from '../../notifications';
import { WooClient, WooHttpError, checkSiteUrl } from './woo-client';

/** Q193: the pairing code lives 15 minutes and works once. */
export const PAIRING_TTL_SECONDS = 15 * 60;
const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIRING_LENGTH = 8;
/** Q193 / docs/04: three failed health checks in a row put the connection in ERROR. */
export const HEALTH_FAILURES_TO_ERROR = 3;
const DEV_ENC_KEY = 'dev-only-woo-enc-key-not-for-production';

export interface WooConn {
  id: string;
  shopId: string;
  siteUrl: string;
  status: 'PENDING' | 'ACTIVE' | 'ERROR' | 'DISCONNECTED';
  currency: string | null;
  healthFailures: number;
}

type RunRow = {
  id: string;
  type: string;
  status: string;
  counts: unknown;
  error: string | null;
  startedAt: Date;
  finishedAt: Date | null;
};

export function runView(r: RunRow): SyncRunView {
  const counts: Record<string, number> = {};
  if (r.counts && typeof r.counts === 'object') {
    for (const [k, v] of Object.entries(r.counts as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isInteger(v)) counts[k] = v;
    }
  }
  return {
    id: r.id,
    type: r.type === 'PRODUCT' ? 'PRODUCT' : 'FULL',
    status:
      (['QUEUED', 'RUNNING', 'OK', 'FAILED'] as const).find((s) => s === r.status) ?? 'FAILED',
    counts,
    error: r.error,
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
  };
}

const CONN_SELECT = {
  id: true,
  shopId: true,
  siteUrl: true,
  status: true,
  currency: true,
  healthFailures: true,
} as const;

/**
 * The seller's WooCommerce connection (M1.10, Q193): pairing code → wc-auth keys posted to the
 * callback → handshake that gives the plugin its shared secret. Keys and secret are sealed at
 * rest (AES-256-GCM, WOO_ENC_KEY) and never leave the API in a response or a log.
 */
@Injectable()
export class WooConnectionService {
  private readonly logger = new Logger('WooConnection');

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  private get encKey(): string {
    return this.env.WOO_ENC_KEY ?? DEV_ENC_KEY;
  }

  clientOptions() {
    return {
      timeoutMs: this.env.WOO_HTTP_TIMEOUT_MS,
      retries: this.env.WOO_HTTP_RETRIES,
      allowHttp: this.env.WOO_ALLOW_HTTP,
      backoffMs: this.env.NODE_ENV === 'test' ? 5 : 1000,
    };
  }

  // ---------- pairing (panel) ----------

  async pairing(shopId: string): Promise<{ code: string; expiresAt: string }> {
    for (;;) {
      let code = '';
      for (let i = 0; i < PAIRING_LENGTH; i++)
        code += PAIRING_ALPHABET.charAt(randomInt(PAIRING_ALPHABET.length));
      const ok = await this.redis.set(`woo:pair:${code}`, shopId, 'EX', PAIRING_TTL_SECONDS, 'NX');
      if (ok !== null) {
        return { code, expiresAt: new Date(Date.now() + PAIRING_TTL_SECONDS * 1000).toISOString() };
      }
    }
  }

  /**
   * wc-auth posted the keys (callback_url). The pairing code comes back as user_id; the site is
   * the callback's query parameter, checked against SSRF. Keys are verified with a real call
   * and the plugin gets its secret by the handshake. Returns the shop id.
   */
  async callback(
    site: string,
    body: {
      user_id: string | number;
      consumer_key: string;
      consumer_secret: string;
      key_permissions: string;
    },
  ): Promise<{ shopId: string; connectionId: string }> {
    const code = String(body.user_id).trim().toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(code)) throw new DomainError('WOO_PAIRING_INVALID');
    const key = `woo:pair:${code}`;
    const shopId = await this.redis.get(key);
    // del() answers 1 to one caller only: the code works once.
    if (!shopId || (await this.redis.del(key)) !== 1) throw new DomainError('WOO_PAIRING_INVALID');
    if (body.key_permissions !== 'read_write') throw new DomainError('WOO_PERMISSIONS_INVALID');
    let siteUrl: string;
    try {
      siteUrl = await checkSiteUrl(site, this.env.WOO_ALLOW_HTTP);
    } catch {
      throw new DomainError('WOO_SITE_INVALID');
    }
    const client = new WooClient(
      siteUrl,
      body.consumer_key,
      body.consumer_secret,
      this.clientOptions(),
    );
    let currency: string;
    try {
      currency = await client.currency();
    } catch (err) {
      this.logger.warn(
        { shopId, code: err instanceof WooHttpError ? err.code : 'UNKNOWN' },
        'woo keys check failed',
      );
      throw new DomainError('WOO_HANDSHAKE_FAILED');
    }
    const secret = randomBytes(32).toString('hex');
    const data = {
      siteUrl,
      consumerKeyEnc: seal(body.consumer_key, this.encKey),
      consumerSecretEnc: seal(body.consumer_secret, this.encKey),
      webhookSecretEnc: seal(secret, this.encKey),
      status: 'PENDING' as const,
      currency: currency || null,
      lastError: null,
      healthFailures: 0,
    };
    const conn = await this.prisma.forShop(shopId, (tx) =>
      tx.wooConnection.upsert({
        where: { shopId },
        create: { shopId, ...data },
        update: data,
        select: { id: true },
      }),
    );
    try {
      const { pluginVersion } = await client.handshake({
        connectionId: conn.id,
        secret,
        platformUrl: this.env.PUBLIC_API_URL,
        panelUrl: `${this.env.PUBLIC_SITE_URL}/dashboard/integrations/woocommerce`,
      });
      await this.update(shopId, { status: 'ACTIVE', pluginVersion });
    } catch (err) {
      const reason = err instanceof WooHttpError ? err.code : 'UNKNOWN';
      this.logger.warn({ shopId, code: reason }, 'woo handshake failed');
      await this.update(shopId, { status: 'ERROR', lastError: 'WOO_HANDSHAKE_FAILED' });
      throw new DomainError('WOO_HANDSHAKE_FAILED');
    }
    await this.analytics.track('woo.connected', { shopId }, {});
    return { shopId, connectionId: conn.id };
  }

  async view(shopId: string): Promise<WooConnectionView> {
    return this.prisma.forShop(shopId, async (tx) => {
      const c = await tx.wooConnection.findUnique({
        where: { shopId },
        select: {
          id: true,
          siteUrl: true,
          status: true,
          currency: true,
          pluginVersion: true,
          lastSyncAt: true,
          lastError: true,
          healthFailures: true,
        },
      });
      if (!c) {
        return {
          connected: false,
          id: null,
          siteUrl: null,
          status: null,
          currency: null,
          pluginVersion: null,
          lastSyncAt: null,
          lastError: null,
          healthFailures: 0,
          mappedCategories: 0,
          lastRun: null,
        };
      }
      const mapped = await tx.wooCategoryMap.count({ where: { shopId, connectionId: c.id } });
      const last = await tx.syncRun.findFirst({
        where: { shopId, connectionId: c.id },
        orderBy: { startedAt: 'desc' },
      });
      return {
        connected: c.status !== 'DISCONNECTED',
        id: c.id,
        siteUrl: c.siteUrl,
        status: c.status,
        currency: c.currency,
        pluginVersion: c.pluginVersion,
        lastSyncAt: c.lastSyncAt?.toISOString() ?? null,
        lastError: c.lastError,
        healthFailures: c.healthFailures,
        mappedCategories: mapped,
        lastRun: last ? runView(last) : null,
      };
    });
  }

  async runs(shopId: string): Promise<SyncRunView[]> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.syncRun.findMany({ where: { shopId }, orderBy: { startedAt: 'desc' }, take: 20 }),
    );
    return rows.map(runView);
  }

  /** Keys and secret are wiped; products, maps and run history stay. */
  async disconnect(shopId: string): Promise<WooConnectionView> {
    await this.prisma.forShop(shopId, (tx) =>
      tx.wooConnection.updateMany({
        where: { shopId },
        data: {
          status: 'DISCONNECTED',
          consumerKeyEnc: '',
          consumerSecretEnc: '',
          webhookSecretEnc: '',
          lastError: null,
          healthFailures: 0,
        },
      }),
    );
    return this.view(shopId);
  }

  // ---------- for sync, webhook, push and plugin ----------

  /** The shop's connection when it can talk to the site (ACTIVE or ERROR). */
  async active(shopId: string): Promise<WooConn> {
    const c = await this.prisma.forShop(shopId, (tx) =>
      tx.wooConnection.findUnique({ where: { shopId }, select: CONN_SELECT }),
    );
    if (!c || (c.status !== 'ACTIVE' && c.status !== 'ERROR')) {
      throw new DomainError('WOOCOMMERCE_NOT_CONNECTED');
    }
    return c;
  }

  async client(conn: WooConn): Promise<WooClient> {
    const row = await this.prisma.forShop(conn.shopId, (tx) =>
      tx.wooConnection.findUniqueOrThrow({
        where: { shopId: conn.shopId },
        select: { consumerKeyEnc: true, consumerSecretEnc: true },
      }),
    );
    return new WooClient(
      conn.siteUrl,
      open(row.consumerKeyEnc, this.encKey),
      open(row.consumerSecretEnc, this.encKey),
      this.clientOptions(),
    );
  }

  /**
   * A signed plugin request names its connection before any shop is known: this is the one
   * lookup by connection id (unscoped, reads id, shop and secret only).
   */
  async forSignature(connectionId: string): Promise<(WooConn & { secret: string }) | null> {
    if (!/^[a-z0-9]{10,40}$/.test(connectionId)) return null;
    const row = await this.prisma
      .unscoped('woo plugin signature: connection by id')
      .wooConnection.findUnique({
        where: { id: connectionId },
        select: { ...CONN_SELECT, webhookSecretEnc: true },
      });
    if (!row || (row.status !== 'ACTIVE' && row.status !== 'ERROR') || !row.webhookSecretEnc)
      return null;
    const { webhookSecretEnc, ...conn } = row;
    return { ...conn, secret: open(webhookSecretEnc, this.encKey) };
  }

  /** Shops with a live connection (scheduler). */
  async liveShopIds(): Promise<string[]> {
    const rows = await this.prisma
      .unscoped('woo scheduler: live connections')
      .wooConnection.findMany({
        where: { status: { in: ['ACTIVE', 'ERROR'] } },
        select: { shopId: true },
      });
    return rows.map((r) => r.shopId);
  }

  async update(
    shopId: string,
    data: {
      status?: WooConn['status'];
      pluginVersion?: string | null;
      lastSyncAt?: Date;
      lastError?: string | null;
      currency?: string | null;
      healthFailures?: number;
    },
  ): Promise<void> {
    await this.prisma.forShop(shopId, (tx) =>
      tx.wooConnection.updateMany({ where: { shopId }, data }),
    );
  }

  /**
   * Health check (docs/04): a cheap authenticated call. Three failures in a row → ERROR, an
   * in-app notice to the owners and woo.sync_failed; a success clears the count.
   */
  async checkHealth(shopId: string): Promise<boolean> {
    const conn = await this.active(shopId);
    try {
      const client = await this.client(conn);
      const currency = await client.currency();
      await this.update(shopId, {
        healthFailures: 0,
        currency: currency || conn.currency,
        ...(conn.status === 'ERROR' ? { status: 'ACTIVE', lastError: null } : {}),
      });
      return true;
    } catch (err) {
      const reason = err instanceof WooHttpError ? err.code : 'WOO_UNREACHABLE';
      await this.recordFailure(conn, reason);
      return false;
    }
  }

  /** One more consecutive failure; the third one (and only it) raises the alert. */
  async recordFailure(conn: WooConn, reason: string): Promise<void> {
    const failures = conn.healthFailures + 1;
    const toError = failures >= HEALTH_FAILURES_TO_ERROR;
    await this.update(conn.shopId, {
      healthFailures: failures,
      lastError: reason,
      ...(toError ? { status: 'ERROR' } : {}),
    });
    conn.healthFailures = failures;
    if (failures === HEALTH_FAILURES_TO_ERROR) {
      this.logger.warn({ shopId: conn.shopId, code: reason }, 'woo connection in error');
      await this.notifications.notifyShop(conn.shopId, {
        kind: 'WOO_CONNECTION_ERROR',
        titleFa: t('notifications.wooConnectionError'),
        bodyFa: '',
        link: '/dashboard/integrations/woocommerce',
      });
      await this.analytics.track(
        'woo.sync_failed',
        { shopId: conn.shopId },
        { reason: reason.slice(0, 40) },
      );
    }
  }
}
