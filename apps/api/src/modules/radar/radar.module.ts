import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { AdminModule } from '../admin';
import { AuditModule } from '../audit';
import { CatalogModule } from '../catalog';
import { RADAR_TRANSPORT, safeTransport } from './polite-client';
import { RadarController } from './radar.controller';
import { RadarScheduler } from './radar.scheduler';
import { RadarService } from './radar.service';

/**
 * Market radar (ADR 0047): public product data of other Iranian apparel shops for the central
 * console only (routes under /v1/admin/radar with the console guards). Owns radar_sources,
 * radar_items and radar_runs; nothing here reaches a shopper, the catalog or public search.
 */
@Module({
  imports: [AdminModule, AuditModule, CatalogModule],
  controllers: [RadarController],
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
