import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { TENANT_MODELS, assertTenantScope } from '../../src/infra/tenant';

const missing = { code: 'TENANT_SCOPE_MISSING' };
const call =
  (...args: Parameters<typeof assertTenantScope>) =>
  (): void => {
    assertTenantScope(...args);
  };

describe('TENANT_MODELS', () => {
  it('lists exactly the Prisma models that have a shopId column', () => {
    const schema = readFileSync(
      path.resolve(__dirname, '../../../../packages/db/prisma/schema.prisma'),
      'utf8',
    );
    const withShopId = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)]
      .filter((m) => /^\s+shopId\s/m.test(m[2] ?? ''))
      .map((m) => m[1]);
    expect([...TENANT_MODELS].sort()).toEqual(withShopId.sort());
  });
});

describe('assertTenantScope', () => {
  it('ignores non-tenant models', () => {
    expect(call('User', 'findMany', {})).not.toThrow();
    expect(call('Shop', 'findUnique', { where: { id: 'x' } })).not.toThrow();
  });

  it.each(['findMany', 'findFirst', 'findUnique', 'count', 'updateMany', 'delete', 'deleteMany'])(
    'rejects %s without where.shopId',
    (op) => {
      expect(call('MessengerChannel', op, { where: { id: 'c1' } })).toThrow(
        expect.objectContaining(missing),
      );
      expect(call('MessengerChannel', op, undefined)).toThrow(expect.objectContaining(missing));
    },
  );

  it('accepts where.shopId and compound unique keys that contain it', () => {
    expect(call('MessengerChannel', 'findMany', { where: { shopId: 's1' } })).not.toThrow();
    expect(
      call('ShopMember', 'delete', {
        where: { shopId_userId: { shopId: 's1', userId: 'u1' } },
      }),
    ).not.toThrow();
  });

  it('rejects creates without data.shopId, including one row of createMany', () => {
    expect(call('MessengerChannel', 'create', { data: { type: 'PHONE' } })).toThrow(
      expect.objectContaining(missing),
    );
    expect(
      call('MessengerChannel', 'createMany', {
        data: [{ shopId: 's1' }, { type: 'PHONE' }],
      }),
    ).toThrow(expect.objectContaining(missing));
    expect(call('MessengerChannel', 'createMany', { data: [{ shopId: 's1' }] })).not.toThrow();
  });

  it('inside forShop the shopId must be that shop, not another one or a filter', () => {
    expect(call('MessengerChannel', 'findMany', { where: { shopId: 's2' } }, 's1')).toThrow(
      expect.objectContaining(missing),
    );
    expect(
      call('MessengerChannel', 'findMany', { where: { shopId: { in: ['s1', 's2'] } } }, 's1'),
    ).toThrow(expect.objectContaining(missing));
    expect(call('MessengerChannel', 'create', { data: { shopId: 's2' } }, 's1')).toThrow(
      expect.objectContaining(missing),
    );
    expect(call('MessengerChannel', 'findMany', { where: { shopId: 's1' } }, 's1')).not.toThrow();
  });

  it('does not count shopId inside AND/OR/NOT as scoping the query', () => {
    for (const where of [
      { NOT: { shopId: 's1' } },
      { OR: [{ shopId: 's1' }] },
      { AND: { shopId: 's1' } },
      { shop: { shopId: 's1' } },
    ]) {
      expect(call('MessengerChannel', 'findMany', { where })).toThrow(
        expect.objectContaining(missing),
      );
    }
  });

  it('rejects a filter instead of a value even outside forShop', () => {
    expect(call('MessengerChannel', 'findMany', { where: { shopId: { not: 'x' } } })).toThrow(
      expect.objectContaining(missing),
    );
  });

  it('allows an explicit null shopId for public rows (e.g. public personas)', () => {
    expect(call('ModelPersona', 'findMany', { where: { shopId: null } })).not.toThrow();
  });

  it('rejects updates that move a row to another shop', () => {
    expect(
      call('MessengerChannel', 'updateMany', {
        where: { shopId: 's1' },
        data: { shopId: 's2' },
      }),
    ).toThrow(expect.objectContaining(missing));
    expect(
      call('MessengerChannel', 'upsert', {
        where: { shopId: 's1' },
        create: { shopId: 's1' },
        update: { shopId: 's2' },
      }),
    ).toThrow(expect.objectContaining(missing));
  });
});
