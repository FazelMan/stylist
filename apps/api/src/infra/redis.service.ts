import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { ENV, type Env } from '../config/env';

/** The subset of Redis commands the API uses; tests substitute an in-memory implementation. */
export interface RedisLike {
  get(key: string): Promise<string | null>;
  /** With 'NX', resolves to null when the key already exists. */
  set(key: string, value: string, mode: 'EX', seconds: number, nx?: 'NX'): Promise<unknown>;
  del(...keys: string[]): Promise<number>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number, mode?: 'NX'): Promise<number>;
  ttl(key: string): Promise<number>;
  ping(): Promise<string>;
}

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;

  constructor(@Inject(ENV) env: Env) {
    this.client = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 2, lazyConnect: false });
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}

export const REDIS = Symbol('REDIS');
