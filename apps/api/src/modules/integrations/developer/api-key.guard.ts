import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  SetMetadata,
  UseGuards,
  applyDecorators,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { ApiScope } from '@stylist/contracts';
import type { Request } from 'express';
import { DomainError } from '../../../common/domain-error';
import { IntegrationsFlagGuard } from '../../../common/integrations-flag.guard';
import { type ApiCaller, ApiKeysService } from './api-keys.service';

export const API_SCOPE_KEY = 'stylist:apiScope';

type ApiRequest = Request & { apiCaller?: ApiCaller };

/**
 * Every /v1/api route (M2.7): the shop comes from the key, never from the URL, so a key of one
 * shop has no path to another shop's data. `scope` is the one the route needs.
 */
export const ApiScoped = (scope: ApiScope | null) =>
  applyDecorators(
    SetMetadata(API_SCOPE_KEY, scope ?? 'none'),
    UseGuards(IntegrationsFlagGuard, ApiKeyGuard),
  );

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ApiKeysService) private readonly keys: ApiKeysService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const scope = this.reflector.get<ApiScope | 'none' | undefined>(
      API_SCOPE_KEY,
      context.getHandler(),
    );
    if (!scope) throw new Error('ApiKeyGuard used without @ApiScoped');
    const req = context.switchToHttp().getRequest<ApiRequest>();
    const header = req.headers.authorization ?? '';
    const m = /^Bearer\s+(\S+)$/i.exec(header);
    if (!m?.[1]) throw new DomainError('API_KEY_INVALID');
    const caller = await this.keys.authenticate(m[1]);
    // M3.5 (ADR 0033): the sandbox lives in /v2 only; v1 writes real data and makes real jobs.
    if (caller.mode === 'TEST' && !req.path.startsWith('/v2/')) {
      throw new DomainError('API_SANDBOX_V2_ONLY');
    }
    if (scope !== 'none' && !caller.scopes.includes(scope)) {
      throw new DomainError('API_SCOPE_MISSING');
    }
    req.apiCaller = caller;
    return true;
  }
}

export const CurrentApiCaller = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): ApiCaller => {
    const caller = ctx.switchToHttp().getRequest<ApiRequest>().apiCaller;
    if (!caller) throw new DomainError('API_KEY_INVALID');
    return caller;
  },
);
