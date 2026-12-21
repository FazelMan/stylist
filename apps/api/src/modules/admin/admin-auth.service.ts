import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { AdminAuthStatus, AdminEnroll, AdminMe } from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { ENV, type Env } from '../../config/env';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { AuditService } from '../audit';
import { UsersService, betaDeviceKey, fittingDigest, BETA_DEVICE_SECONDS } from '../auth';
import { base32, decryptSecret, encryptSecret, newTotpSecret, totp, verifyTotp } from './totp';

export type PlatformRoleName = 'USER' | 'SUPPORT' | 'SUPER_ADMIN';

/** IP and User-Agent of an admin request, cut to a sane length for the audit entry. */
export interface AdminClientMeta {
  ip?: string | undefined;
  userAgent?: string | undefined;
}

function clientAudit(client: AdminClientMeta) {
  return {
    ip: client.ip?.slice(0, 64) ?? null,
    userAgent: client.userAgent?.slice(0, 256) ?? null,
  };
}

/** A first-login TOTP secret waits this long for its confirming code (Q139). */
export { BETA_DEVICE_SECONDS };
const PENDING_ENROLL_SECONDS = 600;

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

  /**
   * Console role change (docs/07 §6, M1.11): only USER and SUPPORT, never SUPER_ADMIN, and a
   * SUPER_ADMIN's own role cannot be changed here (only by the CLI on the server).
   */
  async setRoleFromConsole(
    userId: string,
    role: 'USER' | 'SUPPORT',
    actor: string,
    client: AdminClientMeta,
  ): Promise<void> {
    const current = await this.role(userId);
    if (current === null) throw new DomainError('NOT_FOUND');
    if (current === 'SUPER_ADMIN') throw new DomainError('PLATFORM_ROLE_LOCKED');
    if (current === role) return;
    await this.users.setPlatformRole(userId, role);
    await this.audit.record({
      actorUserId: actor,
      shopId: null,
      action: 'ADMIN_ROLE_CHANGED',
      targetType: 'User',
      targetId: userId,
      meta: { before: current, after: role, via: 'console', ...clientAudit(client) },
    });
    // A removed role ends the console sessions' use at once (the guard reads the role); a
    // waiting first-login TOTP secret is dropped too.
    if (role === 'USER') await this.redis.del(this.pendingKey(userId));
  }

  /** CLI and tests only: SUPER_ADMIN is never given over HTTP. */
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
    if (role !== 'SUPER_ADMIN') await this.redis.del(this.stepUpKey(userId), betaDeviceKey(userId));
  }

  /** New TOTP secret (replaces any previous one). The raw secret is returned once. */
  async enroll(userId: string, label: string): Promise<{ secret: Buffer; uri: string }> {
    const encKey = this.encKey();
    await this.redis.del(betaDeviceKey(userId));
    const secret = newTotpSecret();
    await this.users.setTotpSecretEnc(userId, encryptSecret(secret, encKey));
    await this.audit.record({
      actorUserId: null,
      shopId: null,
      action: 'ADMIN_TOTP_ENROLLED',
      targetType: 'User',
      targetId: userId,
    });
    return { secret, uri: this.otpUri(secret, label) };
  }

  /**
   * Dev panel only (ADR 0023): the caller's current TOTP code, so a tester can log in to the
   * console without an authenticator app. Enrolls a secret first if there is none (audited).
   */
  async devTotpCode(userId: string, label: string): Promise<{ code: string; secondsLeft: number }> {
    const stored = await this.users.totpSecretEnc(userId);
    const secret = stored
      ? decryptSecret(stored, this.encKey())
      : (await this.enroll(userId, label)).secret;
    const now = Date.now();
    return { code: totp(secret, now), secondsLeft: 30 - Math.floor((now / 1000) % 30) };
  }

  /**
   * First-login setup for an admin without TOTP (Q139): a new secret waits in Redis (encrypted)
   * until the first login code confirms it. Asking again replaces the waiting secret.
   */
  async beginEnroll(userId: string, label: string): Promise<AdminEnroll> {
    if (await this.users.totpSecretEnc(userId)) throw new DomainError('TOTP_ALREADY_ENROLLED');
    const secret = newTotpSecret();
    await this.redis.set(
      this.pendingKey(userId),
      encryptSecret(secret, this.encKey()),
      'EX',
      PENDING_ENROLL_SECONDS,
    );
    return { secret: base32(secret), uri: this.otpUri(secret, label) };
  }

  /** Before the console session: role and whether TOTP is set up. */
  private isBetaOwner(userId: string): boolean {
    return (
      !!this.env.PRIVATE_BETA_OWNER_SHA256 &&
      createHash('sha256').update(userId).digest('hex') === this.env.PRIVATE_BETA_OWNER_SHA256
    );
  }

  /** Absolute lifetime, never refreshed by polling. Only the most recently trusted device. */
  async betaUntil(token: string | undefined, userId: string): Promise<string | undefined> {
    if (!token || !this.isBetaOwner(userId)) return;
    const key = betaDeviceKey(userId);
    const digest = token.startsWith('fit.') ? fittingDigest(token) : this.sessionKey(token);
    if ((await this.redis.get(key)) !== digest) return;
    const ttl = await this.redis.ttl(key);
    if (ttl > 0 && ttl <= BETA_DEVICE_SECONDS)
      return new Date(Date.now() + ttl * 1000).toISOString();
  }

  /**
   * ADR 0083 (owner request 2026-12-21): two-factor only at the console login of the owner, the
   * phones of FEATURE_ADMIN_PHONES_SHA256. Nobody else is asked for a TOTP code, and nobody is
   * asked again after login (no step-up).
   */
  async totpRequired(userId: string): Promise<boolean> {
    const owners = this.env.FEATURE_ADMIN_PHONES_SHA256;
    if (owners.length === 0) return false;
    const { phone } = await this.users.adminGet(userId);
    return owners.includes(createHash('sha256').update(phone).digest('hex'));
  }

  async status(userId: string, token?: string): Promise<AdminAuthStatus> {
    const role = (await this.role(userId)) ?? 'USER';
    const enrolled = (await this.users.totpSecretEnc(userId)) !== null;
    const totpRequired = await this.totpRequired(userId);
    const base = { role, enrolled, totpRequired };
    if (role !== 'SUPER_ADMIN' || !enrolled || !totpRequired || !this.isBetaOwner(userId))
      return base;
    const until = await this.betaUntil(token, userId);
    if (!until) return { ...base, canRememberBeta: true };
    const { name } = await this.users.getById(userId);
    return { ...base, canRememberBeta: true, betaDevice: { userId, name, until } };
  }

  /**
   * Console login (docs/07 §6, ADR 0083): SUPPORT or SUPER_ADMIN; the owner also gives a TOTP
   * code (confirms a waiting first-login secret). Then a random session token kept in Redis with
   * a one-month idle timeout. Returns the raw token (cookie) once; Redis keeps only its hash.
   */
  async login(
    userId: string,
    code: string | undefined,
    client: AdminClientMeta,
    rememberBeta = false,
  ): Promise<{ token: string; me: AdminMe }> {
    const role = await this.role(userId);
    if (role !== 'SUPPORT' && role !== 'SUPER_ADMIN') throw new DomainError('PLATFORM_FORBIDDEN');
    const totpRequired = await this.totpRequired(userId);
    const stored = await this.users.totpSecretEnc(userId);
    if (
      rememberBeta &&
      (!stored || !totpRequired || role !== 'SUPER_ADMIN' || !this.isBetaOwner(userId))
    )
      throw new DomainError('PLATFORM_FORBIDDEN');
    if (!totpRequired) {
      // ADR 0083: no second factor for anyone but the owner.
    } else if (code === undefined) {
      throw new DomainError('TOTP_INVALID');
    } else if (stored) {
      await this.checkCode(userId, decryptSecret(stored, this.encKey()), code);
    } else {
      const pending = await this.redis.get(this.pendingKey(userId));
      if (!pending) throw new DomainError('TOTP_NOT_ENROLLED');
      await this.checkCode(userId, decryptSecret(pending, this.encKey()), code);
      await this.users.setTotpSecretEnc(userId, pending);
      await this.redis.del(this.pendingKey(userId));
      await this.audit.record({
        actorUserId: userId,
        shopId: null,
        action: 'ADMIN_TOTP_ENROLLED',
        targetType: 'User',
        targetId: userId,
        meta: { selfEnrolled: true },
      });
    }
    const token = randomBytes(32).toString('base64url');
    if (rememberBeta)
      await this.redis.set(
        betaDeviceKey(userId),
        this.sessionKey(token),
        'EX',
        BETA_DEVICE_SECONDS,
      );
    await this.redis.set(this.sessionKey(token), userId, 'EX', this.env.ADMIN_SESSION_IDLE_SECONDS);
    await this.audit.record({
      actorUserId: userId,
      shopId: null,
      action: 'ADMIN_LOGIN',
      targetType: 'User',
      targetId: userId,
      meta: {
        role,
        totp: totpRequired,
        ...(rememberBeta ? { rememberBeta: true } : {}),
        ...clientAudit(client),
      },
    });
    return { token, me: await this.me(userId) };
  }

  /**
   * True when the token is a live session of this user; each check restarts the idle timeout.
   * A session of another user (a stolen cookie with someone else's bearer) never passes.
   */
  async touchSession(token: string | undefined, userId: string): Promise<boolean> {
    if (!token) return false;
    const key = this.sessionKey(token);
    const owner = await this.redis.get(key);
    if (owner !== userId) return false;
    await this.redis.expire(key, this.env.ADMIN_SESSION_IDLE_SECONDS);
    return true;
  }

  async logout(token: string | undefined, userId: string, client: AdminClientMeta): Promise<void> {
    if (token) await this.redis.del(this.sessionKey(token));
    if (this.isBetaOwner(userId)) await this.redis.del(betaDeviceKey(userId));
    await this.redis.del(this.stepUpKey(userId));
    await this.audit.record({
      actorUserId: userId,
      shopId: null,
      action: 'ADMIN_LOGOUT',
      targetType: 'User',
      targetId: userId,
      meta: clientAudit(client),
    });
  }

  async me(userId: string): Promise<AdminMe> {
    const user = await this.users.getById(userId);
    const ttl = await this.redis.ttl(this.stepUpKey(userId));
    return {
      userId: user.id,
      name: user.name,
      role: user.platformRole,
      stepUpUntil: ttl > 0 ? new Date(Date.now() + ttl * 1000).toISOString() : null,
    };
  }

  /** Checks a TOTP code and opens a step-up window. A code works once. */
  async stepUp(userId: string, code: string): Promise<{ validUntil: string }> {
    const stored = await this.users.totpSecretEnc(userId);
    if (!stored) throw new DomainError('TOTP_NOT_ENROLLED');
    await this.checkCode(userId, decryptSecret(stored, this.encKey()), code);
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

  /** A valid code that has not been used before (each 30-second code works once). */
  private async checkCode(userId: string, secret: Buffer, code: string): Promise<void> {
    const step = verifyTotp(secret, code);
    if (step === null) throw new DomainError('TOTP_INVALID');
    const fresh = await this.redis.set(`totp-used:${userId}:${step}`, '1', 'EX', 120, 'NX');
    if (fresh === null) throw new DomainError('TOTP_INVALID');
  }

  private otpUri(secret: Buffer, label: string): string {
    const issuer = 'Stylist';
    return (
      `otpauth://totp/${encodeURIComponent(`${issuer}:${label}`)}` +
      `?secret=${base32(secret)}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`
    );
  }

  private sessionKey(token: string): string {
    return `admin-session:${createHash('sha256').update(token).digest('hex')}`;
  }

  private pendingKey(userId: string): string {
    return `totp-pending:${userId}`;
  }

  private stepUpKey(userId: string): string {
    return `stepup:${userId}`;
  }

  private encKey(): string {
    if (!this.env.TOTP_ENC_KEY) throw new DomainError('TOTP_NOT_ENROLLED');
    return this.env.TOTP_ENC_KEY;
  }
}
