// M2.9 (ADR 0028): referral fees of order clicks from public search.
import { REFERRAL_PRICING_DEFAULT, type ReferralPricing } from '@stylist/contracts';
import { describe, expect, it } from 'vitest';
import { ReferralsService } from '../../src/modules/billing/referrals.service';
import type { TenantTx } from '../../src/infra/prisma.service';

interface Row {
  shopId: string;
  searchLogId: bigint;
  productId: string;
  amountRial: bigint;
  model: string;
}

function setup(pricing: Partial<ReferralPricing>) {
  const rows: Row[] = [];
  const audits: unknown[] = [];
  const stored = { ...REFERRAL_PRICING_DEFAULT, ...pricing };
  const settings = {
    get: () => Promise.resolve(stored),
    set: () => Promise.resolve(),
  };
  const tx = {
    $queryRaw: () => Promise.resolve([{ locked: 1 }]),
    searchReferralCharge: {
      findFirst: ({ where }: { where: Row }) =>
        Promise.resolve(
          rows.find((r) => r.searchLogId === where.searchLogId && r.productId === where.productId)
            ? { id: 'x' }
            : null,
        ),
      aggregate: ({ where }: { where: { shopId: string } }) =>
        Promise.resolve({
          _sum: {
            amountRial: rows
              .filter((r) => r.shopId === where.shopId)
              .reduce<bigint | null>((a, r) => (a ?? 0n) + r.amountRial, null),
          },
        }),
      create: ({ data }: { data: Row }) => {
        rows.push(data);
        return Promise.resolve(data);
      },
    },
  } as unknown as TenantTx;
  const service = new ReferralsService(
    {} as never,
    settings as never,
    { record: (a: unknown) => Promise.resolve(audits.push(a)) } as never,
  );
  return { service, rows, tx, audits };
}

const click = (n: number, productId = 'p1') => ({
  shopId: 's1',
  orderIntentId: `oi${String(n)}`,
  productId,
  searchLogId: BigInt(n),
  priceRial: 10_000_000n,
});

describe('ReferralsService.accrue', () => {
  it('model OFF (the default) records nothing', async () => {
    const { service, rows, tx } = setup({});
    expect(await service.accrue(tx, click(1))).toBeNull();
    expect(rows).toEqual([]);
  });

  it('CPC: one fee per search and product; a repeated click is free', async () => {
    const { service, rows, tx } = setup({ model: 'CPC', cpcRial: '50000' });
    expect(await service.accrue(tx, click(1))).toBe(50_000n);
    expect(await service.accrue(tx, { ...click(1), orderIntentId: 'again' })).toBeNull();
    expect(await service.accrue(tx, click(1, 'p2'))).toBe(50_000n);
    expect(rows.map((r) => [r.model, r.amountRial])).toEqual([
      ['CPC', 50_000n],
      ['CPC', 50_000n],
    ]);
  });

  it('COMMISSION: basis points of the server-side price', async () => {
    const { service, tx } = setup({ model: 'COMMISSION', commissionBps: 200 });
    expect(await service.accrue(tx, click(1))).toBe(200_000n);
    expect(await service.accrue(tx, { ...click(2), priceRial: null })).toBeNull();
  });

  it('the daily cap trims the last fee and then charges nothing', async () => {
    const { service, rows, tx } = setup({ model: 'CPC', cpcRial: '40000', dailyCapRial: '100000' });
    expect(await service.accrue(tx, click(1))).toBe(40_000n);
    expect(await service.accrue(tx, click(2))).toBe(40_000n);
    expect(await service.accrue(tx, click(3))).toBe(20_000n);
    expect(await service.accrue(tx, click(4))).toBeNull();
    expect(rows.reduce((a, r) => a + r.amountRial, 0n)).toBe(100_000n);
  });
});

describe('ReferralsService.checkRef', () => {
  it('asks the search module, with the window; without it nothing counts', async () => {
    const { service } = setup({ windowHours: 6 });
    expect(await service.checkRef('5')).toBeNull();
    const asked: [bigint, number][] = [];
    service.provideSearchRefCheck((id, h) => {
      asked.push([id, h]);
      return Promise.resolve(id === 5n);
    });
    expect(await service.checkRef('5')).toBe(5n);
    expect(await service.checkRef('6')).toBeNull();
    expect(await service.checkRef(null)).toBeNull();
    expect(asked).toEqual([
      [5n, 6],
      [6n, 6],
    ]);
  });
});

describe('ReferralsService.setPricing', () => {
  it('audits a change with before and after; no change, no record', async () => {
    const { service, audits } = setup({});
    await service.setPricing({ ...REFERRAL_PRICING_DEFAULT }, 'admin1', {});
    expect(audits).toHaveLength(0);
    await service.setPricing(
      { ...REFERRAL_PRICING_DEFAULT, model: 'CPC', cpcRial: '1000' },
      'admin1',
      {},
    );
    expect(audits).toMatchObject([{ action: 'REFERRAL_PRICING_CHANGED', actorUserId: 'admin1' }]);
  });
});
