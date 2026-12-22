import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import {
  type CreateIdentityPackBody,
  type IdentityPackView,
  identityPackJobInputSchema,
  patchIdentityPackBody,
} from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { FeaturesService } from '../../infra/features.service';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { type BatchJob, type FinishedJob, JobsService, isFinal } from '../jobs';
import { GeneratedMediaService, StudioMediaService } from '../media';

/** Reference images of a pack (docs/08 §1.2, Q182). */
export const PACK_MIN_IMAGES = 6;
export const PACK_MAX_IMAGES = 8;
const SYNTHETIC_COUNT = 6;
const PRODUCING = new Set(['SUCCEEDED', 'NEEDS_REVIEW']);

interface PackRow {
  id: string;
  personaId: string;
  name: string;
  kind: 'SYNTHETIC' | 'UPLOADED_CONSENTED';
  refImageKeys: string[];
  heightCm: number;
  consentExpiresAt: Date | null;
  lockedAt: Date | null;
  createdAt: Date;
}
const PACK_SELECT = {
  id: true,
  personaId: true,
  name: true,
  kind: true,
  refImageKeys: true,
  heightCm: true,
  consentExpiresAt: true,
  lockedAt: true,
  createdAt: true,
} as const;

/** A pack as the photoshoot reads it (preflight, shot inputs). */
export interface PackForShoot {
  id: string;
  personaId: string;
  heightCm: number;
  locked: boolean;
  consentExpired: boolean;
  /** Approved reference images, in the pack's order. */
  mediaIds: string[];
}

/**
 * Identity Pack — the shop's brand model (docs/08 §1.2): a synthetic person made from a
 * structured description (IDENTITY_PACK_CREATE, 6 images) or a real model with a signed consent
 * form. Locked packs never change their images; an expired consent blocks the pack in preflight.
 */
@Injectable()
export class IdentityPackService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(StudioMediaService) private readonly media: StudioMediaService,
    @Inject(GeneratedMediaService) private readonly generated: GeneratedMediaService,
    @Inject(FeaturesService) private readonly features: FeaturesService,
  ) {}

  onModuleInit(): void {
    this.jobs.onJobFinished(async (job) => {
      if (job.type === 'IDENTITY_PACK_CREATE') await this.onCreated(job);
    });
  }

  list(shopId: string): Promise<IdentityPackView[]> {
    return this.prisma.forShop(shopId, async (tx) => {
      const rows = await tx.identityPack.findMany({
        where: { shopId },
        orderBy: { createdAt: 'desc' },
        select: PACK_SELECT,
      });
      const views: IdentityPackView[] = [];
      for (const row of rows) views.push(await this.viewOf(tx, shopId, row));
      return views;
    });
  }

  async create(
    shopId: string,
    userId: string,
    body: CreateIdentityPackBody,
  ): Promise<IdentityPackView> {
    // ADR 0084: a synthetic brand model is AI work of the photoshoot, behind the same switch.
    if (body.kind === 'SYNTHETIC') await this.features.assertEnabled('photoshoot', { shopId });
    return this.prisma.forShop(shopId, async (tx) => {
      if (body.kind === 'SYNTHETIC') {
        const persona = await tx.modelPersona.create({
          data: {
            shopId,
            name: body.name,
            imageKey: '',
            gender: body.description.gender,
            heightCm: body.description.heightCm,
            // Codes only (gender, age band, body shape...); the free text stays in the job input.
            description: JSON.stringify(body.description),
            source: 'SYNTHETIC',
          },
          select: { id: true },
        });
        const pack = await tx.identityPack.create({
          data: {
            shopId,
            personaId: persona.id,
            name: body.name,
            kind: 'SYNTHETIC',
            refImageKeys: [],
            heightCm: body.description.heightCm,
          },
          select: PACK_SELECT,
        });
        const input = identityPackJobInputSchema.parse({
          packId: pack.id,
          description: body.description,
          text: body.text,
          count: SYNTHETIC_COUNT,
        });
        await this.jobs.createAiJob(tx, shopId, { type: 'IDENTITY_PACK_CREATE', input, userId });
        return this.viewOf(tx, shopId, pack);
      }

      const expires = new Date(body.consentExpiresAt);
      if (!(expires.getTime() > Date.now())) {
        throw new DomainError('IDENTITY_PACK_CONSENT_REQUIRED');
      }
      const ids = [...new Set(body.mediaIds)];
      if (ids.length < PACK_MIN_IMAGES) throw new DomainError('IDENTITY_PACK_NOT_READY');
      const rows = await this.media.rows(tx, shopId, [...ids, body.consentMediaId]);
      const byId = new Map(rows.map((r) => [r.id, r]));
      const ready = (id: string) => {
        const r = byId.get(id);
        return (
          r !== undefined &&
          r.kind === 'ORIGINAL' &&
          !r.aiGenerated &&
          (r.status === 'APPROVED' || r.status === 'PUBLISHED')
        );
      };
      if (!ready(body.consentMediaId)) throw new DomainError('IDENTITY_PACK_CONSENT_REQUIRED');
      if (!ids.every(ready)) throw new DomainError('MEDIA_NOT_FOUND');
      const keys = ids.flatMap((id) => byId.get(id)?.storageKey ?? []);
      const consentKey = byId.get(body.consentMediaId)?.storageKey ?? null;
      const persona = await tx.modelPersona.create({
        data: {
          shopId,
          name: body.name,
          imageKey: keys[0] ?? '',
          gender: body.gender,
          heightCm: body.heightCm,
          source: 'UPLOADED_CONSENTED',
          consentKey,
          consentExpiresAt: expires,
        },
        select: { id: true },
      });
      const pack = await tx.identityPack.create({
        data: {
          shopId,
          personaId: persona.id,
          name: body.name,
          kind: 'UPLOADED_CONSENTED',
          refImageKeys: keys,
          heightCm: body.heightCm,
          consentKey,
          consentExpiresAt: expires,
        },
        select: PACK_SELECT,
      });
      return this.viewOf(tx, shopId, pack);
    });
  }

  async patch(
    shopId: string,
    packId: string,
    body: z.output<typeof patchIdentityPackBody>,
  ): Promise<IdentityPackView> {
    return this.prisma.forShop(shopId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM identity_packs WHERE id = ${packId} AND "shopId" = ${shopId} FOR UPDATE`;
      const pack = await this.mustFind(tx, shopId, packId);
      const data: { name?: string; lockedAt?: Date } = {};
      if (body.name !== undefined) data.name = body.name;
      if (body.lock && !pack.lockedAt) {
        if (pack.consentExpiresAt && pack.consentExpiresAt.getTime() <= Date.now()) {
          throw new DomainError('IDENTITY_PACK_CONSENT_REQUIRED');
        }
        const n = pack.refImageKeys.length;
        if (n < PACK_MIN_IMAGES || n > PACK_MAX_IMAGES) {
          throw new DomainError('IDENTITY_PACK_NOT_READY');
        }
        data.lockedAt = new Date();
      }
      const row =
        Object.keys(data).length === 0
          ? pack
          : await tx.identityPack.update({
              where: { id_shopId: { id: packId, shopId } },
              data,
              select: PACK_SELECT,
            });
      return this.viewOf(tx, shopId, row);
    });
  }

  /** The pack for a photoshoot; throws IDENTITY_PACK_NOT_FOUND when it is not this shop's. */
  async forShoot(tx: TenantTx, shopId: string, packId: string): Promise<PackForShoot> {
    const pack = await this.mustFind(tx, shopId, packId);
    const rows = await this.media.byKeys(tx, shopId, pack.refImageKeys);
    const byKey = new Map(
      rows
        .filter((r) => r.status === 'APPROVED' || r.status === 'PUBLISHED')
        .map((r) => [r.storageKey, r.id]),
    );
    return {
      id: pack.id,
      personaId: pack.personaId,
      heightCm: pack.heightCm,
      locked: pack.lockedAt !== null,
      consentExpired:
        pack.consentExpiresAt !== null && pack.consentExpiresAt.getTime() <= Date.now(),
      mediaIds: pack.refImageKeys.flatMap((k) => byKey.get(k) ?? []),
    };
  }

  /** IDENTITY_PACK_CREATE finished: its outputs become the pack's reference images. */
  async onCreated(job: FinishedJob): Promise<void> {
    if (!PRODUCING.has(job.status)) return;
    // The media rows are made by the media module's handler; make sure they exist (idempotent).
    await this.generated.createGenerated(job);
    await this.prisma.forShop(job.shopId, async (tx) => {
      const row = await this.jobs.batchJob(tx, job.shopId, job.id);
      const input = identityPackJobInputSchema.safeParse(row?.input);
      if (!input.success) return;
      const packId = input.data.packId;
      await tx.$queryRaw`SELECT id FROM identity_packs WHERE id = ${packId} AND "shopId" = ${job.shopId} FOR UPDATE`;
      const pack = await tx.identityPack.findUnique({
        where: { id_shopId: { id: packId, shopId: job.shopId } },
        select: { lockedAt: true, refImageKeys: true, personaId: true },
      });
      // A locked pack never changes; a pack with images keeps them (re-delivered notification).
      if (!pack || pack.lockedAt || pack.refImageKeys.length > 0) return;
      const outputs = (await this.media.outputsOf(tx, job.shopId, [job.id])).get(job.id) ?? [];
      const chosen = outputs.slice(0, PACK_MAX_IMAGES);
      await this.media.setStatus(
        tx,
        job.shopId,
        chosen.map((m) => m.id),
        'APPROVED',
      );
      const keys = chosen.map((m) => m.storageKey);
      await tx.identityPack.update({
        where: { id_shopId: { id: packId, shopId: job.shopId } },
        data: { refImageKeys: keys },
      });
      await tx.modelPersona.updateMany({
        where: { id: pack.personaId, shopId: job.shopId },
        data: { imageKey: keys[0] ?? '' },
      });
    });
  }

  private async mustFind(tx: TenantTx, shopId: string, packId: string): Promise<PackRow> {
    const pack = await tx.identityPack.findUnique({
      where: { id_shopId: { id: packId, shopId } },
      select: PACK_SELECT,
    });
    if (!pack) throw new DomainError('IDENTITY_PACK_NOT_FOUND');
    return pack;
  }

  private async viewOf(tx: TenantTx, shopId: string, pack: PackRow): Promise<IdentityPackView> {
    const job: BatchJob | null =
      pack.kind === 'SYNTHETIC'
        ? await this.jobs.latestByInput(tx, shopId, 'IDENTITY_PACK_CREATE', 'packId', pack.id)
        : null;
    const rows = await this.media.byKeys(tx, shopId, pack.refImageKeys);
    const byKey = new Map(rows.map((r) => [r.storageKey, r]));
    const images: IdentityPackView['images'] = [];
    for (const key of pack.refImageKeys) {
      const row = byKey.get(key);
      if (row) images.push({ mediaId: row.id, url: await this.media.imageUrl(row) });
    }
    const expired = pack.consentExpiresAt !== null && pack.consentExpiresAt.getTime() <= Date.now();
    const status: IdentityPackView['status'] = expired
      ? 'CONSENT_EXPIRED'
      : pack.lockedAt
        ? 'LOCKED'
        : images.length >= PACK_MIN_IMAGES
          ? 'READY'
          : job &&
              (!isFinal(job.status) ||
                // Delivered, but the finish handler has not stored the images yet.
                (PRODUCING.has(job.status) && pack.refImageKeys.length === 0))
            ? 'GENERATING'
            : 'FAILED';
    return {
      id: pack.id,
      personaId: pack.personaId,
      name: pack.name,
      kind: pack.kind,
      status,
      heightCm: pack.heightCm,
      images,
      jobId: job?.id ?? null,
      lockedAt: pack.lockedAt?.toISOString() ?? null,
      consentExpiresAt: pack.consentExpiresAt?.toISOString() ?? null,
      createdAt: pack.createdAt.toISOString(),
    };
  }
}
