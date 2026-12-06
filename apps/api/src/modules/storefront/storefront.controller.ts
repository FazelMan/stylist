import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  type ClientEventsBody,
  clientEventsBody,
  type PublicProduct,
  type PublicShop,
  type ResponseOf,
  storefrontEndpoints,
  storefrontProductsQuery,
} from '@stylist/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { StorefrontService } from './storefront.service';

/** Decision Q81: public reads are cacheable for a minute, then served stale while refreshed. */
const CACHE = 'public, max-age=60, stale-while-revalidate=300';

/**
 * Public storefront API (phase-1 M1.4): no login, no shop membership. Listed in the reviewed
 * exception list of the critical test tenant-endpoints; isolation has its own critical test.
 */
@Controller('v1/public')
export class StorefrontController {
  constructor(@Inject(StorefrontService) private readonly storefront: StorefrontService) {}

  @Get('shops/:slug')
  shop(
    @Param('slug') slug: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicShop> {
    res.setHeader('Cache-Control', CACHE);
    return this.storefront.shop(slug);
  }

  @Get('shops/:slug/products')
  products(
    @Param('slug') slug: string,
    @Query(new ZodBodyPipe(storefrontProductsQuery))
    query: z.output<typeof storefrontProductsQuery>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ResponseOf<typeof storefrontEndpoints.products>> {
    res.setHeader('Cache-Control', CACHE);
    return this.storefront.products(slug, query);
  }

  @Get('shops/:slug/sitemap')
  sitemap(
    @Param('slug') slug: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ResponseOf<typeof storefrontEndpoints.sitemap>> {
    res.setHeader('Cache-Control', CACHE);
    return this.storefront.sitemap(slug);
  }

  @Get('shops/:slug/products/:productId')
  product(
    @Param('slug') slug: string,
    @Param('productId') productId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicProduct> {
    res.setHeader('Cache-Control', CACHE);
    return this.storefront.product(slug, productId);
  }

  @Post('order-intents')
  @HttpCode(201)
  orderIntent(
    @Body(new ZodBodyPipe(storefrontEndpoints.orderIntent.request))
    body: z.output<typeof storefrontEndpoints.orderIntent.request>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ id: string }> {
    res.setHeader('Cache-Control', 'no-store');
    return this.storefront.orderIntent(body, req.ip ?? 'unknown');
  }

  /** Browser view and interaction events, batched (docs/06 §6, M1.13). */
  @Post('events')
  @HttpCode(204)
  async events(
    @Body(new ZodBodyPipe(clientEventsBody)) body: ClientEventsBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    await this.storefront.clientEvents(body, req.ip ?? 'unknown');
  }
}
