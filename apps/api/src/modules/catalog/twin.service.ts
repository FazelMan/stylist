import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type GarmentTwinView,
  GlbError,
  TWIN_MAX_BYTES,
  type TwinMeasurements,
  isInRange,
  normalizeSize,
  readGlb,
  twinMeasurementsSchema,
  twinValuesCm,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { AuditService } from '../audit';
import { ProductMediaService } from '../media';
import { ShopsService } from '../shops';
import { CatalogSettingsService } from './catalog-settings.service';
import { CategoriesService } from './categories.service';
import { ProvenanceService } from './provenance.service';

/** Confidence of a CAD measurement: exact geometry, but the export may not match production. */
export const TWIN_CONFIDENCE = 0.95;
/** The model's height and the CAD `length` may differ by this share before a warning. */
const LENGTH_TOLERANCE = 0.15;

type Rejected = GarmentTwinView['rejected'];

/**
 * M4.3 (ADR 0038): an Enterprise brand imports the garment's digital twin (GLB + CAD measurement
 * JSON). The GLB is checked and kept in the private bucket; the measurements become DIGITAL_TWIN
 * values that never replace the seller's own (rule 6) and are better than a size chart.
 */
@Injectable()
export class TwinService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(ProductMediaService) private readonly media: ProductMediaService,
    @Inject(ProvenanceService) private readonly provenance: ProvenanceService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(CatalogSettingsService) private readonly settings: CatalogSettingsService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  static parseMeasurements(raw: string | undefined): TwinMeasurements {
    let json: unknown;
    try {
      json = JSON.parse(raw ?? '');
    } catch {
      throw new DomainError('TWIN_MEASUREMENTS_INVALID');
    }
    const parsed = twinMeasurementsSchema.safeParse(json);
    if (!parsed.success) throw new DomainError('TWIN_MEASUREMENTS_INVALID');
    return parsed.data;
  }

  async upload(
    shopId: string,
    userId: string,
    productId: string,
    file: Buffer | undefined,
    measurementsRaw: string | undefined,
  ): Promise<GarmentTwinView> {
    if ((await this.shops.slaTierOf(shopId)) === 'NONE') {
      throw new DomainError('TWIN_ENTERPRISE_ONLY');
    }
    if (!file || file.byteLength === 0) throw new DomainError('TWIN_FILE_INVALID');
    if (file.byteLength > TWIN_MAX_BYTES) throw new DomainError('TWIN_TOO_LARGE');
    const measurements = TwinService.parseMeasurements(measurementsRaw);
    let facts;
    try {
      facts = readGlb(new Uint8Array(file.buffer, file.byteOffset, file.byteLength));
    } catch (err) {
      if (err instanceof GlbError) throw new DomainError('TWIN_FILE_INVALID');
      throw err;
    }
    const sha256 = createHash('sha256').update(file).digest('hex');
    const ranges = await this.settings.measurementRanges();

    // Every value is checked before anything is written: an unknown product, or a file with no
    // usable value, stores nothing.
    const checked = await this.prisma.forShop(shopId, async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, shopId },
        select: { categoryId: true },
      });
      if (!product) throw new DomainError('PRODUCT_NOT_FOUND');
      const sizes = new Set(
        (await tx.variant.findMany({ where: { shopId, productId }, select: { size: true } })).map(
          (v) => v.size,
        ),
      );
      const previous = await tx.garmentTwin.findFirst({
        where: { shopId, productId },
        select: { storageKey: true },
      });
      return { categoryId: product.categoryId, sizes, previous: previous?.storageKey ?? null };
    });
    const category = await this.categories.get(checked.categoryId);
    const rejected: Rejected = [];
    const accepted: { size: string; key: string; valueCm: number }[] = [];
    for (const v of twinValuesCm(measurements)) {
      const size = normalizeSize(v.size);
      const reason = !checked.sizes.has(size)
        ? 'SIZE_UNKNOWN'
        : !category.measurementKeys.includes(v.key)
          ? 'KEY_NOT_IN_CATEGORY'
          : !isInRange(ranges, v.key, v.valueCm)
            ? 'OUT_OF_RANGE'
            : null;
      if (reason) rejected.push({ size: v.size, key: v.key, reason });
      else accepted.push({ size, key: v.key, valueCm: v.valueCm });
    }
    if (accepted.length === 0) throw new DomainError('TWIN_NO_VALID_MEASUREMENTS', { rejected });
    // A model at the wrong scale (cm exported as m) is the common export mistake: its height is far
    // from every size's CAD length.
    const lengths = twinValuesCm(measurements).filter((v) => v.key === 'length');
    const height = facts.bboxCm[1];
    const lengthMismatch =
      lengths.length > 0 &&
      height > 0 &&
      lengths.every((l) => Math.abs(l.valueCm - height) / l.valueCm > LENGTH_TOLERANCE);

    const key = await this.media.putTwin(shopId, productId, sha256, file);
    let row;
    try {
      row = await this.prisma.forShop(shopId, async (tx) => {
        let applied = 0;
        let kept = 0;
        for (const v of accepted) {
          const wrote = await this.provenance.proposeMeasurement(
            tx,
            shopId,
            productId,
            v,
            'DIGITAL_TWIN',
            TWIN_CONFIDENCE,
          );
          if (wrote) applied++;
          else kept++;
        }
        // The panel re-reads the product; a new updatedAt refreshes its measurement table.
        await tx.product.update({
          where: { id_shopId: { id: productId, shopId } },
          data: { updatedAt: new Date() },
        });
        const data = {
          tool: measurements.tool,
          storageKey: key,
          bytes: file.byteLength,
          sha256,
          bboxCm: facts.bboxCm,
          vertices: facts.vertices,
          generator: facts.generator,
          applied,
          kept,
        };
        const saved = await tx.garmentTwin.upsert({
          where: { productId_shopId: { productId, shopId } },
          create: { shopId, productId, ...data },
          update: { ...data, createdAt: new Date() },
        });
        await this.audit.record(
          {
            actorUserId: userId,
            shopId,
            action: 'GARMENT_TWIN_IMPORTED',
            targetType: 'product',
            targetId: productId,
            meta: {
              tool: measurements.tool,
              bytes: file.byteLength,
              applied,
              kept,
              rejected: rejected.length,
            },
          },
          tx,
        );
        return saved;
      });
    } catch (err) {
      // The row still points at the previous file (if any): only the new upload goes.
      await this.media.deleteTwinFile(shopId, productId, key);
      throw err;
    }
    if (checked.previous && checked.previous !== key) {
      await this.media.deleteTwinFile(shopId, productId, checked.previous);
    }
    return { ...(await this.view(row)), rejected, lengthMismatch };
  }

  async get(shopId: string, productId: string): Promise<GarmentTwinView> {
    const row = await this.prisma.forShop(shopId, (tx) =>
      tx.garmentTwin.findFirst({ where: { shopId, productId } }),
    );
    if (!row) throw new DomainError('TWIN_NOT_FOUND');
    return this.view(row);
  }

  /** Removes the twin and its file; the measurements it wrote stay (the seller may keep them). */
  async remove(shopId: string, userId: string, productId: string): Promise<void> {
    await this.prisma.forShop(shopId, async (tx) => {
      const { count } = await tx.garmentTwin.deleteMany({ where: { shopId, productId } });
      if (count === 0) throw new DomainError('TWIN_NOT_FOUND');
      await this.audit.record(
        {
          actorUserId: userId,
          shopId,
          action: 'GARMENT_TWIN_REMOVED',
          targetType: 'product',
          targetId: productId,
          meta: {},
        },
        tx,
      );
    });
    await this.media.deleteTwin(shopId, productId);
  }

  private async view(row: {
    tool: string;
    storageKey: string;
    bytes: number;
    bboxCm: unknown;
    vertices: number;
    generator: string | null;
    applied: number;
    kept: number;
    createdAt: Date;
  }): Promise<GarmentTwinView> {
    const box = Array.isArray(row.bboxCm) ? row.bboxCm.map(Number) : [];
    return {
      tool: row.tool as GarmentTwinView['tool'],
      bytes: row.bytes,
      bboxCm: [box[0] ?? 0, box[1] ?? 0, box[2] ?? 0],
      vertices: row.vertices,
      generator: row.generator,
      applied: row.applied,
      kept: row.kept,
      rejected: [],
      lengthMismatch: false,
      url: await this.media.twinUrl(row.storageKey),
      createdAt: row.createdAt.toISOString(),
    };
  }
}
