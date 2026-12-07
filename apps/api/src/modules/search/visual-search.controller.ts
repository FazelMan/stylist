import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  type SimilarResponse,
  type VisualFeedbackBody,
  type VisualResults,
  type VisualSearch,
  type VisualUploadBody,
  type VisualUploadResponse,
  similarQuery,
  visualFeedbackBody,
  visualResultsQuery,
  visualUploadBody,
} from '@stylist/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { VisualSearchService } from './visual-search.service';

/**
 * Visual search (M2.2, ADR 0021): no login, no shop membership. Listed in the reviewed exception
 * list of the critical test tenant-endpoints. Nothing here is cached: a query is the shopper's own.
 */
@Controller('v1/public')
export class VisualSearchController {
  constructor(@Inject(VisualSearchService) private readonly visual: VisualSearchService) {}

  @Post('visual-search')
  upload(
    @Body(new ZodBodyPipe(visualUploadBody)) body: VisualUploadBody,
    @Req() req: Request,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<VisualUploadResponse> {
    return this.visual.upload(body, req.ip ?? 'unknown', idempotencyKey?.slice(0, 200));
  }

  @Post('visual-search/feedback')
  @HttpCode(204)
  async feedback(
    @Body(new ZodBodyPipe(visualFeedbackBody)) body: VisualFeedbackBody,
    @Req() req: Request,
  ): Promise<void> {
    await this.visual.recordFeedback(body, req.ip ?? 'unknown');
  }

  @Post('visual-search/:id/submit')
  @HttpCode(200)
  submit(
    @Param('id') id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<VisualSearch> {
    res.setHeader('Cache-Control', 'no-store');
    return this.visual.submit(id);
  }

  @Get('visual-search/:id')
  get(@Param('id') id: string, @Res({ passthrough: true }) res: Response): Promise<VisualSearch> {
    res.setHeader('Cache-Control', 'no-store');
    return this.visual.get(id);
  }

  @Get('visual-search/:id/results')
  results(
    @Param('id') id: string,
    @Query(new ZodBodyPipe(visualResultsQuery)) query: z.output<typeof visualResultsQuery>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<VisualResults> {
    res.setHeader('Cache-Control', 'no-store');
    return this.visual.results(id, query);
  }

  /** Same answer for every visitor: cacheable like the cluster page. */
  @Get('products/:productId/similar')
  similar(
    @Param('productId') productId: string,
    @Query(new ZodBodyPipe(similarQuery)) query: z.output<typeof similarQuery>,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SimilarResponse> {
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    return this.visual.similar(productId, query);
  }
}
