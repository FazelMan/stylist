import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { AdminModule } from '../admin';
import { AuditModule } from '../audit';
import { CatalogModule } from '../catalog';
import { SearchModule } from '../search';
import { RADAR_TRANSPORT, safeTransport } from './polite-client';
import { RadarController, RadarGoController } from './radar.controller';
import { RadarScheduler } from './radar.scheduler';
import { RadarService } from './radar.service';

/**
 * Market radar (ADR 0047): public product data of other Iranian apparel shops; the console routes
 * under /v1/admin/radar with the console guards. ADR 0050: priced items also in the public text
 * search, linking out through /v1/public/go/:id. Owns radar_sources, radar_items, radar_runs and
 * radar_clicks.
 */
@Module({
  imports: [AdminModule, AuditModule, CatalogModule, SearchModule],
  controllers: [RadarController, RadarGoController],
  providers: [
    RadarService,
    RadarScheduler,
    {
      provide: RADAR_TRANSPORT,
      useFactory: (env: Env) => safeTransport(env.INTEGRATIONS_ALLOW_PRIVATE),
      inject: [ENV],
    },
  ],
  exports: [RadarService],
})
export class RadarModule {}
