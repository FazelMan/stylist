import { createHash } from 'node:crypto';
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
  UseInterceptors,
} from '@nestjs/common';
import {
  API_PRODUCTS,
  DEFAULT_API_PRICES,
  PLATFORM_API_VERSION,
  type ResponseOf,
  SANDBOX_JOB_ID,
  adviseSize,
  apiPricesSchema,
  apiUsageQuery,
  buildOpenApi,
  platformApiEndpoints as ep,
  v2SearchQuery,
  usageAmountRial,
  marketAllows,
} from '@stylist/contracts';
import type { z } from 'zod';
import { DomainError } from '../../../common/domain-error';
import { ZodBodyPipe } from '../../../common/zod-body.pipe';
import { ENV, type Env } from '../../../config/env';
import { IdempotencyService } from '../../../infra/idempotency.service';
import { SettingsService } from '../../../infra/settings.service';
import { JobsService } from '../../jobs';
import { SearchService } from '../../search';
import { ShopsService } from '../../shops';
import { StorefrontService } from '../../storefront';
import { StudioToolsService } from '../../studio';
import { StylistService } from '../../stylist';
import { TryonService, TryonSessionService } from '../../tryon';
import { ApiScoped, CurrentApiCaller } from './api-key.guard';
import { MeterInterceptor, Metered } from './api-meter.interceptor';
import { type ApiCaller, ApiKeysService } from './api-keys.service';

type Name = keyof typeof ep;
type Req<K extends Name> = z.output<(typeof ep)[K]['request']>;
type Res<K extends Name> = Promise<ResponseOf<(typeof ep)[K]>>;

const DAY_MS = 86_400_000;
const SANDBOX_AT = '2026-01-01T00:00:00.000Z';

/**
 * The public platform API v2 (phase-3 M3.5, ADR 0033). Studio, try-on, size, search and stylist,
 * each through the same services and rules as the panel and storefront. A TEST key (`sk_test_`)
 * is the sandbox: reads are real; studio and try-on answer with a fixed sandbox object, so no job,
 * no Router call, no credit and no end-user photo exists. Every call is metered per product.
 */
@Controller('v2')
@UseInterceptors(MeterInterceptor)
export class PlatformApiController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(ApiKeysService) private readonly keys: ApiKeysService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(StudioToolsService) private readonly studio: StudioToolsService,
    @Inject(TryonService) private readonly tryon: TryonService,
    @Inject(TryonSessionService) private readonly sessions: TryonSessionService,
    @Inject(StorefrontService) private readonly storefront: StorefrontService,
    @Inject(ShopsService) private readonly shops: ShopsService,
    @Inject(SearchService) private readonly search: SearchService,
    @Inject(StylistService) private readonly stylist: StylistService,
  ) {}

  /** One end user of one key: their own try-on session (photos and results), never another's. */
  private session(c: ApiCaller, endUserRef: string): string {
    const h = createHash('sha256').update(`${c.keyId}:${endUserRef}`).digest('hex');
    return `api${h.slice(0, 40)}`;
  }

  private async slug(c: ApiCaller): Promise<string> {
    return (await this.shops.byId(c.shopId)).slug;
  }

  @Get('openapi.json')
  openapi(): Record<string, unknown> {
    return buildOpenApi(this.env.PUBLIC_API_URL);
  }

  @Get('me')
  @Metered('me')
  @ApiScoped(null)
  me(@CurrentApiCaller() c: ApiCaller): Awaited<Res<'me'>> {
    return {
      shopId: c.shopId,
      name: c.name,
      scopes: c.scopes,
      mode: c.mode,
      apiVersion: PLATFORM_API_VERSION,
    };
  }

  // ---------- studio ----------

  /** Credits are reserved, charged on delivery and released on failure (rule 5). */
  @Post('studio/jobs')
  @Metered('studioCreate')
  @ApiScoped('studio:write')
  async studioCreate(
    @CurrentApiCaller() c: ApiCaller,
    @Body(new ZodBodyPipe(ep.studioCreate.request)) body: Req<'studioCreate'>,
    @Headers('idempotency-key') key: string | undefined,
  ): Res<'studioCreate'> {
    if (!key) throw new DomainError('API_IDEMPOTENCY_REQUIRED');
    if (c.mode === 'TEST') {
      return {
        id: SANDBOX_JOB_ID,
        tool: body.tool,
        status: 'SUCCEEDED',
        errorCode: null,
        errorMessage: null,
        costCredits: 0,
        refundedCredits: 0,
        productId: 'productId' in body ? (body.productId ?? null) : null,
        productTitle: null,
        colorName: null,
        personaId: null,
        referenceUrl: null,
        output: null,
        qc: [],
        warnings: [],
        decision: 'PENDING',
        wornSize: null,
        modelSize: null,
        wooImageId: null,
        createdAt: SANDBOX_AT,
        finishedAt: SANDBOX_AT,
      };
    }
    return this.idempotency.run(`v2.studio:${c.shopId}`, key, body, () =>
      this.studio.create(c.shopId, c.userId, body, key),
    );
  }

  @Get('jobs/:jobId')
  @Metered('job')
  @ApiScoped('jobs:read')
  async job(@CurrentApiCaller() c: ApiCaller, @Param('jobId') jobId: string): Res<'job'> {
    if (c.mode === 'TEST' && jobId === SANDBOX_JOB_ID) {
      return {
        id: SANDBOX_JOB_ID,
        type: 'STUDIO_DRESS',
        status: 'SUCCEEDED',
        errorCode: null,
        errorMessage: null,
        costCredits: 0,
        attempts: 1,
        outputMediaIds: [],
        qc: [],
        createdAt: SANDBOX_AT,
        finishedAt: SANDBOX_AT,
      };
    }
    return this.jobs.view(c.shopId, jobId);
  }

  // ---------- try-on ----------

  @Post('tryon/photos')
  @Metered('tryonPhoto')
  @ApiScoped('tryon:write')
  async tryonPhoto(
    @CurrentApiCaller() c: ApiCaller,
    @Body(new ZodBodyPipe(ep.tryonPhoto.request)) body: Req<'tryonPhoto'>,
  ): Res<'tryonPhoto'> {
    if (c.mode === 'TEST') {
      // No end-user photo is ever accepted by the sandbox.
      return {
        photoId: 'sandbox_photo',
        uploadUrl: 'https://sandbox.invalid/upload',
        method: 'PUT',
        headers: {},
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
      };
    }
    // consent: true is required by the body schema (the end user agreed on the integrator's site).
    const sessionId = this.session(c, body.endUserRef);
    await this.sessions.ensureApi(sessionId);
    return this.tryon.uploadUrl(sessionId, {
      shopSlug: await this.slug(c),
      contentType: body.contentType,
      bytes: body.bytes,
    });
  }

  @Post('tryon/photos/:photoId/check')
  @HttpCode(200)
  @Metered('tryonPhotoCheck')
  @ApiScoped('tryon:write')
  async tryonPhotoCheck(
    @CurrentApiCaller() c: ApiCaller,
    @Param('photoId') photoId: string,
    @Body(new ZodBodyPipe(ep.tryonPhotoCheck.request)) body: Req<'tryonPhotoCheck'>,
  ): Res<'tryonPhotoCheck'> {
    if (c.mode === 'TEST') {
      return {
        id: photoId,
        status: 'APPROVED',
        rejectReason: null,
        previewUrl: null,
        expiresAt: new Date(Date.now() + 30 * DAY_MS).toISOString(),
      };
    }
    return this.tryon.check(this.session(c, body.endUserRef), photoId);
  }

  /** «حذف عکس من» for an end user: the photo and every result made with it leave at once. */
  @Post('tryon/photos/:photoId/delete')
  @HttpCode(200)
  @Metered('tryonPhotoDelete')
  @ApiScoped('tryon:write')
  async tryonPhotoDelete(
    @CurrentApiCaller() c: ApiCaller,
    @Param('photoId') photoId: string,
    @Body(new ZodBodyPipe(ep.tryonPhotoDelete.request)) body: Req<'tryonPhotoDelete'>,
  ): Res<'tryonPhotoDelete'> {
    if (c.mode !== 'TEST') await this.tryon.deletePhoto(this.session(c, body.endUserRef), photoId);
    return { deleted: true };
  }

  @Post('tryon/jobs')
  @Metered('tryonCreate')
  @ApiScoped('tryon:write')
  async tryonCreate(
    @CurrentApiCaller() c: ApiCaller,
    @Body(new ZodBodyPipe(ep.tryonCreate.request)) body: Req<'tryonCreate'>,
    @Headers('idempotency-key') key: string | undefined,
  ): Res<'tryonCreate'> {
    if (!key) throw new DomainError('API_IDEMPOTENCY_REQUIRED');
    if (c.mode === 'TEST') return this.sandboxTryon(body.productId, body.colorName, body.size);
    const slug = await this.slug(c);
    // The same key with another body is refused; a repeat returns the first answer (no new job).
    return this.idempotency.run(`v2.tryon:${c.shopId}`, key, body, () =>
      this.tryon.create(
        this.session(c, body.endUserRef),
        undefined,
        {
          shopSlug: slug,
          productId: body.productId,
          colorName: body.colorName,
          photoId: body.photoId,
          personaId: null,
          heightCm: body.heightCm,
          size: body.size,
          extra: [],
          startFromJobId: null,
        },
        key,
      ),
    );
  }

  @Post('tryon/jobs/:jobId')
  @HttpCode(200)
  @Metered('tryonJob')
  @ApiScoped('tryon:write')
  async tryonJob(
    @CurrentApiCaller() c: ApiCaller,
    @Param('jobId') jobId: string,
    @Body(new ZodBodyPipe(ep.tryonJob.request)) body: Req<'tryonJob'>,
  ): Res<'tryonJob'> {
    if (c.mode === 'TEST') return this.sandboxTryon('', null, null, jobId);
    return this.tryon.get(this.session(c, body.endUserRef), jobId);
  }

  private sandboxTryon(
    productId: string,
    colorName: string | null,
    size: string | null,
    id = SANDBOX_JOB_ID,
  ): ResponseOf<typeof ep.tryonJob> {
    return {
      id,
      status: 'SUCCEEDED',
      productId,
      colorName,
      etaSeconds: null,
      resultUrl: null,
      beforeUrl: null,
      labels: ['PREVIEW_ONLY'],
      size,
      pieces: [],
      errorCode: null,
      errorMessage: null,
      feedbackGiven: false,
      createdAt: SANDBOX_AT,
    };
  }

  // ---------- size, search, stylist (no AI, no credits) ----------

  /** The end user's measurements are used for this answer only: never stored or logged. */
  @Post('size/advice')
  @HttpCode(200)
  @Metered('size')
  @ApiScoped('size:read')
  async size(
    @CurrentApiCaller() c: ApiCaller,
    @Body(new ZodBodyPipe(ep.size.request)) body: Req<'size'>,
  ): Res<'size'> {
    const product = await this.storefront.product(await this.slug(c), body.productId);
    const advice = adviseSize(product, body.profile);
    return advice.ok
      ? {
          ok: true,
          size: advice.size,
          second: advice.second,
          confidence: advice.confidence,
          reasons: [...advice.reasons],
          reason: null,
        }
      : {
          ok: false,
          size: null,
          second: null,
          confidence: null,
          reasons: [],
          reason: advice.reason,
        };
  }

  @Get('search')
  @Metered('search')
  @ApiScoped('search:read')
  async find(
    @CurrentApiCaller() c: ApiCaller,
    @Query(new ZodBodyPipe(v2SearchQuery)) query: z.output<typeof v2SearchQuery>,
  ): Res<'search'> {
    const { scope, ...q } = query;
    // M3.7: the key's shop market (one currency per answer).
    const market = await this.shops.marketOf(c.shopId);
    return this.search.search({ ...q, market }, scope === 'SHOP' ? { shopIds: [c.shopId] } : {});
  }

  @Post('stylist')
  @HttpCode(200)
  @Metered('stylist')
  @ApiScoped('stylist:read')
  async plan(
    @CurrentApiCaller() c: ApiCaller,
    @Body(new ZodBodyPipe(ep.stylist.request)) body: Req<'stylist'>,
  ): Res<'stylist'> {
    // Rate-limited per key (not per end-user IP, which the integrator's server hides).
    const { scope, ...request } = body;
    // M3.7: the stylist's budget is in toman, so it serves Iranian shops' keys only for now.
    if (!marketAllows(await this.shops.marketOf(c.shopId), 'STYLIST')) {
      throw new DomainError('MARKET_FEATURE_UNAVAILABLE');
    }
    return this.stylist.plan(
      request,
      `api:${c.keyId}`,
      scope === 'SHOP' ? { shopIds: [c.shopId] } : {},
    );
  }

  // ---------- usage ----------

  @Get('usage')
  @Metered('usage')
  @ApiScoped(null)
  async usage(
    @CurrentApiCaller() c: ApiCaller,
    @Query(new ZodBodyPipe(apiUsageQuery)) q: z.output<typeof apiUsageQuery>,
  ): Res<'usage'> {
    return usageReport(this.keys, this.settings, c.shopId, q.from, q.to);
  }
}

/** Calls and rial per product and key mode; the sandbox is never billed (rule 4: BigInt rial). */
export async function usageReport(
  keys: ApiKeysService,
  settings: SettingsService,
  shopId: string,
  from: string,
  to: string,
): Promise<ResponseOf<typeof ep.usage>> {
  const span = (Date.parse(to) - Date.parse(from)) / DAY_MS;
  if (!(span >= 0 && span <= 92)) throw new DomainError('API_USAGE_RANGE');
  const prices = {
    ...DEFAULT_API_PRICES,
    ...(await settings.get('api.prices', apiPricesSchema, {})),
  };
  const rows = (await keys.usage(shopId, from, to))
    .map((r) => ({
      ...r,
      amountRial: (r.mode === 'TEST'
        ? 0n
        : usageAmountRial(r.calls, BigInt(prices[r.product]))
      ).toString(),
    }))
    .sort(
      (a, b) =>
        API_PRODUCTS.indexOf(a.product) - API_PRODUCTS.indexOf(b.product) ||
        a.mode.localeCompare(b.mode),
    );
  const total = rows.reduce((s, r) => s + BigInt(r.amountRial), 0n);
  return { from, to, rows, totalRial: total.toString(), pricesPer1000Rial: prices };
}
