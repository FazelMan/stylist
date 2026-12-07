import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  type ClusterCandidate,
  type SearchStatus,
  type Synonyms,
  clusterCandidateStatusSchema,
  putSynonymsBody,
} from '@stylist/contracts';
import type { Request } from 'express';
import { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { AdminChange, AdminRead, requestMeta } from '../admin';
import { type AccessClaims, CurrentAuth } from '../auth';
import { AuditService } from '../audit';
import { auditRequest } from '../credits';
import { ClustersService } from './clusters.service';
import { SearchAdminService } from './search-admin.service';
import { SynonymsService } from './synonyms.service';

const decisionBody = z.object({ approve: z.boolean() }).strict();

/**
 * Search in the central console (M2.1): synonyms, the cluster review queue and a full reindex.
 * Reads: SUPPORT and up; changes: SUPER_ADMIN with a step-up, each audited.
 */
@Controller('v1/admin/search')
export class SearchAdminController {
  constructor(
    @Inject(SearchAdminService) private readonly admin: SearchAdminService,
    @Inject(SynonymsService) private readonly synonyms: SynonymsService,
    @Inject(ClustersService) private readonly clusters: ClustersService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get('status')
  @AdminRead()
  status(): Promise<SearchStatus> {
    return this.admin.status();
  }

  @Get('synonyms')
  @AdminRead()
  getSynonyms(): Promise<Synonyms> {
    return this.synonyms.view();
  }

  @Put('synonyms')
  @AdminChange()
  async putSynonyms(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(putSynonymsBody)) body: z.output<typeof putSynonymsBody>,
    @Req() req: Request,
  ): Promise<Synonyms> {
    const before = (await this.synonyms.view()).extra;
    const after = await this.admin.setSynonyms(body.extra);
    await this.audit.record({
      actorUserId: auth.sub,
      shopId: null,
      action: 'SEARCH_SYNONYMS_CHANGED',
      targetType: 'Setting',
      targetId: 'search.synonyms',
      meta: { before, after: after.extra, request: auditRequest(requestMeta(req)) },
    });
    return after;
  }

  @Get('clusters/candidates')
  @AdminRead()
  async candidates(
    @Query('status') status?: string,
    @Query('productId') productId?: string,
  ): Promise<{ items: ClusterCandidate[] }> {
    const s = clusterCandidateStatusSchema.safeParse(status);
    const id = productId && /^[a-z0-9]{1,40}$/.test(productId) ? productId : undefined;
    return { items: await this.clusters.list(s.success ? s.data : 'PENDING', id) };
  }

  @Post('clusters/candidates/:id/decision')
  @AdminChange()
  @HttpCode(200)
  decide(
    @CurrentAuth() auth: AccessClaims,
    @Param('id') id: string,
    @Body(new ZodBodyPipe(decisionBody)) body: z.output<typeof decisionBody>,
  ): Promise<ClusterCandidate> {
    return this.clusters.decide(id, body.approve, auth.sub);
  }

  @Post('clusters/scan')
  @AdminChange()
  @HttpCode(200)
  async scan(@CurrentAuth() auth: AccessClaims): Promise<{ created: number }> {
    return { created: await this.clusters.scan(auth.sub) };
  }

  @Post('reindex')
  @AdminChange()
  @HttpCode(200)
  async reindex(
    @CurrentAuth() auth: AccessClaims,
    @Req() req: Request,
  ): Promise<{ index: string; documents: number }> {
    const result = await this.admin.reindex();
    await this.audit.record({
      actorUserId: auth.sub,
      shopId: null,
      action: 'SEARCH_REINDEXED',
      targetType: 'SearchIndex',
      targetId: result.index,
      meta: { documents: result.documents, request: auditRequest(requestMeta(req)) },
    });
    return result;
  }
}
