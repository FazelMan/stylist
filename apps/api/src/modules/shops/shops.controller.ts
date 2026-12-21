import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  FEATURES,
  type ResponseOf,
  type ShopFeatures,
  type ShopView,
  resolveFeature,
  shopEndpoints,
} from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { FeaturesService } from '../../infra/features.service';
import { IdempotencyService } from '../../infra/idempotency.service';
import { type AccessClaims, AuthGuard, CurrentAuth } from '../auth';
import { CurrentShop, type ShopAccess, ShopRole } from './shop-role';
import { ShopsService } from './shops.service';

/** Hard cap for the multipart parser; the configurable limit is LOGO_MAX_BYTES (Q51). */
const UPLOAD_CAP_BYTES = 10 * 1024 * 1024;

interface UploadedImage {
  buffer: Buffer;
}

@Controller('v1/shops')
export class ShopsController {
  constructor(
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(FeaturesService) private readonly features: FeaturesService,
  ) {}

  @Post()
  @UseGuards(AuthGuard)
  async create(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(shopEndpoints.create.request))
    body: z.output<typeof shopEndpoints.create.request>,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<ShopView> {
    return this.idempotency.run(`shops.create:${auth.sub}`, key, body, () =>
      this.shops.create(auth.sub, body),
    );
  }

  @Get('mine')
  @UseGuards(AuthGuard)
  async mine(@CurrentAuth() auth: AccessClaims): Promise<ResponseOf<typeof shopEndpoints.mine>> {
    return { shops: await this.shops.mine(auth.sub) };
  }

  @Get('slug-availability')
  @UseGuards(AuthGuard)
  async slugAvailability(
    @Query('slug') slug: unknown,
  ): Promise<ResponseOf<typeof shopEndpoints.slugAvailability>> {
    if (typeof slug !== 'string') throw new DomainError('VALIDATION_FAILED', { fields: ['slug'] });
    return this.shops.slugAvailability(slug);
  }

  /** ADR 0074: which switched features this shop can use (the dashboard hides the others). */
  @Get(':shopId/features')
  @ShopRole('VIEWER')
  async shopFeatures(@CurrentShop() access: ShopAccess): Promise<ShopFeatures> {
    const state = await this.features.state();
    return {
      features: Object.fromEntries(
        FEATURES.filter((f) => f.targets.includes('SHOP')).map((f) => [
          f.key,
          resolveFeature(state, f.key, { shopId: access.shopId }),
        ]),
      ),
    };
  }

  @Get(':shopId')
  @ShopRole('VIEWER')
  async get(@CurrentShop() access: ShopAccess): Promise<ShopView> {
    return this.shops.get(access);
  }

  @Patch(':shopId')
  @ShopRole('OWNER')
  async update(
    @CurrentShop() access: ShopAccess,
    @Body(new ZodBodyPipe(shopEndpoints.update.request))
    body: z.output<typeof shopEndpoints.update.request>,
  ): Promise<ShopView> {
    return this.shops.update(access, body);
  }

  @Post(':shopId/publish')
  @HttpCode(200)
  @ShopRole('OWNER')
  async publish(@CurrentShop() access: ShopAccess): Promise<ShopView> {
    return this.shops.setPublished(access, true);
  }

  @Post(':shopId/unpublish')
  @HttpCode(200)
  @ShopRole('OWNER')
  async unpublish(@CurrentShop() access: ShopAccess): Promise<ShopView> {
    return this.shops.setPublished(access, false);
  }

  @Post(':shopId/logo')
  @HttpCode(200)
  @ShopRole('OWNER')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: UPLOAD_CAP_BYTES, files: 1 } }))
  async uploadLogo(
    @CurrentShop() access: ShopAccess,
    @UploadedFile() file: UploadedImage | undefined,
  ): Promise<ShopView> {
    if (!file) throw new DomainError('LOGO_INVALID');
    return this.shops.setLogo(access, file.buffer);
  }

  @Delete(':shopId/logo')
  @ShopRole('OWNER')
  async deleteLogo(@CurrentShop() access: ShopAccess): Promise<ShopView> {
    return this.shops.clearLogo(access);
  }
}
