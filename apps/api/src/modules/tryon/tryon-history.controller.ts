import { Controller, Delete, Get, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { type ResponseOf, type buyerEndpoints } from '@stylist/contracts';
import type { Request } from 'express';
import { type AccessClaims, AuthGuard, CurrentAuth } from '../auth';
import { TryonHistoryService } from './tryon-history.service';
import { TryonSessionService } from './tryon-session.service';

/** Try-on history of the buyer account (M2.6, ADR 0025): the caller's own sessions only. */
@Controller('v1/me/tryon-history')
@UseGuards(AuthGuard)
export class TryonHistoryController {
  constructor(
    @Inject(TryonHistoryService) private readonly history: TryonHistoryService,
    @Inject(TryonSessionService) private readonly sessions: TryonSessionService,
  ) {}

  @Get()
  list(@CurrentAuth() auth: AccessClaims): Promise<ResponseOf<typeof buyerEndpoints.tryonHistory>> {
    return this.history.list(auth.sub);
  }

  /** «پروهای این دستگاه را به حسابم اضافه کن»: links this browser's try-on session (cookie). */
  @Post('claim')
  @HttpCode(200)
  claim(@CurrentAuth() auth: AccessClaims, @Req() req: Request): Promise<{ linked: boolean }> {
    return this.history.claim(auth.sub, this.sessions.read(req));
  }

  @Delete()
  @HttpCode(204)
  async forget(@CurrentAuth() auth: AccessClaims): Promise<void> {
    await this.history.forget(auth.sub);
  }
}
