import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { type ResponseOf, studioEndpoints as ep } from '@stylist/contracts';
import type { z } from 'zod';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { IdempotencyService } from '../../infra/idempotency.service';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { PersonaService } from './persona.service';
import { StudioToolsService } from './studio-tools.service';

type Req<K extends keyof typeof ep> = z.output<(typeof ep)[K]['request']>;
type Res<K extends keyof typeof ep> = Promise<ResponseOf<(typeof ep)[K]>>;

/**
 * Simple studio tools and the persona library (M1.7 ب). Decision Q71: every member reads; OWNER
 * and EDITOR write. Endpoints that make AI jobs accept Idempotency-Key.
 */
@Controller('v1/shops/:shopId')
export class StudioController {
  constructor(
    @Inject(StudioToolsService) private readonly tools: StudioToolsService,
    @Inject(PersonaService) private readonly personas: PersonaService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  @Post('studio/precheck')
  @HttpCode(200)
  @ShopRole('EDITOR')
  precheck(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.precheck.request)) body: Req<'precheck'>,
  ): Res<'precheck'> {
    return this.tools.precheck(a.shopId, body);
  }

  @Post('studio/jobs')
  @ShopRole('EDITOR')
  create(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.create.request)) body: Req<'create'>,
    @Headers('idempotency-key') key: string | undefined,
  ): Res<'create'> {
    return this.idempotency.run(`studio.create:${a.shopId}`, key, body, () =>
      this.tools.create(a.shopId, a.userId, body, key),
    );
  }

  @Get('studio/jobs')
  @ShopRole('VIEWER')
  list(@CurrentShop() a: ShopAccess, @Query('status') status?: string): Res<'list'> {
    return this.tools.list(a.shopId, status);
  }

  @Get('studio/jobs/:jobId')
  @ShopRole('VIEWER')
  get(@CurrentShop() a: ShopAccess, @Param('jobId') jobId: string): Res<'get'> {
    return this.tools.get(a.shopId, jobId);
  }

  @Post('studio/jobs/:jobId/approve')
  @HttpCode(200)
  @ShopRole('EDITOR')
  approve(
    @CurrentShop() a: ShopAccess,
    @Param('jobId') jobId: string,
    @Body(new ZodBodyPipe(ep.approve.request)) body: Req<'approve'>,
  ): Res<'approve'> {
    return this.tools.approve(a.shopId, a.userId, jobId, body);
  }

  @Post('studio/jobs/:jobId/reject')
  @HttpCode(200)
  @ShopRole('EDITOR')
  reject(
    @CurrentShop() a: ShopAccess,
    @Param('jobId') jobId: string,
    @Body(new ZodBodyPipe(ep.reject.request)) body: Req<'reject'>,
  ): Res<'reject'> {
    return this.tools.reject(a.shopId, a.userId, jobId, body);
  }

  @Post('studio/jobs/:jobId/regenerate')
  @HttpCode(200)
  @ShopRole('EDITOR')
  regenerate(
    @CurrentShop() a: ShopAccess,
    @Param('jobId') jobId: string,
    @Body(new ZodBodyPipe(ep.regenerate.request)) body: Req<'regenerate'>,
    @Headers('idempotency-key') key: string | undefined,
  ): Res<'regenerate'> {
    return this.idempotency.run(`studio.regenerate:${a.shopId}:${jobId}`, key, body, () =>
      this.tools.regenerate(a.shopId, a.userId, jobId, body, key),
    );
  }

  // ---------- personas ----------

  @Get('personas')
  @ShopRole('VIEWER')
  personaList(@CurrentShop() a: ShopAccess): Res<'personaList'> {
    return this.personas.list(a.shopId);
  }

  @Post('personas')
  @ShopRole('EDITOR')
  personaCreate(
    @CurrentShop() a: ShopAccess,
    @Body(new ZodBodyPipe(ep.personaCreate.request)) body: Req<'personaCreate'>,
  ): Res<'personaCreate'> {
    return this.personas.createUploaded(a.shopId, body);
  }

  @Patch('personas/:personaId')
  @ShopRole('EDITOR')
  personaPatch(
    @CurrentShop() a: ShopAccess,
    @Param('personaId') personaId: string,
    @Body(new ZodBodyPipe(ep.personaPatch.request)) body: Req<'personaPatch'>,
  ): Res<'personaPatch'> {
    return this.personas.rename(a.shopId, personaId, body.name);
  }

  @Delete('personas/:personaId')
  @ShopRole('EDITOR')
  async personaDelete(
    @CurrentShop() a: ShopAccess,
    @Param('personaId') personaId: string,
  ): Res<'personaDelete'> {
    await this.personas.remove(a.shopId, personaId);
    return { ok: true };
  }
}
