import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Res } from '@nestjs/common';
import {
  type PublicCluster,
  type SearchClickBody,
  type SearchHome,
  type SearchResponse,
  searchClickBody,
  searchQuerySchema,
} from '@stylist/contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { SearchService } from './search.service';

/** Home and cluster pages are cacheable like the storefront (Decision Q81). */
const CACHE = 'public, max-age=60, stale-while-revalidate=300';

/**
 * Public search across shops (M2.1): no login, no shop membership, nothing personal in or out.
 * Listed in the reviewed exception list of the critical test tenant-endpoints.
 */
@Controller('v1/public')
export class SearchController {
  constructor(@Inject(SearchService) private readonly search: SearchService) {}

  /** Not cached: each first page carries its own anonymous log id for the click report. */
  @Get('search')
  find(
    @Query(new ZodBodyPipe(searchQuerySchema)) query: z.output<typeof searchQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SearchResponse> {
    res.setHeader('Cache-Control', 'no-store');
    return this.search.search(query);
  }

  @Get('search/home')
  home(@Res({ passthrough: true }) res: Response): Promise<SearchHome> {
    res.setHeader('Cache-Control', CACHE);
    return this.search.home();
  }

  @Post('search/click')
  @HttpCode(204)
  async click(@Body(new ZodBodyPipe(searchClickBody)) body: SearchClickBody): Promise<void> {
    await this.search.click(body);
  }

  @Get('clusters/:id')
  cluster(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublicCluster> {
    res.setHeader('Cache-Control', CACHE);
    return this.search.cluster(id);
  }
}
