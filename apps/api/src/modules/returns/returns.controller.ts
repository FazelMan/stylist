import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import { type ReturnsReport, recordReturnBody } from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { ReturnsService } from './returns.service';

/** M3.3 (ADR 0031): returns in the seller panel and the sizing report. */
@Controller('v1/shops/:shopId/returns')
export class ReturnsController {
  constructor(@Inject(ReturnsService) private readonly returns: ReturnsService) {}

  @Post()
  @HttpCode(201)
  @ShopRole('EDITOR')
  record(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(recordReturnBody)) body: z.output<typeof recordReturnBody>,
  ): Promise<{ id: string }> {
    return this.returns.record(a.shopId, body);
  }

  @Get('report')
  @ShopRole('VIEWER')
  report(@CurrentShop() a: ShopAccess): Promise<ReturnsReport> {
    return this.returns.report(a.shopId);
  }
}
