import { Injectable } from '@nestjs/common';
import { type DataSource, canOverwrite, isMerchantSource } from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import type { TenantTx } from '../../infra/prisma.service';

export interface MeasurementValue {
  size: string;
  key: string;
  valueCm: number;
}

type MerchantSource = 'MERCHANT_MEASURED' | 'MERCHANT_DECLARED';

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The only write path for garment attributes and measurements (CLAUDE.md rule 6, Decision Q68).
 * Every value carries `source` and `confidence`; a value from a lower-priority source (AI, size
 * chart) never replaces a merchant value.
 */
@Injectable()
export class ProvenanceService {
  /**
   * Merchant's measurement table for `keys` (the current category's keys). Rows of those keys left
   * out are cleared; rows of other keys (hidden after a category change) are kept. An unchanged
   * value stays MERCHANT_MEASURED when the merchant re-saves without the "measured" tick.
   */
  async replaceMerchantMeasurements(
    tx: TenantTx,
    shopId: string,
    productId: string,
    keys: readonly string[],
    values: readonly MeasurementValue[],
    source: MerchantSource,
  ): Promise<void> {
    const existing = await tx.garmentMeasurement.findMany({
      where: { shopId, productId, key: { in: [...keys] } },
    });
    const byCell = new Map(existing.map((m) => [`${m.size}\u0000${m.key}`, m]));
    const kept = new Set<string>();
    for (const v of values) {
      const cell = `${v.size}\u0000${v.key}`;
      const cur = byCell.get(cell);
      if (cur) {
        kept.add(cur.id);
        const unchanged = Number(cur.valueCm.toString()) === v.valueCm;
        const next: DataSource =
          unchanged && cur.source === 'MERCHANT_MEASURED' ? 'MERCHANT_MEASURED' : source;
        if (unchanged && cur.source === next) continue;
        await tx.garmentMeasurement.update({
          where: { id: cur.id, shopId },
          data: { valueCm: v.valueCm, source: next, confidence: 1 },
        });
      } else {
        await tx.garmentMeasurement.create({
          data: {
            shopId,
            productId,
            size: v.size,
            key: v.key,
            valueCm: v.valueCm,
            source,
            confidence: 1,
          },
        });
      }
    }
    const cleared = existing.filter((m) => !kept.has(m.id)).map((m) => m.id);
    if (cleared.length > 0) {
      await tx.garmentMeasurement.deleteMany({ where: { shopId, id: { in: cleared } } });
    }
  }

  /**
   * The seller's size table (ADR 0076): only the given cells are written, nothing is cleared, so a
   * table without «فاق» leaves the panel's rise values alone. A cell already MERCHANT_MEASURED with
   * the same value keeps that source; any other value (AI, an older declaration) is replaced.
   * Returns the cells written.
   */
  async mergeMerchantMeasurements(
    tx: TenantTx,
    shopId: string,
    productId: string,
    values: readonly MeasurementValue[],
    source: MerchantSource,
  ): Promise<number> {
    if (values.length === 0) return 0;
    const existing = await tx.garmentMeasurement.findMany({
      where: { shopId, productId, key: { in: [...new Set(values.map((v) => v.key))] } },
    });
    const byCell = new Map(existing.map((m) => [`${m.size}\u0000${m.key}`, m]));
    let written = 0;
    for (const v of values) {
      const cur = byCell.get(`${v.size}\u0000${v.key}`);
      if (cur) {
        const unchanged = Number(cur.valueCm.toString()) === v.valueCm;
        if (unchanged && isMerchantSource(cur.source)) continue;
        await tx.garmentMeasurement.update({
          where: { id: cur.id, shopId },
          data: { valueCm: v.valueCm, source, confidence: 1 },
        });
      } else {
        await tx.garmentMeasurement.create({
          data: {
            shopId,
            productId,
            size: v.size,
            key: v.key,
            valueCm: v.valueCm,
            source,
            confidence: 1,
          },
        });
      }
      written++;
    }
    return written;
  }

  /** Measurements of a product created in the same transaction (CSV import): nothing to keep. */
  async createMerchantMeasurements(
    tx: TenantTx,
    shopId: string,
    productId: string,
    values: readonly MeasurementValue[],
    source: MerchantSource,
  ): Promise<void> {
    if (values.length === 0) return;
    const existing = await tx.garmentMeasurement.count({ where: { shopId, productId } });
    if (existing > 0) throw new Error('createMerchantMeasurements is only for new products');
    await tx.garmentMeasurement.createMany({
      data: values.map((v) => ({
        shopId,
        productId,
        size: v.size,
        key: v.key,
        valueCm: v.valueCm,
        source,
        confidence: 1,
      })),
    });
  }

  /**
   * A measurement from a non-merchant source (size chart, AI). Written only when no value of
   * higher priority exists; returns whether it was written.
   */
  async proposeMeasurement(
    tx: TenantTx,
    shopId: string,
    productId: string,
    v: MeasurementValue,
    source: DataSource,
    confidence: number,
  ): Promise<boolean> {
    if (isMerchantSource(source)) throw new Error('merchant values go through the merchant path');
    const cur = await tx.garmentMeasurement.findFirst({
      where: { shopId, productId, size: v.size, key: v.key },
    });
    if (cur && !canOverwrite(cur.source, source)) return false;
    if (cur) {
      await tx.garmentMeasurement.update({
        where: { id: cur.id, shopId },
        data: { valueCm: v.valueCm, source, confidence },
      });
    } else {
      await tx.garmentMeasurement.create({
        data: {
          shopId,
          productId,
          size: v.size,
          key: v.key,
          valueCm: v.valueCm,
          source,
          confidence,
        },
      });
    }
    return true;
  }

  /**
   * Merchant confirms or corrects attributes (MERCHANT_DECLARED); null removes a key. Returns the
   * keys that held a non-merchant (AI) value, with that value and the merchant's (null when
   * removed): the merchant's decision on an AI suggestion (M1.8, Q172).
   */
  async setMerchantAttributes(
    tx: TenantTx,
    shopId: string,
    productId: string,
    attributes: Readonly<Record<string, unknown>>,
  ): Promise<{ key: string; aiValue: unknown; merchantValue: unknown }[]> {
    const now = new Date();
    const decided: { key: string; aiValue: unknown; merchantValue: unknown }[] = [];
    for (const [key, value] of Object.entries(attributes)) {
      if (value === undefined) continue;
      const cur = await tx.productAttribute.findFirst({ where: { shopId, productId, key } });
      if (cur && cur.source === 'AI_EXTRACTED') {
        decided.push({ key, aiValue: cur.value, merchantValue: value });
      }
      if (value === null) {
        if (cur) await tx.productAttribute.delete({ where: { id: cur.id, shopId } });
        continue;
      }
      const data = {
        value: value as Prisma.InputJsonValue,
        source: 'MERCHANT_DECLARED' as const,
        confidence: 1,
        verifiedAt: now,
      };
      if (cur) {
        if (cur.source === 'MERCHANT_DECLARED' && sameJson(cur.value, value)) continue;
        await tx.productAttribute.update({ where: { id: cur.id, shopId }, data });
      } else {
        await tx.productAttribute.create({ data: { shopId, productId, key, ...data } });
      }
    }
    return decided;
  }

  /**
   * The seller's attributes from their own feed (M2.7): MERCHANT_DECLARED, written only where the
   * key is empty or holds a non-merchant (AI) value. A merchant value already stored (the panel,
   * an earlier import) is kept, so the panel always wins over the feed.
   */
  async importMerchantAttributes(
    tx: TenantTx,
    shopId: string,
    productId: string,
    attributes: Readonly<Record<string, unknown>>,
  ): Promise<number> {
    let written = 0;
    const now = new Date();
    for (const [key, value] of Object.entries(attributes)) {
      if (value === undefined || value === null) continue;
      const cur = await tx.productAttribute.findFirst({ where: { shopId, productId, key } });
      if (cur && isMerchantSource(cur.source)) continue;
      const data = {
        value: value as Prisma.InputJsonValue,
        source: 'MERCHANT_DECLARED' as const,
        confidence: 1,
        verifiedAt: now,
      };
      if (cur) await tx.productAttribute.update({ where: { id: cur.id, shopId }, data });
      else await tx.productAttribute.create({ data: { shopId, productId, key, ...data } });
      written++;
    }
    return written;
  }

  /** An attribute from a non-merchant source (AI enrichment, M1.8); never replaces a merchant value. */
  async proposeAttribute(
    tx: TenantTx,
    shopId: string,
    productId: string,
    key: string,
    value: unknown,
    source: DataSource,
    confidence: number,
  ): Promise<boolean> {
    if (isMerchantSource(source)) throw new Error('merchant values go through the merchant path');
    const cur = await tx.productAttribute.findFirst({ where: { shopId, productId, key } });
    if (cur && !canOverwrite(cur.source, source)) return false;
    const data = { value: value as Prisma.InputJsonValue, source, confidence, verifiedAt: null };
    if (cur) {
      await tx.productAttribute.update({ where: { id: cur.id, shopId }, data });
    } else {
      await tx.productAttribute.create({ data: { shopId, productId, key, ...data } });
    }
    return true;
  }
}
