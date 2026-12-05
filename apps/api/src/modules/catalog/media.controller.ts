import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { type MediaView, type ResponseOf, catalogEndpoints } from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { CatalogMediaService } from './catalog-media.service';

/** Product images (task 4, Decisions Q61–Q63). */
@Controller('v1/shops/:shopId/media')
export class MediaController {
  constructor(@Inject(CatalogMediaService) private readonly media: CatalogMediaService) {}

  @Post('upload-url')
  @ShopRole('EDITOR')
  uploadUrl(
    @CurrentShop() access: ShopAccess,
    @Body(new ZodBodyPipe(catalogEndpoints.uploadUrl.request))
    body: z.output<typeof catalogEndpoints.uploadUrl.request>,
  ): Promise<ResponseOf<typeof catalogEndpoints.uploadUrl>> {
    return this.media.createUploadUrl(access.shopId, body);
  }

  @Post(':mediaId/complete')
  @HttpCode(200)
  @ShopRole('EDITOR')
  complete(@CurrentShop() access: ShopAccess, @Param('mediaId') id: string): Promise<MediaView> {
    return this.media.complete(access.shopId, id, access.userId);
  }

  @Get(':mediaId')
  @ShopRole('VIEWER')
  get(@CurrentShop() access: ShopAccess, @Param('mediaId') id: string): Promise<MediaView> {
    return this.media.get(access.shopId, id);
  }

  @Patch(':mediaId')
  @ShopRole('EDITOR')
  patch(
    @CurrentShop() access: ShopAccess,
    @Param('mediaId') id: string,
    @Body(new ZodBodyPipe(catalogEndpoints.patchMedia.request))
    body: z.output<typeof catalogEndpoints.patchMedia.request>,
  ): Promise<MediaView> {
    return this.media.patch(access.shopId, id, body);
  }

  @Delete(':mediaId')
  @HttpCode(204)
  @ShopRole('EDITOR')
  async remove(@CurrentShop() access: ShopAccess, @Param('mediaId') id: string): Promise<void> {
    await this.media.remove(access.shopId, id);
  }
}
