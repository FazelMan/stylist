import { AnalyticsModule } from '../analytics';
import { Module, forwardRef } from '@nestjs/common';
import { MediaModule } from '../media';
import { ShopsModule } from '../shops';
import { StorefrontModule } from '../storefront';
import { CatalogMediaService } from './catalog-media.service';
import { CatalogSettingsService } from './catalog-settings.service';
import { CategoriesController } from './categories.controller';
import { CategoriesService } from './categories.service';
import { CsvImportService } from './csv-import.service';
import { MediaController } from './media.controller';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { ProvenanceService } from './provenance.service';
import { PublicCatalogService } from './public-catalog.service';

/** Catalog (docs phase-1 M1.3): products, variants, measurements, attributes, images, CSV. */
@Module({
  // forwardRef: storefront reads the public catalog; catalog asks storefront about order intents.
  imports: [AnalyticsModule, ShopsModule, MediaModule, forwardRef(() => StorefrontModule)],
  controllers: [CategoriesController, ProductsController, MediaController],
  providers: [
    CategoriesService,
    CatalogSettingsService,
    ProvenanceService,
    ProductsService,
    CatalogMediaService,
    CsvImportService,
    PublicCatalogService,
  ],
  exports: [
    CatalogMediaService,
    CategoriesService,
    ProductsService,
    ProvenanceService,
    PublicCatalogService,
  ],
})
export class CatalogModule {}
