import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { AdminModule } from '../admin';
import { AuditModule } from '../audit';
import { CatalogModule } from '../catalog';
import {
  MemoryPrivateStorage,
  MemoryPublicStorage,
  S3PrivateStorage,
  S3PublicStorage,
} from '../media';
import { SearchModule } from '../search';
import { RADAR_TRANSPORT, safeTransport } from './polite-client';
import { RadarController, RadarGoController } from './radar.controller';
import { RadarScheduler } from './radar.scheduler';
import { RADAR_PUBLIC_STORAGE, RADAR_RAW_STORAGE, RadarService } from './radar.service';
import { RadarReportService } from './report.service';
import { RadarStatsService } from './stats.service';

/**
 * Market radar (ADR 0047): public product data of other Iranian apparel shops; the console routes
 * under /v1/admin/radar with the console guards. ADR 0050: priced items also in the public text
 * search, linking out through /v1/public/go/:id. Owns radar_sources, radar_items, radar_runs and
 * radar_clicks; ADR 0052: radar_item_days and radar_query_days (RadarStatsService).
 */
@Module({
  imports: [AdminModule, AuditModule, CatalogModule, SearchModule],
  controllers: [RadarController, RadarGoController],
  providers: [
    RadarService,
    RadarStatsService,
    RadarReportService,
    RadarScheduler,
    // ADR 0051: raw photos in the private bucket (radar/raw/), thumbnails in public-media (radar/).
    {
      provide: RADAR_RAW_STORAGE,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.STORAGE_DRIVER === 'memory' ? new MemoryPrivateStorage() : new S3PrivateStorage(env),
    },
    {
      provide: RADAR_PUBLIC_STORAGE,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.STORAGE_DRIVER === 'memory' ? new MemoryPublicStorage() : new S3PublicStorage(env),
    },
    {
      provide: RADAR_TRANSPORT,
      useFactory: (env: Env) => safeTransport(env.INTEGRATIONS_ALLOW_PRIVATE),
      inject: [ENV],
    },
  ],
  exports: [RadarService, RadarStatsService],
})
export class RadarModule {}
