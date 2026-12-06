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
} from '@nestjs/common';
import { type ResponseOf, photoshootEndpoints as ep } from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { IdempotencyService } from '../../infra/idempotency.service';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { BrandKitService } from './brand-kit.service';
import { GarmentSpecService } from './garment-spec.service';
import { IdentityPackService } from './identity-pack.service';
import { PhotoshootService } from './photoshoot.service';

type Req<K extends keyof typeof ep> = z.output<(typeof ep)[K]['request']>;
type Res<K extends keyof typeof ep> = Promise<ResponseOf<(typeof ep)[K]>>;

/**
 * Virtual photoshoot (M1.7 الف). Decision Q71: every member reads; OWNER and EDITOR write.
 * Endpoints that make AI jobs accept Idempotency-Key; creating a batch requires it.
 */
@Controller('v1/shops/:shopId')
export class PhotoshootController {
  constructor(
    @Inject(GarmentSpecService) private readonly specs: GarmentSpecService,
    @Inject(IdentityPackService) private readonly packs: IdentityPackService,
    @Inject(BrandKitService) private readonly brandKits: BrandKitService,
    @Inject(PhotoshootService) private readonly photoshoot: PhotoshootService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  // ---------- garment photos and spec ----------

  @Get('products/:productId/photoshoot-spec')
  @ShopRole('VIEWER')
  spec(@CurrentShop() a: ShopAccess, @Param('productId') productId: string): Res<'specGet'> {
    return this.specs.view(a.shopId, productId);
  }

  @Put('products/:productId/photoshoot-spec')
  @ShopRole('EDITOR')
  putSpec(
    @CurrentShop() a: ShopAccess,
    @Param('productId') productId: string,
    @Body(new ZodBodyPipe(ep.specPut.request)) body: Req<'specPut'>,
  ): Res<'specPut'> {
    return this.specs.putSpec(a.shopId, productId, body);
  }

  @Post('products/:productId/garment-photos')
  @HttpCode(200)
  @ShopRole('EDITOR')
  addPhoto(
    @CurrentShop() a: ShopAccess,
    @Param('productId') productId: string,
    @Body(new ZodBodyPipe(ep.garmentPhotoAdd.request)) body: Req<'garmentPhotoAdd'>,
  ): Res<'garmentPhotoAdd'> {
    return this.specs.addPhoto(a.shopId, productId, body);
  }

  @Delete('products/:productId/garment-photos/:photoId')
  @ShopRole('EDITOR')
  removePhoto(
    @CurrentShop() a: ShopAccess,
    @Param('productId') productId: string,
    @Param('photoId') photoId: string,
  ): Res<'garmentPhotoRemove'> {
    return this.specs.removePhoto(a.shopId, productId, photoId);
  }

  // ---------- identity packs ----------

  @Get('identity-packs')
  @ShopRole('VIEWER')
  packList(@CurrentShop() a: ShopAccess): Res<'packList'> {
    return this.packs.list(a.shopId);
  }

  @Post('identity-packs')
  @ShopRole('EDITOR')
  packCreate(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.packCreate.request)) body: Req<'packCreate'>,
    @Headers('idempotency-key') key: string | undefined,
  ): Res<'packCreate'> {
    return this.idempotency.run(`identity-packs.create:${a.shopId}`, key, body, () =>
      this.packs.create(a.shopId, a.userId, body),
    );
  }

  @Patch('identity-packs/:packId')
  @ShopRole('EDITOR')
  packPatch(
    @CurrentShop() a: ShopAccess,
    @Param('packId') packId: string,
    @Body(new ZodBodyPipe(ep.packPatch.request)) body: Req<'packPatch'>,
  ): Res<'packPatch'> {
    return this.packs.patch(a.shopId, packId, body);
  }

  // ---------- brand kit ----------

  @Get('brand-kit')
  @ShopRole('VIEWER')
  brandKit(@CurrentShop() a: ShopAccess): Res<'brandKitGet'> {
    return this.brandKits.get(a.shopId);
  }

  @Put('brand-kit')
  @ShopRole('EDITOR')
  putBrandKit(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.brandKitPut.request)) body: Req<'brandKitPut'>,
  ): Res<'brandKitPut'> {
    return this.brandKits.put(a.shopId, body);
  }

  // ---------- preflight and batches ----------

  @Post('photoshoot/preflight')
  @HttpCode(200)
  @ShopRole('EDITOR')
  preflight(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.preflight.request)) body: Req<'preflight'>,
  ): Res<'preflight'> {
    return this.photoshoot.preflight(a.shopId, body);
  }

  @Get('photoshoot/batches')
  @ShopRole('VIEWER')
  batches(@CurrentShop() a: ShopAccess): Res<'batchList'> {
    return this.photoshoot.list(a.shopId);
  }

  @Post('photoshoot/batches')
  @ShopRole('EDITOR')
  createBatch(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.batchCreate.request)) body: Req<'batchCreate'>,
    @Headers('idempotency-key') key: string | undefined,
  ): Res<'batchCreate'> {
    // Redis guards concurrent repeats; the batch's unique key guards everything after that.
    return this.idempotency.run(`photoshoot.batch:${a.shopId}`, key, body, () =>
      this.photoshoot.create(a.shopId, a.userId, body, key),
    );
  }

  @Get('photoshoot/batches/:batchId')
  @ShopRole('VIEWER')
  batch(@CurrentShop() a: ShopAccess, @Param('batchId') batchId: string): Res<'batchGet'> {
    return this.photoshoot.view(a.shopId, batchId);
  }

  @Post('photoshoot/shots/:jobId/approve')
  @HttpCode(200)
  @ShopRole('EDITOR')
  approve(
    @CurrentShop() a: ShopAccess,
    @Param('jobId') jobId: string,
    @Body(new ZodBodyPipe(ep.shotApprove.request)) body: Req<'shotApprove'>,
  ): Res<'shotApprove'> {
    return this.photoshoot.approve(a.shopId, a.userId, jobId, body.mediaIds);
  }

  @Post('photoshoot/shots/:jobId/reject')
  @HttpCode(200)
  @ShopRole('EDITOR')
  reject(
    @CurrentShop() a: ShopAccess,
    @Param('jobId') jobId: string,
    @Body(new ZodBodyPipe(ep.shotReject.request)) body: Req<'shotReject'>,
  ): Res<'shotReject'> {
    return this.photoshoot.reject(a.shopId, a.userId, jobId, body.reasons, body.comment);
  }

  @Post('photoshoot/shots/:jobId/regenerate')
  @HttpCode(200)
  @ShopRole('EDITOR')
  regenerate(
    @CurrentShop() a: ShopAccess,
    @Param('jobId') jobId: string,
    @Body(new ZodBodyPipe(ep.shotRegenerate.request)) body: Req<'shotRegenerate'>,
    @Headers('idempotency-key') key: string | undefined,
  ): Res<'shotRegenerate'> {
    return this.idempotency.run(`photoshoot.regenerate:${a.shopId}:${jobId}`, key, body, () =>
      this.photoshoot.regenerate(a.shopId, a.userId, jobId, body, key),
    );
  }

  @Post('photoshoot/batches/:batchId/approve-all')
  @HttpCode(200)
  @ShopRole('EDITOR')
  approveAll(
    @CurrentShop() a: ShopAccess,
    @Param('batchId') batchId: string,
  ): Res<'batchApproveAll'> {
    // The request body is an empty object (approveBatchBody); nothing in it is read.
    return this.photoshoot.approveAll(a.shopId, a.userId, batchId);
  }

  @Post('photoshoot/batches/:batchId/publish')
  @HttpCode(200)
  @ShopRole('EDITOR')
  publish(
    @CurrentShop() a: ShopAccess,
    @Param('batchId') batchId: string,
    @Body(new ZodBodyPipe(ep.batchPublish.request)) body: Req<'batchPublish'>,
    @Headers('idempotency-key') key: string | undefined,
  ): Res<'batchPublish'> {
    return this.idempotency.run(`photoshoot.publish:${a.shopId}:${batchId}`, key, body, () =>
      this.photoshoot.publish(a.shopId, a.userId, batchId, body),
    );
  }
}
