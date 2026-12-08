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
} from '@nestjs/common';
import {
  type ApiProductView,
  type ProductView,
  type ResponseOf,
  productListQuery,
  sellerApiEndpoints as ep,
} from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../../common/domain-error';
import { ZodBodyPipe } from '../../../common/zod-body.pipe';
import { IdempotencyService } from '../../../infra/idempotency.service';
import { ExternalProductsService, ProductsService } from '../../catalog';
import { JobsService } from '../../jobs';
import { StudioToolsService } from '../../studio';
import { ApiScoped, CurrentApiCaller } from './api-key.guard';
import type { ApiCaller } from './api-keys.service';

type Req<K extends keyof typeof ep> = z.output<(typeof ep)[K]['request']>;
type Res<K extends keyof typeof ep> = Promise<ResponseOf<(typeof ep)[K]>>;

/**
 * The seller's REST API (M2.7, ADR 0026): `Authorization: Bearer sk_live_…`. Every route works on
 * the key's shop only and goes through the same services (and rules) as the panel.
 */
@Controller('v1/api')
export class SellerApiController {
  constructor(
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(ExternalProductsService) private readonly external: ExternalProductsService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(StudioToolsService) private readonly studio: StudioToolsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  private async withOrigin(shopId: string, p: ProductView): Promise<ApiProductView> {
    const o = (await this.external.origins(shopId, [p.id])).get(p.id);
    return { ...p, source: o?.source ?? 'NATIVE', externalId: o?.externalId ?? null };
  }

  @Get('me')
  @ApiScoped(null)
  me(@CurrentApiCaller() c: ApiCaller): Res<'me'> {
    return Promise.resolve({ shopId: c.shopId, name: c.name, scopes: c.scopes, mode: c.mode });
  }

  @Get('products')
  @ApiScoped('products:read')
  list(@CurrentApiCaller() c: ApiCaller, @Query() query: Record<string, unknown>): Res<'products'> {
    const parsed = productListQuery.safeParse(query);
    if (!parsed.success) throw new DomainError('VALIDATION_FAILED', { fields: ['query'] });
    return this.products.list(c.shopId, parsed.data);
  }

  @Get('products/by-external/:externalId')
  @ApiScoped('products:read')
  async byExternal(
    @CurrentApiCaller() c: ApiCaller,
    @Param('externalId') externalId: string,
  ): Res<'productByExternal'> {
    const id =
      (await this.external.find(c.shopId, externalId, 'API'))?.id ??
      (await this.external.find(c.shopId, externalId, 'FEED'))?.id;
    if (!id) throw new DomainError('PRODUCT_NOT_FOUND');
    return this.withOrigin(c.shopId, await this.products.get(c.shopId, id));
  }

  @Get('products/:productId')
  @ApiScoped('products:read')
  async get(@CurrentApiCaller() c: ApiCaller, @Param('productId') id: string): Res<'product'> {
    return this.withOrigin(c.shopId, await this.products.get(c.shopId, id));
  }

  /** Upsert by the seller's own id: updates its API product, or creates and links one. */
  @Put('products/by-external/:externalId')
  @ApiScoped('products:write')
  async upsert(
    @CurrentApiCaller() c: ApiCaller,
    @Param('externalId') externalId: string,
    @Body(new ZodBodyPipe(ep.productUpsert.request)) body: Req<'productUpsert'>,
  ): Res<'productUpsert'> {
    if (externalId.length === 0 || externalId.length > 100) {
      throw new DomainError('VALIDATION_FAILED', { fields: ['externalId'] });
    }
    const existing = await this.external.find(c.shopId, externalId, 'API');
    if (existing) {
      return this.withOrigin(c.shopId, await this.products.update(c.shopId, existing.id, body));
    }
    const created = await this.products.create(c.shopId, body);
    await this.external.linkApiProduct(c.shopId, created.id, externalId);
    return this.withOrigin(c.shopId, await this.products.get(c.shopId, created.id));
  }

  @Post('products')
  @ApiScoped('products:write')
  async create(
    @CurrentApiCaller() c: ApiCaller,
    @Body(new ZodBodyPipe(ep.productCreate.request)) body: Req<'productCreate'>,
  ): Res<'productCreate'> {
    const { externalId, ...input } = body;
    if (externalId && (await this.external.find(c.shopId, externalId, 'API'))) {
      throw new DomainError('PRODUCT_EXTERNAL_ID_TAKEN');
    }
    const created = await this.products.create(c.shopId, input);
    if (externalId) await this.external.linkApiProduct(c.shopId, created.id, externalId);
    return this.withOrigin(c.shopId, await this.products.get(c.shopId, created.id));
  }

  @Patch('products/:productId')
  @ApiScoped('products:write')
  async update(
    @CurrentApiCaller() c: ApiCaller,
    @Param('productId') id: string,
    @Body(new ZodBodyPipe(ep.productUpdate.request)) body: Req<'productUpdate'>,
  ): Res<'productUpdate'> {
    return this.withOrigin(c.shopId, await this.products.update(c.shopId, id, body));
  }

  @Delete('products/:productId')
  @ApiScoped('products:write')
  async archive(
    @CurrentApiCaller() c: ApiCaller,
    @Param('productId') id: string,
  ): Res<'productArchive'> {
    return this.withOrigin(c.shopId, await this.products.archive(c.shopId, id));
  }

  @Put('products/:productId/variants')
  @ApiScoped('products:write')
  async variants(
    @CurrentApiCaller() c: ApiCaller,
    @Param('productId') id: string,
    @Body(new ZodBodyPipe(ep.variants.request)) body: Req<'variants'>,
  ): Res<'variants'> {
    await this.products.putVariants(c.shopId, id, body.variants);
    return this.withOrigin(c.shopId, await this.products.get(c.shopId, id));
  }

  @Put('products/:productId/measurements')
  @ApiScoped('products:write')
  async measurements(
    @CurrentApiCaller() c: ApiCaller,
    @Param('productId') id: string,
    @Body(new ZodBodyPipe(ep.measurements.request)) body: Req<'measurements'>,
  ): Res<'measurements'> {
    await this.products.putMeasurements(c.shopId, id, body);
    return this.withOrigin(c.shopId, await this.products.get(c.shopId, id));
  }

  @Put('products/:productId/attributes')
  @ApiScoped('products:write')
  async attributes(
    @CurrentApiCaller() c: ApiCaller,
    @Param('productId') id: string,
    @Body(new ZodBodyPipe(ep.attributes.request)) body: Req<'attributes'>,
  ): Res<'attributes'> {
    return this.withOrigin(
      c.shopId,
      await this.products.putAttributes(c.shopId, id, body.attributes),
    );
  }

  @Get('jobs/:jobId')
  @ApiScoped('jobs:read')
  job(@CurrentApiCaller() c: ApiCaller, @Param('jobId') id: string): Res<'job'> {
    return this.jobs.view(c.shopId, id);
  }

  @Post('studio/precheck')
  @HttpCode(200)
  @ApiScoped('studio:write')
  precheck(
    @CurrentApiCaller() c: ApiCaller,
    @Body(new ZodBodyPipe(ep.studioPrecheck.request)) body: Req<'studioPrecheck'>,
  ): Res<'studioPrecheck'> {
    return this.studio.precheck(c.shopId, body);
  }

  /** Credits are reserved, charged on delivery and released on failure (rule 5). */
  @Post('studio/jobs')
  @ApiScoped('studio:write')
  createJob(
    @CurrentApiCaller() c: ApiCaller,
    @Body(new ZodBodyPipe(ep.studioCreate.request)) body: Req<'studioCreate'>,
    @Headers('idempotency-key') key: string | undefined,
  ): Res<'studioCreate'> {
    if (!key) throw new DomainError('API_IDEMPOTENCY_REQUIRED');
    return this.idempotency.run(`studio.create:${c.shopId}`, key, body, () =>
      this.studio.create(c.shopId, c.userId, body, key),
    );
  }
}
