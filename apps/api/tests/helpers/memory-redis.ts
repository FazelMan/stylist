import type { RedisLike } from '../../src/infra/redis.service';

/** In-memory RedisLike with a controllable clock, for unit tests. */
export class MemoryRedis implements RedisLike {
  nowMs = 0;
  private readonly data = new Map<string, { value: string; expiresAt: number | null }>();

  advance(seconds: number): void {
    this.nowMs += seconds * 1000;
  }

  private entry(key: string) {
    const e = this.data.get(key);
    if (e && e.expiresAt !== null && e.expiresAt <= this.nowMs) {
      this.data.delete(key);
      return undefined;
    }
    return e;
  }

  get(key: string): Promise<string | null> {
    return Promise.resolve(this.entry(key)?.value ?? null);
  }
  set(key: string, value: string, _mode: 'EX', seconds: number, nx?: 'NX'): Promise<'OK' | null> {
    if (nx && this.entry(key)) return Promise.resolve(null);
    this.data.set(key, { value, expiresAt: this.nowMs + seconds * 1000 });
    return Promise.resolve('OK');
  }
  del(...keys: string[]): Promise<number> {
    return Promise.resolve(keys.filter((k) => this.entry(k) && this.data.delete(k)).length);
  }
  incr(key: string): Promise<number> {
    const e = this.entry(key);
    const value = Number(e?.value ?? '0') + 1;
    this.data.set(key, { value: String(value), expiresAt: e?.expiresAt ?? null });
    return Promise.resolve(value);
  }
  expire(key: string, seconds: number, mode?: 'NX'): Promise<number> {
    const e = this.entry(key);
    if (!e || (mode === 'NX' && e.expiresAt !== null)) return Promise.resolve(0);
    e.expiresAt = this.nowMs + seconds * 1000;
    return Promise.resolve(1);
  }
  ttl(key: string): Promise<number> {
    const e = this.entry(key);
    if (!e) return Promise.resolve(-2);
    if (e.expiresAt === null) return Promise.resolve(-1);
    return Promise.resolve(Math.ceil((e.expiresAt - this.nowMs) / 1000));
  }
  /** Live keys, for assertions on key names. */
  keys(): string[] {
    return [...this.data.keys()].filter((k) => this.entry(k));
  }
  ping(): Promise<string> {
    return Promise.resolve('PONG');
  }
}
