import { Inject, Injectable } from '@nestjs/common';
import { SignJWT, jwtVerify } from 'jose';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';

const ISSUER = 'stylist-api';
const AUDIENCE = 'stylist';

const claimsSchema = z.object({
  sub: z.string().min(1),
  role: z.enum(['USER', 'SUPPORT', 'SUPER_ADMIN']),
  /** ADR 0081: the SUPER_ADMIN signed in as `sub` (read-only session). */
  imp: z.string().min(1).optional(),
  /** ADR 0081: the impersonation session id (Redis), so ending it revokes the token at once. */
  sid: z.string().min(1).optional(),
});
export type AccessClaims = z.infer<typeof claimsSchema>;

/** Short-lived access tokens (JWT HS256, ACCESS_TOKEN_TTL_SECONDS). */
@Injectable()
export class TokenService {
  private readonly key: Uint8Array;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.key = new TextEncoder().encode(env.JWT_SECRET);
  }

  /** `ttlSeconds` defaults to ACCESS_TOKEN_TTL_SECONDS (impersonation passes its own). */
  async sign(claims: AccessClaims, now = new Date(), ttlSeconds?: number): Promise<string> {
    const iat = Math.floor(now.getTime() / 1000);
    const extra = claims.imp && claims.sid ? { imp: claims.imp, sid: claims.sid } : {};
    return new SignJWT({ role: claims.role, ...extra })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.sub)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(iat)
      .setExpirationTime(iat + (ttlSeconds ?? this.env.ACCESS_TOKEN_TTL_SECONDS))
      .sign(this.key);
  }

  async verify(token: string, now = new Date()): Promise<AccessClaims> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
        currentDate: now,
      });
      const claims = claimsSchema.parse(payload);
      // Both or neither: a half impersonation claim is never trusted.
      if (!claims.imp !== !claims.sid) throw new Error('partial impersonation claims');
      return claims;
    } catch {
      throw new DomainError('AUTH_REQUIRED');
    }
  }
}
