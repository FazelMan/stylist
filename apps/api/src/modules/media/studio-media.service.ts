import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ShotType } from '@stylist/contracts';
import { ENV, type Env } from '../../config/env';
import type { TenantTx } from '../../infra/prisma.service';
import { JobsService } from '../jobs';
import { PRIVATE_STORAGE, type PrivateStorage } from './private-storage';
import { type MediaRow, mediaPrefix } from './product-media.service';
import { type ZipEntry, buildZip } from './zip';

const SELECT = {
  id: true,
  shopId: true,
  productId: true,
  kind: true,
  status: true,
  storageKey: true,
  colorName: true,
  position: true,
  width: true,
  height: true,
  bytes: true,
  jobId: true,
  aiGenerated: true,
  phash: true,
  createdAt: true,
  shotType: true,
  externalId: true,
} as const;

/** `externalId`: the shop site's attachment id once an output went there (ADR 0079). */
export type StudioMediaRow = MediaRow & { shotType: ShotType | null; externalId: string | null };

/** ADR 0079: an output being pushed to an external gallery carries `pending:<epoch ms>`. */
export const EXTERNAL_PENDING = 'pending:';
/** A claim older than this is a crashed push; the next request may take it over. */
const EXTERNAL_CLAIM_MS = 120_000;
type DecidableStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

/** Width and height of a WebP file (lossy VP8, lossless VP8L or extended VP8X), or null. */
export function webpSize(b: Buffer): { width: number; height: number } | null {
  if (
    b.length < 30 ||
    b.toString('ascii', 0, 4) !== 'RIFF' ||
    b.toString('ascii', 8, 12) !== 'WEBP'
  )
    return null;
  const chunk = b.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') {
    return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') {
    return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  }
  return null;
}

/**
 * Media rows and files of the virtual photoshoot (M1.7 الف). The studio module owns batches,
 * packs and garment photos; the `media` rows and the files stay with this module (rule 2).
 */
@Injectable()
export class StudioMediaService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PRIVATE_STORAGE) private readonly storage: PrivateStorage,
    @Inject(JobsService) private readonly jobs: JobsService,
  ) {}

  find(tx: TenantTx, shopId: string, mediaId: string): Promise<StudioMediaRow | null> {
    return tx.media.findUnique({ where: { id_shopId: { id: mediaId, shopId } }, select: SELECT });
  }

  rows(tx: TenantTx, shopId: string, ids: readonly string[]): Promise<StudioMediaRow[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return tx.media.findMany({ where: { shopId, id: { in: [...ids] } }, select: SELECT });
  }

  /** Rows by storage key (identity pack reference images are kept as keys). */
  byKeys(tx: TenantTx, shopId: string, keys: readonly string[]): Promise<StudioMediaRow[]> {
    if (keys.length === 0) return Promise.resolve([]);
    return tx.media.findMany({ where: { shopId, storageKey: { in: [...keys] } }, select: SELECT });
  }

  /**
   * The shop's own copy of a platform library persona's photo (owner decision 2026-12-08): a
   * studio job sends it as the PERSONA reference like a shop persona's photo. Copied once into
   * the shop's folder, so no shop's purge or deletion ever touches another shop's file.
   */
  async libraryCopy(
    tx: TenantTx,
    shopId: string,
    file: string,
    bytes: Buffer,
  ): Promise<StudioMediaRow | null> {
    const size = webpSize(bytes);
    if (!size || !/^[a-z0-9-]+\.webp$/.test(file)) return null;
    const key = `shops/${shopId}/personas/library/${file}`;
    const [found] = await this.byKeys(tx, shopId, [key]);
    if (found) return found;
    await this.storage.put(key, bytes, 'image/webp');
    return tx.media.create({
      data: {
        shopId,
        kind: 'GENERATED',
        status: 'APPROVED',
        storageKey: key,
        width: size.width,
        height: size.height,
        bytes: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
        // Made by AI (rule 8), once for the platform library; not an output of this shop's jobs.
        aiGenerated: true,
      },
      select: SELECT,
    });
  }

  /**
   * Photo of a shop's own fictional model made outside a job of this shop (operator CLI,
   * `personas:import`): AI-made (rule 8), approved, private to the shop. Same file → same row.
   */
  async personaImage(tx: TenantTx, shopId: string, bytes: Buffer): Promise<StudioMediaRow | null> {
    const size = webpSize(bytes);
    if (!size) return null;
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const key = `shops/${shopId}/personas/own/${sha256.slice(0, 32)}.webp`;
    const [found] = await this.byKeys(tx, shopId, [key]);
    if (found) return found;
    await this.storage.put(key, bytes, 'image/webp');
    return tx.media.create({
      data: {
        shopId,
        kind: 'GENERATED',
        status: 'APPROVED',
        storageKey: key,
        width: size.width,
        height: size.height,
        bytes: bytes.length,
        sha256,
        aiGenerated: true,
      },
      select: SELECT,
    });
  }

  /** Generated outputs of jobs, best first (the worker's rank is the position). */
  async outputsOf(
    tx: TenantTx,
    shopId: string,
    jobIds: readonly string[],
  ): Promise<Map<string, StudioMediaRow[]>> {
    const byJob = new Map<string, StudioMediaRow[]>();
    if (jobIds.length === 0) return byJob;
    const rows = await tx.media.findMany({
      where: { shopId, jobId: { in: [...jobIds] }, kind: 'GENERATED' },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select: SELECT,
    });
    for (const row of rows) {
      if (!row.jobId) continue;
      const list = byJob.get(row.jobId) ?? [];
      list.push(row);
      byJob.set(row.jobId, list);
    }
    return byJob;
  }

  /** Marks the generated outputs of a shot job with their shot type and colour. */
  async tagShot(
    tx: TenantTx,
    shopId: string,
    jobId: string,
    shot: { shotType: ShotType; colorName: string | null },
  ): Promise<void> {
    await tx.media.updateMany({
      where: { shopId, jobId, kind: 'GENERATED' },
      data: { shotType: shot.shotType, colorName: shot.colorName },
    });
  }

  /** Review decision on generated outputs; published rows are never changed back. */
  async setStatus(
    tx: TenantTx,
    shopId: string,
    ids: readonly string[],
    status: DecidableStatus,
  ): Promise<number> {
    if (ids.length === 0) return 0;
    const { count } = await tx.media.updateMany({
      where: { shopId, id: { in: [...ids] }, kind: 'GENERATED', status: { not: 'PUBLISHED' } },
      data: { status },
    });
    return count;
  }

  /**
   * ADR 0079: claims a generated output for one push to the shop's external gallery, so two
   * clicks never send it twice. False when it is already there or another push holds it.
   */
  async claimExternal(tx: TenantTx, shopId: string, id: string): Promise<boolean> {
    const now = Date.now();
    const { count } = await tx.media.updateMany({
      where: {
        shopId,
        id,
        kind: 'GENERATED',
        OR: [
          { externalId: null },
          // Epoch milliseconds have 13 digits until 2286, so the strings compare as numbers.
          {
            externalId: {
              startsWith: EXTERNAL_PENDING,
              lt: `${EXTERNAL_PENDING}${String(now - EXTERNAL_CLAIM_MS)}`,
            },
          },
        ],
      },
      data: { externalId: `${EXTERNAL_PENDING}${String(now)}` },
    });
    return count === 1;
  }

  /** Ends a claim: the attachment id on success, null (free again) on failure. */
  async settleExternal(
    tx: TenantTx,
    shopId: string,
    id: string,
    externalId: string | null,
  ): Promise<void> {
    await tx.media.updateMany({
      where: { shopId, id, kind: 'GENERATED', externalId: { startsWith: EXTERNAL_PENDING } },
      data: { externalId },
    });
  }

  /** Marks generated rows as published (their copy is now a product image). */
  async markPublished(tx: TenantTx, shopId: string, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await tx.media.updateMany({
      where: { shopId, id: { in: [...ids] }, kind: 'GENERATED' },
      data: { status: 'PUBLISHED' },
    });
  }

  /**
   * Short-lived signed URL of an image (docs/04 §3): a generated output by its own key, a
   * processed upload by its 1200px version.
   */
  imageUrl(row: Pick<MediaRow, 'shopId' | 'id' | 'kind' | 'storageKey'>): Promise<string> {
    const ttl = Math.min(this.env.SIGNED_URL_TTL_SECONDS, 600);
    const key =
      row.kind === 'GENERATED' ? row.storageKey : `${mediaPrefix(row.shopId, row.id)}w1200.webp`;
    return this.storage.presignGet(key, ttl);
  }

  /** Bytes of an image as it was stored (the provider's file for a generated output). */
  read(row: Pick<MediaRow, 'storageKey'>): Promise<Buffer | null> {
    return this.storage.read(row.storageKey);
  }

  /**
   * Copies an approved photoshoot output into a product image (Q186): a new ORIGINAL row with
   * `aiGenerated`, processed like an upload (MEDIA_PROCESS makes the WebP versions and publishes
   * it when the product is ACTIVE). The provider's file, with its provenance, stays in the job
   * folder and in the ZIP (rule 8).
   */
  async importToProduct(
    tx: TenantTx,
    source: StudioMediaRow,
    target: { productId: string; colorName: string | null; position: number; userId: string },
  ): Promise<string> {
    const data = await this.storage.read(source.storageKey);
    if (!data) throw new Error(`photoshoot output missing: ${source.id}`);
    const id = randomUUID();
    const storageKey = `${mediaPrefix(source.shopId, id)}upload`;
    await this.storage.put(storageKey, data, 'image/jpeg');
    await tx.media.create({
      data: {
        id,
        shopId: source.shopId,
        productId: target.productId,
        colorName: target.colorName,
        kind: 'ORIGINAL',
        status: 'PENDING',
        storageKey,
        width: source.width,
        height: source.height,
        bytes: data.length,
        sha256: '',
        aiGenerated: true,
        shotType: source.shotType,
        position: target.position,
      },
    });
    const jobId = await this.jobs.enqueueMediaProcess(tx, source.shopId, id, target.userId);
    await tx.media.update({
      where: { id_shopId: { id, shopId: source.shopId } },
      data: { jobId },
    });
    return id;
  }

  /** Position after the product's last image (a studio image goes to the end of the gallery). */
  async nextPosition(tx: TenantTx, shopId: string, productId: string): Promise<number> {
    const last = await tx.media.findFirst({
      where: { shopId, productId, kind: 'ORIGINAL' },
      orderBy: { position: 'desc' },
      select: { position: true },
    });
    return last ? last.position + 1 : 0;
  }

  /** Moves a product's existing images `by` places down (the photoshoot set goes first). */
  async shiftProductImages(
    tx: TenantTx,
    shopId: string,
    productId: string,
    by: number,
  ): Promise<void> {
    if (by <= 0) return;
    await tx.media.updateMany({
      where: { shopId, productId, kind: 'ORIGINAL' },
      data: { position: { increment: by } },
    });
  }

  /** Stores a collection ZIP in shop-private and returns its key. */
  async putZip(shopId: string, batchId: string, entries: readonly ZipEntry[]): Promise<string> {
    const key = `shops/${shopId}/photoshoot/${batchId}/collection-${randomUUID()}.zip`;
    await this.storage.put(key, buildZip(entries), 'application/zip');
    return key;
  }

  /** Signed URL of a stored ZIP of this shop; null for any other key. */
  async zipUrl(shopId: string, key: string | null): Promise<string | null> {
    if (!key?.startsWith(`shops/${shopId}/photoshoot/`) || key.includes('..')) return null;
    return this.storage.presignGet(key, Math.min(this.env.SIGNED_URL_TTL_SECONDS, 600));
  }
}
