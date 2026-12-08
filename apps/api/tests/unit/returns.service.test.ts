// M3.3 (ADR 0031): ReturnsService with fakes — consent gates every write, the size model reads
// feedback and returns of the category pool, and plugin events for unknown products are skipped.
import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/common/domain-error';
import type { TenantTx } from '../../src/infra/prisma.service';
import { ReturnsService } from '../../src/modules/returns/returns.service';

interface Ret {
  productId: string;
  size: string | null;
  reason: string;
  quantity: number;
}

function setup(consent: boolean) {
  const returns: Ret[] = [];
  const sales: unknown[] = [];
  const tx = {
    returnEvent: {
      create: ({ data }: { data: Ret }) => {
        returns.push(data);
        return Promise.resolve({ id: `r${String(returns.length)}` });
      },
      upsert: ({ create }: { create: Ret }) => {
        returns.push(create);
        return Promise.resolve({});
      },
      groupBy: () =>
        Promise.resolve(returns.map((r) => ({ ...r, _sum: { quantity: r.quantity } }))),
    },
    saleEvent: {
      upsert: ({ create }: { create: unknown }) => {
        sales.push(create);
        return Promise.resolve({});
      },
    },
  } as unknown as TenantTx;
  const prisma = { forShop: <T>(_: string, fn: (t: TenantTx) => Promise<T>) => fn(tx) };
  const shops = {
    byId: () => Promise.resolve({ returnsConsent: consent, adviceExperiment: false }),
  };
  const products = {
    sizingBriefs: (_: unknown, __: string, ids: string[]) =>
      Promise.resolve(
        new Map(
          ids.map((id) => [
            id,
            { title: 'شلوار', categoryId: 'bottom.trousers', sizes: ['38', '40'] },
          ]),
        ),
      ),
    idsInCategory: () => Promise.resolve(['p1', 'p2']),
  };
  const external = {
    find: (_: string, wooId: string) => Promise.resolve(wooId === '501' ? { id: 'p1' } : null),
  };
  const feedback = {
    sizeFitCounts: () => Promise.resolve([{ productId: 'p1', size: '38', fit: 'OK', count: 1 }]),
  };
  const publicCatalog = { provideFitEvidence: () => undefined };
  const orders = { lineForReturn: () => Promise.resolve(null) };
  const service = new ReturnsService(
    prisma as never,
    shops as never,
    products as never,
    external as never,
    publicCatalog as never,
    feedback as never,
    orders as never,
  );
  return { service, returns, sales, tx };
}

describe('ReturnsService', () => {
  it('refuses a panel return and skips plugin events without consent', async () => {
    const { service, returns } = setup(false);
    await expect(
      service.record('s1', { productId: 'p1', size: '38', reason: 'SMALL', quantity: 1 }),
    ).rejects.toThrow(DomainError);
    expect(
      await service.wooEvents('s1', {
        events: [
          { kind: 'SALE', lineId: '1', wooProductId: '501', size: '38', quantity: 1, reason: null },
        ],
      }),
    ).toEqual({ accepted: 0, skipped: 1 });
    expect(returns).toEqual([]);
  });

  it('records a return of a known size, refuses an unknown size', async () => {
    const { service, returns } = setup(true);
    await service.record('s1', { productId: 'p1', size: '38', reason: 'SMALL', quantity: 2 });
    expect(returns).toEqual([
      expect.objectContaining({ size: '38', reason: 'SMALL', quantity: 2 }),
    ]);
    await expect(
      service.record('s1', { productId: 'p1', size: '46', reason: 'SMALL', quantity: 1 }),
    ).rejects.toMatchObject({ code: 'RETURN_SIZE_UNKNOWN' });
  });

  it('plugin: unknown products are skipped, known ones applied', async () => {
    const { service, sales, returns } = setup(true);
    const r = await service.wooEvents('s1', {
      events: [
        { kind: 'SALE', lineId: '1', wooProductId: '501', size: '38', quantity: 1, reason: null },
        { kind: 'RETURN', lineId: '1', wooProductId: '501', size: '38', quantity: 1, reason: null },
        { kind: 'SALE', lineId: '2', wooProductId: '999', size: null, quantity: 1, reason: null },
      ],
    });
    expect(r).toEqual({ accepted: 2, skipped: 1 });
    expect(sales).toHaveLength(1);
    expect(returns).toEqual([expect.objectContaining({ reason: 'OTHER' })]);
  });

  it('evidence: a size with enough «small» outcomes runs SMALL; others say nothing', async () => {
    const { service, returns, tx } = setup(true);
    for (let i = 0; i < 6; i++)
      returns.push({ productId: 'p1', size: '38', reason: 'SMALL', quantity: 1 });
    returns.push({ productId: 'p1', size: '40', reason: 'QUALITY', quantity: 1 });
    const e = await service.evidence(tx, 's1', 'p1', 'bottom.trousers');
    expect(e).toEqual([expect.objectContaining({ size: '38', runs: 'SMALL', n: 7 })]);
  });
});
