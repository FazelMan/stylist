import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { PrismaService, type TenantTx } from './prisma.service';

const TTL_MS = 60_000;

/**
 * Platform settings (table `settings`, edited by SUPER_ADMIN). Values are validated with the
 * caller's schema; a missing or invalid value falls back to the documented default.
 */
@Injectable()
export class SettingsService {
  private readonly cache = new Map<string, { value: unknown; at: number }>();

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /**
   * `tx`: read through the caller's open transaction instead of a second pool connection (a burst
   * of transactions that each wait for another connection would exhaust the pool).
   */
  async get<S extends z.ZodType>(
    key: string,
    schema: S,
    fallback: z.output<S>,
    tx?: TenantTx,
  ): Promise<z.output<S>> {
    const hit = this.cache.get(key);
    let raw: unknown;
    if (hit && Date.now() - hit.at < TTL_MS) {
      raw = hit.value;
    } else {
      const row = await (tx ?? this.prisma.client).setting.findUnique({ where: { key } });
      raw = row?.value;
      this.cache.set(key, { value: raw, at: Date.now() });
    }
    const parsed = schema.safeParse(raw);
    return parsed.success ? parsed.data : fallback;
  }

  /** Drops cached values (after an admin edit, and in tests that change settings). */
  invalidate(key?: string): void {
    if (key === undefined) this.cache.clear();
    else this.cache.delete(key);
  }
}
