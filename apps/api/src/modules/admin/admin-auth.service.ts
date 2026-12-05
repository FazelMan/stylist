import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { AuditService } from '../audit';
import { UsersService } from '../auth';
import { base32, decryptSecret, encryptSecret, newTotpSecret, verifyTotp } from './totp';

export type PlatformRoleName = 'USER' | 'SUPPORT' | 'SUPER_ADMIN';

/**
 * Admin identity for the credits console (docs/07 §6, Q113): platform role read from the
 * database on every request, TOTP enrollment (secret encrypted with TOTP_ENC_KEY) and a step-up
 * that stays valid ADMIN_STEP_UP_TTL_SECONDS (Redis, so every API instance sees it).
 */
@Injectable()
export class AdminAuthService {
  constructor(
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  role(userId: string): Promise<PlatformRoleName | null> {
    return this.users.platformRole(userId);
  }

  /** CLI and tests only: there is no HTTP route that changes a platform role. */
  async setRole(userId: string, role: PlatformRoleName, actor: string | null): Promise<void> {
    await this.users.setPlatformRole(userId, role);
    await this.audit.record({
      actorUserId: actor,
      shopId: null,
      action: 'ADMIN_ROLE_CHANGED',
      targetType: 'User',
      targetId: userId,
      meta: { role },
    });
    // A demoted admin loses a running step-up at once.
    if (role !== 'SUPER_ADMIN') await this.redis.del(this.stepUpKey(userId));
  }

  /** New TOTP secret (replaces any previous one). The raw secret is returned once. */
  async enroll(userId: string, label: string): Promise<{ secret: Buffer; uri: string }> {
    const encKey = this.encKey();
    const secret = newTotpSecret();
    await this.users.setTotpSecretEnc(userId, encryptSecret(secret, encKey));
    await this.audit.record({
      actorUserId: null,
      shopId: null,
      action: 'ADMIN_TOTP_ENROLLED',
      targetType: 'User',
      targetId: userId,
    });
    const issuer = 'Stylist';
    const uri =
      `otpauth://totp/${encodeURIComponent(`${issuer}:${label}`)}` +
      `?secret=${base32(secret)}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
    return { secret, uri };
  }

  /** Checks a TOTP code and opens a step-up window. A code works once. */
  async stepUp(userId: string, code: string): Promise<{ validUntil: string }> {
    const stored = await this.users.totpSecretEnc(userId);
    if (!stored) throw new DomainError('TOTP_NOT_ENROLLED');
    const step = verifyTotp(decryptSecret(stored, this.encKey()), code);
    if (step === null) throw new DomainError('TOTP_INVALID');
    const fresh = await this.redis.set(`totp-used:${userId}:${step}`, '1', 'EX', 120, 'NX');
    if (fresh === null) throw new DomainError('TOTP_INVALID');
    const ttl = this.env.ADMIN_STEP_UP_TTL_SECONDS;
    await this.redis.set(this.stepUpKey(userId), '1', 'EX', ttl);
    await this.audit.record({
      actorUserId: userId,
      shopId: null,
      action: 'ADMIN_STEP_UP',
      targetType: 'User',
      targetId: userId,
    });
    return { validUntil: new Date(Date.now() + ttl * 1000).toISOString() };
  }

  async hasStepUp(userId: string): Promise<boolean> {
    return (await this.redis.get(this.stepUpKey(userId))) !== null;
  }

  /** Changes per admin per minute (docs/07 §6). */
  async countMutation(userId: string): Promise<void> {
    const key = `admin-rl:${userId}:${Math.floor(Date.now() / 60_000)}`;
    const n = await this.redis.incr(key);
    await this.redis.expire(key, 120, 'NX');
    if (n > this.env.ADMIN_MUTATION_LIMIT_PER_MINUTE) throw new DomainError('RATE_LIMITED');
  }

  private stepUpKey(userId: string): string {
    return `stepup:${userId}`;
  }

  private encKey(): string {
    if (!this.env.TOTP_ENC_KEY) throw new DomainError('TOTP_NOT_ENROLLED');
    return this.env.TOTP_ENC_KEY;
  }
}
