import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  CSV_MAX_BYTES,
  type CsvImportResult,
  planCsvImport,
  sizeSystemOf,
  MARKET_INFO,
} from '@stylist/contracts';
import { type MessageKey, t } from '@stylist/i18n';
import { DomainError } from '../../common/domain-error';
import { PrismaService } from '../../infra/prisma.service';
import { CatalogSettingsService } from './catalog-settings.service';
import { CategoriesService } from './categories.service';
import { ProvenanceService } from './provenance.service';
import { ShopsService } from '../shops';

/**
 * CSV import (task 7, Decision Q69): validated and grouped by planCsvImport, then each product is
 * created in its own transaction, so one bad product never blocks the others.
 */
@Injectable()
export class CsvImportService {
  private readonly logger = new Logger('CsvImport');

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(CatalogSettingsService) private readonly settings: CatalogSettingsService,
    @Inject(ProvenanceService) private readonly provenance: ProvenanceService,
    @Inject(ShopsService) private readonly shops: ShopsService,
  ) {}

  async import(shopId: string, file: Buffer): Promise<CsvImportResult> {
    if (file.length > CSV_MAX_BYTES) throw new DomainError('CSV_TOO_LARGE');
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(file);
    } catch {
      throw new DomainError('CSV_INVALID');
    }
    const [categories, ranges, market] = await Promise.all([
      this.categories.all(),
      this.settings.measurementRanges(),
      this.shops.marketOf(shopId),
    ]);
    // M3.7: prices in the displayed unit of the shop's currency.
    const plan = planCsvImport(text, categories, ranges, MARKET_INFO[market].currency);
    const errors = [...plan.errors];
    const productIds: string[] = [];
    let rowsImported = 0;
    let failed = 0;
    for (const p of plan.products) {
      try {
        const id = await this.prisma.forShop(shopId, async (tx) => {
          const product = await tx.product.create({
            data: {
              shopId,
              title: p.title,
              description: p.description,
              categoryId: p.categoryId,
              gender: p.gender,
            },
            select: { id: true },
          });
          await tx.variant.createMany({
            data: p.variants.map((v) => ({
              shopId,
              productId: product.id,
              colorName: v.colorName,
              size: v.size,
              sizeSystem: sizeSystemOf(v.size),
              priceRial: v.priceRial,
              stock: v.stock,
            })),
          });
          await this.provenance.createMerchantMeasurements(
            tx,
            shopId,
            product.id,
            p.measurements,
            'MERCHANT_DECLARED',
          );
          return product.id;
        });
        productIds.push(id);
        rowsImported += p.rows.length;
      } catch (err) {
        this.logger.error({ err, shopId }, 'csv product import failed');
        failed++;
        for (const row of p.rows) {
          errors.push({ row, column: null, code: 'CSV_PRODUCT_REJECTED' });
        }
      }
    }
    errors.sort((a, b) => a.row - b.row);
    return {
      rowCount: plan.rowCount,
      productsCreated: productIds.length,
      productsRejected: plan.rejectedProducts + failed,
      rowsImported,
      productIds,
      errors: errors.map((e) => ({ ...e, message: t(`csvErrors.${e.code}` as MessageKey) })),
    };
  }
}
