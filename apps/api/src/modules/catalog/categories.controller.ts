import { Controller, Get, Inject } from '@nestjs/common';
import { type ResponseOf, catalogEndpoints } from '@stylist/contracts';
import { CategoriesService } from './categories.service';

/** Public Taxonomy (Decision Q70): no login, the storefront needs it too. */
@Controller('v1/categories')
export class CategoriesController {
  constructor(@Inject(CategoriesService) private readonly categories: CategoriesService) {}

  @Get()
  async list(): Promise<ResponseOf<typeof catalogEndpoints.categories>> {
    return { categories: await this.categories.all() };
  }
}
