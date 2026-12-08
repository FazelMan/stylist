import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  WEBHOOK_HEADERS,
  type WebhookBody,
  type WebhookDeliveryView,
  type WebhookEndpointView,
  type WebhookEventName,
  type createWebhookBody,
  type patchWebhookBody,
} from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { t } from '@stylist/i18n';
import type { z } from 'zod';
import { DomainError } from '../../../common/domain-error';
import { SafeFetchError, checkUrl, safeFetch } from '../../../common/safe-fetch';
import { open, seal } from '../../../common/secret-box';
import { ENV, type Env } from '../../../config/env';
import { PrismaService } from '../../../infra/prisma.service';
import { AuditService } from '../../audit';
import { ExternalProductsService } from '../../catalog';
import { JobsService } from '../../jobs';
import { NotificationsService } from '../../notifications';
import type { ShopAccess } from '../../shops';
import {
  WEBHOOK_BACKOFF_MINUTES,
  WEBHOOK_DISABLE_AFTER,
  WEBHOOK_MAX_ATTEMPTS,
  WEBHOOK_MAX_ENDPOINTS,
  signWebhook,
} from './webhook-signature';

/** Development only: a fixed key when neither INTEGRATIONS_ENC_KEY nor WOO_ENC_KEY is set. */
const DEV_ENC_KEY = 'dev-integrations-key-0123456789abcdef0123';
const OUTBOX_BATCH = 500;
const SEND_BATCH = 50;

type EndpointRow = Prisma.WebhookEndpointGetPayload<object>;
type DeliveryRow = Prisma.WebhookDeliveryGetPayload<object>;

function endpointView(e: EndpointRow): WebhookEndpointView {
  return {
    id: e.id,
    url: e.url,
    events: e.events as WebhookEventName[],
    active: e.active,
    consecutiveFailures: e.consecutiveFailures,
    disabledAt: e.disabledAt?.toISOString() ?? null,
    createdAt: e.createdAt.toISOString(),
  };
}

function deliveryView(d: DeliveryRow): WebhookDeliveryView {
  return {
    id: d.id,
    event: d.event,
    status: d.status as WebhookDeliveryView['status'],
    attempts: d.attempts,
    responseStatus: d.responseStatus,
    lastError: d.lastError,
    createdAt: d.createdAt.toISOString(),
    deliveredAt: d.deliveredAt?.toISOString() ?? null,
    nextAttemptAt: d.nextAttemptAt.toISOString(),
  };
}

/**
 * Outbound webhooks of a seller (M2.7, ADR 0026). Triggers write `webhook_outbox` in the same
 * transaction as the change; `dispatch()` turns rows into one signed delivery per subscribed
 * endpoint and sends what is due, with backoff, until delivered or dead. The body carries ids and
 * statuses only, never personal data or a signed URL.
 */
@Injectable()
export class WebhooksService {
  private readonly logger = new Logger('Webhooks');

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ExternalProductsService) private readonly products: ExternalProductsService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  private get encKey(): string {
    return this.env.INTEGRATIONS_ENC_KEY ?? this.env.WOO_ENC_KEY ?? DEV_ENC_KEY;
  }

  private checkTarget(url: string): void {
    try {
      checkUrl(url, { allowPrivate: this.env.INTEGRATIONS_ALLOW_PRIVATE });
    } catch {
      throw new DomainError('WEBHOOK_URL_INVALID');
    }
  }

  async list(shopId: string): Promise<WebhookEndpointView[]> {
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.webhookEndpoint.findMany({ where: { shopId }, orderBy: { createdAt: 'asc' } }),
    );
    return rows.map(endpointView);
  }

  async create(
    access: ShopAccess,
    body: z.output<typeof createWebhookBody>,
  ): Promise<{ endpoint: WebhookEndpointView; secret: string }> {
    this.checkTarget(body.url);
    const secret = `whsec_${randomBytes(24).toString('base64url')}`;
    const row = await this.prisma.forShop(access.shopId, async (tx) => {
      if (
        (await tx.webhookEndpoint.count({ where: { shopId: access.shopId } })) >=
        WEBHOOK_MAX_ENDPOINTS
      ) {
        throw new DomainError('WEBHOOK_LIMIT');
      }
      const created = await tx.webhookEndpoint.create({
        data: {
          shopId: access.shopId,
          url: body.url,
          secretEnc: seal(secret, this.encKey),
          events: body.events,
        },
      });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId: access.shopId,
          action: 'WEBHOOK_CREATED',
          targetType: 'WebhookEndpoint',
          targetId: created.id,
          meta: { events: body.events },
        },
        tx,
      );
      return created;
    });
    return { endpoint: endpointView(row), secret };
  }

  async patch(
    access: ShopAccess,
    endpointId: string,
    body: z.output<typeof patchWebhookBody>,
  ): Promise<WebhookEndpointView> {
    const row = await this.prisma.forShop(access.shopId, async (tx) => {
      await this.mustFind(tx, access.shopId, endpointId);
      const updated = await tx.webhookEndpoint.update({
        where: { id: endpointId, shopId: access.shopId },
        data: {
          ...(body.events ? { events: body.events } : {}),
          ...(body.active === true
            ? { active: true, consecutiveFailures: 0, disabledAt: null }
            : {}),
          ...(body.active === false ? { active: false } : {}),
        },
      });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId: access.shopId,
          action: 'WEBHOOK_UPDATED',
          targetType: 'WebhookEndpoint',
          targetId: endpointId,
          meta: { active: body.active ?? null, events: body.events ?? null },
        },
        tx,
      );
      return updated;
    });
    return endpointView(row);
  }

  async remove(access: ShopAccess, endpointId: string): Promise<void> {
    await this.prisma.forShop(access.shopId, async (tx) => {
      await this.mustFind(tx, access.shopId, endpointId);
      await tx.webhookEndpoint.delete({ where: { id: endpointId, shopId: access.shopId } });
      await this.audit.record(
        {
          actorUserId: access.userId,
          shopId: access.shopId,
          action: 'WEBHOOK_DELETED',
          targetType: 'WebhookEndpoint',
          targetId: endpointId,
          meta: {},
        },
        tx,
      );
    });
  }

  async deliveries(shopId: string, endpointId: string): Promise<WebhookDeliveryView[]> {
    const rows = await this.prisma.forShop(shopId, async (tx) => {
      await this.mustFind(tx, shopId, endpointId);
      return tx.webhookDelivery.findMany({
        where: { shopId, endpointId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      });
    });
    return rows.map(deliveryView);
  }

  /** «ارسال آزمایشی»: a `ping` delivery, sent now, whatever the endpoint subscribes to. */
  async test(shopId: string, endpointId: string): Promise<WebhookDeliveryView> {
    const delivery = await this.prisma.forShop(shopId, async (tx) => {
      await this.mustFind(tx, shopId, endpointId);
      const id = crypto.randomUUID();
      const body: WebhookBody = {
        id,
        event: 'ping',
        createdAt: new Date().toISOString(),
        shopId,
        data: {},
      };
      return tx.webhookDelivery.create({
        data: { id, shopId, endpointId, event: 'ping', payload: body },
      });
    });
    return deliveryView(await this.send(delivery));
  }

  private async mustFind(
    tx: Parameters<Parameters<PrismaService['forShop']>[1]>[0],
    shopId: string,
    endpointId: string,
  ): Promise<EndpointRow> {
    const e = await tx.webhookEndpoint.findFirst({ where: { id: endpointId, shopId } });
    if (!e) throw new DomainError('WEBHOOK_NOT_FOUND');
    return e;
  }

  // ---------- dispatch ----------

  /** One pass: outbox rows → deliveries, then the deliveries that are due. */
  async dispatch(): Promise<{ created: number; sent: number }> {
    const created = await this.drainOutbox();
    // Taken after the drain: the deliveries it just made are due now.
    const sent = await this.sendDue(new Date());
    return { created, sent };
  }

  private async drainOutbox(): Promise<number> {
    const db = this.prisma.unscoped('the webhook dispatcher reads the change feed of every shop');
    const rows = await db.webhookOutbox.findMany({ orderBy: { id: 'asc' }, take: OUTBOX_BATCH });
    if (rows.length === 0) return 0;
    // One event per resource per pass: ten variant writes of a product are one product.updated.
    type Pending = { event: string; resourceId: string; at: Date };
    const byShop = new Map<string, Map<string, Pending>>();
    for (const r of rows) {
      const m = byShop.get(r.shopId) ?? new Map<string, Pending>();
      m.set(`${r.event}:${r.resourceId}`, {
        event: r.event,
        resourceId: r.resourceId,
        at: r.createdAt,
      });
      byShop.set(r.shopId, m);
    }
    let created = 0;
    for (const [shopId, events] of byShop) {
      try {
        created += await this.fanOut(shopId, [...events.values()]);
      } catch (err) {
        this.logger.warn(
          { shopId, code: err instanceof Error ? err.name : 'ERROR' },
          'webhook fan-out failed',
        );
      }
    }
    await db.webhookOutbox.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    return created;
  }

  private async fanOut(
    shopId: string,
    events: { event: string; resourceId: string; at: Date }[],
  ): Promise<number> {
    const endpoints = await this.prisma.forShop(shopId, (tx) =>
      tx.webhookEndpoint.findMany({ where: { shopId, active: true } }),
    );
    if (endpoints.length === 0) return 0;
    const productIds = events.filter((e) => e.event === 'product.updated').map((e) => e.resourceId);
    const origins = await this.products.origins(shopId, productIds);
    const bodies: { event: string; body: Omit<WebhookBody, 'id'> }[] = [];
    for (const e of events) {
      if (e.event === 'product.updated') {
        const o = origins.get(e.resourceId);
        if (!o) continue;
        bodies.push({
          event: e.event,
          body: {
            event: 'product.updated',
            createdAt: e.at.toISOString(),
            shopId,
            data: {
              productId: e.resourceId,
              externalId: o.externalId,
              source: o.source,
              status: o.status,
              updatedAt: o.updatedAt.toISOString(),
            },
          },
        });
      } else if (e.event === 'job.completed') {
        const job = await this.jobs.view(shopId, e.resourceId).catch(() => null);
        if (!job) continue;
        bodies.push({
          event: e.event,
          body: {
            event: 'job.completed',
            createdAt: e.at.toISOString(),
            shopId,
            data: {
              jobId: job.id,
              type: job.type,
              status: job.status,
              outputMediaIds: job.outputMediaIds,
              finishedAt: job.finishedAt,
            },
          },
        });
      }
    }
    let created = 0;
    await this.prisma.forShop(shopId, async (tx) => {
      for (const ep of endpoints) {
        for (const b of bodies) {
          if (!ep.events.includes(b.event)) continue;
          const id = crypto.randomUUID();
          await tx.webhookDelivery.create({
            data: {
              id,
              shopId,
              endpointId: ep.id,
              event: b.event,
              payload: { id, ...b.body } as Prisma.InputJsonValue,
            },
          });
          created++;
        }
      }
    });
    return created;
  }

  private async sendDue(now: Date): Promise<number> {
    const due = await this.prisma
      .unscoped('the webhook dispatcher sends due deliveries of every shop')
      .webhookDelivery.findMany({
        where: { status: 'PENDING', nextAttemptAt: { lte: now } },
        orderBy: { nextAttemptAt: 'asc' },
        take: SEND_BATCH,
      });
    for (const d of due) await this.send(d);
    return due.length;
  }

  /** One attempt of one delivery; records the outcome and the endpoint's failure count. */
  private async send(d: DeliveryRow): Promise<DeliveryRow> {
    const { shopId } = d;
    const ep = await this.prisma.forShop(shopId, (tx) =>
      tx.webhookEndpoint.findFirst({ where: { id: d.endpointId, shopId } }),
    );
    if (!ep) return d;
    const body = JSON.stringify(d.payload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    let status: number | null = null;
    let error: string | null = null;
    if (!ep.active && d.event !== 'ping') {
      error = 'ENDPOINT_DISABLED';
    } else {
      try {
        const secret = open(ep.secretEnc, this.encKey);
        const res = await safeFetch(ep.url, {
          method: 'POST',
          allowPrivate: this.env.INTEGRATIONS_ALLOW_PRIVATE,
          timeoutMs: this.env.WEBHOOK_TIMEOUT_MS,
          maxBytes: 64 * 1024,
          body,
          headers: {
            'content-type': 'application/json',
            [WEBHOOK_HEADERS.signature]: signWebhook(secret, timestamp, body),
            [WEBHOOK_HEADERS.timestamp]: timestamp,
            [WEBHOOK_HEADERS.delivery]: d.id,
            [WEBHOOK_HEADERS.event]: d.event,
          },
        });
        status = res.status;
        if (res.status < 200 || res.status >= 300) error = `HTTP_${String(res.status)}`;
      } catch (err) {
        error = err instanceof SafeFetchError ? err.code : 'NETWORK';
      }
    }
    const ok = error === null;
    const attempts = d.attempts + 1;
    const dead = !ok && (attempts >= WEBHOOK_MAX_ATTEMPTS || error === 'ENDPOINT_DISABLED');
    const delayMin =
      WEBHOOK_BACKOFF_MINUTES[Math.min(attempts, WEBHOOK_BACKOFF_MINUTES.length) - 1] ?? 1;
    const failures = ok ? 0 : ep.consecutiveFailures + 1;
    const disable =
      !ok && ep.active && error !== 'ENDPOINT_DISABLED' && failures >= WEBHOOK_DISABLE_AFTER;
    const updated = await this.prisma.forShop(shopId, async (tx) => {
      if (error !== 'ENDPOINT_DISABLED') {
        await tx.webhookEndpoint.update({
          where: { id: ep.id, shopId },
          data: {
            consecutiveFailures: failures,
            ...(disable ? { active: false, disabledAt: new Date() } : {}),
          },
        });
      }
      return tx.webhookDelivery.update({
        where: { id: d.id, shopId },
        data: {
          attempts,
          responseStatus: status,
          lastError: error,
          status: ok ? 'DELIVERED' : dead ? 'DEAD' : 'PENDING',
          ...(ok ? { deliveredAt: new Date() } : {}),
          ...(!ok && !dead ? { nextAttemptAt: new Date(Date.now() + delayMin * 60_000) } : {}),
        },
      });
    });
    if (disable) {
      await this.notifications.notifyShop(shopId, {
        kind: 'WEBHOOK_DISABLED',
        titleFa: t('notifications.webhookDisabled'),
        bodyFa: '',
        link: '/dashboard/integrations',
      });
    }
    return updated;
  }
}
