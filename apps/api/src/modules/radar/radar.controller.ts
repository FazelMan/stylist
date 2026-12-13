import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import {
  type RadarAnswer,
  type RadarAskQuery,
  type RadarRefreshBody,
  type RadarRefreshResponse,
  type RadarRun,
  type RadarSource,
  type RadarSourceBody,
  type RadarSourcePatch,
  type RadarSources,
  radarAskQuery,
  radarRefreshBody,
  radarSourceBody,
  radarSourcePatch,
} from '@stylist/contracts';
import type { Request } from 'express';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { type AccessClaims, CurrentAuth } from '../auth';
import { AdminChange, AdminRead, requestMeta } from '../admin';
import { RadarService } from './radar.service';

/**
 * Market radar of the central console (ADR 0047). Reads and questions: SUPPORT and up; refresh and
 * the list of shops: SUPER_ADMIN with a step-up, each audited.
 */
@Controller('v1/admin/radar')
export class RadarController {
  constructor(@Inject(RadarService) private readonly radar: RadarService) {}

  @Get('sources')
  @AdminRead()
  sources(): Promise<RadarSources> {
    return this.radar.sources();
  }

  @Get('sources/:id/runs')
  @AdminRead()
  runs(@Param('id') id: string): Promise<{ runs: RadarRun[] }> {
    return this.radar.runs(id);
  }

  @Get('ask')
  @AdminRead()
  ask(@Query(new ZodBodyPipe(radarAskQuery)) query: RadarAskQuery): Promise<RadarAnswer> {
    return this.radar.ask(query.q);
  }

  @Post('sources')
  @HttpCode(200)
  @AdminChange()
  create(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(radarSourceBody)) body: RadarSourceBody,
    @Req() req: Request,
  ): Promise<RadarSource> {
    return this.radar.create(body, auth.sub, requestMeta(req));
  }

  @Patch('sources/:id')
  @AdminChange()
  update(
    @CurrentAuth() auth: AccessClaims,
    @Param('id') id: string,
    @Body(new ZodBodyPipe(radarSourcePatch)) body: RadarSourcePatch,
    @Req() req: Request,
  ): Promise<RadarSource> {
    return this.radar.update(id, body, auth.sub, requestMeta(req));
  }

  @Post('refresh')
  @HttpCode(200)
  @AdminChange()
  refresh(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(radarRefreshBody)) body: RadarRefreshBody,
    @Req() req: Request,
  ): Promise<RadarRefreshResponse> {
    return this.radar.refresh(body.sourceId, auth.sub, requestMeta(req));
  }
}
