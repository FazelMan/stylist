import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  createParamDecorator,
} from '@nestjs/common';
import { WOO_HEADERS } from '@stylist/contracts';
import type { Request } from 'express';
import { DomainError } from '../../../common/domain-error';
import { REDIS, type RedisLike } from '../../../infra/redis.service';
import { type WooConn, WooConnectionService } from './woo-connection.service';
import { MAX_SKEW_SECONDS, verify } from './woo-signature';

type WooRequest = Request & { rawBody?: Buffer; wooConnection?: WooConn };

const WEBHOOK_PATH = '/v1/integrations/woocommerce/webhook';

function header(req: Request, name: string): string {
  const v = req.headers[name];
  return typeof v === 'string' ? v : '';
}

/**
 * Plugin → platform requests (the webhook included) are signed with the connection's shared
 * secret over timestamp, method, path, delivery id and body hash (Q193). A delivery id is used
 * once: the webhook keeps it in webhook_events (a FAILED one may be retried), every other call
 * in Redis for the signature window.
 */
@Injectable()
export class WooSignatureGuard implements CanActivate {
  constructor(
    @Inject(WooConnectionService) private readonly connections: WooConnectionService,
    @Inject(REDIS) private readonly redis: RedisLike,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<WooRequest>();
    const connectionId = header(req, WOO_HEADERS.connection);
    const delivery = header(req, WOO_HEADERS.delivery);
    if (!/^[A-Za-z0-9._:-]{1,64}$/.test(delivery)) throw new DomainError('WOO_SIGNATURE_INVALID');
    const conn = await this.connections.forSignature(connectionId);
    if (!conn) throw new DomainError('WOO_SIGNATURE_INVALID');
    const ok = verify(
      conn.secret,
      {
        timestamp: header(req, WOO_HEADERS.timestamp),
        method: req.method,
        path: req.originalUrl,
        delivery,
        body: req.rawBody ?? Buffer.alloc(0),
      },
      header(req, WOO_HEADERS.signature),
    );
    if (!ok) throw new DomainError('WOO_SIGNATURE_INVALID');
    if (req.path !== WEBHOOK_PATH) {
      const first = await this.redis.set(
        `woo:nonce:${conn.id}:${delivery}`,
        '1',
        'EX',
        2 * MAX_SKEW_SECONDS,
        'NX',
      );
      if (first === null) throw new DomainError('WOO_SIGNATURE_INVALID');
    }
    req.wooConnection = {
      id: conn.id,
      shopId: conn.shopId,
      siteUrl: conn.siteUrl,
      status: conn.status,
      currency: conn.currency,
      healthFailures: conn.healthFailures,
    };
    return true;
  }
}

export const CurrentWoo = createParamDecorator((_: unknown, ctx: ExecutionContext): WooConn => {
  const conn = ctx.switchToHttp().getRequest<WooRequest>().wooConnection;
  if (!conn) throw new Error('CurrentWoo used without WooSignatureGuard');
  return conn;
});

export const wooDelivery = (req: Request) => header(req, WOO_HEADERS.delivery);
