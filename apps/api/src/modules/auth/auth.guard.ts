import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  createParamDecorator,
} from '@nestjs/common';
import type { Request } from 'express';
import { DomainError } from '../../common/domain-error';
import { type AccessClaims, TokenService } from './token.service';

type AuthedRequest = Request & { auth?: AccessClaims };

/** Requires `Authorization: Bearer <accessToken>`. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(TokenService) private readonly tokens: TokenService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization;
    const match = header ? /^Bearer (\S+)$/.exec(header) : null;
    if (!match?.[1]) throw new DomainError('AUTH_REQUIRED');
    req.auth = await this.tokens.verify(match[1]);
    return true;
  }
}

/** The verified access-token claims of the current request (use with AuthGuard). */
export const CurrentAuth = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AccessClaims => {
    const auth = ctx.switchToHttp().getRequest<AuthedRequest>().auth;
    if (!auth) throw new DomainError('AUTH_REQUIRED');
    return auth;
  },
);
