import { Body, Controller, Get, HttpCode, Inject, Post, UseGuards } from '@nestjs/common';
import { type DevState, devPlatformRoleBody, devShopRoleBody } from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { type AccessClaims, AuthGuard, CurrentAuth } from '../auth';
import { DevPanelService } from './dev-panel.service';

/** Dev panel API (ADR 0023): registered only when NODE_ENV is not production. */
@Controller('v1/dev/panel')
export class DevPanelController {
  constructor(@Inject(DevPanelService) private readonly dev: DevPanelService) {}

  /** Public: which phones may use the panel (development only), for the quick login button. */
  @Get('config')
  config(): { phones: string[] } {
    return { phones: this.dev.allowedPhones() };
  }

  @Get()
  @UseGuards(AuthGuard)
  state(@CurrentAuth() auth: AccessClaims): Promise<DevState> {
    return this.dev.state(auth.sub);
  }

  @Post('platform-role')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  platformRole(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(devPlatformRoleBody)) body: z.output<typeof devPlatformRoleBody>,
  ): Promise<DevState> {
    return this.dev.setPlatformRole(auth.sub, body.role);
  }

  @Post('shop-role')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  shopRole(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(devShopRoleBody)) body: z.output<typeof devShopRoleBody>,
  ): Promise<DevState> {
    return this.dev.setShopRole(auth.sub, body.role);
  }

  @Post('totp')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  totp(@CurrentAuth() auth: AccessClaims): Promise<{ code: string; secondsLeft: number }> {
    return this.dev.totp(auth.sub);
  }
}
