import { Module } from '@nestjs/common';
import { AdminModule } from '../admin';
import { AuditModule } from '../audit';
import { CatalogModule } from '../catalog';
import { MediaModule } from '../media';
import { ShopsModule } from '../shops';
import { ClustersService } from './clusters.service';
import { OpenSearchClient } from './opensearch.client';
import { SearchAdminController } from './search-admin.controller';
import { SearchAdminService } from './search-admin.service';
import { SearchController } from './search.controller';
import { SearchIndexer } from './search-indexer.service';
import { SearchService } from './search.service';
import { SynonymsService } from './synonyms.service';

/**
 * Public search across shops (M2.1, ADR 0020). Reads products only through the catalog, shops,
 * media and admin public services (CLAUDE.md rule 2); owns the outbox, clusters and search log.
 */
@Module({
  imports: [AdminModule, AuditModule, CatalogModule, MediaModule, ShopsModule],
  controllers: [SearchController, SearchAdminController],
  providers: [
    OpenSearchClient,
    SynonymsService,
    SearchIndexer,
    SearchService,
    ClustersService,
    SearchAdminService,
  ],
  exports: [SearchService, SearchIndexer],
})
export class SearchModule {}
