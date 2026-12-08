import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { FeedbackService } from '../feedback';
import { ProductMediaService, type TrainingMedia } from '../media';
import { ShopsService } from '../shops';

/** One line of the training manifest (JSONL): storage keys and hashes only, no URL, no person. */
export interface TrainingItem {
  mediaId: string;
  shopId: string;
  productId: string | null;
  source: 'MERCHANT_PHOTO' | 'APPROVED_GENERATED';
  storageKey: string;
  sha256: string;
  width: number;
  height: number;
  shotType: string | null;
}

export interface TrainingExport {
  exportId: string;
  createdAt: string;
  shops: number;
  items: TrainingItem[];
  /** sha256 of the JSONL body: what a trained model records as its data version. */
  manifestSha256: string;
  jsonl: string;
}

/**
 * M4.1 (ADR 0036, SCP-0017): the data of the platform's own LoRA fine-tune. Only shops whose
 * signed contract permits training; their approved photos, and AI outputs they approved whose
 * feedback carries `retainConsent` and whose job had no person or persona reference. A shopper's
 * photo or try-on output is never part of it (there is no separate training consent).
 * Training itself runs outside this repository on the domestic GPU.
 */
@Injectable()
export class TrainingService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(ProductMediaService) private readonly media: ProductMediaService,
    @Inject(FeedbackService) private readonly feedback: FeedbackService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  setConsent(
    shopId: string,
    on: boolean,
    ref: string | null,
    actorUserId: string,
    reason: string,
  ): Promise<{ before: boolean; after: boolean }> {
    return this.shops.setTrainingConsent(shopId, on, ref, actorUserId, reason);
  }

  async build(): Promise<Omit<TrainingExport, 'exportId' | 'createdAt'>> {
    const shopIds = await this.shops.trainingConsentedIds();
    const candidates: TrainingMedia[] = [];
    for (const shopId of shopIds) {
      candidates.push(
        ...(await this.prisma.forShop(shopId, (tx) => this.media.trainingCandidates(tx, shopId))),
      );
    }
    const retained = await this.feedback.retainConsented(
      candidates.flatMap((m) => (m.kind === 'GENERATED' && m.jobId ? [m.jobId] : [])),
    );
    const items: TrainingItem[] = candidates
      .filter((m) => m.kind === 'ORIGINAL' || (m.jobId !== null && retained.has(m.jobId)))
      .map((m) => ({
        mediaId: m.id,
        shopId: m.shopId,
        productId: m.productId,
        source: m.kind === 'ORIGINAL' ? 'MERCHANT_PHOTO' : 'APPROVED_GENERATED',
        storageKey: m.storageKey,
        sha256: m.sha256,
        width: m.width,
        height: m.height,
        shotType: m.shotType,
      }));
    const jsonl = items.map((i) => JSON.stringify(i)).join('\n') + (items.length ? '\n' : '');
    return {
      shops: new Set(items.map((i) => i.shopId)).size,
      items,
      manifestSha256: createHash('sha256').update(jsonl).digest('hex'),
      jsonl,
    };
  }

  /** Builds the manifest and records the export (operator, audited). */
  async export(actorUserId: string, reason: string): Promise<TrainingExport> {
    const built = await this.build();
    const exportId = `tx_${randomUUID()}`;
    const createdAt = new Date().toISOString();
    await this.audit.record({
      actorUserId,
      shopId: null,
      action: 'TRAINING_DATA_EXPORTED',
      targetType: 'TrainingExport',
      targetId: exportId,
      meta: {
        items: built.items.length,
        shops: built.shops,
        manifestSha256: built.manifestSha256,
        reason,
      },
    });
    return { exportId, createdAt, ...built };
  }
}
