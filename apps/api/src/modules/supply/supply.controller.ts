import { Controller, Get, Inject, Query } from '@nestjs/common';
import {
  type ForecastReport,
  type SizeCurveReport,
  type SustainabilityReport,
  sizeCurveQuery,
} from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { SupplyService } from './supply.service';

/** M4.5 (ADR 0040): the shop's production and supply reports (read only). */
@Controller('v1/shops/:shopId/supply')
export class SupplyController {
  constructor(@Inject(SupplyService) private readonly supply: SupplyService) {}

  @Get('forecast')
  @ShopRole('VIEWER')
  forecast(@CurrentShop() access: ShopAccess): Promise<ForecastReport> {
    return this.supply.forecast(access.shopId);
  }

  @Get('size-curves')
  @ShopRole('VIEWER')
  sizeCurves(
    @CurrentShop() access: ShopAccess,
    @Query(new ZodBodyPipe(sizeCurveQuery)) query: z.output<typeof sizeCurveQuery>,
  ): Promise<SizeCurveReport> {
    return this.supply.sizeCurves(access.shopId, query.run);
  }

  @Get('sustainability')
  @ShopRole('VIEWER')
  sustainability(@CurrentShop() access: ShopAccess): Promise<SustainabilityReport> {
    return this.supply.sustainability(access.shopId);
  }
}
