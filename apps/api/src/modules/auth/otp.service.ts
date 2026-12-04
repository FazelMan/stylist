import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { DomainError } from '../../common/domain-error';
import { maskPhone } from '../../common/log';
import { ENV, type Env } from '../../config/env';
import { REDIS, type RedisLike } from '../../infra/redis.service';
import { SMS_PROVIDER, type SmsProvider } from './sms/sms-provider';

/**
 * One-time codes (docs/04 §1): 6 digits, OTP_TTL_SECONDS lifetime, OTP_MAX_ATTEMPTS tries, send
 * limits per phone and per IP in fixed Redis windows. Only an HMAC of the code is stored, and Redis
 * keys use an HMAC of the phone, never the number itself.
 */
@Injectable()
export class OtpService {
  private readonly logger = new Logger('Otp');

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
  ) {}

  async request(phone: string, ip: string): Promise<void> {
    const phoneKey = this.hmac(`phone:${phone}`);
    await this.hit(
      `otp:send:ip:${this.hmac(`ip:${ip}`)}`,
      this.env.OTP_SEND_LIMIT_PER_IP,
      this.env.OTP_SEND_WINDOW_IP_SECONDS,
    );
    await this.hit(
      `otp:send:phone:${phoneKey}`,
      this.env.OTP_SEND_LIMIT_PER_PHONE,
      this.env.OTP_SEND_WINDOW_PHONE_SECONDS,
    );

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const ttl = this.env.OTP_TTL_SECONDS;
    // A new code replaces the previous one and resets its attempt counter.
    await this.redis.set(`otp:code:${phoneKey}`, this.hmac(`code:${phone}:${code}`), 'EX', ttl);
    await this.redis.del(`otp:attempts:${phoneKey}`);
    await this.sms.sendOtp(phone, code);
    this.logger.log({ phoneMasked: maskPhone(phone) }, 'otp sent');
  }

  /** Resolves when the code is right; the code can be used once. */
  async verify(phone: string, code: string): Promise<void> {
    const phoneKey = this.hmac(`phone:${phone}`);
    const codeKey = `otp:code:${phoneKey}`;
    const attemptsKey = `otp:attempts:${phoneKey}`;
    const stored = await this.redis.get(codeKey);
    if (stored === null) throw new DomainError('OTP_EXPIRED');

    const attempts = await this.redis.incr(attemptsKey);
    await this.redis.expire(attemptsKey, this.env.OTP_TTL_SECONDS, 'NX');
    if (attempts > this.env.OTP_MAX_ATTEMPTS) {
      await this.redis.del(codeKey, attemptsKey);
      throw new DomainError('OTP_EXPIRED');
    }

    const expected = Buffer.from(stored, 'hex');
    const actual = Buffer.from(this.hmac(`code:${phone}:${code}`), 'hex');
    if (expected.length === actual.length && timingSafeEqual(expected, actual)) {
      // Single use: only one concurrent verify can delete the key; the loser sees an expired code.
      const consumed = await this.redis.del(codeKey);
      await this.redis.del(attemptsKey);
      if (consumed !== 1) throw new DomainError('OTP_EXPIRED');
      return;
    }
    if (attempts >= this.env.OTP_MAX_ATTEMPTS) await this.redis.del(codeKey, attemptsKey);
    throw new DomainError('OTP_INVALID', {
      attemptsLeft: Math.max(0, this.env.OTP_MAX_ATTEMPTS - attempts),
    });
  }

  /** Fixed-window counter; rejected requests count too, so a flood stays blocked. */
  private async hit(key: string, limit: number, windowSeconds: number): Promise<void> {
    const count = await this.redis.incr(key);
    await this.redis.expire(key, windowSeconds, 'NX');
    if (count > limit) {
      const ttl = await this.redis.ttl(key);
      throw new DomainError('OTP_RATE_LIMITED', {
        retryAfterSeconds: ttl > 0 ? ttl : windowSeconds,
      });
    }
  }

  private hmac(value: string): string {
    return createHmac('sha256', this.env.OTP_HMAC_SECRET).update(value).digest('hex');
  }
}
