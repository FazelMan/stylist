import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma.service';
import type { PrivateStorage } from '../media';

export const SHOPPER_STORAGE = Symbol('SHOPPER_STORAGE');

/**
 * Deletion of expired shopper photos (docs/04: daily job; CLAUDE.md rule 7). The try-on module
 * owns `shopper_photos` and the shopper-private bucket; the upload flow comes with M1.9.
 */
@Injectable()
export class TryonRetentionService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(SHOPPER_STORAGE) private readonly storage: PrivateStorage,
  ) {}

  /** Deletes a try-on result from shopper-private (M1.13 retention; the result lives here, M1.9). */
  async purgeJobOutputs(jobId: string): Promise<void> {
    await this.storage.deletePrefix(`tryon/${jobId}/`);
  }

  /** Deletes the file of every photo past `expiresAt` and marks the row; returns their shops. */
  async purgeExpiredPhotos(now: Date, limit = 500): Promise<{ id: string; shopId: string }[]> {
    const due = await this.prisma
      .unscoped('retention: expired shopper photos across shops')
      .shopperPhoto.findMany({
        where: { expiresAt: { lt: now }, deletedAt: null },
        select: { id: true, shopId: true, storageKey: true },
        orderBy: { expiresAt: 'asc' },
        take: limit,
      });
    const done: { id: string; shopId: string }[] = [];
    for (const p of due) {
      await this.storage.deletePrefix(p.storageKey);
      await this.prisma.forShop(p.shopId, (tx) =>
        tx.shopperPhoto.update({ where: { id: p.id, shopId: p.shopId }, data: { deletedAt: now } }),
      );
      done.push({ id: p.id, shopId: p.shopId });
    }
    return done;
  }
}
