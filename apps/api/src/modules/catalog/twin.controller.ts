import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { type GarmentTwinView, TWIN_MAX_BYTES } from '@stylist/contracts';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { TwinService } from './twin.service';

/** M4.3 (ADR 0038): a product's garment digital twin (Enterprise shops). */
@Controller('v1/shops/:shopId/products/:productId/twin')
export class TwinController {
  constructor(@Inject(TwinService) private readonly twins: TwinService) {}

  @Post()
  @HttpCode(200)
  @ShopRole('EDITOR')
  // One byte over the limit so the service, not multer, answers TWIN_TOO_LARGE.
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: TWIN_MAX_BYTES + 1, files: 1 } }))
  upload(
    @CurrentShop() access: ShopAccess,
    @Param('productId') productId: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Body() body: { measurements?: unknown } | undefined,
  ): Promise<GarmentTwinView> {
    const raw = typeof body?.measurements === 'string' ? body.measurements : undefined;
    return this.twins.upload(access.shopId, access.userId, productId, file?.buffer, raw);
  }

  @Get()
  @ShopRole('VIEWER')
  get(
    @CurrentShop() access: ShopAccess,
    @Param('productId') productId: string,
  ): Promise<GarmentTwinView> {
    return this.twins.get(access.shopId, productId);
  }

  @Delete()
  @HttpCode(204)
  @ShopRole('EDITOR')
  async remove(
    @CurrentShop() access: ShopAccess,
    @Param('productId') productId: string,
  ): Promise<void> {
    await this.twins.remove(access.shopId, access.userId, productId);
  }
}
