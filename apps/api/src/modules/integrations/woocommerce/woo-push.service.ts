import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { PublishStudioToWooBody, ShotType, StudioJobView } from '@stylist/contracts';
import { DomainError } from '../../../common/domain-error';
import { PrismaService } from '../../../infra/prisma.service';
import { ExternalProductsService } from '../../catalog';
import { ExternalMediaService } from '../../media';
import { PhotoshootService, StudioToolsService } from '../../studio';
import { WooConnectionService } from './woo-connection.service';
import { errorCode } from './woo-sync.service';

/**
 * Photoshoot → WooCommerce (M1.10, docs/08 §2 step 9): the approved images become the product's
 * first images (featured shot first), the existing ones are sent back by id so nothing is lost.
 * Each product is marked as soon as WooCommerce took it, so a retry does not push it twice.
 */
@Injectable()
export class WooPushService implements OnModuleInit {
  private readonly logger = new Logger('WooPush');

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WooConnectionService) private readonly connections: WooConnectionService,
    @Inject(PhotoshootService) private readonly photoshoot: PhotoshootService,
    @Inject(ExternalProductsService) private readonly products: ExternalProductsService,
    @Inject(ExternalMediaService) private readonly media: ExternalMediaService,
    @Inject(StudioToolsService) private readonly studio: StudioToolsService,
  ) {}

  onModuleInit(): void {
    this.photoshoot.setExternalPublisher((shopId, batchId, featured) =>
      this.publish(shopId, batchId, featured),
    );
  }

  async publish(
    shopId: string,
    batchId: string,
    featuredShot: ShotType | null,
  ): Promise<{ published: number; zipUrl: string | null }> {
    const conn = await this.connections.active(shopId);
    const groups = await this.photoshoot.approvedForExternal(shopId, batchId, featuredShot);
    if (groups.every((g) => g.images.length === 0))
      throw new DomainError('PHOTOSHOOT_NOTHING_APPROVED');
    const links = await this.products.externalIds(
      shopId,
      groups.map((g) => g.productId),
    );
    if (groups.some((g) => !links.has(g.productId)))
      throw new DomainError('WOO_PRODUCT_NOT_LINKED');
    const client = await this.connections.client(conn);
    let published = 0;
    for (const group of groups) {
      if (group.images.length === 0) continue;
      const externalId = links.get(group.productId) ?? '';
      try {
        const current = await client.product(externalId);
        if (!current) throw new DomainError('WOO_PRODUCT_NOT_FOUND');
        const added = group.images.map((img, i) => ({
          src: img.url,
          name: `fai-${externalId}-${(img.shotType ?? 'shot').toLowerCase()}-${i + 1}.jpg`,
          alt: current.name,
        }));
        const res = await client.putImages(externalId, [
          ...added,
          ...current.images.map((img) => ({ id: img.id })),
        ]);
        const ids = res.images.slice(0, added.length).map((img) => String(img.id));
        await this.prisma.forShop(shopId, (tx) =>
          this.media.setExternalIds(
            tx,
            shopId,
            group.images.flatMap((img, i) => {
              const id = ids[i];
              return id ? [{ mediaId: img.mediaId, externalId: id }] : [];
            }),
          ),
        );
        await this.photoshoot.markExternallyPublished(
          shopId,
          batchId,
          group.images.map((img) => img.mediaId),
          false,
        );
        published += group.images.length;
      } catch (err) {
        if (err instanceof DomainError && err.code === 'WOO_PRODUCT_NOT_FOUND') throw err;
        this.logger.warn({ shopId, batchId, code: errorCode(err) }, 'woo image push failed');
        throw new DomainError('WOO_PUSH_FAILED');
      }
    }
    await this.photoshoot.markExternallyPublished(shopId, batchId, [], true);
    return { published, zipUrl: null };
  }

  /**
   * ADR 0079: one approved studio image → the product's gallery on the shop's WooCommerce site.
   * The images already there are sent back by id (nothing is removed); `asMain` puts the new one
   * first. The output keeps the attachment id, so a repeat changes nothing and a sync does not
   * import it back; a claim stops two clicks from sending it twice.
   */
  async publishStudio(
    shopId: string,
    jobId: string,
    body: PublishStudioToWooBody,
  ): Promise<StudioJobView> {
    const conn = await this.connections.active(shopId);
    const item = await this.studio.forExternal(shopId, jobId, body);
    if (item.externalId !== null && !item.externalId.startsWith('pending:'))
      return this.studio.get(shopId, jobId);
    const externalId = (await this.products.externalIds(shopId, [item.productId])).get(
      item.productId,
    );
    if (!externalId) throw new DomainError('WOO_PRODUCT_NOT_LINKED');
    if (!(await this.studio.claimExternal(shopId, item.mediaId)))
      throw new DomainError('WOO_PUSH_RUNNING');
    let wooImageId: string | undefined;
    try {
      const client = await this.connections.client(conn);
      const current = await client.product(externalId);
      if (!current) throw new DomainError('WOO_PRODUCT_NOT_FOUND');
      const added = {
        src: item.url,
        name: `fai-${externalId}-studio-${jobId.slice(-8)}.jpg`,
        alt: current.name,
      };
      const kept = current.images.map((img) => ({ id: img.id }));
      const res = await client.putImages(
        externalId,
        body.asMain ? [added, ...kept] : [...kept, added],
      );
      const before = new Set(current.images.map((img) => img.id));
      wooImageId = res.images
        .map((img) => img.id)
        .find((id) => !before.has(id))
        ?.toString();
      if (!wooImageId) throw new DomainError('WOO_PUSH_FAILED');
    } catch (err) {
      await this.studio.settleExternal(shopId, item.mediaId, null);
      if (err instanceof DomainError && err.code === 'WOO_PRODUCT_NOT_FOUND') throw err;
      this.logger.warn({ shopId, jobId, code: errorCode(err) }, 'woo studio image push failed');
      throw new DomainError('WOO_PUSH_FAILED');
    }
    await this.studio.settleExternal(shopId, item.mediaId, wooImageId);
    return this.studio.get(shopId, jobId);
  }
}
