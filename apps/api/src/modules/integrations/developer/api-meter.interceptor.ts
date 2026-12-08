import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
  type NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { V2_PRODUCT_OF, type platformApiEndpoints } from '@stylist/contracts';
import type { Request } from 'express';
import { type Observable, mergeMap } from 'rxjs';
import { type ApiCaller, ApiKeysService } from './api-keys.service';

const METERED = 'stylist:v2-metered';

/** The /v2 endpoint a handler answers; its product is counted after a successful answer. */
export const Metered = (name: keyof typeof platformApiEndpoints) => SetMetadata(METERED, name);

/**
 * M3.5 usage metering: a call is counted only when it was answered successfully, so a refused,
 * invalid or failed request is never billed. The sandbox is counted too (and priced at zero).
 * A failure to count never turns a done call (a reserved job) into an error: it is logged.
 * A repeated Idempotency-Key answer is counted again; studio and try-on are paid in credits, so
 * their API price is zero and the repeat costs nothing.
 */
@Injectable()
export class MeterInterceptor implements NestInterceptor {
  private readonly logger = new Logger('ApiMeter');
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ApiKeysService) private readonly keys: ApiKeysService,
  ) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const name = this.reflector.get<keyof typeof platformApiEndpoints | undefined>(
      METERED,
      ctx.getHandler(),
    );
    const caller = ctx.switchToHttp().getRequest<Request & { apiCaller?: ApiCaller }>().apiCaller;
    return next.handle().pipe(
      mergeMap(async (value: unknown) => {
        if (name && caller) {
          await this.keys.meter(caller, V2_PRODUCT_OF[name]).catch((err: unknown) => {
            // Ids only: no end-user data reaches the log.
            this.logger.error({
              msg: 'api usage not counted',
              shopId: caller.shopId,
              keyId: caller.keyId,
              endpoint: name,
              error: err instanceof Error ? err.name : 'unknown',
            });
          });
        }
        return value;
      }),
    );
  }
}
