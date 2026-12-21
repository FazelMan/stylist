import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import {
  egressAddSchema,
  egressDnsAddSchema,
  egressModeSchema,
  egressUpdateSchema,
  type EgressMode,
  type EgressUpdate,
} from '@stylist/contracts';
import type { Request } from 'express';
import { z } from 'zod';
import { DomainError } from '../../../common/domain-error';
import { ZodBodyPipe } from '../../../common/zod-body.pipe';
import { AuditService } from '../../audit';
import { CurrentAuth, type AccessClaims } from '../../auth';
import { auditRequest } from '../../credits';
import { requestMeta } from '../admin-http';
import { AdminChange, SuperAdminOnly } from '../admin.guards';
import { EgressService } from './egress.service';

const id = z.string().min(1).max(64);
const dnsActive = z.object({ active: z.boolean() }).strict();

/**
 * ADR 0075: the connectivity page of the central console. SUPER_ADMIN only; changes need the
 * step-up. Links come in and go to Vault; only type and host:port come back, never the link,
 * and the audit log gets neither.
 */
@Controller('v1/admin/egress')
export class EgressController {
  constructor(
    @Inject(EgressService) private readonly egress: EgressService,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  @Get()
  @SuperAdminOnly()
  @Header('Cache-Control', 'private, no-store')
  overview() {
    return this.egress.overview();
  }

  @Post('proxies')
  @AdminChange()
  @Header('Cache-Control', 'no-store')
  async add(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(egressAddSchema)) body: z.output<typeof egressAddSchema>,
    @Req() req: Request,
  ) {
    const proxy = await this.egress.add(body, auth.sub);
    await this.record(auth, req, proxy.id, 'add', {
      name: proxy.name,
      type: proxy.type,
      autoEnabled: proxy.autoEnabled,
    });
    return proxy;
  }

  @Patch('proxies/:id')
  @AdminChange()
  @Header('Cache-Control', 'no-store')
  async update(
    @CurrentAuth() auth: AccessClaims,
    @Param('id') raw: string,
    @Body(new ZodBodyPipe(egressUpdateSchema)) body: EgressUpdate,
    @Req() req: Request,
  ) {
    const proxy = await this.egress.update(this.id(raw), body, auth.sub);
    await this.record(auth, req, proxy.id, 'update', {
      name: body.name,
      autoEnabled: body.autoEnabled,
      linkChanged: body.link !== undefined,
    });
    return proxy;
  }

  @Delete('proxies/:id')
  @AdminChange()
  async remove(@CurrentAuth() auth: AccessClaims, @Param('id') raw: string, @Req() req: Request) {
    const proxyId = this.id(raw);
    await this.egress.remove(proxyId, auth.sub);
    await this.record(auth, req, proxyId, 'remove', {});
    return { ok: true as const };
  }

  @Put('mode')
  @AdminChange()
  async mode(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(egressModeSchema)) body: EgressMode,
    @Req() req: Request,
  ) {
    await this.egress.setMode(body);
    await this.record(auth, req, 'mode', 'mode', { mode: body.mode, proxyId: body.proxyId });
    return { ok: true as const };
  }

  @Post('check')
  @AdminChange()
  async check(@CurrentAuth() auth: AccessClaims, @Req() req: Request) {
    await this.egress.requestCheck();
    await this.record(auth, req, 'check', 'check', {});
    return { ok: true as const };
  }

  @Post('dns')
  @AdminChange()
  async addDns(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(egressDnsAddSchema)) body: z.infer<typeof egressDnsAddSchema>,
    @Req() req: Request,
  ) {
    const set = await this.egress.addDns(body, auth.sub);
    await this.record(auth, req, set.id, 'dns-add', { name: set.name, servers: set.servers });
    return set;
  }

  @Put('dns/:id/active')
  @AdminChange()
  async activateDns(
    @CurrentAuth() auth: AccessClaims,
    @Param('id') raw: string,
    @Body(new ZodBodyPipe(dnsActive)) body: { active: boolean },
    @Req() req: Request,
  ) {
    const setId = this.id(raw);
    await this.egress.activateDns(setId, body.active);
    await this.record(auth, req, setId, 'dns-active', { active: body.active });
    return { ok: true as const };
  }

  @Delete('dns/:id')
  @AdminChange()
  async removeDns(
    @CurrentAuth() auth: AccessClaims,
    @Param('id') raw: string,
    @Req() req: Request,
  ) {
    const setId = this.id(raw);
    await this.egress.removeDns(setId);
    await this.record(auth, req, setId, 'dns-remove', {});
    return { ok: true as const };
  }

  private id(raw: string): string {
    const parsed = id.safeParse(raw);
    if (!parsed.success) throw new DomainError('EGRESS_PROXY_NOT_FOUND');
    return parsed.data;
  }

  private record(
    auth: AccessClaims,
    req: Request,
    targetId: string,
    operation: string,
    meta: Record<string, unknown>,
  ) {
    return this.audit.record({
      actorUserId: auth.sub,
      shopId: null,
      action: 'EGRESS_CHANGED',
      targetType: 'EgressProxy',
      targetId,
      meta: JSON.parse(
        JSON.stringify({ operation, ...meta, request: auditRequest(requestMeta(req)) }),
      ) as object,
    });
  }
}
