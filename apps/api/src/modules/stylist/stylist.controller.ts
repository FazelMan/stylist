import { Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { type StylistResponse, stylistEndpoints } from '@stylist/contracts';
import type { Request } from 'express';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { StylistService } from './stylist.service';

/** M3.1 (ADR 0029): the public multi-shop stylist; anonymous, rate limited per IP (HMAC). */
@Controller('v1/public/stylist')
export class StylistController {
  constructor(@Inject(StylistService) private readonly stylist: StylistService) {}

  @Post()
  @HttpCode(200)
  plan(
    @Body(new ZodBodyPipe(stylistEndpoints.plan.request))
    body: z.output<typeof stylistEndpoints.plan.request>,
    @Req() req: Request,
  ): Promise<StylistResponse> {
    return this.stylist.plan(body, req.ip ?? 'unknown');
  }
}
