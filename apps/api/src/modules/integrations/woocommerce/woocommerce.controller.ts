import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { FeaturesService } from '../../../infra/features.service';
import {
  type PluginSizeCharts,
  type ResponseOf,
  returnsEndpoints,
  studioEndpoints,
  wooEndpoints as ep,
} from '@stylist/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { DomainError } from '../../../common/domain-error';
import { ZodBodyPipe } from '../../../common/zod-body.pipe';
import { SizeChartImportService } from '../../catalog';
import { ReturnsService } from '../../returns';
import { CurrentShop, type ShopAccess, ShopRole } from '../../shops';
import { type WooConn, WooConnectionService } from './woo-connection.service';
import { WooPluginService } from './woo-plugin.service';
import { IdempotencyService } from '../../../infra/idempotency.service';
import { WooPushService } from './woo-push.service';
import { CurrentWoo, WooSignatureGuard, wooDelivery } from './woo-signature.guard';
import { WooSyncService } from './woo-sync.service';
import { WooWebhookService } from './woo-webhook.service';

type Req_<K extends keyof typeof ep> = z.output<(typeof ep)[K]['request']>;
type Res<K extends keyof typeof ep> = Promise<ResponseOf<(typeof ep)[K]>>;

/**
 * ADR 0079: an approved studio image → the product's WooCommerce gallery. It lives here, not in
 * the studio module, because only this module talks to the shop's site (rule 2).
 */
@Controller('v1/shops/:shopId/studio/jobs')
export class WooStudioController {
  constructor(
    @Inject(WooPushService) private readonly push: WooPushService,
    @Inject(FeaturesService) private readonly features: FeaturesService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Post(':jobId/publish-woo')
  @HttpCode(200)
  @ShopRole('EDITOR')
  async publish(
    @CurrentShop() a: ShopAccess,
    @Param('jobId') jobId: string,
    @Body(new ZodBodyPipe(studioEndpoints.publishWoo.request))
    body: z.output<typeof studioEndpoints.publishWoo.request>,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<ResponseOf<typeof studioEndpoints.publishWoo>> {
    await this.features.assertEnabled('woo', { shopId: a.shopId });
    return this.idempotency.run(`studio.publishWoo:${a.shopId}:${jobId}`, key, body, () =>
      this.push.publishStudio(a.shopId, jobId, body),
    );
  }
}

/** The seller's panel (M1.10): every member reads, OWNER connects and disconnects. */
@Controller('v1/shops/:shopId/integrations/woocommerce')
export class WooPanelController {
  constructor(
    @Inject(WooConnectionService) private readonly connections: WooConnectionService,
    @Inject(WooSyncService) private readonly sync: WooSyncService,
    @Inject(WooPluginService) private readonly plugin: WooPluginService,
    @Inject(FeaturesService) private readonly features: FeaturesService,
  ) {}

  @Get()
  @ShopRole('VIEWER')
  get(@CurrentShop() a: ShopAccess): Res<'get'> {
    return this.connections.view(a.shopId);
  }

  @Post('pairing')
  @HttpCode(200)
  @ShopRole('OWNER')
  async pairing(@CurrentShop() a: ShopAccess): Res<'pairing'> {
    // ADR 0074: a new connection only while the shop's WooCommerce switch is on.
    await this.features.assertEnabled('woo', { shopId: a.shopId });
    return this.connections.pairing(a.shopId);
  }

  @Delete()
  @ShopRole('OWNER')
  disconnect(@CurrentShop() a: ShopAccess): Res<'disconnect'> {
    return this.connections.disconnect(a.shopId);
  }

  @Post('sync')
  @HttpCode(200)
  @ShopRole('EDITOR')
  async startSync(@CurrentShop() a: ShopAccess): Res<'sync'> {
    await this.features.assertEnabled('woo', { shopId: a.shopId });
    return this.sync.startFull(a.shopId, { force: true });
  }

  @Get('sync-runs')
  @ShopRole('VIEWER')
  async runs(@CurrentShop() a: ShopAccess): Res<'syncRuns'> {
    await this.sync.closeDead(a.shopId);
    return this.connections.runs(a.shopId);
  }

  @Get('products')
  @ShopRole('VIEWER')
  async products(@CurrentShop() a: ShopAccess): Res<'products'> {
    return { items: await this.plugin.links(a.shopId) };
  }
}

/**
 * Calls from WooCommerce and the plugin. The wc-auth callback is authenticated by the one-time
 * pairing code; everything else by the connection's HMAC signature (WooSignatureGuard).
 */
@Controller('v1/integrations/woocommerce')
export class WooPublicController {
  constructor(
    @Inject(WooConnectionService) private readonly connections: WooConnectionService,
    @Inject(WooSyncService) private readonly sync: WooSyncService,
    @Inject(WooWebhookService) private readonly webhooks: WooWebhookService,
    @Inject(WooPluginService) private readonly plugin: WooPluginService,
    @Inject(ReturnsService) private readonly returns: ReturnsService,
    @Inject(SizeChartImportService) private readonly sizeCharts: SizeChartImportService,
  ) {}

  @Post('callback')
  @HttpCode(200)
  async callback(
    @Query('site') site: string | undefined,
    @Body(new ZodBodyPipe(ep.callback.request)) body: Req_<'callback'>,
  ): Promise<Record<string, never>> {
    const { shopId } = await this.connections.callback(site ?? '', body);
    await this.sync.startFull(shopId, { force: true });
    return {};
  }

  @Post('webhook')
  @HttpCode(200)
  @UseGuards(WooSignatureGuard)
  webhook(
    @CurrentWoo() conn: WooConn,
    @Req() req: Request,
    @Body(new ZodBodyPipe(ep.webhook.request)) body: Req_<'webhook'>,
  ): Res<'webhook'> {
    return this.webhooks.handle(conn, wooDelivery(req), body);
  }

  @Get('plugin/status')
  @UseGuards(WooSignatureGuard)
  status(@CurrentWoo() conn: WooConn): Res<'pluginStatus'> {
    return this.plugin.status(conn);
  }

  @Get('plugin/categories')
  @UseGuards(WooSignatureGuard)
  categories(@CurrentWoo() conn: WooConn): Res<'pluginCategories'> {
    return this.plugin.categoriesView(conn);
  }

  @Post('plugin/categories/suggest')
  @HttpCode(200)
  @UseGuards(WooSignatureGuard)
  suggest(
    @Body(new ZodBodyPipe(ep.pluginSuggest.request)) body: Req_<'pluginSuggest'>,
  ): Res<'pluginSuggest'> {
    return this.plugin.suggest(body);
  }

  @Put('plugin/categories')
  @UseGuards(WooSignatureGuard)
  putCategories(
    @CurrentWoo() conn: WooConn,
    @Body(new ZodBodyPipe(ep.pluginCategoryMap.request)) body: Req_<'pluginCategoryMap'>,
  ): Res<'pluginCategoryMap'> {
    return this.plugin.putMaps(conn, body);
  }

  @Post('plugin/sync')
  @HttpCode(200)
  @UseGuards(WooSignatureGuard)
  pluginSync(@CurrentWoo() conn: WooConn): Res<'pluginSync'> {
    return this.sync.startFull(conn.shopId, { force: true });
  }

  /**
   * ADR 0076: the plugin's size-chart import. The body is the file itself
   * (application/octet-stream, at most SIZE_CHART_MAX_BYTES) and the signature covers its bytes.
   */
  @Post('plugin/size-charts/parse')
  @HttpCode(200)
  @UseGuards(WooSignatureGuard)
  parseSizeCharts(@Req() req: Request & { rawBody?: Buffer }): PluginSizeCharts {
    const file = req.rawBody;
    if (!file || file.length === 0) throw new DomainError('SIZE_CHART_INVALID');
    return this.sizeCharts.parseForPlugin(file);
  }

  /** M3.3 (ADR 0031): completed and refunded order lines, only with the seller's consent. */
  @Post('plugin/sales-events')
  @HttpCode(200)
  @UseGuards(WooSignatureGuard)
  salesEvents(
    @CurrentWoo() conn: WooConn,
    @Body(new ZodBodyPipe(returnsEndpoints.wooEvents.request))
    body: z.output<typeof returnsEndpoints.wooEvents.request>,
  ): Promise<{ accepted: number; skipped: number }> {
    return this.returns.wooEvents(conn.shopId, body);
  }

  @Post('plugin/photoshoot')
  @HttpCode(200)
  @UseGuards(WooSignatureGuard)
  photoshoot(
    @CurrentWoo() conn: WooConn,
    @Headers('idempotency-key') key: string | undefined,
    @Body(new ZodBodyPipe(ep.pluginPhotoshoot.request)) body: Req_<'pluginPhotoshoot'>,
  ): Res<'pluginPhotoshoot'> {
    return this.plugin.photoshootCreate(conn, body, key);
  }

  @Get('plugin/photoshoot/:batchId')
  @UseGuards(WooSignatureGuard)
  batch(@CurrentWoo() conn: WooConn, @Param('batchId') batchId: string): Res<'pluginBatch'> {
    return this.plugin.batch(conn, batchId);
  }

  @Post('plugin/photoshoot/:batchId/publish')
  @HttpCode(200)
  @UseGuards(WooSignatureGuard)
  publish(
    @CurrentWoo() conn: WooConn,
    @Param('batchId') batchId: string,
    @Body(new ZodBodyPipe(ep.pluginPublish.request)) body: Req_<'pluginPublish'>,
  ): Res<'pluginPublish'> {
    return this.plugin.publish(conn, batchId, body);
  }
}

/** The shopper try-on widget for WooCommerce product pages (M1.9, Q206): public, read-only. */
@Controller('v1/public/widget')
export class WooWidgetController {
  constructor(@Inject(WooPluginService) private readonly plugin: WooPluginService) {}

  @Get('tryon.js')
  script(@Res({ passthrough: true }) res: Response): string {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return this.plugin.widgetScript();
  }

  @Get('tryon/:connectionId/:wooProductId')
  target(
    @Param('connectionId') connectionId: string,
    @Param('wooProductId') wooProductId: string,
    @Res({ passthrough: true }) res: Response,
  ): Res<'widgetTarget'> {
    res.setHeader('Cache-Control', 'public, max-age=60');
    return this.plugin.widgetTarget(connectionId, wooProductId);
  }
}
