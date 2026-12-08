import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog';
import { FeedbackModule } from '../feedback';
import { ShopsModule } from '../shops';
import { StorefrontModule } from '../storefront';
import { ReturnsController } from './returns.controller';
import { ReturnsService } from './returns.service';

/** M3.3 (ADR 0031, SCP-0014): returns analysis and the size feedback loop. */
@Module({
  imports: [CatalogModule, FeedbackModule, ShopsModule, StorefrontModule],
  controllers: [ReturnsController],
  providers: [ReturnsService],
  exports: [ReturnsService],
})
export class ReturnsModule {}
