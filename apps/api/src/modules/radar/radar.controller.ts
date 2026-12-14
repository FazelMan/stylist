import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  type RadarAnswer,
  type RadarAskQuery,
  type RadarRefreshBody,
  type RadarReport,
  type RadarReportQuery,
  type RadarSeenBody,
  type RadarRefreshResponse,
  type RadarRun,
  type RadarSource,
  type RadarSourceBody,
  type RadarSourcePatch,
  type RadarSources,
  radarAskQuery,
  radarGoQuery,
  radarRefreshBody,
  radarReportQuery,
  radarSeenBody,
  radarSourceBody,
  radarSourcePatch,
} from '@stylist/contracts';
import type { Request, Response } from 'express';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { type AccessClaims, CurrentAuth } from '../auth';
import { AdminChange, AdminRead, requestMeta } from '../admin';
import { RadarService } from './radar.service';
import { RadarReportService } from './report.service';
import { RadarStatsService } from './stats.service';

/**
 * Market radar of the central console (ADR 0047). Reads and questions: SUPPORT and up; refresh and
 * the list of shops: SUPER_ADMIN with a step-up, each audited.
 */
@Controller('v1/admin/radar')
export class RadarController {
  constructor(
    @Inject(RadarService) private readonly radar: RadarService,
    @Inject(RadarReportService) private readonly reports: RadarReportService,
  ) {}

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

  /** ADR 0053: the brand report of one shop (counts only; nothing personal). */
  @Get('sources/:id/report')
  @AdminRead()
  report(
    @Param('id') id: string,
    @Query(new ZodBodyPipe(radarReportQuery)) query: RadarReportQuery,
  ): Promise<RadarReport> {
    return this.reports.report(id, query.days);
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

/** Crawlers and link previews are not visits a shop would see in its analytics. */
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram/i;

/**
 * ADR 0050: a radar result of the public search opens the shop's own page through here: the
 * visit is counted (per shop and day) and the browser goes on with a 302. The target comes from
 * the radar_items row only (no URL in the request: no open redirect); an unknown id goes home.
 * ADR 0052: `?l=<search log id>&p=<position>` also counts the click per item and search text, and
 * the browser reports the radar items it showed (`/v1/public/radar/seen`).
 */
@Controller('v1/public')
export class RadarGoController {
  constructor(
    @Inject(RadarService) private readonly radar: RadarService,
    @Inject(RadarStatsService) private readonly stats: RadarStatsService,
  ) {}

  @Get('go/:id')
  async go(
    @Param('id') id: string,
    @Query() query: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const bot = BOT.test(req.get('user-agent') ?? '');
    const target = /^[\w-]{1,64}$/.test(id) ? await this.radar.outbound(id, bot) : null;
    if (target && !bot) {
      // A bad or old `l` only loses the search text; the visit still goes on.
      const ctx = radarGoQuery.safeParse(query);
      await this.stats.clicked(id, ctx.success ? ctx.data.l : undefined).catch(() => undefined);
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'origin');
    res.redirect(302, target ?? '/');
  }

  /** ADR 0057: the page of a brand's item on the public site (cached briefly; prices age). */
  @Get('radar/items/:id')
  async item(@Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    if (!/^[\w-]{1,64}$/.test(id)) throw new DomainError('RADAR_ITEM_NOT_FOUND');
    res.setHeader('Cache-Control', 'public, max-age=60');
    return this.radar.publicItem(id);
  }

  @Post('radar/seen')
  @HttpCode(204)
  async seen(
    @Body(new ZodBodyPipe(radarSeenBody)) body: RadarSeenBody,
    @Req() req: Request,
  ): Promise<void> {
    await this.stats.seen(body, BOT.test(req.get('user-agent') ?? ''));
  }
}
