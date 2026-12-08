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
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  type ResponseOf,
  type apiUsagePanelEndpoint,
  apiUsageQuery,
  integrationEndpoints as ep,
} from '@stylist/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { IntegrationsFlagGuard } from '../../../common/integrations-flag.guard';
import { ZodBodyPipe } from '../../../common/zod-body.pipe';
import { ENV, type Env } from '../../../config/env';
import { SettingsService } from '../../../infra/settings.service';
import { CurrentShop, type ShopAccess, ShopRole } from '../../shops';
import { ApiKeysService } from './api-keys.service';
import { usageReport } from './platform-api.controller';
import { SitesService } from './sites.service';
import { WebhooksService } from './webhooks.service';
import { widgetV2Script } from './widget-script';

type In<K extends keyof typeof ep> = z.output<(typeof ep)[K]['request']>;
type Out<K extends keyof typeof ep> = Promise<ResponseOf<(typeof ep)[K]>>;

/** API keys: members see them (never the secret); only the OWNER makes or revokes one. */
@Controller('v1/shops/:shopId/api-keys')
@UseGuards(IntegrationsFlagGuard)
export class ApiKeysPanelController {
  constructor(
    @Inject(ApiKeysService) private readonly keys: ApiKeysService,
    @Inject(SettingsService) private readonly settings: SettingsService,
  ) {}

  /** M3.5 (ADR 0033): /v2 calls and their rial amount per product (usage-based billing). */
  @Get('usage')
  @ShopRole('VIEWER')
  usage(
    @CurrentShop() a: ShopAccess,
    @Query(new ZodBodyPipe(apiUsageQuery)) q: z.output<typeof apiUsageQuery>,
  ): Promise<ResponseOf<typeof apiUsagePanelEndpoint>> {
    return usageReport(this.keys, this.settings, a.shopId, q.from, q.to);
  }

  @Get()
  @ShopRole('VIEWER')
  async list(@CurrentShop() a: ShopAccess): Out<'apiKeys'> {
    return { items: await this.keys.list(a.shopId) };
  }

  @Post()
  @ShopRole('OWNER')
  create(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.apiKeyCreate.request)) body: In<'apiKeyCreate'>,
  ): Out<'apiKeyCreate'> {
    return this.keys.create(a, body);
  }

  @Delete(':keyId')
  @ShopRole('OWNER')
  revoke(@CurrentShop() a: ShopAccess, @Param('keyId') keyId: string): Out<'apiKeyRevoke'> {
    return this.keys.revoke(a, keyId);
  }
}

/** Outbound webhooks: OWNER manages them (the secret signs data of the shop). */
@Controller('v1/shops/:shopId/webhooks')
@UseGuards(IntegrationsFlagGuard)
export class WebhooksPanelController {
  constructor(@Inject(WebhooksService) private readonly hooks: WebhooksService) {}

  @Get()
  @ShopRole('VIEWER')
  async list(@CurrentShop() a: ShopAccess): Out<'webhooks'> {
    return { items: await this.hooks.list(a.shopId) };
  }

  @Post()
  @ShopRole('OWNER')
  create(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.webhookCreate.request)) body: In<'webhookCreate'>,
  ): Out<'webhookCreate'> {
    return this.hooks.create(a, body);
  }

  @Patch(':endpointId')
  @ShopRole('OWNER')
  patch(
    @CurrentShop() a: ShopAccess,
    @Param('endpointId') id: string,
    @Body(new ZodBodyPipe(ep.webhookPatch.request)) body: In<'webhookPatch'>,
  ): Out<'webhookPatch'> {
    return this.hooks.patch(a, id, body);
  }

  @Delete(':endpointId')
  @HttpCode(204)
  @ShopRole('OWNER')
  async remove(@CurrentShop() a: ShopAccess, @Param('endpointId') id: string): Promise<void> {
    await this.hooks.remove(a, id);
  }

  @Post(':endpointId/test')
  @HttpCode(200)
  @ShopRole('OWNER')
  test(@CurrentShop() a: ShopAccess, @Param('endpointId') id: string): Out<'webhookTest'> {
    return this.hooks.test(a.shopId, id);
  }

  @Get(':endpointId/deliveries')
  @ShopRole('VIEWER')
  async deliveries(
    @CurrentShop() a: ShopAccess,
    @Param('endpointId') id: string,
  ): Out<'webhookDeliveries'> {
    return { items: await this.hooks.deliveries(a.shopId, id) };
  }
}

/** The seller's own sites for widget v2. */
@Controller('v1/shops/:shopId/sites')
@UseGuards(IntegrationsFlagGuard)
export class SitesPanelController {
  constructor(@Inject(SitesService) private readonly sites: SitesService) {}

  @Get()
  @ShopRole('VIEWER')
  async list(@CurrentShop() a: ShopAccess): Out<'sites'> {
    return { items: await this.sites.list(a.shopId) };
  }

  @Post()
  @ShopRole('OWNER')
  create(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.siteCreate.request)) body: In<'siteCreate'>,
  ): Out<'siteCreate'> {
    return this.sites.create(a, body.origin);
  }

  @Delete(':siteId')
  @HttpCode(204)
  @ShopRole('OWNER')
  async remove(@CurrentShop() a: ShopAccess, @Param('siteId') id: string): Promise<void> {
    await this.sites.remove(a, id);
  }
}

/** Widget v2, public: the script and the target lookup (CORS for registered origins only). */
@Controller('v1/public/widget')
@UseGuards(IntegrationsFlagGuard)
export class WidgetV2Controller {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(SitesService) private readonly sites: SitesService,
  ) {}

  @Get('v2.js')
  script(@Res({ passthrough: true }) res: Response): string {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return widgetV2Script(this.env.PUBLIC_API_URL, this.env.PUBLIC_SITE_URL);
  }

  /**
   * `?key=pk_…&ref=…`. A browser call carries Origin and gets the CORS header for that origin;
   * the embed pages call it server side with `x-embed-render: 1` and no Origin.
   */
  @Get('v2/target')
  async target(
    @Query('key') key: string | undefined,
    @Query('ref') ref: string | undefined,
    @Headers('origin') origin: string | undefined,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Out<'widgetTarget'> {
    res.setHeader('Vary', 'Origin');
    res.setHeader('Cache-Control', 'no-store');
    const t = await this.sites.target(key ?? '', ref ?? '', origin ?? null, req.ip ?? null);
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'false');
    }
    return t;
  }
}
