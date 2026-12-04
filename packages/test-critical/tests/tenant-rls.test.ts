// Critical test — CLAUDE.md rule 3, Decision Q52: Postgres Row-Level Security. Queries running as
// the role stylist_app see and write only rows of the shop in app.shop_id; without it, nothing.
import { createPrismaClient, type PrismaClient } from '@stylist/db';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

let prisma: PrismaClient;
let shopA: string;
let shopB: string;

/** Tables with shopId that intentionally have no RLS yet (Decision Q52). */
const RLS_EXEMPT = new Set(['shop_members', 'audit_logs', 'credit_accounts']);

/** Runs `fn` as stylist_app with app.shop_id = shopId (null: not set). */
async function asShop<T>(
  shopId: string | null,
  fn: (tx: Parameters<Parameters<PrismaClient['$transaction']>[0]>[0]) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET LOCAL ROLE stylist_app');
    if (shopId !== null) await tx.$queryRaw`SELECT set_config('app.shop_id', ${shopId}, true)`;
    return fn(tx);
  });
}

async function rejects(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (err) {
    return err;
  }
  throw new Error('expected the database to reject the write, but it succeeded');
}

beforeAll(async () => {
  prisma = createPrismaClient(inject('databaseUrl'));
  shopA = (await prisma.shop.create({ data: { slug: 'rls-a', name: 'A' } })).id;
  shopB = (await prisma.shop.create({ data: { slug: 'rls-b', name: 'B' } })).id;
  await prisma.messengerChannel.createMany({
    data: [
      { shopId: shopA, type: 'TELEGRAM', value: 'shop_a_tg' },
      { shopId: shopB, type: 'TELEGRAM', value: 'shop_b_tg' },
    ],
  });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('Row-Level Security', () => {
  it('every tenant table with shopId has RLS enabled, except the documented exemptions', async () => {
    const rows = await prisma.$queryRaw<{ table: string; rls: boolean }[]>`
      SELECT c.relname AS "table", c.relrowsecurity AS rls
      FROM information_schema.columns col
      JOIN pg_class c ON c.relname = col.table_name
      JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = col.table_schema
      WHERE col.table_schema = 'public' AND col.column_name = 'shopId'`;
    expect(rows.length).toBeGreaterThan(10);
    for (const { table, rls } of rows) {
      expect({ table, rls }).toEqual({ table, rls: !RLS_EXEMPT.has(table) });
    }
  });

  it('a shop sees only its own rows', async () => {
    const seen = await asShop(shopA, (tx) =>
      tx.messengerChannel.findMany({ select: { shopId: true, value: true } }),
    );
    expect(seen).toEqual([{ shopId: shopA, value: 'shop_a_tg' }]);
  });

  it('without app.shop_id nothing is visible', async () => {
    expect(await asShop(null, (tx) => tx.messengerChannel.count())).toBe(0);
  });

  it('another shop’s rows can be neither updated nor deleted', async () => {
    const updated = await asShop(shopA, (tx) =>
      tx.messengerChannel.updateMany({ where: { shopId: shopB }, data: { value: 'pwned' } }),
    );
    const deleted = await asShop(shopA, (tx) =>
      tx.messengerChannel.deleteMany({ where: { shopId: shopB } }),
    );
    expect([updated.count, deleted.count]).toEqual([0, 0]);
    const b = await prisma.messengerChannel.findMany({ where: { shopId: shopB } });
    expect(b.map((c) => c.value)).toEqual(['shop_b_tg']);
  });

  it('rows cannot be inserted into, or moved to, another shop', async () => {
    const inserted = await rejects(() =>
      asShop(shopA, (tx) =>
        tx.messengerChannel.create({
          data: { shopId: shopB, type: 'PHONE', value: '982100000000' },
        }),
      ),
    );
    expect(String(inserted)).toMatch(/row-level security/i);
    const moved = await rejects(() =>
      asShop(shopA, (tx) =>
        tx.messengerChannel.updateMany({ where: { shopId: shopA }, data: { shopId: shopB } }),
      ),
    );
    expect(String(moved)).toMatch(/row-level security/i);
  });

  it('public personas (shopId NULL) are readable by every shop but not writable', async () => {
    await prisma.modelPersona.create({
      data: {
        id: 'rls-public',
        shopId: null,
        name: 'P',
        imageKey: 'k',
        gender: 'FEMALE',
        source: 'SYNTHETIC',
      },
    });
    const seen = await asShop(shopA, (tx) =>
      tx.modelPersona.findMany({ where: { id: 'rls-public' }, select: { id: true } }),
    );
    expect(seen).toEqual([{ id: 'rls-public' }]);
    const changed = await asShop(shopA, (tx) =>
      tx.modelPersona.updateMany({ where: { id: 'rls-public' }, data: { name: 'mine' } }),
    );
    expect(changed.count).toBe(0);
  });

  it('the owner connection (system paths, job queue) is not restricted', async () => {
    expect(await prisma.messengerChannel.count({ where: { shopId: { in: [shopA, shopB] } } })).toBe(
      2,
    );
  });
});
