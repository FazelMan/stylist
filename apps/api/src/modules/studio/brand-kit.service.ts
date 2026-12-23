import { Inject, Injectable } from '@nestjs/common';
import {
  type BrandKit,
  DEFAULT_BRAND_KIT,
  DEFAULT_SHOT_LIST,
  type GarmentKind,
  type ShotType,
  brandKitSchema,
  type Headwear,
  headwearSchema,
} from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { PrismaService, type TenantTx } from '../../infra/prisma.service';
import { StudioMediaService } from '../media';
import { IdentityPackService } from './identity-pack.service';

const backgroundSchema = brandKitSchema.shape.background;
const shotListSchema = brandKitSchema.shape.shotList;
const lightingSchema = brandKitSchema.shape.lighting;
const aspectSchema = brandKitSchema.shape.aspectRatio;

/**
 * Brand Kit of a shop (docs/08 §1.2): background, light, aspect ratio, output width, headroom,
 * grain, style references and the Shot List per garment kind. A shop without one gets the
 * defaults; style references are approved images of the shop (kept as storage keys).
 */
@Injectable()
export class BrandKitService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(StudioMediaService) private readonly media: StudioMediaService,
    @Inject(IdentityPackService) private readonly packs: IdentityPackService,
  ) {}

  get(shopId: string): Promise<BrandKit> {
    return this.prisma.forShop(shopId, (tx) => this.getIn(tx, shopId));
  }

  async getIn(tx: TenantTx, shopId: string): Promise<BrandKit> {
    const row = await tx.brandKit.findUnique({ where: { shopId } });
    if (!row) return DEFAULT_BRAND_KIT;
    const refs = await this.media.byKeys(tx, shopId, row.styleRefKeys);
    const idByKey = new Map(refs.map((r) => [r.storageKey, r.id]));
    const stored = shotListSchema.safeParse(row.shotList);
    return {
      background: backgroundSchema.catch(DEFAULT_BRAND_KIT.background).parse(row.background),
      lighting: lightingSchema.catch(DEFAULT_BRAND_KIT.lighting).parse(row.lighting),
      aspectRatio: aspectSchema.catch(DEFAULT_BRAND_KIT.aspectRatio).parse(row.aspectRatio),
      outputWidthPx: row.outputWidthPx,
      headroomPct: row.headroomPct,
      grainLevel: row.grainLevel,
      styleRefMediaIds: row.styleRefKeys.flatMap((k) => idByKey.get(k) ?? []),
      // Kinds the shop never set keep the default list.
      shotList: { ...DEFAULT_SHOT_LIST, ...(stored.success ? stored.data : {}) },
      identityPackId: row.identityPackId,
      hijabOnly: row.hijabOnly,
      headwear: headwearSchema.nullable().catch(null).parse(row.headwear),
    };
  }

  /** The shop's defaults of «فقط تصاویر با حجاب» and «پوشش سر» (owner request 2026-12-08). */
  async headDefaults(
    tx: TenantTx,
    shopId: string,
  ): Promise<{ hijabOnly: boolean; headwear: Headwear | null }> {
    const row = await tx.brandKit.findUnique({
      where: { shopId },
      select: { hijabOnly: true, headwear: true },
    });
    return {
      hijabOnly: row?.hijabOnly ?? false,
      headwear: headwearSchema
        .nullable()
        .catch(null)
        .parse(row?.headwear ?? null),
    };
  }

  /**
   * The persona of the shop's «Persona برند» (M2.5, ADR 0024): the default model of every studio
   * tool. null when none is set or the pack is no longer usable (unlocked or consent expired).
   */
  async brandPersonaId(tx: TenantTx, shopId: string): Promise<string | null> {
    const row = await tx.brandKit.findUnique({
      where: { shopId },
      select: { identityPackId: true },
    });
    if (!row?.identityPackId) return null;
    const pack = await this.packs.forShoot(tx, shopId, row.identityPackId);
    return pack.locked && !pack.consentExpired ? pack.personaId : null;
  }

  async put(shopId: string, body: BrandKit): Promise<BrandKit> {
    return this.prisma.forShop(shopId, async (tx) => {
      const ids = [...new Set(body.styleRefMediaIds)];
      const rows = await this.media.rows(tx, shopId, ids);
      const ok = rows.filter(
        (r) => r.kind === 'ORIGINAL' && (r.status === 'APPROVED' || r.status === 'PUBLISHED'),
      );
      if (ok.length !== ids.length) throw new DomainError('MEDIA_NOT_FOUND');
      const keyById = new Map(ok.map((r) => [r.id, r.storageKey]));
      if (body.identityPackId !== null) {
        // «Persona برند» (M2.5): only a locked pack whose consent is still valid (ADR 0024).
        const pack = await this.packs.forShoot(tx, shopId, body.identityPackId);
        if (!pack.locked) throw new DomainError('IDENTITY_PACK_NOT_READY');
        if (pack.consentExpired) throw new DomainError('IDENTITY_PACK_CONSENT_REQUIRED');
      }
      const data = {
        background: body.background as Prisma.InputJsonValue,
        lighting: body.lighting,
        aspectRatio: body.aspectRatio,
        outputWidthPx: body.outputWidthPx,
        headroomPct: body.headroomPct,
        grainLevel: body.grainLevel,
        styleRefKeys: ids.flatMap((id) => keyById.get(id) ?? []),
        shotList: body.shotList as Prisma.InputJsonValue,
        identityPackId: body.identityPackId,
        hijabOnly: body.hijabOnly,
        headwear: body.headwear,
      };
      await tx.brandKit.upsert({
        where: { shopId },
        create: { shopId, ...data },
        update: data,
      });
      return this.getIn(tx, shopId);
    });
  }
}

/** Order of shots in the gallery for a garment kind (Shot List first, then the rest). */
export function shotOrder(kit: BrandKit, kind: GarmentKind): ShotType[] {
  const list = kit.shotList[kind];
  const rest = DEFAULT_SHOT_LIST.TOP.filter((s) => !list.includes(s));
  return [...list, ...rest];
}
