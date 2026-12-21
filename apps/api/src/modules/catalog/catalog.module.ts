import { AnalyticsModule } from '../analytics';
import { AuditModule } from '../audit';
import { FeedbackModule } from '../feedback';
import { JobsModule } from '../jobs';
import { Module, forwardRef } from '@nestjs/common';
import { MediaModule } from '../media';
import { ShopsModule } from '../shops';
import { StorefrontModule } from '../storefront';
import { CatalogMediaService } from './catalog-media.service';
import { CatalogSettingsService } from './catalog-settings.service';
import { CategoriesController } from './categories.controller';
import { CategoriesService } from './categories.service';
import { CsvImportService } from './csv-import.service';
import { SizeChartImportService } from './size-chart-import.service';
import { EnrichmentService } from './enrichment.service';
import { ExternalProductsService } from './external-products.service';
import { MediaController } from './media.controller';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { ProvenanceService } from './provenance.service';
import { SearchDocsService } from './search-docs.service';
import { PublicCatalogService } from './public-catalog.service';
import { TwinController } from './twin.controller';
import { TwinService } from './twin.service';

/**
 * Catalog (docs phase-1 M1.3): products, variants, measurements, attributes, images, CSV; AI
 * attribute enrichment (M1.8).
 */
@Module({
  // forwardRef: storefront reads the public catalog; catalog asks storefront about order intents.
  imports: [
    AnalyticsModule,
    AuditModule,
    FeedbackModule,
    JobsModule,
    ShopsModule,
    MediaModule,
    forwardRef(() => StorefrontModule),
  ],
  controllers: [CategoriesController, ProductsController, MediaController, TwinController],
  providers: [
    ExternalProductsService,
    CategoriesService,
    CatalogSettingsService,
    ProvenanceService,
    ProductsService,
    CatalogMediaService,
    CsvImportService,
    SizeChartImportService,
    EnrichmentService,
    PublicCatalogService,
    SearchDocsService,
    TwinService,
  ],
  exports: [
    ExternalProductsService,
    CatalogMediaService,
    EnrichmentService,
    CategoriesService,
    ProductsService,
    ProvenanceService,
    PublicCatalogService,
    SearchDocsService,
    SizeChartImportService,
  ],
})
export class CatalogModule {}
