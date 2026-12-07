import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { type ResponseOf, domainEndpoints } from '@stylist/contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { CurrentShop, type ShopAccess, ShopRole } from './shop-role';
import { DomainsService } from './domains.service';

type DomainResponse = ResponseOf<typeof domainEndpoints.get>;

/** The shop's custom domain (M2.6, ADR 0025): the owner sets, verifies and removes it. */
@Controller('v1/shops/:shopId/domain')
export class DomainsController {
  constructor(@Inject(DomainsService) private readonly domains: DomainsService) {}

  @Get()
  @ShopRole('EDITOR')
  get(@CurrentShop() a: ShopAccess): Promise<DomainResponse> {
    return this.domains.get(a.shopId);
  }

  @Put()
  @ShopRole('OWNER')
  put(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(domainEndpoints.put.request))
    body: z.output<typeof domainEndpoints.put.request>,
  ): Promise<DomainResponse> {
    return this.domains.put(a.shopId, body.hostname);
  }

  @Delete()
  @HttpCode(204)
  @ShopRole('OWNER')
  async remove(@CurrentShop() a: ShopAccess): Promise<void> {
    await this.domains.remove(a.shopId);
  }

  @Post('verify')
  @HttpCode(200)
  @ShopRole('OWNER')
  verify(@CurrentShop() a: ShopAccess): Promise<DomainResponse> {
    return this.domains.verify(a.shopId);
  }
}

/**
 * Which shop a host serves (M2.6): the web proxy maps subdomains and custom domains with it, and
 * Caddy's on-demand TLS `ask` hook gets 200 only for those (no certificate for anything else).
 */
@Controller('v1/public/domains')
export class PublicDomainsController {
  constructor(@Inject(DomainsService) private readonly domains: DomainsService) {}

  @Get()
  resolve(
    @Query('domain') domain: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ slug: string }> {
    res.setHeader('Cache-Control', 'public, max-age=60');
    return this.domains.resolve(domain ?? '');
  }
}
