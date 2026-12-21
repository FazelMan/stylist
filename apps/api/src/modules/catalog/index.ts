// Public surface of the catalog module (CLAUDE.md rule 2).
export { CatalogModule } from './catalog.module';
export { CatalogMediaService } from './catalog-media.service';
export { CatalogSettingsService } from './catalog-settings.service';
export { CategoriesService } from './categories.service';
export { EnrichmentService, jalaliMonthStart } from './enrichment.service';
export {
  type ExternalProduct,
  type ExternalSource,
  ExternalProductsService,
  type ExternalUpsert,
} from './external-products.service';
export { ProductsService } from './products.service';
export { ProvenanceService } from './provenance.service';
export { type FitEvidenceSource, PublicCatalogService } from './public-catalog.service';
export { SearchDocsService, type SearchSourceProduct } from './search-docs.service';
export { SizeChartImportService } from './size-chart-import.service';
export { TwinService } from './twin.service';
