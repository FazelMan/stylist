import { createHash } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  CSV_MAX_BYTES,
  type CsvImportResult,
  SIZE_CHART_MAX_BYTES,
  type SizeChartImportResult,
  type ProductSuggestions,
  type ProductView,
  type ResponseOf,
  type SocialKit,
  catalogEndpoints,
  enrichmentEndpoints,
  productListQuery,
} from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { IdempotencyService } from '../../infra/idempotency.service';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { CatalogMediaService } from './catalog-media.service';
import { CsvImportService } from './csv-import.service';
import { EnrichmentService } from './enrichment.service';
import { ProductsService } from './products.service';
import { SizeChartImportService } from './size-chart-import.service';

type Body<K extends keyof typeof catalogEndpoints> = z.output<
  (typeof catalogEndpoints)[K]['request']
>;

/** Decision Q71: every member reads; OWNER and EDITOR write. */
@Controller('v1/shops/:shopId/products')
export class ProductsController {
  constructor(
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(CsvImportService) private readonly csv: CsvImportService,
    @Inject(CatalogMediaService) private readonly media: CatalogMediaService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(EnrichmentService) private readonly enrichment: EnrichmentService,
    @Inject(SizeChartImportService) private readonly sizeCharts: SizeChartImportService,
  ) {}

  @Get()
  @ShopRole('VIEWER')
  list(
    @CurrentShop() access: ShopAccess,
    @Query(new ZodBodyPipe(productListQuery)) query: z.output<typeof productListQuery>,
  ): Promise<ResponseOf<typeof catalogEndpoints.list>> {
    return this.products.list(access.shopId, query);
  }

  @Post()
  @ShopRole('EDITOR')
  create(
    @CurrentShop() access: ShopAccess,
    @Body(new ZodBodyPipe(catalogEndpoints.create.request)) body: Body<'create'>,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<ProductView> {
    return this.idempotency.run(`products.create:${access.shopId}`, key, body, async () => {
      const product = await this.products.create(access.shopId, body);
      // M1.8 task 1: no-op until the product has an approved image.
      await this.enrichment.trigger(access.shopId, product.id, 'created');
      return product;
    });
  }

  @Post('import-csv')
  @HttpCode(200)
  @ShopRole('EDITOR')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: CSV_MAX_BYTES + 1, files: 1 } }))
  importCsv(
    @CurrentShop() access: ShopAccess,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ): Promise<CsvImportResult> {
    if (!file) throw new DomainError('CSV_INVALID');
    return this.csv.import(access.shopId, file.buffer);
  }

  /** ADR 0076: the seller's size tables from Excel or CSV, matched by item code; writes nothing. */
  @Post('size-charts/preview')
  @HttpCode(200)
  @ShopRole('EDITOR')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: SIZE_CHART_MAX_BYTES + 1, files: 1 } }),
  )
  previewSizeCharts(
    @CurrentShop() access: ShopAccess,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ): Promise<SizeChartImportResult> {
    if (!file) throw new DomainError('SIZE_CHART_INVALID');
    return this.sizeCharts.preview(access.shopId, file.buffer);
  }

  /** The same file again: the READY matches are written. A retry with the same key replays. */
  @Post('size-charts/apply')
  @HttpCode(200)
  @ShopRole('EDITOR')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: SIZE_CHART_MAX_BYTES + 1, files: 1 } }),
  )
  applySizeCharts(
    @CurrentShop() access: ShopAccess,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<SizeChartImportResult> {
    if (!file) throw new DomainError('SIZE_CHART_INVALID');
    const buffer = file.buffer;
    return this.idempotency.run(
      `products.sizeCharts:${access.shopId}`,
      key,
      { sha256: createHash('sha256').update(buffer).digest('hex') },
      () => this.sizeCharts.apply(access.shopId, buffer),
    );
  }

  @Get(':productId/social-kit')
  @ShopRole('VIEWER')
  socialKit(
    @CurrentShop() access: ShopAccess,
    @Param('productId') productId: string,
  ): Promise<SocialKit> {
    return this.media.socialKit(access.shopId, productId);
  }

  @Get(':productId')
  @ShopRole('VIEWER')
  get(@CurrentShop() access: ShopAccess, @Param('productId') id: string): Promise<ProductView> {
    return this.products.get(access.shopId, id);
  }

  @Patch(':productId')
  @ShopRole('EDITOR')
  update(
    @CurrentShop() access: ShopAccess,
    @Param('productId') id: string,
    @Body(new ZodBodyPipe(catalogEndpoints.update.request)) body: Body<'update'>,
  ): Promise<ProductView> {
    return this.products.update(access.shopId, id, body);
  }

  @Delete(':productId')
  @ShopRole('EDITOR')
  archive(@CurrentShop() access: ShopAccess, @Param('productId') id: string): Promise<ProductView> {
    return this.products.archive(access.shopId, id);
  }

  @Put(':productId/variants')
  @ShopRole('EDITOR')
  putVariants(
    @CurrentShop() access: ShopAccess,
    @Param('productId') id: string,
    @Body(new ZodBodyPipe(catalogEndpoints.putVariants.request)) body: Body<'putVariants'>,
  ): Promise<ProductView> {
    return this.products.putVariants(access.shopId, id, body.variants);
  }

  @Put(':productId/measurements')
  @ShopRole('EDITOR')
  putMeasurements(
    @CurrentShop() access: ShopAccess,
    @Param('productId') id: string,
    @Body(new ZodBodyPipe(catalogEndpoints.putMeasurements.request)) body: Body<'putMeasurements'>,
  ): Promise<ProductView> {
    return this.products.putMeasurements(access.shopId, id, body);
  }

  // ---------- AI suggestions (M1.8) ----------

  @Get(':productId/suggestions')
  @ShopRole('VIEWER')
  suggestions(
    @CurrentShop() access: ShopAccess,
    @Param('productId') id: string,
  ): Promise<ProductSuggestions> {
    return this.enrichment.suggestions(access.shopId, id);
  }

  @Post(':productId/suggestions/refresh')
  @HttpCode(200)
  @ShopRole('EDITOR')
  refresh(
    @CurrentShop() access: ShopAccess,
    @Param('productId') id: string,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<ProductSuggestions> {
    return this.idempotency.run(`products.enrich:${access.shopId}:${id}`, key, {}, async () => {
      await this.enrichment.schedule(access.shopId, id, 'manual', {
        idempotencyKey: key,
        userId: access.userId,
      });
      return this.enrichment.suggestions(access.shopId, id);
    });
  }

  @Post(':productId/suggestions/decision')
  @HttpCode(200)
  @ShopRole('EDITOR')
  decide(
    @CurrentShop() access: ShopAccess,
    @Param('productId') id: string,
    @Body(new ZodBodyPipe(enrichmentEndpoints.decide.request))
    body: z.output<typeof enrichmentEndpoints.decide.request>,
  ): Promise<ProductSuggestions> {
    return this.enrichment.decide(access.shopId, id, body, access.userId);
  }

  @Put(':productId/attributes')
  @ShopRole('EDITOR')
  putAttributes(
    @CurrentShop() access: ShopAccess,
    @Param('productId') id: string,
    @Body(new ZodBodyPipe(catalogEndpoints.putAttributes.request)) body: Body<'putAttributes'>,
  ): Promise<ProductView> {
    return this.products.putAttributes(access.shopId, id, body.attributes);
  }
}
