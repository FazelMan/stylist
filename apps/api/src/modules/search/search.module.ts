import { BillingModule } from '../billing';
import { SearchReferralLink } from './search-referral.link';
import { Module } from '@nestjs/common';
import { ENV, type Env } from '../../config/env';
import { AdminModule } from '../admin';
import { AuditModule } from '../audit';
import { CatalogModule } from '../catalog';
import { FeedbackModule } from '../feedback';
import { MediaModule, MemoryPrivateStorage, S3PrivateStorage } from '../media';
import { ShopsModule } from '../shops';
import { ClustersService } from './clusters.service';
import { OpenSearchClient } from './opensearch.client';
import { SearchAdminController } from './search-admin.controller';
import { SearchAdminService } from './search-admin.service';
import { SearchController } from './search.controller';
import { SearchIndexer } from './search-indexer.service';
import { SearchService } from './search.service';
import { SynonymsService } from './synonyms.service';
import { VisualSearchController } from './visual-search.controller';
import { VoiceSearchController } from './voice-search.controller';
import { VoiceSearchService } from './voice-search.service';
import { VISUAL_STORAGE, VisualSearchService } from './visual-search.service';

/**
 * Public search across shops (M2.1, ADR 0020). Reads products only through the catalog, shops,
 * media and admin public services (CLAUDE.md rule 2); owns the outbox, clusters and search log,
 * visual search (M2.2): `visual_searches` and the `v/` photos of shopper-private, and voice search
 * (ADR 0086): `voice_searches`.
 */
@Module({
  imports: [
    AdminModule,
    AuditModule,
    BillingModule,
    CatalogModule,
    FeedbackModule,
    MediaModule,
    ShopsModule,
  ],
  controllers: [
    SearchController,
    SearchAdminController,
    VisualSearchController,
    VoiceSearchController,
  ],
  providers: [
    OpenSearchClient,
    SynonymsService,
    SearchIndexer,
    SearchService,
    SearchReferralLink,
    ClustersService,
    SearchAdminService,
    VisualSearchService,
    VoiceSearchService,
    {
      // Buyer photos of visual search (`v/` in shopper-private, rule 7; ADR 0021).
      provide: VISUAL_STORAGE,
      inject: [ENV],
      useFactory: (env: Env) =>
        env.STORAGE_DRIVER === 'memory'
          ? new MemoryPrivateStorage()
          : new S3PrivateStorage(env, env.S3_BUCKET_SHOPPER),
    },
  ],
  exports: [SearchService, SearchIndexer, VisualSearchService],
})
export class SearchModule {}
