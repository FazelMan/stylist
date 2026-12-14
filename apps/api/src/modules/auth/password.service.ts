import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  STAFF_PASSWORD_MIN_LENGTH,
  type Me,
} from '@stylist/contracts';
import { DomainError } from '../../common/domain-error';
import { maskPhone } from '../../common/log';
import { ENV, type Env } from '../../config/env';
import { PrismaService } from '../../infra/prisma.service';
import { REDIS, type RedisLike } from '../../infra/redis.service';

// [پیکربندی] scrypt cost (N = 2^15, r = 8, p = 1: about 32 MB and 50–100 ms per check).
const N = 1 << 15;
const R = 8;
const P = 1;
const KEY_BYTES = 32;
const MAXMEM = 64 * 1024 * 1024;
// [پیکربندی] Failed logins per phone before a lock, and the window; per IP and hour.
const FAILS_PER_PHONE = 5;
const PHONE_WINDOW_SECONDS = 15 * 60;
const TRIES_PER_IP_HOUR = 30;

const STAFF = new Set(['SUPPORT', 'SUPER_ADMIN']);

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password.normalize('NFC'),
      salt,
      KEY_BYTES,
      { N, r: R, p: P, maxmem: MAXMEM },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      },
    );
  });
}

/** `scrypt$N$r$p$salt$hash` (base64url). */
export async function hashPassword(password: string): Promise<string> {
  if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
    throw new Error(`password must be ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} characters`);
  }
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return ['scrypt', N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** Constant-time check; any malformed hash is a mismatch. */
export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, keyB64] = parts as [string, string, string, string, string, string];
  if (Number(n) !== N || Number(r) !== R || Number(p) !== P) return false;
  const expected = Buffer.from(keyB64, 'base64url');
  const actual = await derive(password, Buffer.from(saltB64, 'base64url'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function strongEnough(password: string, role: string): void {
  const min = STAFF.has(role) ? STAFF_PASSWORD_MIN_LENGTH : PASSWORD_MIN_LENGTH;
  if (password.length < min || password.length > PASSWORD_MAX_LENGTH) {
    throw new DomainError('PASSWORD_WEAK');
  }
}

// A real hash of a random password: a phone without a password costs the same time as one with.
const DUMMY = hashPassword(randomBytes(24).toString('base64url'));

/**
 * Fixed-password login for every user (ADR 0054; ADR 0049 was staff only). A password is set or
 * replaced only with a fresh OTP code (`/v1/auth/password/set`) or from the operator CLI; staff
 * need 12 characters, and the console still asks for TOTP. One error for an unknown phone, no
 * password and a wrong password.
 */
@Injectable()
export class PasswordService {
  private readonly logger = new Logger('PasswordLogin');

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(REDIS) private readonly redis: RedisLike,
  ) {}

  async login(phone: string, password: string, ip: string): Promise<Me> {
    const ipKey = `pw:ip:${this.hmac(`ip:${ip}`)}`;
    const failKey = `pw:fail:${this.hmac(`phone:${phone}`)}`;
    const ipCount = await this.redis.incr(ipKey);
    await this.redis.expire(ipKey, 3600, 'NX');
    if (ipCount > TRIES_PER_IP_HOUR) throw new DomainError('PASSWORD_LOGIN_LOCKED');
    const fails = Number((await this.redis.get(failKey)) ?? 0);
    if (fails >= FAILS_PER_PHONE) throw new DomainError('PASSWORD_LOGIN_LOCKED');

    const user = await this.prisma.client.user.findUnique({
      where: { phone },
      select: { id: true, phone: true, name: true, platformRole: true, passwordHash: true },
    });
    const usable = user !== null && user.passwordHash !== null;
    const ok = await checkPassword(password, usable ? (user.passwordHash ?? '') : await DUMMY);
    if (!usable || !ok) {
      await this.redis.incr(failKey);
      await this.redis.expire(failKey, PHONE_WINDOW_SECONDS, 'NX');
      this.logger.warn({ phoneMasked: maskPhone(phone) }, 'password login failed');
      throw new DomainError('PASSWORD_LOGIN_INVALID');
    }
    await this.redis.del(failKey);
    this.logger.log({ phoneMasked: maskPhone(phone), userId: user.id }, 'password login');
    return { id: user.id, phone: user.phone, name: user.name, platformRole: user.platformRole };
  }

  /**
   * Sets or replaces a user's password (after an OTP check, or from the operator CLI) and lifts a
   * lock of failed logins on the phone. Staff need STAFF_PASSWORD_MIN_LENGTH characters.
   */
  async set(userId: string, password: string): Promise<void> {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
      select: { platformRole: true, phone: true },
    });
    if (!user) throw new DomainError('NOT_FOUND');
    strongEnough(password, user.platformRole);
    const passwordHash = await hashPassword(password);
    await this.prisma.client.user.update({ where: { id: userId }, data: { passwordHash } });
    await this.redis.del(`pw:fail:${this.hmac(`phone:${user.phone}`)}`);
    this.logger.log({ phoneMasked: maskPhone(user.phone), userId }, 'password set');
  }

  /** Checked before the OTP code is used up: a staff phone needs the longer password. */
  async assertStrongEnough(phone: string, password: string): Promise<void> {
    const user = await this.prisma.client.user.findUnique({
      where: { phone },
      select: { platformRole: true },
    });
    strongEnough(password, user?.platformRole ?? 'USER');
  }

  /** Operator CLI only: removes the password (login with OTP only again). */
  async clear(userId: string): Promise<void> {
    await this.prisma.client.user.update({ where: { id: userId }, data: { passwordHash: null } });
  }

  private hmac(value: string): string {
    return createHmac('sha256', this.env.OTP_HMAC_SECRET).update(value).digest('hex');
  }
}
