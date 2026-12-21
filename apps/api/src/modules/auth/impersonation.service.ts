import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type AdminImpersonateResponse,
  IMPERSONATION_MINUTES,
  type ImpersonationInfo,
} from '@stylist/contracts';
import { z } from 'zod';
import { DomainError } from '../../common/domain-error';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { AuditService } from '../audit';
import { type AccessClaims, TokenService } from './token.service';
import { UsersService } from './users.service';

const SECONDS = IMPERSONATION_MINUTES * 60;
const sessionKey = (sid: string) => `imp:${sid}`;

const sessionSchema = z.object({
  adminId: z.string(),
  userId: z.string(),
  shopId: z.string().nullable(),
  expiresAt: z.string(),
});
type ImpersonationSession = z.infer<typeof sessionSchema>;

/**
 * Personal data of the user that stays hidden even from a SUPER_ADMIN signed in as them
 * (CLAUDE.md rule 7: buyer photos; body sizes, closet, family and style memory alike).
 */
export const IMPERSONATION_PRIVATE_PREFIXES = [
  '/v1/me/tryon-history',
  '/v1/me/closet',
  '/v1/me/family',
  '/v1/me/size-profile',
  '/v1/me/style-memory',
] as const;

/** The only change an impersonation token may make: ending its own session. */
export const IMPERSONATION_END_PATH = '/v1/auth/impersonation/end';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** IP and User-Agent of the admin request, cut to a sane length for the audit entry. */
export interface ImpersonationClient {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

/**
 * ADR 0081: a SUPER_ADMIN signs in as a user (or a shop's owner) to see what they see.
 * Read-only, IMPERSONATION_MINUTES and never extended (no refresh session), revoked at once by
 * ending it or by the admin losing SUPER_ADMIN, and audited under the real admin.
 */
@Injectable()
export class ImpersonationService {
  constructor(
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async start(
    input: {
      adminId: string;
      userId: string;
      shopId: string | null;
      reason: string;
      client: ImpersonationClient;
    },
    now = new Date(),
  ): Promise<AdminImpersonateResponse> {
    if (input.adminId === input.userId) throw new DomainError('IMPERSONATION_TARGET_FORBIDDEN');
    const role = await this.users.platformRole(input.userId);
    if (role === null) throw new DomainError('NOT_FOUND');
    // Staff accounts are never entered: no way to borrow another admin's reach.
    if (role !== 'USER') throw new DomainError('IMPERSONATION_TARGET_FORBIDDEN');
    const sid = randomUUID();
    const expiresAt = new Date(now.getTime() + SECONDS * 1000).toISOString();
    const session: ImpersonationSession = {
      adminId: input.adminId,
      userId: input.userId,
      shopId: input.shopId,
      expiresAt,
    };
    await this.redis.set(sessionKey(sid), JSON.stringify(session), 'EX', SECONDS);
    const accessToken = await this.tokens.sign(
      { sub: input.userId, role: 'USER', imp: input.adminId, sid },
      now,
      SECONDS,
    );
    await this.audit.record({
      actorUserId: input.adminId,
      shopId: input.shopId,
      action: 'IMPERSONATION_STARTED',
      targetType: 'User',
      targetId: input.userId,
      meta: {
        sid,
        reason: input.reason,
        minutes: IMPERSONATION_MINUTES,
        ip: input.client.ip?.slice(0, 64) ?? null,
        userAgent: input.client.userAgent?.slice(0, 256) ?? null,
      },
    });
    return { accessToken, expiresAt, userId: input.userId, shopId: input.shopId };
  }

  /**
   * Called by AuthGuard for every request of an impersonation token: the session must still be
   * live in Redis, the admin still SUPER_ADMIN, and the request a read outside the user's private
   * data (or the end call itself).
   */
  async enforce(
    claims: AccessClaims,
    method: string,
    path: string,
  ): Promise<ImpersonationSession> {
    const session = await this.session(claims);
    if (!session) throw new DomainError('IMPERSONATION_EXPIRED');
    if (method === 'POST' && path === IMPERSONATION_END_PATH) return session;
    if ((await this.users.platformRole(session.adminId)) !== 'SUPER_ADMIN') {
      await this.redis.del(sessionKey(claims.sid ?? ''));
      throw new DomainError('IMPERSONATION_EXPIRED');
    }
    if (!READ_METHODS.has(method)) throw new DomainError('IMPERSONATION_READ_ONLY');
    if (IMPERSONATION_PRIVATE_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) {
      throw new DomainError('IMPERSONATION_PRIVATE');
    }
    return session;
  }

  /** The banner data of /v1/me, or undefined for an ordinary token. */
  async info(claims: AccessClaims): Promise<ImpersonationInfo | undefined> {
    if (!claims.imp) return undefined;
    const session = await this.session(claims);
    if (!session) throw new DomainError('IMPERSONATION_EXPIRED');
    const admin = await this.users.getById(session.adminId).catch(() => null);
    return {
      adminId: session.adminId,
      adminName: admin?.name ?? null,
      shopId: session.shopId,
      expiresAt: session.expiresAt,
    };
  }

  /** Ends the session of an impersonation token (idempotent; audited once). */
  async end(claims: AccessClaims, client: ImpersonationClient): Promise<void> {
    if (!claims.imp || !claims.sid) return;
    const session = await this.session(claims);
    const removed = await this.redis.del(sessionKey(claims.sid));
    if (!session || removed === 0) return;
    await this.audit.record({
      actorUserId: session.adminId,
      shopId: session.shopId,
      action: 'IMPERSONATION_ENDED',
      targetType: 'User',
      targetId: session.userId,
      meta: {
        sid: claims.sid,
        ip: client.ip?.slice(0, 64) ?? null,
        userAgent: client.userAgent?.slice(0, 256) ?? null,
      },
    });
  }

  /** The live session behind the token, only if it names the same admin and user. */
  private async session(claims: AccessClaims): Promise<ImpersonationSession | null> {
    if (!claims.imp || !claims.sid) return null;
    const raw = await this.redis.get(sessionKey(claims.sid));
    if (!raw) return null;
    const parsed = sessionSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const s = parsed.data;
    return s.adminId === claims.imp && s.userId === claims.sub ? s : null;
  }
}
