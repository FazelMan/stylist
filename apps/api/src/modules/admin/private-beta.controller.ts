import { createHash, randomUUID } from 'node:crypto';
import { link, readFile, rm, writeFile } from 'node:fs/promises';
import {
  Body,
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  Param,
  Post,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import {
  betaOptions,
  betaFeedback,
  betaEndpoints,
  type BetaState,
  type BetaOptions,
} from '@stylist/contracts';
import type { Request } from 'express';
import { z } from 'zod';
import { ENV, type Env } from '../../config/env';
import { DomainError } from '../../common/domain-error';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import type { AccessClaims } from '../auth';
import { PrivateGallery } from './private-gallery';
import { BetaDeviceAllowed, AdminChange, SuperAdminOnly } from './admin.guards';

const dir = '/run/stylist-beta';
const idSchema = z.uuid();
const ticket = z.object({
  id: idSchema,
  owner: z.string(),
  created: z.number(),
  options: betaOptions,
});
type Upload = Partial<Record<'person' | 'garment' | 'upper', { buffer: Buffer }[]>>;
const missing = () => new DomainError('NOT_FOUND');

@Injectable()
export class PrivateOwnerGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request & { auth?: AccessClaims }>();
    const id = req.auth?.sub;
    if (!id || createHash('sha256').update(id).digest('hex') !== this.env.PRIVATE_BETA_OWNER_SHA256)
      throw missing();
    return true;
  }
}

async function parseFile(name: string): Promise<unknown> {
  return JSON.parse(await readFile(dir + '/' + name, 'utf8')) as unknown;
}
async function createOnce(name: string, value: unknown) {
  const tmp = dir + '/' + randomUUID() + '.tmp';
  try {
    await writeFile(tmp, JSON.stringify(value), { mode: 0o600, flag: 'wx' });
    await link(tmp, dir + '/' + name);
  } catch {
    throw new DomainError('RATE_LIMITED');
  } finally {
    await rm(tmp, { force: true });
  }
}

@Controller('v1/admin/private-beta')
export class PrivateBetaController {
  constructor(@Inject(ENV) private readonly env: Env) {}
  private album() {
    const owner = this.env.PRIVATE_BETA_OWNER_SHA256;
    if (!owner) throw missing();
    return new PrivateGallery(owner);
  }
  @Get('gallery')
  @BetaDeviceAllowed()
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(PrivateOwnerGuard)
  @SuperAdminOnly()
  gallery() {
    return this.album().list();
  }

  @Post('open-style')
  @BetaDeviceAllowed()
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(PrivateOwnerGuard)
  @SuperAdminOnly()
  async openStyle(@Body(new ZodBodyPipe(betaEndpoints.openStyle.request)) data: { id: string }) {
    return this.album()
      .read(data.id)
      .catch(() => {
        throw missing();
      });
  }

  @Post('keep')
  @BetaDeviceAllowed()
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(PrivateOwnerGuard)
  @AdminChange()
  async keep(
    @Body(new ZodBodyPipe(betaEndpoints.keep.request)) data: { id: string; index: number },
  ) {
    const state = await this.state();
    const row = state.results?.[data.index];
    if (state.id !== data.id || row?.status !== 'pass' || !row.image) throw missing();
    const album = this.album();
    const items = await album.list();
    const digest = createHash('sha256').update(row.image).digest('hex');
    const key = [
      digest.slice(0, 8),
      digest.slice(8, 12),
      '4' + digest.slice(13, 16),
      'a' + digest.slice(17, 20),
      digest.slice(20, 32),
    ].join('-');
    if (items.some((x) => x.id === key)) return items;
    if (items.filter((x) => x.id !== 'portrait').length >= 24)
      throw new DomainError('RATE_LIMITED');
    await album.save(key, row.model, row.image);
    return album.list();
  }

  @Post('forget')
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(PrivateOwnerGuard)
  @AdminChange()
  async forget(@Body(new ZodBodyPipe(betaEndpoints.forget.request)) data: { id: string }) {
    const album = this.album();
    await album.remove(data.id);
    return album.list();
  }

  @Get('access')
  @BetaDeviceAllowed()
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(PrivateOwnerGuard)
  @SuperAdminOnly()
  access() {
    return { ok: true };
  }

  @Get()
  @BetaDeviceAllowed()
  @Header('Cache-Control', 'private, no-store')
  @UseGuards(PrivateOwnerGuard)
  @SuperAdminOnly()
  async state(): Promise<BetaState> {
    const raw = await parseFile('state.json').catch(() => null);
    const valid = z
      .object({ owner: z.literal(this.env.PRIVATE_BETA_OWNER_SHA256), updated: z.number() })
      .safeParse(raw);
    if (!valid.success || Date.now() - valid.data.updated > 60_000) throw missing();
    const state = betaEndpoints.state.response.parse(raw);
    if (state.expires && Date.now() >= state.expires)
      return { status: 'idle', day: state.day, remaining: state.remaining, cap: state.cap };
    return state;
  }

  @Post('prepare')
  @BetaDeviceAllowed()
  @UseGuards(PrivateOwnerGuard)
  @AdminChange()
  async prepare(@Body(new ZodBodyPipe(betaOptions)) options: BetaOptions) {
    const state = await this.state();
    if (state.status === 'running') throw new DomainError('RATE_LIMITED');
    const id = randomUUID();
    await createOnce('ticket-' + id, {
      id,
      owner: this.env.PRIVATE_BETA_OWNER_SHA256,
      options,
      created: Date.now(),
    });
    return { id };
  }

  @Post('upload/:id')
  @BetaDeviceAllowed()
  @UseGuards(PrivateOwnerGuard)
  @AdminChange()
  @UseInterceptors(
    FileFieldsInterceptor(
      ['person', 'garment', 'upper'].map((name) => ({ name, maxCount: 1 })),
      { limits: { files: 3, fields: 0, fileSize: 2_000_000 } },
    ),
  )
  async upload(@Param('id') rawId: string, @UploadedFiles() files: Upload) {
    const id = idSchema.safeParse(rawId);
    if (!id.success) throw missing();
    const name = 'ticket-' + id.data;
    const job = ticket.safeParse(await parseFile(name).catch(() => null));
    if (
      !job.success ||
      job.data.id !== id.data ||
      job.data.owner !== this.env.PRIVATE_BETA_OWNER_SHA256 ||
      Date.now() - job.data.created > 120000
    )
      throw missing();
    const { mode } = job.data.options;
    const garment = files.garment?.[0]?.buffer;
    const person = files.person?.[0]?.buffer;
    const upper = files.upper?.[0]?.buffer;
    if (
      !garment ||
      Boolean(person) !== ['tryon', 'layers'].includes(mode) ||
      Boolean(upper) !== (mode === 'layers')
    )
      throw new DomainError('VALIDATION_FAILED');
    const state = await this.state();
    if (state.status === 'running') throw new DomainError('RATE_LIMITED');
    await rm(dir + '/' + name).catch(() => {
      throw missing();
    });
    await createOnce('pending.json', {
      ...job.data,
      garment: garment.toString('base64'),
      person: person?.toString('base64'),
      upper: upper?.toString('base64'),
    });
    return { id: id.data };
  }

  @Post('feedback')
  @BetaDeviceAllowed()
  @UseGuards(PrivateOwnerGuard)
  @AdminChange()
  async feedback(@Body(new ZodBodyPipe(betaFeedback)) data: z.infer<typeof betaFeedback>) {
    const state = await this.state();
    if (state.id !== data.id || !state.results?.[data.index]?.image) throw missing();
    await createOnce('feedback-' + randomUUID(), data);
    return { ok: true };
  }

  @Post('clear')
  @UseGuards(PrivateOwnerGuard)
  @AdminChange()
  async clear(@Body(new ZodBodyPipe(betaEndpoints.clear.request)) body: { id: string }) {
    if ((await this.state()).id !== body.id) throw missing();
    await createOnce('clear-' + randomUUID(), body);
    return { ok: true };
  }
}
