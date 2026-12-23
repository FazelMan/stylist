import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type ParsedSizeChart,
  type PluginSizeCharts,
  type ProductSizeChart,
  SIZE_CHART_MAX_BYTES,
  SIZE_CHART_MAX_TABLES,
  type SizeChartGrid,
  type SizeChartImportItem,
  type SizeChartImportResult,
  type SizeChartTable,
  flatMeasurements,
  itemCodesOf,
  parseCsv,
  parseSizeCharts,
  partsForGarmentKind,
  skuMatchesCode,
} from '@stylist/contracts';
import type { Prisma } from '@stylist/db';
import { DomainError } from '../../common/domain-error';
import { XlsxError, readXlsx } from '../../common/xlsx';
import { PrismaService } from '../../infra/prisma.service';
import { CategoriesService } from './categories.service';
import { ProvenanceService } from './provenance.service';

interface Candidate {
  id: string;
  title: string;
  categoryId: string;
  garmentKind: string;
  keys: ReadonlySet<string>;
  sizes: ReadonlySet<string>;
  hadChart: boolean;
}

interface Match {
  product: Candidate;
  table: SizeChartTable;
  code: string;
  state: SizeChartImportItem['products'][number]['state'];
  sizesMatched: string[];
  sizesMissing: string[];
  measurements: { size: string; key: string; valueCm: number }[];
}

/**
 * The seller's size tables from a spreadsheet (ADR 0076). The file is parsed with the shared
 * contracts parser, each table is matched to the shop's products by item code (a code-shaped word
 * in the title, else the SKU prefix), and only on apply anything is written: the table itself on
 * the product (shown as written) and the flat values (circumference halved) as MERCHANT_DECLARED
 * measurements of the sizes the product sells, merged with what the panel already holds.
 */
@Injectable()
export class SizeChartImportService {
  private readonly logger = new Logger('SizeChartImport');

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
    @Inject(ProvenanceService) private readonly provenance: ProvenanceService,
  ) {}

  /** Workbook sheets or the one CSV grid. */
  static sheetsOf(file: Buffer): { name: string; grid: SizeChartGrid }[] {
    if (file.length > SIZE_CHART_MAX_BYTES) throw new DomainError('SIZE_CHART_TOO_LARGE');
    if (file.length >= 4 && file.readUInt32LE(0) === 0x04034b50) {
      try {
        return readXlsx(file);
      } catch (err) {
        if (err instanceof XlsxError) throw new DomainError('SIZE_CHART_INVALID');
        throw err;
      }
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(file);
    } catch {
      throw new DomainError('SIZE_CHART_INVALID');
    }
    const rows = parseCsv(text.replace(/^\uFEFF/, ''));
    if (!rows) throw new DomainError('SIZE_CHART_INVALID');
    const grid = rows.map((r) => r.map((c) => (c.trim() === '' ? null : c)));
    return [{ name: 'CSV', grid }];
  }

  /** The plugin's import page: tables and flat values, no matching (WooCommerce owns its products). */
  parseForPlugin(file: Buffer): PluginSizeCharts {
    const parsed = parseSizeCharts(SizeChartImportService.sheetsOf(file));
    return {
      charts: parsed.charts.map((c) => ({
        code: c.code,
        table: c.table,
        flat: flatMeasurements(c.table),
      })),
      issues: parsed.issues,
    };
  }

  preview(shopId: string, file: Buffer): Promise<SizeChartImportResult> {
    return this.run(shopId, file, false);
  }

  apply(shopId: string, file: Buffer): Promise<SizeChartImportResult> {
    return this.run(shopId, file, true);
  }

  private async run(shopId: string, file: Buffer, apply: boolean): Promise<SizeChartImportResult> {
    const parsed = parseSizeCharts(SizeChartImportService.sheetsOf(file));
    const codes = [...new Set(parsed.charts.map((c) => c.code))];
    const candidates = await this.candidates(shopId, codes);
    const matches = parsed.charts.map((chart) =>
      this.matchChart(chart, candidates.get(chart.code)),
    );

    let updated = 0;
    if (apply) {
      const byProduct = new Map<string, Match[]>();
      for (const m of matches.flat()) {
        if (m.state !== 'READY') continue;
        byProduct.set(m.product.id, [...(byProduct.get(m.product.id) ?? []), m]);
      }
      for (const [productId, list] of byProduct) {
        try {
          await this.write(shopId, productId, list);
          updated++;
        } catch (err) {
          this.logger.error({ err, shopId, productId }, 'size chart apply failed');
        }
      }
    }

    return {
      applied: apply,
      items: parsed.charts.map((chart, i) => ({
        code: chart.code,
        table: chart.table,
        products: (matches[i] ?? []).map((m) => ({
          productId: m.product.id,
          title: m.product.title,
          categoryId: m.product.categoryId,
          state: m.state,
          sizesMatched: m.sizesMatched,
          sizesMissing: m.sizesMissing,
          measurements: m.measurements.length,
          hadChart: m.product.hadChart,
        })),
      })),
      issues: parsed.issues,
      updated,
    };
  }

  /** Products of the shop each code names (archived ones are left out). */
  private async candidates(shopId: string, codes: string[]): Promise<Map<string, Candidate[]>> {
    const out = new Map<string, Candidate[]>();
    if (codes.length === 0) return out;
    const categories = new Map((await this.categories.all()).map((c) => [c.id, c]));
    const rows = await this.prisma.forShop(shopId, (tx) =>
      tx.product.findMany({
        where: {
          shopId,
          status: { not: 'ARCHIVED' },
          OR: codes.flatMap((code) => [
            { title: { contains: code, mode: 'insensitive' as const } },
            { variants: { some: { sku: { startsWith: code, mode: 'insensitive' as const } } } },
          ]),
        },
        select: {
          id: true,
          title: true,
          categoryId: true,
          sizeChart: true,
          variants: { select: { size: true, sku: true } },
        },
        orderBy: { createdAt: 'asc' },
        take: 500,
      }),
    );
    for (const code of codes) {
      const list: Candidate[] = [];
      for (const p of rows) {
        const titleCodes = itemCodesOf(p.title);
        const named =
          titleCodes.length > 0
            ? titleCodes.includes(code)
            : p.variants.some((v) => v.sku !== null && skuMatchesCode(v.sku, code));
        if (!named) continue;
        const category = categories.get(p.categoryId);
        list.push({
          id: p.id,
          title: p.title,
          categoryId: p.categoryId,
          garmentKind: category?.garmentKind ?? 'OTHER',
          keys: new Set(category?.measurementKeys ?? []),
          sizes: new Set(p.variants.map((v) => v.size)),
          hadChart: p.sizeChart !== null,
        });
      }
      out.set(code, list);
    }
    return out;
  }

  private matchChart(chart: ParsedSizeChart, products: Candidate[] | undefined): Match[] {
    return (products ?? []).map((product) => {
      const parts = partsForGarmentKind(product.garmentKind);
      const fits =
        parts === 'ALL' ||
        (parts !== null && (chart.table.part === null || parts.includes(chart.table.part)));
      const tableSizes = chart.table.rows.map((r) => r.size);
      const sizesMatched = tableSizes.filter((s) => product.sizes.has(s));
      const sizesMissing = tableSizes.filter((s) => !product.sizes.has(s));
      const matched = new Set(sizesMatched);
      const measurements = fits
        ? flatMeasurements(chart.table).filter(
            (m) => matched.has(m.size) && product.keys.has(m.key),
          )
        : [];
      const state = !fits ? 'PART_MISMATCH' : sizesMatched.length === 0 ? 'NO_SIZES' : 'READY';
      return {
        product,
        table: chart.table,
        code: chart.code,
        state,
        sizesMatched,
        sizesMissing,
        measurements,
      };
    });
  }

  private async write(shopId: string, productId: string, list: Match[]): Promise<void> {
    const first = list[0];
    if (!first) return;
    const chart: ProductSizeChart = {
      tables: list.map((m) => m.table).slice(0, SIZE_CHART_MAX_TABLES),
      code: first.code,
      updatedAt: new Date().toISOString(),
    };
    // The fit goes on the product only when one garment table applies (a set has two fits).
    const fits = [...new Set(list.map((m) => m.table.fit).filter((f) => f !== null))];
    await this.prisma.forShop(shopId, async (tx) => {
      await tx.product.update({
        where: { id: productId, shopId },
        data: { sizeChart: chart as unknown as Prisma.InputJsonValue },
      });
      await this.provenance.mergeMerchantMeasurements(
        tx,
        shopId,
        productId,
        list.flatMap((m) => m.measurements),
        'MERCHANT_DECLARED',
      );
      if (list.length === 1 && fits.length === 1 && first.product.garmentKind !== 'FULL_SET') {
        await this.provenance.importMerchantAttributes(tx, shopId, productId, { fit: fits[0] });
      }
    });
  }
}
