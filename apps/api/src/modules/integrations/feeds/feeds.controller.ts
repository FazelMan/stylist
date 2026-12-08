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
  Put,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type ResponseOf, integrationEndpoints as ep } from '@stylist/contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import { DomainError } from '../../../common/domain-error';
import { IntegrationsFlagGuard } from '../../../common/integrations-flag.guard';
import { ZodBodyPipe } from '../../../common/zod-body.pipe';
import { CurrentShop, type ShopAccess, ShopRole } from '../../shops';
import { FEED_EXPORT_FORMATS, FeedExportService, type FeedExportFile } from './feed-export.service';
import { FeedsService } from './feeds.service';

type Req<K extends keyof typeof ep> = z.output<(typeof ep)[K]['request']>;
type Res_<K extends keyof typeof ep> = Promise<ResponseOf<(typeof ep)[K]>>;

/** The seller's feed settings (M2.7): members read, EDITOR changes, OWNER removes and exports. */
@Controller('v1/shops/:shopId/feeds')
@UseGuards(IntegrationsFlagGuard)
export class FeedsPanelController {
  constructor(
    @Inject(FeedsService) private readonly feeds: FeedsService,
    @Inject(FeedExportService) private readonly exports: FeedExportService,
  ) {}

  @Get()
  @ShopRole('VIEWER')
  async get(@CurrentShop() a: ShopAccess): Res_<'feedGet'> {
    return { feed: await this.feeds.view(a.shopId) };
  }

  @Put()
  @ShopRole('EDITOR')
  put(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.feedPut.request)) body: Req<'feedPut'>,
  ): Res_<'feedPut'> {
    return this.feeds.put(a.shopId, body);
  }

  @Patch()
  @ShopRole('EDITOR')
  patch(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.feedPatch.request)) body: Req<'feedPatch'>,
  ): Res_<'feedPatch'> {
    return this.feeds.setStatus(a.shopId, body.status);
  }

  @Delete()
  @HttpCode(204)
  @ShopRole('OWNER')
  async remove(@CurrentShop() a: ShopAccess): Promise<void> {
    await this.feeds.remove(a.shopId);
  }

  @Post('run')
  @HttpCode(200)
  @ShopRole('EDITOR')
  run(@CurrentShop() a: ShopAccess): Res_<'feedRun'> {
    return this.feeds.start(a.shopId, { force: true });
  }

  @Get('runs')
  @ShopRole('VIEWER')
  async runs(@CurrentShop() a: ShopAccess): Res_<'feedRuns'> {
    return { items: await this.feeds.runs(a.shopId) };
  }

  @Put('category-maps')
  @ShopRole('EDITOR')
  maps(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.feedCategoryMaps.request)) body: Req<'feedCategoryMaps'>,
  ): Res_<'feedCategoryMaps'> {
    return this.feeds.putCategoryMaps(a.shopId, body);
  }

  @Get('export')
  @ShopRole('VIEWER')
  exportGet(@CurrentShop() a: ShopAccess): Res_<'feedExportGet'> {
    return this.exports.view(a.shopId);
  }

  @Put('export')
  @ShopRole('OWNER')
  exportPut(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.feedExportPut.request)) body: Req<'feedExportPut'>,
  ): Res_<'feedExportPut'> {
    return this.exports.set(a, body.enabled);
  }
}

/** Public product feeds of a shop whose OWNER turned them on (Google Merchant, aggregators). */
@Controller('v1/public/feeds')
@UseGuards(IntegrationsFlagGuard)
export class FeedsPublicController {
  constructor(@Inject(FeedExportService) private readonly exports: FeedExportService) {}

  @Get(':slug/:file')
  async file(
    @Param('slug') slug: string,
    @Param('file') file: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<string> {
    if (!(file in FEED_EXPORT_FORMATS)) throw new DomainError('NOT_FOUND');
    const name = file as FeedExportFile;
    const body = await this.exports.render(slug, name);
    res.setHeader('Content-Type', FEED_EXPORT_FORMATS[name]);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return body;
  }
}
