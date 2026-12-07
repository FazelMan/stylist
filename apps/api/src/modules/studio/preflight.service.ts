import { Inject, Injectable } from '@nestjs/common';
import {
  type BrandKit,
  type GarmentKind,
  PHOTO_GOOD_PX,
  PHOTO_MIN_PX,
  type PhotoshootRequestBody,
  type PhotoshootShotInput,
  type PreflightIssue,
  type PreflightResult,
  type ProductView,
  type ShotType,
  TEXTURED_KNITS,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import type { TenantTx } from '../../infra/prisma.service';
import { CategoriesService, ProductsService } from '../catalog';
import { CreditsService } from '../credits';
import { JobsService } from '../jobs';
import { BrandKitService } from './brand-kit.service';
import { type GarmentPhotoRow, GarmentSpecService } from './garment-spec.service';
import { IdentityPackService } from './identity-pack.service';

/** One shot to make: the self-contained job input without its batch id (Q20). */
export interface ShotPlan {
  productId: string;
  shotType: ShotType;
  input: Omit<PhotoshootShotInput, 'batchId'>;
}

/** A product of a batch (`photoshoot_batches.items`, SCP-0008). */
export interface BatchItem {
  productId: string;
  colorName: string | null;
  modelSize: string | null;
  garmentKind: GarmentKind | null;
}

export interface PreflightOutcome {
  result: PreflightResult;
  plans: ShotPlan[];
  items: BatchItem[];
}

/** Attributes copied into the shot input, only when the merchant entered or confirmed them. */
const GARMENT_ATTRS = {
  fit: 'fit',
  lengthClass: 'length_class',
  legShape: 'leg_shape',
  neckline: 'neckline',
  sleeveType: 'sleeve_type',
  pattern: 'pattern',
  stretch: 'stretch',
} as const;
const MAX_PERSONA_REFS = 2;
const MAX_DETAIL_REFS = 2;
const HEX = /^#[0-9A-F]{6}$/;

const longSide = (p: GarmentPhotoRow) => Math.max(p.width, p.height);

/** Merchant value of an attribute (rule 6: an AI value the merchant has not confirmed is not used). */
export function merchantValue(product: ProductView, key: string): string | null {
  const a = product.attributes.find((x) => x.key === key);
  if (!a || typeof a.value !== 'string') return null;
  const confirmed = a.source.startsWith('MERCHANT') || a.verifiedAt !== null;
  return confirmed ? a.value.slice(0, 40) : null;
}

/** Photos for one colour: those of the colour first, then the ones without a colour. */
function forColor(photos: GarmentPhotoRow[], role: GarmentPhotoRow['role'], color: string | null) {
  const of = photos.filter((p) => p.role === role && p.usable && longSide(p) >= PHOTO_MIN_PX);
  return [
    ...of.filter((p) => color !== null && p.colorName === color),
    ...of.filter((p) => p.colorName === null),
  ];
}

/**
 * Preflight of a photoshoot (docs/08 §1.3, M1.7 الف task 2). Costs nothing. Every problem is a
 * coded issue that the panel shows in plain Persian: ERROR means the shot (or product) is not
 * made, WARNING means it is made but may be weaker. A back shot without a back photo is never
 * runnable (docs/phases M1.7 الف acceptance).
 */
@Injectable()
export class PreflightService {
  constructor(
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(CreditsService) private readonly credits: CreditsService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(GarmentSpecService) private readonly specs: GarmentSpecService,
    @Inject(IdentityPackService) private readonly packs: IdentityPackService,
    @Inject(BrandKitService) private readonly brandKits: BrandKitService,
  ) {}

  async run(tx: TenantTx, shopId: string, body: PhotoshootRequestBody): Promise<PreflightOutcome> {
    const issues: PreflightIssue[] = [];
    const plans: ShotPlan[] = [];
    const items: BatchItem[] = [];
    const issue = (
      code: PreflightIssue['code'],
      severity: PreflightIssue['severity'],
      productId: string | null = null,
      shotType: ShotType | null = null,
    ) => issues.push({ productId, shotType, code, severity });

    const pack = await this.packs.forShoot(tx, shopId, body.identityPackId);
    if (!pack.locked) issue('PACK_NOT_LOCKED', 'ERROR');
    if (pack.consentExpired) issue('CONSENT_EXPIRED', 'ERROR');
    const packOk = pack.locked && !pack.consentExpired && pack.mediaIds.length > 0;
    const brand = await this.brandKits.getIn(tx, shopId);
    const shotTypes = [...new Set(body.shotTypes)];

    for (const productId of [...new Set(body.productIds)]) {
      const product = await this.products.view(tx, shopId, productId).catch((err: unknown) => {
        if (err instanceof DomainError && err.code === 'PRODUCT_NOT_FOUND') return null;
        throw err;
      });
      if (!product) {
        issue('PRODUCT_NOT_FOUND', 'ERROR', productId);
        continue;
      }
      const category = await this.categories.get(product.categoryId);
      const colors = [...new Set(product.variants.map((v) => v.colorName))].sort((a, b) =>
        a.localeCompare(b, 'fa'),
      );
      const wanted = body.colors[productId];
      const colorName =
        wanted !== undefined && colors.includes(wanted) ? wanted : (colors[0] ?? null);
      const modelSize = product.modelWearsSize;
      items.push({ productId, colorName, modelSize, garmentKind: category.garmentKind });

      // Adult models only: a kids' product is never shot on a model (CLAUDE.md prohibitions).
      if (product.ageGroup === 'KIDS' || product.categoryId.startsWith('kids')) {
        issue('KIDS_PRODUCT', 'ERROR', productId);
        continue;
      }
      let blocked = false;
      const spec = await this.specs.specOf(tx, shopId, productId);
      if (!spec) {
        issue('NO_SPEC', 'ERROR', productId);
        blocked = true;
      }
      if (!modelSize) {
        issue('NO_MODEL_SIZE', 'ERROR', productId);
        blocked = true;
      }
      const measurements: Record<string, number> = {};
      for (const m of product.measurements) {
        if (m.size === modelSize && m.valueCm > 0) measurements[m.key] = m.valueCm;
      }
      if (modelSize && category.measurementKeys.some((k) => measurements[k] === undefined)) {
        issue('MEASUREMENTS_INCOMPLETE', 'WARNING', productId);
      }

      const photos = await this.specs.photosOf(tx, shopId, productId);
      const usable = photos.filter((p) => p.usable);
      if (usable.some((p) => longSide(p) < PHOTO_MIN_PX)) {
        issue('VERY_LOW_RESOLUTION', 'WARNING', productId);
      } else if (usable.some((p) => longSide(p) < PHOTO_GOOD_PX)) {
        issue('LOW_RESOLUTION', 'WARNING', productId);
      }
      const front = forColor(photos, 'FRONT', colorName);
      const back = forColor(photos, 'BACK', colorName);
      const details = forColor(photos, 'DETAIL', colorName);
      if (front.length === 0) {
        issue('NO_FRONT_PHOTO', 'ERROR', productId);
        blocked = true;
      }
      const pattern = merchantValue(product, 'pattern');
      const textured =
        (spec !== null && TEXTURED_KNITS.includes(spec.knitType)) ||
        (pattern !== null && pattern !== 'SOLID');
      if (textured && details.length === 0) issue('NO_DETAIL_PHOTO', 'WARNING', productId);
      if (blocked || !packOk || !spec || !modelSize) continue;

      const colorTarget = this.colorTarget(photos, product, colorName);
      const listed = brand.shotList[category.garmentKind];
      for (const shotType of shotTypes) {
        if (!listed.includes(shotType)) issue('SHOT_NOT_IN_LIST', 'WARNING', productId, shotType);
        const garment = shotType === 'BACK_FULL' ? back[0] : front[0];
        if (!garment) {
          issue('NO_BACK_PHOTO', 'ERROR', productId, shotType);
          continue;
        }
        if (shotType === 'DETAIL_CLOSEUP' && details.length === 0) {
          issue('NO_DETAIL_PHOTO', 'ERROR', productId, shotType);
          continue;
        }
        const refs: PhotoshootShotInput['refs'] = [
          ...pack.mediaIds
            .slice(0, MAX_PERSONA_REFS)
            .map((mediaId) => ({ mediaId, role: 'PERSONA' as const, photoRole: null })),
          { mediaId: garment.mediaId, role: 'GARMENT', photoRole: garment.role },
          ...(shotType === 'DETAIL_CLOSEUP' || textured ? details : [])
            .slice(0, MAX_DETAIL_REFS)
            .map((d) => ({ mediaId: d.mediaId, role: 'DETAIL' as const, photoRole: d.role })),
        ];
        plans.push({
          productId,
          shotType,
          input: {
            productId,
            shotType,
            colorName,
            refs,
            garment: {
              category: product.categoryId.slice(0, 60),
              garmentKind: category.garmentKind,
              fit: merchantValue(product, GARMENT_ATTRS.fit),
              lengthClass: merchantValue(product, GARMENT_ATTRS.lengthClass),
              legShape: merchantValue(product, GARMENT_ATTRS.legShape),
              neckline: merchantValue(product, GARMENT_ATTRS.neckline),
              sleeveType: merchantValue(product, GARMENT_ATTRS.sleeveType),
              pattern,
              stretch: merchantValue(product, GARMENT_ATTRS.stretch),
              knitType: spec.knitType,
              thickness: spec.thickness,
            },
            measurements,
            modelSize,
            modelHeightCm: pack.heightCm,
            brand: brandForJob(brand),
            colorTarget,
            regenerate: null,
          },
        });
      }
    }

    const unit = await this.jobs.shopCost(tx, shopId, 'PHOTOSHOOT_SHOT');
    const wallet = await this.credits.find({ shopId });
    return {
      result: {
        issues,
        runnable: plans.map((p) => ({ productId: p.productId, shotType: p.shotType })),
        costCredits: unit * plans.length,
        balance: wallet ? Math.max(0, wallet.balance - wallet.reserved) : 0,
      },
      plans,
      items,
    };
  }

  /** HEX target of the shot's colour (docs/08 §1.1): colour reference, then the variant's HEX. */
  private colorTarget(
    photos: GarmentPhotoRow[],
    product: ProductView,
    colorName: string | null,
  ): string | null {
    const withTarget = photos.filter((p) => p.usable && p.colorTarget !== null);
    const pick =
      withTarget.find((p) => p.role === 'COLOR_REFERENCE' && p.colorName === colorName) ??
      withTarget.find((p) => p.colorName === colorName) ??
      withTarget.find((p) => p.role === 'COLOR_REFERENCE' && p.colorName === null);
    if (pick?.colorTarget) return pick.colorTarget;
    const hex = product.variants.find((v) => v.colorName === colorName)?.colorHex?.toUpperCase();
    return hex && HEX.test(hex) ? hex : null;
  }
}

export function brandForJob(brand: BrandKit): PhotoshootShotInput['brand'] {
  return {
    background: brand.background,
    lighting: brand.lighting,
    aspectRatio: brand.aspectRatio,
    outputWidthPx: brand.outputWidthPx,
    headroomPct: brand.headroomPct,
    grainLevel: brand.grainLevel,
  };
}
