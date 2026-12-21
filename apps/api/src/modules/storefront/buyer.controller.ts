import { AiAccountsService } from '../../infra/ai-accounts/ai-accounts.service';
import { inspectExample } from './style-vision';
import { StorefrontService } from './storefront.service';
import { createHash } from 'node:crypto';
import { ENV, type Env } from '../../config/env';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  type OrderView,
  type ResponseOf,
  buyerEndpoints,
  memoryWrite,
  inspectStyleBody,
  createOrderBody,
  orderEndpoints,
  orderStatusBody,
  ordersQuery,
  rateOrderBody,
  saveSizeProfileBody,
  wishlistBody,
} from '@stylist/contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { IdempotencyService } from '../../infra/idempotency.service';
import { type AccessClaims, AuthGuard, CurrentAuth } from '../auth';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { BuyerService } from './buyer.service';
import { OrdersService } from './orders.service';

/**
 * The buyer's own account (phase-2 M2.6, ADR 0025): orders, wishlist and the size profile. Every
 * route reads only the caller's own rows (user id from the token); never cached.
 */
@Controller('v1/me')
@UseGuards(AuthGuard)
export class BuyerController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(OrdersService) private readonly orders: OrdersService,
    @Inject(BuyerService) private readonly buyer: BuyerService,
    @Inject(StorefrontService) private readonly store: StorefrontService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(AiAccountsService) private readonly aiAccounts: AiAccountsService,
  ) {}

  @Post('style-memory/inspect')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async inspectMemory(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(inspectStyleBody)) body: z.output<typeof inspectStyleBody>,
  ) {
    await this.store.rateLimit(auth.sub, 'style-vision', 8, 3600);
    await this.store.rateLimit('global', 'style-vision-total', 120, 3600);
    return inspectExample(body.image, async () => {
      const got = await this.aiAccounts.select({ provider: 'apinex', tier: 'free', cents: 0 });
      if (got === 'exhausted') return null;
      return got === 'none' ? (process.env.APINEX_API_KEY?.trim() ?? null) : got.key;
    });
  }

  @Get('style-memory')
  @Header('Cache-Control', 'private, no-store')
  readMemory(@CurrentAuth() auth: AccessClaims) {
    return this.buyer.readMemory(auth.sub);
  }

  @Put('style-memory')
  @Header('Cache-Control', 'private, no-store')
  saveMemory(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(memoryWrite)) input: z.output<typeof memoryWrite>,
  ) {
    return this.buyer.saveMemory(auth.sub, input);
  }

  /** Places an order (Idempotency-Key: a double tap never places it twice). */
  @Post('shops/:slug/orders')
  create(
    @CurrentAuth() auth: AccessClaims,
    @Param('slug') slug: string,
    @Body(new ZodBodyPipe(createOrderBody)) body: z.output<typeof createOrderBody>,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ResponseOf<typeof orderEndpoints.create>> {
    res.setHeader('Cache-Control', 'no-store');
    return this.idempotency.run(`orders.create:${auth.sub}:${slug}`, key, body, () =>
      this.orders.create(auth.sub, slug, body),
    );
  }

  @Get('orders')
  mine(
    @CurrentAuth() auth: AccessClaims,
    @Query(new ZodBodyPipe(ordersQuery)) query: z.output<typeof ordersQuery>,
  ): Promise<ResponseOf<typeof orderEndpoints.mine>> {
    return this.orders.mine(auth.sub, query.cursor);
  }

  @Get('orders/:orderId')
  get(@CurrentAuth() auth: AccessClaims, @Param('orderId') id: string): Promise<OrderView> {
    return this.orders.getMine(auth.sub, id);
  }

  @Post('orders/:orderId/pay')
  @HttpCode(200)
  pay(
    @CurrentAuth() auth: AccessClaims,
    @Param('orderId') id: string,
  ): Promise<{ payUrl: string }> {
    return this.orders.pay(auth.sub, id);
  }

  @Post('orders/:orderId/cancel')
  @HttpCode(200)
  cancel(@CurrentAuth() auth: AccessClaims, @Param('orderId') id: string): Promise<OrderView> {
    return this.orders.cancelMine(auth.sub, id);
  }

  @Post('orders/:orderId/rating')
  @HttpCode(200)
  rate(
    @CurrentAuth() auth: AccessClaims,
    @Param('orderId') id: string,
    @Body(new ZodBodyPipe(rateOrderBody)) body: z.output<typeof rateOrderBody>,
  ): Promise<OrderView> {
    return this.orders.rate(auth.sub, id, body.stars);
  }

  @Get('wishlist')
  wishlist(@CurrentAuth() auth: AccessClaims): Promise<ResponseOf<typeof buyerEndpoints.wishlist>> {
    return this.buyer.wishlist(auth.sub);
  }

  @Get('wishlist/ids')
  wishlistIds(
    @CurrentAuth() auth: AccessClaims,
  ): Promise<ResponseOf<typeof buyerEndpoints.wishlistIds>> {
    return this.buyer.wishlistIds(auth.sub);
  }

  @Post('wishlist')
  @HttpCode(204)
  async wishlistAdd(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(wishlistBody)) body: z.output<typeof wishlistBody>,
  ): Promise<void> {
    await this.buyer.wishlistAdd(auth.sub, body.shopSlug, body.productId);
  }

  @Delete('wishlist/:productId')
  @HttpCode(204)
  async wishlistRemove(
    @CurrentAuth() auth: AccessClaims,
    @Param('productId') productId: string,
  ): Promise<void> {
    await this.buyer.wishlistRemove(auth.sub, productId);
  }

  @Get('size-profile')
  async sizeProfile(
    @CurrentAuth() auth: AccessClaims,
  ): Promise<ResponseOf<typeof buyerEndpoints.sizeProfile>> {
    const info = await this.buyer.sizeProfile(auth.sub);
    if (
      this.env.PRIVATE_BETA_OWNER_SHA256 &&
      createHash('sha256').update(auth.sub).digest('hex') === this.env.PRIVATE_BETA_OWNER_SHA256
    )
      return { ...info, privateFitting: true };
    return info;
  }

  /** Saved only with `consent: true` in the body (owner decision, ADR 0025). */
  @Put('size-profile')
  saveSizeProfile(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(saveSizeProfileBody)) body: z.output<typeof saveSizeProfileBody>,
  ): Promise<ResponseOf<typeof buyerEndpoints.sizeProfileSave>> {
    return this.buyer.saveSizeProfile(auth.sub, body.profile);
  }

  @Delete('size-profile')
  @HttpCode(204)
  async deleteSizeProfile(@CurrentAuth() auth: AccessClaims): Promise<void> {
    await this.buyer.deleteSizeProfile(auth.sub);
  }
}

/**
 * The seller's orders (M2.6). Recipient and address are personal data, so reading needs EDITOR
 * (a VIEWER sees no orders); the status moves forward only (SELLER_TRANSITIONS).
 */
@Controller('v1/shops/:shopId/orders')
export class ShopOrdersController {
  constructor(@Inject(OrdersService) private readonly orders: OrdersService) {}

  @Get()
  @ShopRole('EDITOR')
  list(
    @CurrentShop() a: ShopAccess,
    @Query(new ZodBodyPipe(ordersQuery)) query: z.output<typeof ordersQuery>,
  ): Promise<ResponseOf<typeof orderEndpoints.shopList>> {
    return this.orders.shopList(a.shopId, query);
  }

  @Get(':orderId')
  @ShopRole('EDITOR')
  get(@CurrentShop() a: ShopAccess, @Param('orderId') id: string): Promise<OrderView> {
    return this.orders.shopGet(a.shopId, id);
  }

  @Post(':orderId/status')
  @HttpCode(200)
  @ShopRole('EDITOR')
  status(
    @CurrentShop() a: ShopAccess,
    @Param('orderId') id: string,
    @Body(new ZodBodyPipe(orderStatusBody)) body: z.output<typeof orderStatusBody>,
  ): Promise<OrderView> {
    return this.orders.shopStatus(a.shopId, id, body.status);
  }
}
