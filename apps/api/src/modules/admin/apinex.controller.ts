import { chmod, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import {
  Body,
  Controller,
  Get,
  Header,
  Post,
  Req,
  type OnModuleInit,
  type OnModuleDestroy,
} from '@nestjs/common';
import { apinexChange, type ApinexChange } from '@stylist/contracts';
import type { Request } from 'express';
import { ZodBodyPipe } from '../../common/zod-body.pipe';
import { AuditService } from '../audit';
import { CurrentAuth, type AccessClaims } from '../auth';
import { auditRequest } from '../credits';
import { requestMeta } from './admin-http';
import { SuperAdminOnly, AdminChange } from './admin.guards';
import { ApinexRegistry } from './apinex-registry';

@Controller('v1/admin/apinex')
export class ApinexController implements OnModuleInit, OnModuleDestroy {
  private readonly registry = new ApinexRegistry();
  private server?: Server;
  constructor(private readonly audit: AuditService) {}
  @Get()
  @SuperAdminOnly()
  @Header('Cache-Control', 'private, no-store')
  dashboard() {
    return this.registry.dashboard();
  }
  @Post()
  @AdminChange()
  @Header('Cache-Control', 'no-store')
  async change(
    @CurrentAuth() auth: AccessClaims,
    @Body(new ZodBodyPipe(apinexChange)) body: ApinexChange,
    @Req() req: Request,
  ) {
    const result = await this.registry.change(body);
    await this.audit.record({
      actorUserId: auth.sub,
      shopId: null,
      action: 'SETTINGS_CHANGED',
      targetType: 'Setting',
      targetId: 'apinex',
      meta: { operation: body.action, result, request: auditRequest(requestMeta(req)) },
    });
    return { result };
  }
  // No TCP listener. Only workers with the dedicated volume can request a credential.
  async onModuleInit() {
    const path = process.env.APINEX_SOCKET;
    if (!path || !process.argv[1]?.endsWith('/main.js')) return;
    if (path !== '/run/stylist-apinex/select.sock') throw Error('Invalid pool socket');
    await rm(path, { force: true });
    const server = createServer((req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const match = /^\/select\?cents=(\d{1,5})$/.exec(req.url ?? '');
      if (req.method !== 'GET' || !match) {
        res.writeHead(400).end();
        return;
      }
      void this.registry.select(Number(match[1])).then(
        (key) => {
          if (key) res.writeHead(200).end(key);
          else res.writeHead(402).end();
        },
        () => res.writeHead(503).end(),
      );
    });
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(path, () => {
        resolve();
      });
    });
    await chmod(path, 0o660);
  }
  onModuleDestroy() {
    this.server?.close();
  }
}
