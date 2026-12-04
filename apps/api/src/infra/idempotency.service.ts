import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { DomainError } from '../common/domain-error';
import { ENV, type Env } from '../config/env';
import { REDIS, type RedisLike } from './redis.service';

const KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,128}$/;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

interface Stored {
  h: string;
  s: 'pending' | 'done';
  r?: unknown;
}

/**
 * Idempotency-Key handling (CLAUDE.md coding rules). The first request with a key runs; a repeat
 * with the same body gets the stored result; a different body, or a repeat while the first is
 * still running, gets IDEMPOTENCY_CONFLICT. A failed request frees the key.
 */
@Injectable()
export class IdempotencyService {
  constructor(
    @Inject(REDIS) private readonly redis: RedisLike,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async run<T>(
    scope: string,
    key: string | undefined,
    body: unknown,
    fn: () => Promise<T>,
  ): Promise<T> {
    if (key === undefined) return fn();
    if (!KEY_PATTERN.test(key)) {
      throw new DomainError('VALIDATION_FAILED', { fields: ['Idempotency-Key'] });
    }
    const redisKey = `idem:${scope}:${sha256(key)}`;
    const h = sha256(JSON.stringify(body ?? null));
    const ttl = this.env.IDEMPOTENCY_TTL_SECONDS;
    const pending: Stored = { h, s: 'pending' };
    const claimed = await this.redis.set(redisKey, JSON.stringify(pending), 'EX', ttl, 'NX');
    if (claimed === null) {
      const raw = await this.redis.get(redisKey);
      const stored = raw ? (JSON.parse(raw) as Stored) : null;
      if (stored?.s === 'done' && stored.h === h) return stored.r as T;
      throw new DomainError('IDEMPOTENCY_CONFLICT');
    }
    try {
      const result = await fn();
      const done: Stored = { h, s: 'done', r: result };
      await this.redis.set(redisKey, JSON.stringify(done), 'EX', ttl);
      return result;
    } catch (err) {
      await this.redis.del(redisKey);
      throw err;
    }
  }
}
