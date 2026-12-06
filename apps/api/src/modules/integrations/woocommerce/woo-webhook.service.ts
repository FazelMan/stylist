import { Inject, Injectable, Logger } from '@nestjs/common';
import type { WooWebhookBody } from '@stylist/contracts';
import { DomainError } from '../../../common/domain-error';
import { PrismaService } from '../../../infra/prisma.service';
import { ExternalProductsService } from '../../catalog';
import type { WooConn } from './woo-connection.service';
import { WooSyncService, errorCode } from './woo-sync.service';

export type WebhookStatus = 'PROCESSED' | 'DUPLICATE' | 'SKIPPED_STALE' | 'FAILED';

/**
 * Signed product events from the plugin (M1.10, Q195): each delivery once (a FAILED one may be
 * retried), an event older than what we stored is dropped, otherwise the product is re-read
 * from the REST API (the body carries no product data to trust).
 */
@Injectable()
export class WooWebhookService {
  private readonly logger = new Logger('WooWebhook');

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WooSyncService) private readonly sync: WooSyncService,
    @Inject(ExternalProductsService) private readonly products: ExternalProductsService,
  ) {}

  async handle(
    conn: WooConn,
    deliveryId: string,
    body: WooWebhookBody,
  ): Promise<{ status: WebhookStatus }> {
    const { shopId } = conn;
    const modifiedAt = body.dateModified ? new Date(body.dateModified) : null;
    // One claim per delivery: a new id, or a FAILED (or abandoned RECEIVED) one being retried.
    const claimed = await this.prisma.forShop(shopId, async (tx) => {
      const inserted = await tx.$queryRaw<{ id: string }[]>`
        INSERT INTO webhook_events (id, "connectionId", "shopId", "deliveryId", topic, "resourceId",
          "resourceModifiedAt", status)
        VALUES (gen_random_uuid()::text, ${conn.id}, ${shopId}, ${deliveryId}, ${body.topic},
          ${body.resourceId}, ${modifiedAt}, 'RECEIVED')
        ON CONFLICT ("connectionId", "deliveryId") DO NOTHING
        RETURNING id`;
      if (inserted[0]) return inserted[0].id;
      const retried = await tx.$queryRaw<{ id: string }[]>`
        UPDATE webhook_events SET status = 'RECEIVED', "receivedAt" = now()
        WHERE "connectionId" = ${conn.id} AND "deliveryId" = ${deliveryId} AND "shopId" = ${shopId}
          AND (status = 'FAILED' OR (status = 'RECEIVED' AND "receivedAt" < now() - interval '10 minutes'))
        RETURNING id`;
      return retried[0]?.id ?? null;
    });
    if (!claimed) return { status: 'DUPLICATE' };

    const finish = (status: Exclude<WebhookStatus, 'DUPLICATE'>) =>
      this.prisma.forShop(shopId, (tx) =>
        tx.webhookEvent.updateMany({ where: { id: claimed, shopId }, data: { status } }),
      );

    const stored = await this.products.find(shopId, body.resourceId);
    if (
      stored?.externalModifiedAt &&
      modifiedAt &&
      modifiedAt.getTime() <= stored.externalModifiedAt.getTime() &&
      body.topic !== 'product.deleted'
    ) {
      await finish('SKIPPED_STALE');
      return { status: 'SKIPPED_STALE' };
    }
    try {
      if (body.topic === 'product.deleted') {
        await this.products.archive(shopId, body.resourceId, modifiedAt);
        await finish('PROCESSED');
        return { status: 'PROCESSED' };
      }
      const outcome = await this.sync.syncOne(shopId, body.resourceId);
      const status = outcome === 'unchanged' ? 'SKIPPED_STALE' : 'PROCESSED';
      await finish(status);
      return { status };
    } catch (err) {
      this.logger.warn(
        { shopId, externalId: body.resourceId, code: errorCode(err) },
        'woo webhook failed',
      );
      await finish('FAILED');
      // 502: the plugin's Action Scheduler retries the delivery.
      throw new DomainError('WOO_SYNC_FAILED');
    }
  }
}
