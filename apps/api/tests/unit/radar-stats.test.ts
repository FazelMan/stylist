// ADR 0052: what the radar counting refuses before touching the database.
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../src/infra/prisma.service';
import { RadarStatsService } from '../../src/modules/radar/stats.service';
import type { SearchService } from '../../src/modules/search';
import { testEnv } from '../helpers/env';
import { MemoryRedis } from '../helpers/memory-redis';

function make(query: string | null) {
  const findMany = vi.fn(() => Promise.resolve([{ id: 'rdr_a', sourceId: 'src', title: 'هودی' }]));
  const $transaction = vi.fn((ops: unknown[]) => Promise.resolve(ops));
  const $executeRaw = vi.fn(() => Promise.resolve(1));
  const prisma = {
    client: { radarItem: { findMany }, $transaction, $executeRaw },
  } as unknown as PrismaService;
  const recentQuery = vi.fn(() => Promise.resolve(query));
  const search = { recentQuery } as unknown as SearchService;
  const stats = new RadarStatsService(testEnv(), prisma, new MemoryRedis(), search);
  return { stats, findMany, $transaction, $executeRaw, recentQuery };
}

const body = { logId: '42', items: [{ id: 'rdr_a', position: 3 }] };

describe('RadarStatsService.seen', () => {
  it('a bot is not counted and nothing is read', async () => {
    const m = make('هودی');
    expect(await m.stats.seen(body, true)).toBe(0);
    expect(m.recentQuery).not.toHaveBeenCalled();
    expect(m.$transaction).not.toHaveBeenCalled();
  });

  it('a search that is not logged (or too old, or empty) is not counted', async () => {
    const m = make(null);
    expect(await m.stats.seen(body, false)).toBe(0);
    expect(m.findMany).not.toHaveBeenCalled();
  });

  it('one report per logged search; the text row only when the search had text', async () => {
    const m = make('');
    expect(await m.stats.seen(body, false)).toBe(1);
    expect(await m.stats.seen(body, false)).toBe(0);
    expect(m.$transaction).toHaveBeenCalledTimes(1);
    // An empty text (a category page) counts the items only.
    expect(m.$executeRaw).toHaveBeenCalledTimes(1);
    const n = make('هودی');
    expect(await n.stats.seen(body, false)).toBe(1);
    expect(n.$executeRaw).toHaveBeenCalledTimes(2);
  });
});
