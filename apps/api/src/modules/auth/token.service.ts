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
});
export type AccessClaims = z.infer<typeof claimsSchema>;

/** Short-lived access tokens (JWT HS256, ACCESS_TOKEN_TTL_SECONDS). */
@Injectable()
export class TokenService {
  private readonly key: Uint8Array;

  constructor(@Inject(ENV) private readonly env: Env) {
    this.key = new TextEncoder().encode(env.JWT_SECRET);
  }

  async sign(claims: AccessClaims, now = new Date()): Promise<string> {
    const iat = Math.floor(now.getTime() / 1000);
    return new SignJWT({ role: claims.role })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(claims.sub)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(iat)
      .setExpirationTime(iat + this.env.ACCESS_TOKEN_TTL_SECONDS)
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
      return claimsSchema.parse(payload);
    } catch {
      throw new DomainError('AUTH_REQUIRED');
    }
  }
}
