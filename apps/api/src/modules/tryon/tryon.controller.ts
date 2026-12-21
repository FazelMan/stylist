import { createHmac } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { type ResponseOf, tryonEndpoints as ep } from '@stylist/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { ENV, type Env } from '../../config/env';
import { IdempotencyService } from '../../infra/idempotency.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { TokenService } from '../auth';
import { CurrentShop, type ShopAccess, ShopRole } from '../shops';
import { TryonSessionService } from './tryon-session.service';
import { TryonService } from './tryon.service';

type Body_<K extends keyof typeof ep> = z.output<(typeof ep)[K]['request']>;
type Out<K extends keyof typeof ep> = Promise<ResponseOf<(typeof ep)[K]>>;

/** Uploads per IP per hour (docs/04 §4 rate limits; the IP is only an HMAC in Redis). */
const UPLOADS_PER_HOUR = 30;

/**
 * Public shopper try-on API (M1.9). No login: the signed session cookie is the key, and every
 * read or write is limited to that session's own photos and jobs. Listed in the reviewed
 * exception list of the critical test tenant-endpoints.
 */
@Controller('v1/public/tryon')
export class TryonController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(TryonService) private readonly tryon: TryonService,
    @Inject(TryonSessionService) private readonly sessions: TryonSessionService,
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
  ) {}

  private session(req: Request): string {
    const id = this.sessions.read(req);
    if (!id) throw new DomainError('TRYON_SESSION_REQUIRED');
    return id;
  }

  /** A signed-in shopper pays from their own wallet under USER policies (docs/07 §3). */
  private async userId(req: Request): Promise<string | undefined> {
    const match = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '');
    if (!match?.[1]) return undefined;
    const claims = await this.tokens.verify(match[1]).catch(() => undefined);
    // ADR 0081: an admin signed in as the user never spends their credits or sends a photo.
    if (claims?.imp) throw new DomainError('IMPERSONATION_READ_ONLY');
    return claims?.sub;
  }

  @Get('availability/:shopSlug/:productId')
  availability(
    @Param('shopSlug') slug: string,
    @Param('productId') productId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Out<'availability'> {
    res.setHeader('Cache-Control', 'no-store');
    return this.tryon.availability(slug, productId, req.query.buyer === '1');
  }

  @Get('personas')
  personas(): Out<'personas'> {
    return this.tryon.personasForLookalike();
  }

  @Post('session')
  @HttpCode(200)
  async session_(
    @Body(new ZodBodyPipe(ep.session.request)) body: Body_<'session'>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Out<'session'> {
    res.setHeader('Cache-Control', 'no-store');
    const id = await this.sessions.ensure(req, res);
    if (body.consent) await this.sessions.consent(id);
    const consented = await this.sessions.consented(id);
    return this.tryon.session(id, body.shopSlug, body.consent, consented);
  }

  @Post('photos/upload-url')
  async uploadUrl(
    @Body(new ZodBodyPipe(ep.uploadUrl.request)) body: Body_<'uploadUrl'>,
    @Req() req: Request,
  ): Out<'uploadUrl'> {
    const id = this.session(req);
    // Step 1 comes before any upload (docs/04 §4.1).
    if (!(await this.sessions.consented(id))) throw new DomainError('TRYON_CONSENT_REQUIRED');
    await this.limit(req, 'tryon-upload', UPLOADS_PER_HOUR, 3600);
    return this.tryon.uploadUrl(id, body);
  }

  @Post('photos/:photoId/check')
  @HttpCode(200)
  check(@Param('photoId') photoId: string, @Req() req: Request): Out<'check'> {
    return this.tryon.check(this.session(req), photoId);
  }

  @Delete('photos/:photoId')
  @HttpCode(204)
  async deletePhoto(@Param('photoId') photoId: string, @Req() req: Request): Promise<void> {
    await this.tryon.deletePhoto(this.session(req), photoId);
  }

  @Post('jobs')
  async create(
    @Body(new ZodBodyPipe(ep.create.request)) body: Body_<'create'>,
    @Headers('idempotency-key') key: string | undefined,
    @Req() req: Request,
  ): Out<'create'> {
    const id = this.session(req);
    if (body.photoId !== null && !(await this.sessions.consented(id))) {
      throw new DomainError('TRYON_CONSENT_REQUIRED');
    }
    const userId = await this.userId(req);
    return this.idempotency.run(`tryon.create:${id}:${userId ?? 'guest'}`, key, body, () =>
      this.tryon.create(id, userId, body, key),
    );
  }

  @Get('jobs/:jobId')
  get(
    @Param('jobId') jobId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Out<'get'> {
    res.setHeader('Cache-Control', 'no-store');
    return this.tryon.get(this.session(req), jobId);
  }

  @Post('jobs/:jobId/feedback')
  @HttpCode(204)
  async feedback(
    @Param('jobId') jobId: string,
    @Body(new ZodBodyPipe(ep.feedback.request)) body: Body_<'feedback'>,
    @Req() req: Request,
  ): Promise<void> {
    await this.tryon.feedbackFor(this.session(req), jobId, body);
  }

  private async limit(req: Request, scope: string, max: number, window: number): Promise<void> {
    const ip = createHmac('sha256', this.env.OTP_HMAC_SECRET)
      .update(`ip:${req.ip ?? 'unknown'}`)
      .digest('hex');
    const key = `${scope}:ip:${ip}`;
    const count = await this.redis.incr(key);
    await this.redis.expire(key, window, 'NX');
    if (count > max) throw new DomainError('RATE_LIMITED', { retryAfterSeconds: window });
  }
}

/** The seller's try-on usage this month (M1.9 task 1); every member reads (Q71). */
@Controller('v1/shops/:shopId/tryon')
export class TryonShopController {
  constructor(@Inject(TryonService) private readonly tryon: TryonService) {}

  @Get('usage')
  @ShopRole('VIEWER')
  usage(@CurrentShop() a: ShopAccess): Out<'usage'> {
    return this.tryon.usage(a.shopId);
  }
}
