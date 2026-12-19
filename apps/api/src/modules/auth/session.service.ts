import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';

export interface IssuedRefresh {
  token: string;
  userId: string;
  expiresAt: Date;
}

export const BETA_DEVICE_SECONDS = 30 * 24 * 60 * 60;
export function fittingDigest(token: string): string {
  return 'fitting:' + hashToken(token);
}

export function betaDeviceKey(userId: string): string {
  return 'beta-device:' + createHash('sha256').update(userId).digest('hex');
}

const DAY_MS = 86_400_000;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Refresh-token sessions (Q38). Each refresh rotates the token; the family id survives rotation, so
 * presenting an already-rotated (revoked) token revokes the whole family (theft detection).
 */
@Injectable()
export class SessionService {
  private readonly logger = new Logger('Sessions');

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  async issue(
    userId: string,
    familyId: string = randomUUID(),
    now = new Date(),
  ): Promise<IssuedRefresh> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * DAY_MS);
    await this.prisma.client.authSession.create({
      data: { userId, familyId, tokenHash: hashToken(token), expiresAt },
    });
    return { token, userId, expiresAt };
  }

  async rotate(token: string, now = new Date()): Promise<IssuedRefresh> {
    const db = this.prisma.client;
    const session = await db.authSession.findUnique({ where: { tokenHash: hashToken(token) } });
    if (!session) throw new DomainError('AUTH_SESSION_INVALID');
    if (session.revokedAt !== null) {
      // A token rotated a moment ago and presented again is a benign race (two tabs, a retried
      // request), not theft: give that client its own token in the same family. Logged-out tokens
      // (no replacedBy) and reuse after the grace window revoke the whole family.
      if (session.replacedBy !== null && this.withinGrace(session.revokedAt, now)) {
        return this.issue(session.userId, session.familyId, now);
      }
      await this.revokeFamily(session.familyId, now);
      this.logger.warn({ familyId: session.familyId }, 'refresh token reuse: family revoked');
      throw new DomainError('AUTH_SESSION_INVALID');
    }
    if (session.expiresAt <= now) throw new DomainError('AUTH_SESSION_INVALID');

    const next = randomBytes(32).toString('base64url');
    const expiresAt = new Date(now.getTime() + this.env.REFRESH_TOKEN_TTL_DAYS * DAY_MS);
    const rotated = await db.$transaction(async (tx) => {
      // Conditional update: two concurrent refreshes with the same token cannot both win.
      const { count } = await tx.authSession.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (count !== 1) return null;
      const created = await tx.authSession.create({
        data: {
          userId: session.userId,
          familyId: session.familyId,
          tokenHash: hashToken(next),
          expiresAt,
        },
      });
      await tx.authSession.update({ where: { id: session.id }, data: { replacedBy: created.id } });
      return created;
    });
    // Lost a race with a concurrent refresh of the same token: same benign case as above.
    if (!rotated) return this.issue(session.userId, session.familyId, now);
    return { token: next, userId: session.userId, expiresAt };
  }

  /** Logout: revokes the token's whole family. Unknown tokens are ignored. */
  async revoke(token: string, now = new Date()): Promise<string | undefined> {
    const session = await this.prisma.client.authSession.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { familyId: true, userId: true },
    });
    if (session) await this.revokeFamily(session.familyId, now);
    return session?.userId;
  }

  /** ADR 0054: a new password ends every session of the user (a stolen one included). */
  async revokeAll(userId: string, now = new Date()): Promise<void> {
    await this.prisma.client.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  private withinGrace(revokedAt: Date, now: Date): boolean {
    return now.getTime() - revokedAt.getTime() <= this.env.REFRESH_REUSE_GRACE_SECONDS * 1000;
  }

  private async revokeFamily(familyId: string, now: Date): Promise<void> {
    await this.prisma.client.authSession.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now },
    });
  }
}
