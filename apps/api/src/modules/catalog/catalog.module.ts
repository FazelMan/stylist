import { Module } from '@nestjs/common';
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

/** Catalog (docs phase-1 M1.3): products, variants, measurements, attributes, images, CSV. */
@Module({
  imports: [ShopsModule, MediaModule, StorefrontModule],
  controllers: [CategoriesController, ProductsController, MediaController],
  providers: [
    CategoriesService,
    CatalogSettingsService,
    ProvenanceService,
    ProductsService,
    CatalogMediaService,
    CsvImportService,
  ],
  exports: [CategoriesService, ProductsService, ProvenanceService],
})
export class CatalogModule {}
