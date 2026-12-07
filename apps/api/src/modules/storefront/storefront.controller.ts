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
  sizeFitBody,
  storefrontProductsQuery,
  outfitFeedbackBody,
  outfitsQuery,
  type PublicOutfit,
  directoryEndpoints,
  shopsDirectoryQuery,
} from '@stylist/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { readTryonSession } from '../../common/tryon-cookie';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { ENV, type Env } from '../../config/env';
import { DirectoryService } from './directory.service';
import { OrdersService } from './orders.service';
import { StorefrontService } from './storefront.service';

/** Decision Q81: public reads are cacheable for a minute, then served stale while refreshed. */
const CACHE = 'public, max-age=60, stale-while-revalidate=300';

/**
 * Public storefront API (phase-1 M1.4): no login, no shop membership. Listed in the reviewed
 * exception list of the critical test tenant-endpoints; isolation has its own critical test.
 */
@Controller('v1/public')
export class StorefrontController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(StorefrontService) private readonly storefront: StorefrontService,
    @Inject(DirectoryService) private readonly directory: DirectoryService,
    @Inject(OrdersService) private readonly orders: OrdersService,
  ) {}

  /** «فروشگاه‌ها» (M2.6): ACTIVE shops, newest first; no paid ranking. */
  @Get('shops')
  shops(
    @Query(new ZodBodyPipe(shopsDirectoryQuery)) query: z.output<typeof shopsDirectoryQuery>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ResponseOf<typeof directoryEndpoints.list>> {
    res.setHeader('Cache-Control', CACHE);
    return this.directory.list(query);
  }

  /** Public shop profile with rating (M2.6). */
  @Get('shops/:slug/profile')
  profile(
    @Param('slug') slug: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ResponseOf<typeof directoryEndpoints.profile>> {
    res.setHeader('Cache-Control', CACHE);
    return this.directory.profile(slug);
  }

  /** The payment facilitator sends the browser here (M2.6); we redirect to the order page. */
  @Get('orders/payments/callback')
  async paymentCallback(
    @Query('Authority') authority: string | undefined,
    @Query('Status') status: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, await this.orders.callback(authority, status));
  }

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

  /**
   * «با چی ست کنم؟» (M2.4). A short cache without stale-while-revalidate: outfits promise only
   * available sizes, so a sold-out piece may show for 30 s at most (the order path re-checks).
   */
  @Get('shops/:slug/products/:productId/outfits')
  outfits(
    @Param('slug') slug: string,
    @Param('productId') productId: string,
    @Query(new ZodBodyPipe(outfitsQuery)) query: z.output<typeof outfitsQuery>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ outfits: PublicOutfit[] }> {
    res.setHeader('Cache-Control', 'public, max-age=30');
    return this.storefront.outfits(slug, productId, query.color ?? null);
  }

  @Post('outfit-feedback')
  @HttpCode(204)
  async outfitFeedback(
    @Body(new ZodBodyPipe(outfitFeedbackBody)) body: z.output<typeof outfitFeedbackBody>,
    @Req() req: Request,
  ): Promise<void> {
    await this.storefront.outfitFeedback(body, req.ip ?? 'unknown');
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
    // An order after a try-on keeps the try-on session (Q78); otherwise no session at all.
    const sessionId = body.afterTryOn ? readTryonSession(req, this.env.OTP_HMAC_SECRET) : null;
    return this.storefront.orderIntent(body, req.ip ?? 'unknown', sessionId);
  }

  /** «سایز مناسب بود؟» (M1.9 task 8). */
  @Post('order-fit/:token')
  @HttpCode(204)
  async sizeFit(
    @Param('token') token: string,
    @Body(new ZodBodyPipe(sizeFitBody)) body: z.output<typeof sizeFitBody>,
    @Req() req: Request,
  ): Promise<void> {
    await this.storefront.sizeFit(token, body.fit, req.ip ?? 'unknown');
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
